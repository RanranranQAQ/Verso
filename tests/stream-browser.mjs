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
  assert.deepEqual(errors, [])
  console.log('PASS early explanation, incremental rich text and MathML, no metadata, reduced motion')
} finally {
  await context.close()
  server.close()
  await rm(folder, { recursive: true, force: true })
}
