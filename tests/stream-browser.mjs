import { PDFDocument } from 'pdf-lib'
import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { cp, readFile, writeFile, mkdtemp, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
const folder = await mkdtemp(join(tmpdir(), 'verso-flow-'))
const extension = join(folder, 'extension')
await cp('dist', extension, { recursive: true })
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
manifest.host_permissions = ['http://127.0.0.1/*']
await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest))
// Headless keyboard events target the tab. Also exercise the installed browser
// command callback directly, including its initial injection into a blank tab.
const bg = join(extension, 'background.js')
await writeFile(
  bg,
  'const registerCommand=chrome.commands.onCommand.addListener.bind(chrome.commands.onCommand);chrome.commands.onCommand.addListener=f=>{globalThis.testCommand=f;registerCommand(f)};\n' +
    (await readFile(bg, 'utf8')),
)

const frames = []
const server = createServer(async (req, res) => {
  if (req.url === '/v1/chat/completions') {
    let raw = ''
    for await (const chunk of req) raw += chunk
    const data = JSON.parse(raw)
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    frames.push({
      data,
      get closed() {
        return res.destroyed
      },
      send(content) {
        res.write('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n')
      },
      finish(tail) {
        this.send(tail)
        res.end('data: [DONE]\n\n')
      },
    })
    return
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(
    '<!doctype html><style>body{font:21px/1.7 Georgia;margin:60px;color:#232123}article{width:535px}</style><article><p>The <strong>decoder</strong> uses <math><msub><mi>x</mi><mi>i</mi></msub></math> and <code>state()</code> to <mark>predict</mark> the next item.<sup>2</sup></p></article>',
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port
const context = await chromium.launchPersistentContext(join(folder, 'user'), {
  channel: 'chromium',
  executablePath: process.env.VERSO_TEST_BROWSER,
  headless: true,
  viewport: { width: 1180, height: 860 },
  deviceScaleFactor: 2,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
})
context.setDefaultTimeout(4300)
const errors = []
context.on('weberror', (e) => errors.push(e.error().message))
try {
  await mkdir('test-results', { recursive: true })
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  const base = 'chrome-extension://' + new URL(worker.url()).host
  const options = context.pages()[0]
  await options.goto(base + '/options.html#reading')
  const send = async (msg) => {
    const reply = await options.evaluate((m) => chrome.runtime.sendMessage(m), msg)
    assert(reply.ok, reply.error)
    return reply.data
  }
  await send({ action: 'save', patch: { engine: 'api' } })
  await send({
    action: 'saveApi',
    base: url + '/v1',
    secret: 'sk-local-mock',
    model: 'vendor/test-model',
    remember: false,
  })
  const page = await context.newPage()
  await page.goto(url)
  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
  )
  const invoke = (name) =>
    worker.evaluate(
      async ([tabId, name]) => testCommand(name, await chrome.tabs.get(tabId)),
      [tabId, name],
    )

  const until = async (f) => {
    for (let n = 0; n < 100; n++) {
      if (await f()) return
      await page.waitForTimeout(48)
    }
    throw Error('No update: ' + String(f) + ' ' + (await page.locator('article').innerHTML()))
  }
  await invoke('toggle')
  await until(() => frames.length)
  const job = frames[0]
  assert.equal(job.data.stream, true)
  const [item] = JSON.parse(job.data.messages[1].content).items
  assert.match(item.text, /<b1>decoder<\/b1> uses ⟦C2⟧ and ⟦C3⟧ to <b4>predict<\/b4>/)
  job.send('{"translations":[{"id":' + item.id + ',"text":"这个<b1>解码')
  const row = page.locator('p [data-chengyi-result]')
  await until(async () => (await row.textContent()) === '这个解码')
  assert.equal(await row.locator('strong').textContent(), '解码')
  await page.waitForTimeout(70)
  job.send('器</b1>利用 ⟦C')
  await until(async () => (await row.textContent()).includes('器利用'))
  assert.doesNotMatch(await row.textContent(), /⟦|<b/)
  await page.waitForTimeout(55)
  job.send('2⟧ 和 ⟦C3⟧ <b4>预测</b4>下一项')
  await row.locator('math').waitFor()
  assert.equal(await row.locator('code').textContent(), 'state()')
  assert.equal(await row.locator('mark').textContent(), '预测')
  assert.equal(await row.getAttribute('aria-busy'), 'true')
  await page.waitForTimeout(195)
  await page.locator('article').screenshot({ path: 'test-results/stream-text.png' })
  job.finish('。⟦C5⟧"}]}')
  await until(async () => (await row.getAttribute('aria-busy')) === null)
  assert.equal(await row.locator('sup').textContent(), '2')
  assert.equal(await row.count(), 1)
  console.log(
    'PASS single-row SSE draft with open emphasis, split placeholder, math, code, highlight and footnote',
  )
  const probe = async (op) =>
    worker.evaluate(
      async ([tabId, op]) =>
        (
          await chrome.scripting.executeScript({
            target: { tabId },
            args: [op],
            func: (op) => {
              const node =
                document.getElementById('stream-test') ||
                document.body.appendChild(document.createElement('div'))
              node.id = 'stream-test'
              const { stream, ink, prose } = globalThis.versoResearch
              if (op === 'read')
                return {
                  text: node.textContent,
                  math: !!node.querySelector('math'),
                  code: node.querySelector('code')?.textContent,
                  bold: node.querySelector('strong')?.textContent,
                  state: node.ariaBusy,
                  anims: node.getAnimations({ subtree: true }).length,
                }
              node.style.cssText = 'max-width:540px;font:18px/1.75 system-ui'
              node.ariaBusy = 'true'
              stream(
                { action: 'study', kind: 'experiment', run: 'sample-' + op, text: 'Evaluation' },
                (s) => ink(node, s),
              ).then(
                (r) => prose(node, r.text),
                (e) => prose(node, e.message),
              )
            },
          })
        )[0].result,
      [tabId, op],
    )
  await probe('start')
  await until(() => frames[1])
  const answer = frames[1]
  assert(answer.data.stream)
  answer.send('{"translations":[{"id":1,"text":"模型通过 **复用权重** 减少了参数量。\\n对于 $x_')
  await until(async () => (await probe('read')).bold === '复用权重')
  assert.doesNotMatch((await probe('read')).text, /\$|x_|\*\*/)
  await page.waitForTimeout(70)
  answer.send('i$，调用 `state()` 可以读取当前状态。\\n@依')
  await until(async () => (await probe('read')).math)
  assert.equal((await probe('read')).code, 'state()')
  assert.doesNotMatch((await probe('read')).text, /@|⟦/)
  await page.waitForTimeout(180)
  await page.locator('#stream-test').screenshot({ path: 'test-results/stream-explanation.png' })
  answer.finish('据|原文|Sample evidence"}]}')
  await until(async () => (await probe('read')).state === 'false')
  assert((await probe('read')).math)
  assert.doesNotMatch((await probe('read')).text, /依据|Sample evidence/)
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await probe('again')
  await until(() => frames[2])
  frames[2].send('{"translations":[{"id":1,"text":"新的片段')
  await until(async () => (await probe('read')).text === '新的片段')
  assert.equal((await probe('read')).anims, 0)
  await page.waitForTimeout(50)
  frames[2].send(
    JSON.stringify(' **测试 $2$**。\\begin{aligned}x&=2\n\\end{aligned}\n```a\nb```').slice(1, -1),
  )
  await until(async () => (await probe('read')).code === 'a\nb')
  await page.locator('#stream-test strong math').waitFor()
  assert.equal(await page.locator('#stream-test math').count(), 2)
  frames[2].finish('。"}]}')
  await until(async () => (await probe('read')).state === 'false')
  const doc = await PDFDocument.create()
  doc
    .addPage([600, 800])
    .drawText('The model uses $x_i$ to select the next item.', { x: 50, y: 660, size: 12 })
  const pdf = await context.newPage()
  await pdf.goto(base + '/pdf.html')
  await pdf.locator('#file').setInputFiles({
    name: 'math.pdf',
    mimeType: 'application/pdf',
    buffer: Buffer.from(await doc.save()),
  })
  await pdf.locator('.pair').first().waitFor()
  await pdf.locator('#translate').click()
  await until(() => frames[3])
  const pdfJob = frames[3]
  const [p] = JSON.parse(pdfJob.data.messages[1].content).items
  assert.match(p.text, /⟦C1⟧/)
  pdfJob.send('{"translations":[{"id":' + p.id + ',"text":"模型使用 ⟦C1⟧ 选择')
  const dest = pdf.locator('.translated').first()
  await dest.locator('math').waitFor()
  assert.equal(await dest.getAttribute('aria-busy'), 'true')
  assert.equal(await dest.evaluate((el) => getComputedStyle(el, '::after').content), 'none')
  pdfJob.finish('下一项。"}]}')
  await until(async () => (await dest.getAttribute('aria-busy')) === 'false')
  assert.equal(await dest.locator('math').count(), 1)
  assert.match(await dest.textContent(), /下一项。/)
  console.log('PASS PDF early math, skeleton removal and retained typesetting after final reply')
  const itemsOf = (job) => JSON.parse(job.data.messages[1].content).items
  const finish = (job, render) =>
    job.finish(
      JSON.stringify({
        translations: itemsOf(job).map((item) => ({ id: item.id, text: render(item) })),
      }),
    )
  const patch = (patch) => send({ action: 'save', patch })
  const originalTerms = (await send({ action: 'info' })).settings.terms
  const replaceTerm = (source, target) => patch({ terms: [...originalTerms, { source, target }] })
  const nextJob = async (n) => {
    await until(() => frames[n])
    return frames[n]
  }

  // Cancel an open PDF stream, then invalidate the replacement mid-response.
  await replaceTerm('model', '新版模型')
  const pending = await nextJob(4)
  const prefixFor = (job) => '{"translations":[{"id":' + itemsOf(job)[0].id + ',"text":"'
  pending.send(prefixFor(pending) + '⟦T0⟧ 使用 ⟦C1⟧ 选择')
  await until(async () => (await dest.getAttribute('aria-busy')) === 'true')
  await pdf.locator('#translate').click()
  await until(() => pending.closed)
  assert.equal(await dest.textContent(), '')
  await pdf.locator('#translate').click()
  const resumed = await nextJob(5)
  resumed.send(prefixFor(resumed) + '⟦T0⟧ 使用 ⟦C1⟧ 暂存')
  await until(async () => (await dest.getAttribute('aria-busy')) === 'true')
  await replaceTerm('model', '最新模型')
  const corrected = await nextJob(6)
  await until(() => resumed.closed)
  finish(corrected, () => '⟦T0⟧ 使用 ⟦C1⟧ 预测。')
  await until(async () => (await dest.textContent()).includes('最新模型'))
  await pdf.locator('#translate').click()
  assert.match(await dest.textContent(), /最新模型/)
  await pdf.close()
  console.log(
    'PASS PDF immediate pause, resume, glossary invalidation and preservation of finished text',
  )

  await page.bringToFront()
  const article = (html) =>
    page.evaluate((body) => {
      document.querySelector('article').innerHTML = body
    }, html)
  await page.reload()
  await article(
    '<p>The first paragraph discusses decoding in depth.</p><p>The second paragraph compares the decoder layers.</p><div style="height:6000px"></div>',
  )
  await invoke('toggle')
  const scroll = await nextJob(7)
  assert.equal(itemsOf(scroll).length, 2)
  scroll.send(
    prefixFor(scroll) + '第一段讨论解码。"},{"id":' + itemsOf(scroll)[1].id + ',"text":"第二段',
  )
  const first = page.locator('p').first().locator('[data-chengyi-result]')
  await first.waitFor()
  await page.evaluate(() => scrollTo(0, 4200))
  await until(() => scroll.closed)
  assert.equal(await first.textContent(), '第一段讨论解码。')
  await page.evaluate(() => scrollTo(0, 0))
  const back = await nextJob(8)
  assert.deepEqual(
    itemsOf(back).map((i) => i.text),
    [itemsOf(scroll)[1].text],
  )
  finish(back, () => '第二段比较解码器。')
  await until(async () => (await page.locator('[data-chengyi-result]').count()) === 2)
  console.log('PASS scrolling away preserves a validated row and only requeues the draft')

  const codeRows =
    '<h2>Source architecture</h2><p>The decoder reads <code>foo()</code> before the next step.</p><p>The decoder reads <code>bar()</code> before the next step.</p><h2>Target architecture</h2><p>The decoder reads <code>foo()</code> before the next step.</p>'
  const startCode = async () => {
    await page.reload()
    await article(codeRows)
    await invoke('toggle')
  }
  await worker.evaluate(async (url) => {
    const text = 'The decoder reads ⟦C1⟧ before the next step.'
    const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(url + '\n' + text))
    const key =
      'revision:' + Array.from(new Uint8Array(bytes), (v) => v.toString(16).padStart(2, '0')).join('')
    await chrome.storage.local.set({ [key]: { text: '旧版读取 ⟦C1⟧。', prior: '原译 ⟦C1⟧。' } })
  }, page.url())
  await startCode()
  const codeJob = await nextJob(9)
  const codeItems = itemsOf(codeJob)
  assert.equal(codeItems.filter((i) => i.text.includes('decoder')).length, 2)
  assert(!JSON.stringify(codeItems).includes('foo()'))
  finish(codeJob, (i) => (i.text.includes('decoder') ? '解码器读取 ⟦C1⟧。' : '架构'))
  const results = page.locator('p [data-chengyi-result]')
  await until(async () => (await results.count()) === 3)
  const shadow = async (layer, action, value) =>
    worker.evaluate(
      async ([tabId, layer, action, value]) =>
        (
          await chrome.scripting.executeScript({
            target: { tabId },
            args: [layer, action, value],
            func: (name, action, value) => {
              const host = document.querySelector(
                name === 'dictionary' ? '[data-verse-dictionary]' : '[data-verse-layer="' + name + '"]',
              )
              if (!host) return null
              const root = chrome.dom.openOrClosedShadowRoot(host)
              if (!action) return root.textContent
              if (action === 'field') return root.querySelector('textarea')?.value
              const field = root.querySelector('textarea')
              if (value) {
                field.value = value
                field.dispatchEvent(new Event('input'))
              }
              const button = [...root.querySelectorAll('button')].find(
                (b) =>
                  (b.textContent.includes(action) || b.ariaLabel === action) && !b.hidden && !b.disabled,
              )
              if (!button) return false
              button.click()
              return true
            },
          })
        )[0].result,
      [tabId, layer, action || '', value || ''],
    )
  assert.equal(await results.first().textContent(), '解码器读取 foo()。')
  await results.first().dblclick()
  await until(() => shadow('译文修订', '载入旧版修订'))
  assert.equal(await shadow('译文修订', 'field'), '旧版读取 ⟦C1⟧。')
  assert.equal(await results.first().textContent(), '解码器读取 foo()。')
  await until(() => shadow('译文修订', '保存修订', '源端解码器读取 ⟦C1⟧。'))
  await until(async () => (await results.first().textContent()).includes('源端'))
  await startCode()
  await until(async () => (await results.count()) === 3)
  assert.deepEqual(await results.allTextContents(), [
    '源端解码器读取 foo()。',
    '解码器读取 bar()。',
    '解码器读取 foo()。',
  ])
  await results.first().dblclick()
  await until(() => shadow('译文修订', '撤销修订'))
  await until(async () => !(await results.first().textContent()).includes('源端'))
  assert.equal(frames.length, 10)
  console.log('PASS per-occurrence code revisions, independent undo and shared automatic translations')

  await send({ action: 'holdSetting', site: 'http://127.0.0.1', enabled: true })
  await patch({ onDemand: true, terms: originalTerms })
  await page.reload()
  await article('<p>The <strong>decoder</strong> uses the first layer to predict the next item.</p>')
  const strong = page.locator('strong').first()
  await page.waitForTimeout(500)
  await strong.hover()
  finish(await nextJob(10), () => '解码器预测下一项。')
  await until(async () => (await shadow('句子翻译'))?.includes('解码器'))
  await page.mouse.move(0, 0)
  await replaceTerm('decoder', '译码模块')
  await strong.hover()
  finish(await nextJob(11), () => '⟦T0⟧ 预测下一项。')
  await until(async () => (await shadow('句子翻译'))?.includes('译码模块'))
  await page.mouse.move(0, 0)
  await until(async () => !(await shadow('句子翻译')))
  await strong.hover()
  await until(async () => (await shadow('句子翻译'))?.includes('译码模块'))
  assert.equal(frames.length, 12)
  console.log('PASS hover cache is refreshed once after a glossary edit')
  await patch({ onDemand: false, contextAI: false })
  await page.route('**/highlight', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: '<!doctype html><style>article{margin:130px;font:22px Georgia}</style><article><p>The first <strong>model</strong> evaluates the second <strong>model</strong>.</p></article>',
    }),
  )
  await page.goto(url + '/highlight')
  await page.waitForTimeout(500)
  const editMark = async (i) => {
    await page.locator('strong').nth(i).dblclick()
    await until(() => shadow('dictionary', '高亮与批注'))
    await until(() => shadow('高亮与批注'))
  }
  for (const [i, note] of ['第一处', '第二处'].entries()) {
    await editMark(i)
    await until(() => shadow('高亮与批注', '保存', note))
    await until(async () => !(await shadow('高亮与批注')))
  }
  await page.reload()
  await until(() => page.evaluate(() => CSS.highlights.get('verso-note-amber')?.size === 2))
  assert.deepEqual(
    await page.evaluate(() =>
      [...CSS.highlights.get('verso-note-amber')]
        .map((r) => [...document.querySelectorAll('strong')].indexOf(r.startContainer.parentElement))
        .sort(),
    ),
    [0, 1],
  )
  await editMark(0)
  await until(async () => (await shadow('高亮与批注', 'field')) === '第一处')
  console.log('PASS repeated highlights restore at distinct offsets and reopen with their saved notes')
  // An interrupted non-answer must never reach the page or survive a reload.
  await page.goto(url + '/cut')
  const retryArticle = async () => {
    await article('<p>A fresh paragraph with no previously cached response.</p>')
    await invoke('toggle')
  }
  await retryArticle()
  const cut = await nextJob(12)
  cut.send('{"metadata":{"example":{"id":' + itemsOf(cut)[0].id + ',"text":"示例占位"}},')
  await until(() => cut.closed)
  const recovered = await nextJob(13)
  assert.doesNotMatch(await page.locator('article').textContent(), /示例占位/)
  finish(recovered, () => '重试返回的正文。')
  await until(async () => (await page.locator('article').textContent()).includes('重试返回的正文'))
  await page.reload()
  await retryArticle()
  await until(async () => (await page.locator('article').textContent()).includes('重试返回的正文'))
  assert.equal(frames.length, 14)
  console.log('PASS malformed stream never renders or enters the cache, valid retry survives reload')
  assert.deepEqual(errors, [])
  console.log('PASS early explanation, incremental rich text and MathML, no metadata, reduced motion')
} finally {
  await context.close()
  server.close()
  await rm(folder, { recursive: true, force: true })
}
