import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { createServer } from 'node:http'
import { mkdir, mkdtemp, cp, rm, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { performance } from 'node:perf_hooks'

const perf = process.argv.includes('--benchmark')
const hoverBenchmark = process.argv.includes('--hover')
async function hoverWord(page, selector, word) {
  const point = await page.locator(selector).evaluate((el, word) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let node
    while ((node = walker.nextNode())) {
      const start = node.data.indexOf(word)
      if (start < 0) continue
      const range = document.createRange()
      range.setStart(node, start)
      range.setEnd(node, start + word.length)
      const rect = range.getClientRects()[0]
      return [rect.left + rect.width / 2, rect.top + rect.height / 2]
    }
    throw Error('Missing hover target ' + word)
  }, word)
  await page.mouse.move(...point)
  await page.evaluate(
    () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
  )
  return highlight(page)
}
const highlight = (page) =>
  page.evaluate(() =>
    Array.from(CSS.highlights.get('verso-paired-reading') || [], (r) =>
      r.toString().replace(/\s+/g, ' ').trim(),
    ),
  )
const extension = await mkdtemp(join(tmpdir(), 'chengyi-test-'))
await cp('dist', extension, { recursive: true })
// Limit all test network calls to loopback. Grant a test-only host permission in
// place of Chrome's native site prompt, which isn't available in headless runs.
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
manifest.host_permissions.push('http://127.0.0.1/*')
await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest))
await mkdir('test-results', { recursive: true })
let catalogs = 0
const server = createServer(async (req, res) => {
  if (req.url.startsWith('/v1/')) {
    res.setHeader('Content-Type', 'application/json')
    if (req.headers.authorization !== 'Bearer sk-local-mock') {
      res.writeHead(401)
      return res.end('{}')
    }
    if (req.url === '/v1/models' && req.method === 'GET') {
      catalogs++
      return res.end(
        JSON.stringify({ data: [{ id: 'plain' }, { id: 'vendor/test-model' }, { id: 'plain' }] }),
      )
    }
    if (req.url === '/v1/chat/completions' && req.method === 'POST') {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const body = JSON.parse(raw)
      assert.equal(body.model, 'vendor/test-model')
      assert(!('thinking' in body))
      const { items } = JSON.parse(body.messages[1].content[0]?.text || body.messages[1].content)
      function sample(i) {
        const prompt = body.messages[0].content
        if (prompt.includes('最新的 question'))
          return JSON.parse(i.text).history.length
            ? '例如，在同一组 100 道题里，基准模型答对了 70 道，新方法答对了 76 道。\n这 6 道题的差距只是第一次观察的结果。还需要检查两个模型是否用了同样的题目、提示和评分标准。\n换一组题目重复比较，可以判断优势是否只出现在这一组题上。\n如果只看新方法的 76 分，就很难知道多答对了多少道题。'
            : '对照组说明了不采用新方法时会得到怎样的结果。'
        if (prompt.includes('分析这一句'))
          return '主干：the model reaches the goal（模型达到了目标）。\n修饰：When learning accelerates 是时间状语从句，说明达到目标的时机。'
        if (prompt.includes('这一句准确')) return '当学习速度加快时，模型就达到了目标。'
        if (prompt.includes('仅依据 blocks 回答 question')) {
          const block = JSON.parse(i.text).blocks.find((b) =>
            b.text.includes('is a method for inference.'),
          )
          return block ? block.id + '|这是一种用于推理的方法。|原文|' + block.text : '-'
        }
        if (prompt.includes('编号|要点')) return '1|问题是如何降低解码开销。'
        if (prompt.includes('编号|方法名'))
          return '1|MLA|压缩|原文未说明|未说明|未说明\n2|MoE|稀疏|未说明|未说明|未说明'
        if (prompt.includes('只重译 selected'))
          return JSON.parse(i.text).selected === '手动' ? '人工' : '错误'
        if (prompt.includes('对照英文 source'))
          return '数字 · 原文为 32，译文漏掉了数量。\n建议译文：批量为 32。'
        if (prompt.includes('识别图片文字')) return '60|30|460|160|Router|路由器'
        if (prompt.includes('解读图片')) return '横轴为步数，纵轴为损失。'
        if (prompt.includes('解释公式')) return '变量示例'
        if (prompt.includes('说明术语'))
          return '这里的 LLM 指大语言模型。\n语境：它通过学习大量文本中词语之间的关系，预测接下来可能出现的内容。'
        if (prompt.includes('通俗中文解释'))
          return i.text.startsWith('We compare')
            ? '作者用对照组来判断这项发现是否有意义。\n对照组提供了比较的基准。两组结果之间的差异，才是这段话关注的重点。'
            : '段落解释示例'
        if (i.text.startsWith('A simple model')) return '用于视觉推理的简易模型'
        if (i.text.startsWith('Left first')) return '左栏第一段讨论模型。'
        if (i.text.startsWith('Left second')) return '左栏第二段讨论数据。'
        if (i.text.startsWith('Right first')) return '右栏第一段讨论模型。'
        if (i.text.startsWith('Right second')) return '右栏第二段讨论数据。'
        if (i.text.startsWith('Left after')) return '图表下方的左栏。'
        if (i.text.startsWith('Left ending')) return '左栏以另一个样本结束。'
        if (i.text.startsWith('Right after')) return '图表下方的右栏。'
        if (i.text.startsWith('Right ending')) return '右栏以另一个样本结束。'
        if (i.text.includes('Overview of experimental results'))
          return '⟦C1⟧. 不同评估集上的实验结果概览。'
        if (i.text.startsWith('See the results in')) return '请参阅 ⟦C5⟧ ⟦C4⟧ ⟦C3⟧ ⟦C2⟧ ⟦C1⟧'
      }
      const translations = items
        .map((i) => ({
          id: i.id,
          text:
            sample(i) ??
            (i.text === 'bank' && i.before
              ? i.before.includes('river')
                ? '河岸'
                : '银行'
              : i.text.startsWith('We compare <b1>')
                ? '我们以<b3>对照组</b3>为参照，比较<b1>这项<b2>关键结果</b2></b1>。'
                : i.text.startsWith('Compute the value')
                  ? '计算 ⟦C2⟧ 对应的 ⟦C1⟧，然后验证 ⟦C3⟧。 ⟦C4⟧'
                  : i.text.startsWith('We replay a real session.')
                    ? '我们回放一段真实会话。模型只能看到前 50 个 ⟦T0⟧。接下来，它会继续对话。另一个模型负责给回答打分。'
                    : '译文 ' + i.text),
        }))
        .reverse()
      return res.end(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ translations }) } }],
          usage: { total_tokens: 88 },
        }),
      )
    }
    res.writeHead(404)
    return res.end('{}')
  }

  const count = Number(req.url.slice(1)) || 0
  res.setHeader('content-type', 'text/html; charset=utf-8')
  res.end(`<!doctype html><html lang="en"><head><title>Learn RL</title>
  <style>body{width:730px;font:16px/1.55 sans-serif;margin:36px auto} p{margin:18px 0}</style></head><body>
  <nav>PRIVATE MENU</nav><main><article>
  <h1>Policy gradient methods</h1>
  <p id="main">The <strong>advantage</strong> is estimated with <code>get_value()</code> and <a href="/docs">a baseline</a>.</p>
  <p id="eq">We use the equation <math><mi>x</mi><mo>+</mo><mi>y</mi></math> and $y=2x$ in this section.<span style="display:none">PRIVATE INLINE</span></p>
  <div id="abstract" class="ltx_abstract">We introduce a new method for LLM policy learning.</div>
  <p id="zh">这段内容已经是中文，不需要任何翻译。</p>
  <pre><code>PRIVATE CODE</code></pre><div contenteditable="true"><p>PRIVATE EDITOR</p></div>
  <input value="PRIVATE INPUT"><p hidden>PRIVATE HIDDEN</p><div style="display:none"><p>PRIVATE SECRET</p></div>
  <ul><li>This is a new result.</li><li>Another statement about the policy.</li></ul>
  <div id="updates"></div>
  ${Array.from({ length: count }, (_, i) => '<p id="n' + i + '">Section ' + i + '. We estimate the advantage function using samples of the recent trajectory.</p>').join('')}
  </article></main></body></html>`)
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const site = 'http://127.0.0.1'
const url = site + ':' + server.address().port
const profile = await mkdtemp(join(tmpdir(), 'verso-profile-'))
const launch = () =>
  chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    executablePath: process.env.VERSO_TEST_BROWSER,
    headless: true,
    viewport: { width: 1240, height: 860 },
    args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
  })
let context = await launch()
context.setDefaultTimeout(5500)
const errors = []
context.on('weberror', (e) => {
  console.error(e.error())
  errors.push(e.error())
})
try {
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  const base = 'chrome-extension://' + new URL(worker.url()).host
  console.log('Chrome', context.browser().version(), base)
  await worker.evaluate(() => {
    globalThis.calls = []
    globalThis.prompts = []
    globalThis.delay = 15
    globalThis.fail = 0
    const realFetch = globalThis.fetch.bind(globalThis)
    globalThis.fetch = async (url, init) => {
      if (url.startsWith(chrome.runtime.getURL('dictionary/'))) return realFetch(url, init)
      if (new URL(url).hostname !== '127.0.0.1') throw Error('Unexpected URL')
      if (url.endsWith('/models')) return realFetch(url, init)
      if (!url.endsWith('/v1/chat/completions')) throw Error('Unexpected path')
      const body = JSON.parse(init.body)
      const request = JSON.parse(body.messages[1].content[0]?.text || body.messages[1].content)
      const { items } = request
      if (Array.isArray(body.messages[1].content))
        request.image = body.messages[1].content[1].image_url.url
      calls.push(request)
      prompts.push(body.messages[0].content)
      await new Promise((resolve) => setTimeout(resolve, globalThis.delay))
      if (globalThis.fail) return new Response('test', { status: globalThis.fail })
      return realFetch(url, init)
    }
  })
  const options = context.pages()[0]
  options.on('console', (message) => {
    if (message.type() === 'error' && /Content Security Policy/.test(message.text()))
      errors.push(message.text())
  })
  await options.goto(base + '/options.html')
  await options.locator('#engine:enabled').waitFor()
  assert.equal(manifest.name, 'Verso')
  assert.equal(await options.locator('.brand').innerText(), manifest.name)
  assert.equal(await options.locator('#version').innerText(), 'v' + manifest.version)
  assert.equal(await options.locator('#engine').innerText(), 'ChatGPT 订阅')
  assert.equal(await options.locator('#engine').getAttribute('value'), 'chatgpt')
  assert(await options.locator('#subscriptionPanel').isVisible())
  assert(!(await options.locator('#key').isVisible()))
  assert.equal(await options.locator('select').count(), 0)
  assert.equal(await options.locator('[role=combobox]').count(), 8)
  async function openMenu(id) {
    await options.locator('#' + id).click()
    const menu = options.locator('#' + id + '-list')
    await menu.waitFor()
    return menu.getByRole('option').allTextContents()
  }
  async function choose(id, label) {
    await openMenu(id)
    await options.getByRole('option', { name: label, exact: true }).click()
  }
  assert.deepEqual(await openMenu('engine'), ['ChatGPT 订阅', 'API'])
  await options.keyboard.press('ArrowDown')
  await options.keyboard.press('Escape')
  assert.equal(await options.locator('#engine').getAttribute('aria-expanded'), 'false')
  assert.equal(await options.locator('#engine').getAttribute('value'), 'chatgpt')
  await options.locator('#detect').waitFor()
  assert(!(await options.locator('#copySetup').isVisible()))
  await options.screenshot({ path: 'test-results/setup-needed.png' })
  await options.locator('#developerSetup > summary').click()
  // Exercise both copy paths without replacing the user's clipboard.
  await options.evaluate(() => {
    navigator.clipboard.writeText = async (value) => {
      window.copied = value
    }
  })
  await options.locator('#copySetup').click()
  assert.equal(await options.evaluate(() => window.copied), 'npm run setup:astra')
  await options.evaluate(() => {
    navigator.clipboard.writeText = async () => {
      throw new Error('Clipboard unavailable')
    }
  })
  await options.locator('#copySetup').click()
  assert.equal(await options.evaluate(() => getSelection()?.toString()), 'npm run setup:astra')
  // Exercise the real UI against a fake, local-only account service.
  await options.addInitScript(() => {
    globalThis.fakeAccounts = JSON.parse(sessionStorage.getItem('fixtures') || '[]')
    globalThis.catalog = [
      { id: 'sol', name: 'Sol', efforts: ['low', 'high'], defaultEffort: 'low' },
      {
        id: 'gpt-6.3-astra',
        name: 'GPT-6.3-Astra',
        efforts: ['low', 'medium', 'high', 'xhigh'],
        defaultEffort: 'medium',
      },
    ]
    chrome.runtime.connectNative = () => {
      let deliver
      return {
        onMessage: {
          addListener(fn) {
            deliver = fn
          },
        },
        onDisconnect: { addListener() {} },
        disconnect() {},
        postMessage({ op }) {
          if (op === 'signIn') {
            if (globalThis.decline) return deliver({ error: 'declined' })
            if (globalThis.holdLogin) return
            globalThis.fakeAccounts = [{ id: 'fixture', email: 'reader@example.org', state: 'ready' }]
          }
          if (op === 'signOut') globalThis.fakeAccounts[0].state = 'signedOut'
          sessionStorage.setItem('fixtures', JSON.stringify(globalThis.fakeAccounts))
          queueMicrotask(() =>
            deliver({
              catalogVersion: 1,
              models: globalThis.catalog,
              account: 'fixture',
              accounts: globalThis.fakeAccounts,
              revoked: true,
            }),
          )
        },
      }
    }
  })
  await options.reload()
  await options.locator('#login').waitFor()
  assert.equal(await options.locator('#login').innerText(), 'Continue with ChatGPT')
  assert.doesNotMatch(
    await options.locator('#connection').textContent(),
    /选择翻译模型|单次翻译，逐段显示|测试会使用当前 Codex|无需 DeepSeek 密钥|翻译时会发送哪些数据/,
  )
  assert.equal(await options.locator('#chatgptModel').innerText(), 'GPT-6.3-Astra')
  assert.equal(await options.locator('#effort').innerText(), 'Medium')
  assert.doesNotMatch(await options.locator('#connection').innerText(), /DeepSeek|Codex CLI/)
  await options.screenshot({ path: 'test-results/settings.png', animations: 'disabled' })
  await choose('engine', 'API')
  await options.getByText('尚未配置').waitFor()
  assert(!(await options.locator('#copySetup').isVisible()))
  await options.locator('#apiBase').fill(url + '/v1/')
  await options.locator('#key').fill('sk-bad')
  await options.locator('#getModels').click()
  await options.locator('#apiStatus').filter({ hasText: 'API Key 无效' }).waitFor()
  assert(await options.locator('#saveKey').isDisabled())
  await options.locator('#key').fill('sk-local-mock')
  await options.locator('#getModels').click()
  await options.locator('#apiModel:enabled').waitFor()
  assert.deepEqual(await openMenu('apiModel'), ['plain', 'vendor/test-model'])
  await options.keyboard.type('ven')
  await options.keyboard.press('Enter')
  assert.equal(await options.locator('#apiModel').innerText(), 'vendor/test-model')
  assert.equal(catalogs, 1)
  await options.locator('#saveKey').click()
  await options.getByText('仅本次会话').waitFor()
  await options.screenshot({ path: 'test-results/api-settings.png' })
  const unsafe = await options.evaluate(async () => {
    const { data } = await chrome.runtime.sendMessage({ action: 'info' })
    const denied = await chrome.runtime.sendMessage({
      action: 'models',
      base: data.settings.apiBase + '/other',
      keyId: data.settings.apiKeyId,
    })
    return { denied, info: JSON.stringify(data) }
  })
  assert.equal(unsafe.denied.ok, false)
  assert.match(unsafe.denied.error, /地址或密钥已变更/)
  assert.doesNotMatch(unsafe.info, /sk-local-mock/)
  await options.locator('#apiBase').fill(url + '/v2')
  await options.locator('#getModels').click()
  await options.locator('#apiStatus').filter({ hasText: '重新输入' }).waitFor()
  assert(await options.locator('#apiModel').isDisabled())
  await options.reload()
  await options.locator('#apiModel:enabled').waitFor()
  assert.equal(await options.locator('#apiModel').getAttribute('value'), 'vendor/test-model')
  assert.equal(catalogs, 2)
  console.log(
    'PASS custom API / model discovery via HTTP / key rejection / binding / retained selection',
  )
  assert.equal(
    await worker.evaluate(async () => 'key' in (await chrome.storage.local.get('key'))),
    false,
  )
  assert(
    await worker.evaluate(async () =>
      (await chrome.commands.getAll()).some((c) => c.name === 'toggle' && c.shortcut),
    ),
  )
  await options.locator('nav a[href="#reading"]').click()
  await options.locator('#shortcut').waitFor()
  assert.equal(await options.locator('#hover').isChecked(), false)
  const shortcut = await options.locator('#keys').innerText()
  console.log('Shortcut', shortcut)
  assert.match(shortcut, /(?:Alt|Option|⌥)\s*\+?\s*A/i)
  await options.locator('#hover').check()
  const previewPair = await hoverWord(options, '#example', '接下来')
  assert.deepEqual(previewPair, [
    'The model sees the first 50 tokens and continues the conversation.',
    '模型只能看到前 50 个 token。接下来，它会继续对话。',
  ])
  await options.screenshot({ path: 'test-results/hover-settings.png' })
  await choose('mode', '仅译文')
  assert.deepEqual(await hoverWord(options, '#example', '模型只能'), [])
  await options.locator('#hover').uncheck()
  assert(await options.locator('#original').isHidden())
  await choose('mode', '双语对照')
  await choose('appearance', '浅色背景')
  assert.equal(await options.locator('#example').getAttribute('class'), 'tint')
  await openMenu('appearance')
  await options.locator('#example').click()
  await options.locator('#appearance-list').waitFor({ state: 'hidden', timeout: 500 })
  assert.match(await options.locator('#keys').innerText(), /当前快捷键/)
  assert.equal(await options.locator('#saveReading').count(), 0)
  assert.equal(await options.locator('#figureGesture').innerText(), 'Shift + 拖拽')
  await choose('figureGesture', '直接拖拽')
  await choose('mode', '仅译文')
  await options.evaluate(() => {
    for (const id of ['cache', 'contextAI', 'hover', 'remember']) document.getElementById(id).click()
  })
  await options.waitForFunction(() => !document.querySelector('#reading :disabled'))
  await options.reload()
  await options.locator('#version').filter({ hasText: manifest.version }).waitFor()
  assert.equal(await options.locator('#figureGesture').getAttribute('value'), 'direct')
  await choose('figureGesture', 'Shift + 拖拽')
  await options.locator('#figureGesture:enabled').waitFor()
  assert.equal(await options.locator('#mode').getAttribute('value'), 'only')
  assert.equal(await options.locator('#appearance').getAttribute('value'), 'tint')
  assert.equal(await options.locator('#remember').isChecked(), true)
  assert.equal(await options.locator('#rememberKey').isChecked(), false)
  await options.locator('#remember').uncheck()
  assert.equal(await options.locator('#cache').isChecked(), false)
  assert.equal(await options.locator('#contextAI').isChecked(), true)
  assert.equal(await options.locator('#hover').isChecked(), true)
  await choose('mode', '双语对照')
  await choose('appearance', '侧边线')
  await options.locator('#cache').check()
  await options.locator('#contextAI').uncheck()
  await options.locator('#hover').uncheck()
  await options.waitForFunction(() => !document.querySelector('#reading :disabled'))
  await options.screenshot({
    path: 'test-results/reading-saved.png',
    fullPage: true,
    animations: 'disabled',
  })
  await options.evaluate(() => {
    const send = chrome.runtime.sendMessage.bind(chrome.runtime)
    chrome.runtime.sendMessage = (message, ...args) => {
      if (message.action === 'save' && message.patch.cache === false) {
        chrome.runtime.sendMessage = send
        return Promise.resolve({ ok: false, error: '保存失败' })
      }
      return send(message, ...args)
    }
    document.getElementById('cache').click()
  })
  await options.locator('#toast.bad').filter({ hasText: '保存失败' }).waitFor()
  assert(await options.locator('#cache').isChecked())
  console.log('PASS failed preference save restores previous state')
  console.log('PASS instant reading preferences / rapid changes / reload persistence')
  await options.locator('#toast').waitFor({ state: 'hidden' })
  await options.emulateMedia({ colorScheme: 'dark' })
  assert.equal(
    await options.evaluate(() => getComputedStyle(document.documentElement).colorScheme),
    'dark',
  )
  await options.screenshot({
    path: 'test-results/dark-settings.png',
    fullPage: true,
    animations: 'disabled',
  })
  await options.emulateMedia({ colorScheme: 'light' })
  await options.locator('a[href="#terms"]').click()
  await options.locator('#rows input').first().waitFor()
  assert.equal(await options.locator('#terms select').count(), 0)
  assert((await options.locator('#style').inputValue()).includes('术语一致'))
  await options.locator('#toast').waitFor({ state: 'hidden' })
  await options.screenshot({ path: 'test-results/terms.png' })
  if (!perf && !process.argv.includes('--research'))
    await (await import('./pdf-browser.mjs')).pdfSuite(context, base, worker)
  const page = await context.newPage()
  const open = async (n) => {
    await page.goto(url + '/' + n)
    await page.bringToFront()
  }
  await open(perf ? 5000 : 0)
  const tab = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id,
  )
  const rpc = async (msg) => {
    const res = await options.evaluate((m) => chrome.runtime.sendMessage(m), { tab, ...msg })
    assert.ok(res.ok, res.error)
    return res.data
  }
  const callCount = () => worker.evaluate(() => globalThis.calls.length)
  const stat = () => rpc({ action: 'status' })
  const toggle = () => rpc({ action: 'toggle' })
  const waitFor = async (fn, debug) => {
    const start = performance.now()
    for (;;) {
      const state = await stat()
      if (fn(state)) return state
      if (performance.now() - start > 4500) throw Error(debug + ' ' + JSON.stringify(state))
      await new Promise((resolve) => setTimeout(resolve, 35))
    }
  }
  const translated = () => waitFor((s) => s?.translated && !s.pending, 'Waiting for translations')
  const results = page.locator('[data-chengyi-result]')
  const main = page.locator('#main [data-chengyi-result]')
  const initial = await page.locator('body').innerHTML()
  if (process.argv.includes('--research')) {
    await (
      await import('./research-browser.mjs')
    ).suite({ page, worker, tab, toggle, translated, callCount, rpc, options })
  } else if (process.argv.includes('--timing')) {
    // One fixed viewport, including all 18 paragraphs before and after translation.
    await page.setViewportSize({ width: 1240, height: 2300 })
    await page.evaluate(() => {
      document.body.replaceChildren(
        ...Array.from({ length: 18 }, (_, i) => {
          const p = document.createElement('p')
          p.textContent =
            'Section ' +
            i +
            '. A second experiment evaluates performance on sentences of different lengths.'
          return p
        }),
      )
    })
    await worker.evaluate(() => {
      globalThis.delay = 180
    })
    const timings = []
    for (let round = 0; round < 10; round++) {
      if (!(round % 2)) await rpc({ action: 'clear' })
      await page.evaluate(() => {
        let start = performance.now()
        globalThis.measurements = []
        const obs = new MutationObserver(() => {
          const count = document.querySelectorAll('[data-chengyi-result]').length
          if (count > 0) measurements.push([count, performance.now() - start])
          if (count === 18) obs.disconnect()
        })
        obs.observe(document.body, { childList: true, subtree: true })
      })
      await toggle()
      await page.waitForFunction(() => measurements.at(-1)?.[0] === 18)
      const state = await waitFor((s) => s?.translated === 18 && !s.pending, 'All translated')
      const [first, total] = await page.evaluate(() => [measurements[0][1], measurements.at(-1)[1]])
      timings.push({ cache: round % 2 ? 'warm' : 'cold', first, total, requests: state.requests })
      await toggle()
    }
    console.table(timings)
    await writeFile('test-results/timing.json', JSON.stringify(timings, null, 2))
  } else if (perf) {
    if (hoverBenchmark) await rpc({ action: 'save', patch: { hover: true } })
    const measurements = []
    for (let i = 0; i < 6; i++) {
      if (!(i % 2)) await rpc({ action: 'clear' })
      await toggle()
      await waitFor((s) => s?.scanned >= 5010 && !s.pending && s.translated, 'Long page scan')
      await page.waitForTimeout(190)
      const s = await stat()
      assert(s.translated < 60 && s.requests <= 5 && s.peakPending <= 3)
      if (i % 2) assert.equal(s.requests, 0)
      assert(s.maxScanMs < 50, 'Scan task longer than 50ms')
      const row = { cache: i % 2 ? 'warm' : 'cold', ...s }
      measurements.push(row)
      if (hoverBenchmark) {
        const calls = await callCount()
        assert.deepEqual(await hoverWord(page, '#n0', 'estimate'), [
          'We estimate the advantage function using samples of the recent trajectory.',
          'We estimate the advantage function using samples of the recent trajectory.',
        ])
        assert.equal(await callCount(), calls)
        await page.mouse.move(0, 0)
      }
      await toggle()
      assert.equal(await results.count(), 0)
    }
    console.table(
      measurements.map(
        ({
          cache,
          scanned,
          scanMs,
          maxScanMs,
          firstMs,
          prepareMs,
          renderMs,
          cacheMs,
          modelMs,
          translated,
          requests,
          hits,
        }) => ({
          cache,
          scanned,
          scanMs: scanMs.toFixed(1),
          maxScanMs: maxScanMs.toFixed(1),
          firstMs: firstMs.toFixed(1),
          prepareMs: prepareMs.toFixed(1),
          renderMs: renderMs.toFixed(1),
          cacheMs: cacheMs.toFixed(1),
          modelMs: modelMs.toFixed(1),
          translated,
          requests,
          hits,
        }),
      ),
    )
    await writeFile(
      hoverBenchmark ? 'test-results/benchmark-hover.json' : 'test-results/benchmark.json',
      JSON.stringify(measurements, null, 2),
    )
  } else {
    // Exercise the actual popup document against the foreground fixture tab.
    const popup = await context.newPage()
    await popup.addInitScript((target) => {
      const query = chrome.tabs.query.bind(chrome.tabs)
      chrome.tabs.query = (options) =>
        options.active ? chrome.tabs.get(target).then((t) => [t]) : query(options)
    }, tab)
    await popup.goto(base + '/popup.html')
    await popup.locator('#toggle:enabled').waitFor()
    assert.equal(await popup.locator('#profile').count(), 0)
    assert.equal(await popup.locator('.brand').innerText(), manifest.name)
    assert.equal(await popup.locator('footer, #keys, #shortcut, #terms').count(), 0)
    assert.equal(await popup.locator('#connection').innerText(), 'vendor/test-model')
    const shortcut = await popup.evaluate(
      async () => (await chrome.commands.getAll()).find((c) => c.name === 'toggle')?.shortcut,
    )
    if (shortcut)
      assert.equal(
        (await popup.locator('#toggleKey').innerText()).replaceAll(' ', ''),
        shortcut.replaceAll(' ', ''),
      )
    else assert(await popup.locator('#toggleKey').isHidden())
    await popup.locator('body').screenshot({ path: 'test-results/popup.png' })
    const body = await popup.locator('body').boundingBox()
    await popup.setViewportSize({ width: 348, height: Math.ceil(body.height) })
    const policy = popup.getByRole('combobox', { name: '此网站' })
    await policy.click()
    const menu = popup.getByRole('listbox')
    const bounds = await menu.boundingBox()
    const primary = await popup.locator('#toggle').boundingBox()
    assert(
      bounds.y > primary.y + primary.height && bounds.y + bounds.height < (await policy.boundingBox()).y,
    )
    assert(bounds.x >= 0 && bounds.x + bounds.width <= 348)
    assert.deepEqual(await menu.getByRole('option').allTextContents(), [
      '手动翻译',
      '自动翻译',
      '禁止翻译',
    ])
    await popup.screenshot({ path: 'test-results/dropdown-popup.png', animations: 'disabled' })
    await popup.keyboard.press('ArrowRight')
    assert.equal(await menu.locator('.active').innerText(), '自动翻译')
    await popup.keyboard.press('Escape')
    assert.equal(await policy.getAttribute('value'), 'manual')
    await popup.setViewportSize({ width: 1240, height: 860 })
    await popup.locator('#toggle').click()
    await page.bringToFront()
    await main.waitFor()
    await translated()
    assert.equal(await main.locator('strong').innerText(), 'advantage')
    assert.equal(await main.locator('code').innerText(), 'get_value()')
    assert.equal(await main.locator('a').getAttribute('href'), url + '/docs')
    assert.equal(await page.locator('#eq [data-chengyi-result] math').count(), 1)
    assert.equal(await page.locator('#zh [data-chengyi-result]').count(), 0)
    const calls = JSON.stringify(await worker.evaluate(() => globalThis.calls))
    assert(!/PRIVATE|get_value|中文|y=2x/.test(calls))
    assert(calls.includes('"section":"Policy gradient methods"'))
    assert(calls.includes('⟦T0⟧=LLM'))
    assert(calls.includes('<b1>advantage</b1>'))
    assert((await page.locator('#abstract [data-chengyi-result]').innerText()).includes('LLM'))
    assert.equal(await results.count(), 6)
    await page.screenshot({ caret: 'initial', path: 'test-results/dual.png' })
    const before = await callCount()
    const html = await page.locator('#main').innerHTML()
    assert.deepEqual(await hoverWord(page, '#main > strong', 'advantage'), [])
    await options.bringToFront()
    await options.locator('nav a[href="#reading"]').click()
    await choose('appearance', '浅色背景')
    await page.locator('#main [data-chengyi-result="tint"]').waitFor()
    await choose('appearance', '侧边线')
    await page.locator('#main [data-chengyi-result="line"]').waitFor()
    await options.locator('#hover').check()
    await options.locator('#hover:enabled').waitFor()
    assert.equal((await rpc({ action: 'info' })).settings.hover, true)
    assert.equal((await rpc({ action: 'info' })).settings.appearance, 'line')
    await options.locator('a[href="#terms"]').click()
    await page.bringToFront()
    const pair = await hoverWord(page, '#main > a', 'baseline')
    assert.equal(pair.length, 2)
    assert(pair.every((line) => line.includes('advantage') && line.includes('get_value()')))
    assert.deepEqual(await hoverWord(page, '#main [data-chengyi-result] strong', 'advantage'), pair)
    assert.deepEqual(
      await page.evaluate(() => Array.from(CSS.highlights.get('verso-word') || [], (r) => r.toString())),
      ['advantage', 'advantage'],
    )
    assert.equal(await page.locator('#main').innerHTML(), html)
    await page.evaluate(() => {
      document.querySelector('#main > a').addEventListener(
        'click',
        (e) => {
          e.preventDefault()
          window.linkClicked = true
        },
        { once: true },
      )
    })
    await page.locator('#main > a').click()
    assert(await page.evaluate(() => window.linkClicked))
    assert.deepEqual(await highlight(page), [])
    await hoverWord(page, '#main > strong', 'advantage')
    await rpc({ action: 'save', patch: { mode: 'only' } })
    assert.deepEqual(await highlight(page), [])
    assert.deepEqual(await hoverWord(page, '#main [data-chengyi-result] strong', 'advantage'), [])
    assert.equal(await page.locator('#main > strong').isVisible(), false)
    assert(await main.isVisible())
    await page.screenshot({ caret: 'initial', path: 'test-results/only.png' })
    await rpc({ action: 'save', patch: { mode: 'dual' } })
    assert.equal(await callCount(), before)
    assert.deepEqual(await hoverWord(page, '#main > a', 'baseline'), pair)
    await toggle()
    assert.equal(await page.locator('body').innerHTML(), initial)
    assert.deepEqual(await highlight(page), [])
    await toggle()
    assert.equal((await translated()).hits, 6)
    assert.equal(await callCount(), before)
    console.log('PASS popup / preserved HTML / no private fields / instant display / warm cache')
    await page
      .locator('#updates')
      .evaluate(
        (el) =>
          (el.innerHTML =
            '<p>We replay a real session. The model sees the first 50 tokens and continues the conversation. A second model scores the response.</p>'),
      )
    const update = page.locator('#updates [data-chengyi-result]')
    await update.waitFor()
    const hoverCalls = await callCount()
    const livePair = await hoverWord(page, '#updates p', 'continues')
    assert.deepEqual(livePair, [previewPair[0], previewPair[1].replace('token', 'tokens')])
    assert.deepEqual(await hoverWord(page, '#updates [data-chengyi-result]', '接下来'), livePair)
    await page.screenshot({ path: 'test-results/hover-page.png' })
    assert.deepEqual(await hoverWord(page, '#updates p', 'scores'), [
      'A second model scores the response.',
      '另一个模型负责给回答打分。',
    ])
    assert.equal(await callCount(), hoverCalls)
    await page.locator('#updates p').evaluate((el) => (el.firstChild.data = 'Updated feed content.'))
    await page.waitForFunction(() =>
      document.querySelector('#updates [data-chengyi-result]')?.textContent.includes('Updated'),
    )
    assert.equal(await update.count(), 1)
    assert.deepEqual(await highlight(page), [])
    assert.equal((await hoverWord(page, '#updates p', 'Updated')).length, 2)
    await rpc({ action: 'save', patch: { hover: false } })
    assert.deepEqual(await highlight(page), [])
    console.log(
      'PASS paired hover / both directions / split sentence / links / dynamic release / no new requests',
    )
    await page.locator('#updates').evaluate((el) => {
      el.innerHTML = `
        <style>.highlight{background:#ffe79d;color:#442611}.heavy{font-weight:800}
          #rich code{border-radius:4px;background:#f2f2f6;color:#373b57;padding:2px 4px}
          #rich{padding:10px 24px;color:#222;font:17px/1.8 system-ui;background:#fff}
          #rich a{color:#3463aa}</style>
        <div id="rich">
          <p id="styled">We compare <strong>the <span class="highlight">key finding</span></strong> with <mark class="heavy">the control</mark>.</p>
          <p id="mixed">Compute the value of <code><span style="color:#7243b2" onclick="void 0">score</span>(x)</code> for x<sub>i</sub>, then verify that <math><mi>y</mi><mo>=</mo><msup><mi>x</mi><mn>2</mn></msup></math>.<sup id="ref"><a href="#fn1" onclick="void 0">1</a></sup></p>
        </div>
        <p id="symbols">More details<span style="vertical-align:super">7</span> and <span class="heavy">important notes</span> at the end<a role="doc-noteref" href="#fn-4">[4]</a>. Compare H<sub>2</sub>O with z<sub>i</sub><sup>2</sup> and <span style="background:linear-gradient(transparent 60%,gold 60%)">gradient highlight</span>. See <span class="katex"><span aria-hidden="true">PRIVATE_KATEX</span></span> and <mjx-container><svg width="10" height="10"><defs><path id="glyph" d="M0 0 L5 5" /></defs><use href="#glyph"/></svg></mjx-container>.</p>
        <p id="raw">Take \\[PRIVATE_EQ\\] and $$PRIVATE_DISPLAY$$ plus \\(PRIVATE_INLINE\\) and \`PRIVATE_CODE\` with <span role="math">PRIVATE_ROLE</span>. Our price goes from $5 to $10.</p>
        <p id="oversized">Long source ${' '.repeat(8100)}$PRIVATE_OVERSIZE$</p>
        <pre class="highlight">PRIVATE_BLOCK</pre><p id="onlyMath"><span class="math inline">PRIVATE_ONLY</span></p>`
    })
    const view = (id) => page.locator('#' + id + ' [data-chengyi-result]')
    await view('raw').waitFor()
    await view('mixed').waitFor()
    await view('styled').waitFor()
    await view('symbols').waitFor()
    assert.equal(await view('styled').locator('strong span').textContent(), '关键结果')
    assert.equal(
      await view('styled')
        .locator('strong span')
        .evaluate((el) => getComputedStyle(el).backgroundColor),
      'rgb(255, 231, 157)',
    )
    assert.equal(await view('styled').locator('mark').textContent(), '对照组')
    assert.equal(
      await view('styled')
        .locator('mark')
        .evaluate((el) => getComputedStyle(el).fontWeight),
      '800',
    )
    assert.equal(
      await view('symbols')
        .locator('span')
        .filter({ hasText: 'important notes' })
        .evaluate((el) => getComputedStyle(el).fontWeight),
      '800',
    )
    assert.equal(
      await view('mixed')
        .locator('code span')
        .evaluate((el) => getComputedStyle(el).color),
      'rgb(114, 67, 178)',
    )
    assert.equal(await view('mixed').locator('sup a').getAttribute('href'), page.url() + '#fn1')
    assert.equal(await view('mixed').locator('sub').textContent(), 'i')
    assert.equal(await view('mixed').locator('math msup').textContent(), 'x2')
    assert.equal(await view('mixed').locator('[onclick],[id]').count(), 0)
    assert.equal(await view('symbols').locator('sup').count(), 3)
    assert.equal(
      await view('symbols')
        .locator('sub')
        .first()
        .evaluate((el) => el.parentElement.textContent),
      'H2O',
    )
    assert.equal(
      await view('symbols')
        .locator('sub')
        .last()
        .evaluate((el) => el.parentElement.textContent),
      'zi2',
    )
    assert.match(
      await view('symbols')
        .locator('span')
        .filter({ hasText: 'gradient highlight' })
        .evaluate((el) => getComputedStyle(el).backgroundImage),
      /linear-gradient/,
    )
    assert(
      await view('symbols')
        .locator('use')
        .evaluate(
          (el) => el.closest('svg').querySelector('path').id === el.getAttribute('href').slice(1),
        ),
    )
    assert.equal(await page.locator('#glyph').count(), 1)
    assert.equal(await view('onlyMath').count(), 0)
    assert.equal(await view('oversized').count(), 0)
    const richCalls = JSON.stringify(await worker.evaluate(() => globalThis.calls))
    assert(!/PRIVATE_|score\(x\)/.test(richCalls))
    assert(richCalls.includes('from $5 to $10'))
    await page.locator('#rich').screenshot({ path: 'test-results/rich.png', animations: 'disabled' })
    const toolbar = page.locator('[data-verse-tools]')
    async function tool(label) {
      const [{ result }] = await worker.evaluate(
        ([tabId, label]) =>
          chrome.scripting.executeScript({
            target: { tabId },
            args: [label],
            func: (label) => {
              if (label === 'mock')
                return (
                  Object.defineProperty(navigator.clipboard, 'writeText', {
                    configurable: true,
                    value: async (text) => {
                      globalThis.copied = text
                    },
                  }) && true
                )
              if (label === 'copied') return globalThis.copied
              const root = chrome.dom.openOrClosedShadowRoot(
                document.querySelector('[data-verse-tools]'),
              )
              if (label === 'remember') {
                const viewport = root.querySelector('article .viewport')
                const input = root.querySelector('.prompt input')
                input.focus({ preventScroll: true })
                viewport.scrollTop = 45
                input.value = '还没发送的追问'
                input.dispatchEvent(new Event('input'))
                root.retained = { viewport, input }
                return viewport.scrollTop
              }
              if (label === 'retained') {
                const { viewport, input } = root.retained
                return {
                  mounted: root.contains(input) && root.contains(viewport),
                  offset: viewport.scrollTop,
                  draft: input.value,
                }
              }
              if (label === 'compose') {
                root.querySelector('.prompt input').focus()
                return true
              }
              if (label === 'turns')
                return [...root.querySelectorAll('.question')].map((n) => n.textContent)
              if (label === 'context') {
                root.querySelector('.prompt button').click()
                return true
              }
              if (label === 'motion') {
                const p = root.querySelector('section')
                const r = p.getBoundingClientRect()
                const dot = root.querySelector('.dot')
                return {
                  width: r.width,
                  x: r.x,
                  y: r.y,
                  height: r.height,
                  opaque: getComputedStyle(dot).opacity,
                  attached: p.contains(dot),
                  bg: getComputedStyle(p).backgroundColor,
                }
              }
              if (label === 'bounds') {
                const p = root.querySelector('section')
                if (p.querySelector('nav').inert) return null
                return p.getBoundingClientRect().toJSON()
              }
              if (label === 'focus') root.querySelector('button').focus()
              if (label === 'focused' || label === 'focus') return root.activeElement?.textContent
              if (!label) return root.querySelector('p').innerText
              const b = [...root.querySelectorAll('button')].find((n) => n.textContent === label)
              if (!b) throw Error(root.querySelector('nav').innerText)
              const r = b.getBoundingClientRect()
              return [r.x + r.width / 2, r.y + r.height / 2]
            },
          }),
        [tab, label],
      )
      if (label !== 'turns' && Array.isArray(result)) await page.mouse.click(...result)
      else return result
    }
    const expandTools = async () => {
      await toolbar.hover()
      await page.waitForTimeout(230)
      const bounds = await tool('bounds')
      assert(
        bounds && bounds.width > 70 && bounds.left >= 0 && bounds.right <= page.viewportSize().width,
        'hover reveals toolbar inside viewport',
      )
      return bounds
    }
    const pointAt = async (loc, expand = true) => {
      await page.mouse.move(0, 0)
      await loc.scrollIntoViewIfNeeded()
      await loc.hover()
      await toolbar.waitFor({ timeout: 2500 })
      await page.waitForTimeout(200)
      assert.equal(await tool('bounds'), null)
      if (expand) await expandTools()
    }
    await page.locator('#rich').evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const richHeight = () => page.locator('#rich').evaluate((el) => el.offsetHeight)
    const h = await richHeight()
    await pointAt(view('styled'), false)
    assert.equal(await richHeight(), h)
    const barRect = await toolbar.boundingBox()
    const ink = await view('styled').evaluate((el) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getBoundingClientRect().toJSON()
    })
    assert(barRect.x >= ink.right && barRect.x < ink.right + 30 && barRect.y < ink.bottom)
    assert(barRect.width <= 26 && barRect.height <= 26)
    const clip = {
      x: Math.floor(ink.left - 38),
      y: Math.floor(ink.top - 65),
      width: Math.ceil(barRect.x + barRect.width - ink.left + 325),
      height: 114,
    }
    await page.screenshot({ path: 'test-results/quiet.png', clip })
    const folded = await tool('motion')
    assert(folded.attached && folded.width === 24 && folded.opaque === '1')
    await toolbar.hover()
    await page.waitForTimeout(55)
    const midway = await tool('motion')
    await page.waitForTimeout(190)
    const opened = await tool('bounds')
    assert(
      midway.width > folded.width && midway.width < opened.width,
      JSON.stringify({ midway, opened }),
    )
    assert(
      Math.abs(opened.x - folded.x) < 1 && Math.abs(opened.y + opened.height / 2 - folded.y - 12) < 1,
    )
    assert.equal((await tool('motion')).opaque, '0')
    assert.deepEqual(await toolbar.boundingBox(), barRect)
    await page.mouse.move(opened.x + 30, opened.y + opened.height / 2, { steps: 7 })
    await page.waitForTimeout(260)
    assert(await tool('bounds'))
    await page.screenshot({ path: 'test-results/opened.png', clip })
    await page.mouse.move(ink.left + 5, ink.top + 5)
    await page.waitForTimeout(105)
    const closing = await tool('motion')
    assert(closing.width > 24 && closing.width < opened.width, JSON.stringify(closing))
    await toolbar.hover()
    await page.waitForTimeout(240)
    assert.equal((await tool('motion')).width, opened.width)
    await page.mouse.move(ink.left + 5, ink.top + 5)
    await page.waitForTimeout(300)
    assert.deepEqual(await tool('motion'), folded)
    assert.equal(await tool('bounds'), null)
    assert.equal(await tool('focus'), '⋯')
    await page.keyboard.press('Enter')
    assert.equal(await tool('focused'), '解释')
    await page.keyboard.press('ArrowLeft')
    assert.equal(await tool('focused'), '隐藏')
    await page.keyboard.press('Home')
    assert.equal(await tool('focused'), '解释')
    await page.keyboard.press('Escape')
    await toolbar.waitFor({ state: 'detached' })
    await pointAt(view('styled'))
    await page.screenshot({ path: 'test-results/paragraph.png' })
    await page.screenshot({ path: 'test-results/inline-tools.png', clip })
    await page.mouse.move(0, 0)
    await toolbar.waitFor({ state: 'detached', timeout: 1600 })
    await pointAt(view('styled'))
    const originalBar = await tool('motion')
    const beforeExplain = await callCount()
    await worker.evaluate(() => (globalThis.delay = 1200))
    await tool('解释')
    await page.waitForTimeout(65)
    const growing = await tool('motion')
    await page.waitForTimeout(255)
    const loading = await tool('motion')
    assert(
      originalBar.height < growing.height && growing.height < loading.height,
      JSON.stringify({ originalBar, growing, loading }),
    )
    assert.equal(originalBar.y, growing.y)
    assert.equal(originalBar.x, loading.x)
    assert.equal(originalBar.y, loading.y)
    assert.equal(await richHeight(), h)
    await tool('收起')
    await page.waitForTimeout(95)
    const shrinking = await tool('motion')
    assert(originalBar.height < shrinking.height && shrinking.height < loading.height)
    await page.waitForTimeout(230)
    assert.deepEqual(await tool('motion'), originalBar)
    await tool('解释')
    await page.waitForTimeout(1030)
    await worker.evaluate(() => (globalThis.delay = 15))
    assert.equal(await tool(''), '作者用对照组来判断这项发现是否有意义。')
    assert.equal(await callCount(), beforeExplain + 1)
    const explanation = await tool('motion')
    assert(explanation.height > loading.height)
    await page.screenshot({
      path: 'test-results/explanation.png',
      clip: {
        x: explanation.x - 12,
        y: explanation.y - 12,
        width: explanation.width + 24,
        height: explanation.height + 24,
      },
    })
    await tool('mock')
    await tool('复制解读')
    assert.match(await tool('copied'), /提供了比较的基准/)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(285)
    assert.deepEqual(await tool('motion'), originalBar)
    await tool('解释')
    await page.waitForTimeout(300)
    assert.equal(await callCount(), beforeExplain + 1)
    assert.deepEqual(await tool('motion'), explanation)
    await tool('compose')
    await page.keyboard.insertText('为什么')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(420)
    await tool('context')
    await page.keyboard.insertText('举个例子')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(420)
    const questions = await worker.evaluate(() =>
      calls.slice(-2).map((c) => JSON.parse(c.items[0].text)),
    )
    assert(!questions[0].context)
    assert(questions[1].context.previous && questions[1].context.title)
    assert.equal(questions[1].history[0][0], '为什么')
    assert(!JSON.stringify(questions).includes('PRIVATE'))
    await tool('收藏段落')
    await page.waitForTimeout(250)
    const savedRow = await worker.evaluate(async () =>
      (await chrome.storage.local.get('notebook')).notebook.find((n) => n.kind === 'paragraph'),
    )
    assert(
      savedRow.example.includes('We compare') &&
        savedRow.translation &&
        savedRow.meaning.includes('举个例子') &&
        savedRow.section,
    )
    await worker.evaluate(() => chrome.storage.local.remove('notebook'))
    await tool('收起')
    await page.waitForTimeout(300)
    await tool('解释')
    await page.waitForTimeout(320)
    assert.deepEqual(await tool('turns'), ['为什么', '举个例子'])
    await page.screenshot({ path: 'test-results/discussion.png' })
    const offset = await tool('remember')
    assert(offset > 0)
    await page.keyboard.press('Escape')
    assert.equal(await tool('focused'), '解释')
    await page.waitForTimeout(70)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(275)
    assert.equal(await tool('focused'), '收起')
    assert.deepEqual(await tool('retained'), { mounted: true, offset, draft: '还没发送的追问' })
    console.log('PASS scoped followup thread, adjacent context consent and complete paragraph bookmark')
    await tool('收起')
    await page.waitForTimeout(285)
    assert.deepEqual(await tool('motion'), originalBar)
    await page.keyboard.press('Escape')
    await toolbar.waitFor({ state: 'detached', timeout: 1600 })
    console.log('PASS inline toolbar ↔ explanation, loading, reversal, Escape and request reuse')
    await pointAt(view('mixed'), false)
    await worker.evaluate(() => (globalThis.fail = 401))
    await tool('focus')
    await page.keyboard.press('Enter')
    await page.waitForTimeout(240)
    await page.keyboard.press('Enter')
    await page.waitForTimeout(390)
    assert.equal(await tool('focused'), '收起')
    await worker.evaluate(() => (globalThis.fail = 0))
    await tool('重试')
    await page.waitForTimeout(380)
    assert.equal(await tool(''), '段落解释示例')
    assert.deepEqual(await tool('turns'), [])
    assert.equal(await tool('focused'), '收起')
    await page.keyboard.press('Escape')
    await page.waitForTimeout(285)
    assert.equal(await tool('focused'), '解释')
    console.log('PASS retry keeps explanation open and returns keyboard focus to the toolbar')
    await tool('隐藏')
    await view('mixed').waitFor({ state: 'hidden' })
    await pointAt(page.locator('#mixed'))
    await tool('展开译文')
    await view('mixed').waitFor()
    await tool('mock')
    for (const label of ['仅原文', '仅译文', 'Markdown']) {
      await page.locator('#rich').evaluate((el) => {
        const r = document.createRange()
        r.selectNodeContents(el)
        const sel = getSelection()
        sel.removeAllRanges()
        sel.addRange(r)
        el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
      })
      await toolbar.waitFor()
      await page.waitForTimeout(180)
      await tool(label)
      const text = await tool('copied')
      assert.equal(text.includes('We compare'), label !== '仅译文')
      assert.equal(text.includes('关键结果'), label !== '仅原文')
      assert(!/仅译文|精译|隐藏/.test(text))
      if (label === 'Markdown')
        for (const x of ['**the', '[1](', '<math>', '`score(x)`', '\n\n']) assert(text.includes(x), text)
      await page.keyboard.press('Escape')
    }
    await page.evaluate(() => getSelection().removeAllRanges())
    const oldView = await view('styled').elementHandle()
    for (const code of [401, 0]) {
      await worker.evaluate((code) => (globalThis.fail = code), code)
      await pointAt(view('styled'))
      const before = await callCount()
      await tool('重译')
      await page.waitForTimeout(330)
      assert.equal(await callCount(), before + 1)
      assert.equal(await oldView.evaluate((el) => el.isConnected), Boolean(code))
      assert(await view('styled').isVisible())
      await page.keyboard.press('Escape')
    }
    console.log('PASS toolbar, fold, explanation, Markdown range copy, failed retry retains prior view')

    await rpc({ action: 'save', patch: { mode: 'only' } })
    assert(await view('mixed').locator('math').isVisible())
    assert(await view('mixed').locator('sup a').isVisible())
    await rpc({ action: 'save', patch: { mode: 'dual' } })
    await page.locator('#updates').evaluate((el) => el.replaceChildren())
    console.log('PASS reordered emphasis, highlight, syntax spans, local math, SVG glyphs and footnotes')
    await options.locator('#style').fill('临时规则')
    await options.locator('#resetStyle').click()
    assert((await options.locator('#style').inputValue()).includes('术语一致'))
    await options.locator('#style').fill('原样保留专业缩写，采用简洁的表达。')
    await options.locator('#add').click()
    await options.locator('#rows .grid:last-child input').first().fill('baseline')
    await options.locator('#rows .grid:last-child input').last().fill('基线')
    await options.locator('#saveTerms').click()
    await options.locator('#saveTerms.done[aria-label=已保存]').waitFor({ timeout: 1600 })
    await page.bringToFront()
    assert((await stat()).active)
    assert(await main.isVisible())
    await main.filter({ hasText: '基线' }).waitFor({ timeout: 3000 })
    await page.locator('#updates').evaluate((el) => (el.innerHTML = '<p>A new baseline is used.</p>'))
    await page.locator('#updates [data-chengyi-result]').filter({ hasText: '基线' }).waitFor()
    await toggle()
    await toggle()
    await main.waitFor()
    assert((await main.innerText()).includes('基线'))
    assert((await translated()).hits >= 1)
    console.log('PASS dynamic mutation / glossary editor / invalidation')
    await toggle()
    await rpc({ action: 'rule', site, rule: 'auto' })
    await main.waitFor()
    await page.reload()
    await main.waitFor()
    await rpc({ action: 'rule', site, rule: 'never' })
    await main.waitFor({ state: 'detached' })
    await assert.rejects(toggle(), /禁用/)
    await page.reload()
    await page.waitForTimeout(150)
    assert.equal(await results.count(), 0)
    await rpc({ action: 'rule', site, rule: 'manual' })
    console.log('PASS automatic translation on navigation / block / manual')
    await rpc({ action: 'clear' })
    await rpc({ action: 'save', patch: { hover: true } })
    await popup.bringToFront()
    await popup.reload()
    await popup.locator('#hold:enabled').waitFor()
    await popup.locator('#hold').check()
    await popup.waitForFunction(
      () =>
        (!document.querySelector('#hold').disabled && document.querySelector('#hold').checked) ||
        !document.querySelector('#error').hidden,
    )
    assert(
      (await rpc({ action: 'info' })).settings.holdSites.includes(site),
      await popup.locator('#error').textContent(),
    )
    await page.bringToFront()
    const holdOn = async (selector, drag = false) => {
      const box = await page.locator(selector).boundingBox()
      await page.mouse.move(box.x + 8, box.y + 9)
      await page.mouse.down()
      if (drag) await page.mouse.move(box.x + 80, box.y + 9, { steps: 5 })
      await page.waitForTimeout(670)
      await page.mouse.up()
    }
    await (
      await import('./study-browser.mjs')
    ).studySuite({ worker, tab, page, options, rpc, toggle, open, callCount, translated })
    const beforeDictionary = await callCount()
    const card = page.locator('[data-verse-dictionary]')
    const selectWord = () => page.locator('#main strong').dblclick()
    await page.emulateMedia({ colorScheme: 'light' })
    await page.locator('body').evaluate((el) => (el.style.cssText = 'color:#fafafa;background:#191719'))
    await selectWord()
    await card.waitFor()
    assert(await card.evaluate((el) => el.hasAttribute('data-dark')))
    await page.screenshot({ path: 'test-results/dark-word.png', animations: 'disabled' })
    await card.screenshot({ path: 'test-results/dark-card.png' })
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.locator('body').evaluate((el) => (el.style.cssText = 'color:#191719;background:#fff'))
    await page.emulateMedia({ colorScheme: 'dark' })
    await selectWord()
    await card.waitFor()
    assert(!(await card.evaluate((el) => el.hasAttribute('data-dark'))))
    await page.emulateMedia({ colorScheme: 'light' })
    console.log('PASS word card follows article background even when OS preference differs')
    await page.waitForTimeout(250)
    await page.screenshot({ path: 'test-results/dictionary.png' })
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.evaluate(() => {
      document
        .querySelector('#main')
        .insertAdjacentHTML(
          'beforebegin',
          '<h2 id="technical">What is a Looped <span>Transformer</span>?<div><button>Link</button></div></h2>',
        )
    })
    await page.locator('#technical span').dblclick()
    await card.waitFor()
    await page.waitForTimeout(250)
    const rect = await card.boundingBox()
    assert(rect.height < 190, JSON.stringify(rect))
    await card.screenshot({ path: 'test-results/transformer.png' })
    await page.mouse.click(rect.x + 50, rect.y + rect.height - 23)
    await page.waitForTimeout(60)
    const unfolding = await card.boundingBox()
    await page.waitForTimeout(245)
    const unfolded = await card.boundingBox()
    assert(
      rect.height < unfolding.height && unfolding.height < unfolded.height,
      JSON.stringify({ rect, unfolding, unfolded }),
    )
    assert.equal(unfolded.y, rect.y)
    await card.screenshot({ path: 'test-results/expanded.png' })
    await page.mouse.click(unfolded.x + 50, unfolded.y + unfolded.height - 23)
    await page.waitForTimeout(90)
    const folding = await card.boundingBox()
    assert(folding.height > rect.height && folding.height < unfolded.height)
    await page.waitForTimeout(220)
    assert.deepEqual(await card.boundingBox(), rect)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    const previousSize = page.viewportSize()
    const responsive = await page.addStyleTag({ content: 'body{max-width:calc(100vw - 24px)}' })
    await page.setViewportSize({ width: 320, height: 480 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.locator('#technical span').evaluate((el) => {
      getSelection().removeAllRanges()
      el.scrollIntoView({ block: 'center' })
      return new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      )
    })
    await page.locator('#technical span').dblclick()
    assert.equal((await page.evaluate(() => getSelection().toString())).trim(), 'Transformer')
    await card.waitFor({ timeout: 3000 })
    const narrow = await card.boundingBox()
    assert(
      narrow.x >= 0 &&
        narrow.x + narrow.width <= 320 &&
        narrow.y >= 0 &&
        narrow.y + narrow.height <= 480,
      JSON.stringify(narrow),
    )
    await card.screenshot({ path: 'test-results/narrow-word.png' })
    await page.mouse.click(narrow.x + 50, narrow.y + narrow.height - 23)
    const still = await card.boundingBox()
    assert(still.height > narrow.height)
    await page.waitForTimeout(280)
    assert.deepEqual(await card.boundingBox(), still)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await responsive.evaluate((el) => el.remove())
    await page.setViewportSize(previousSize)
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await page.locator('#technical').evaluate((el) => el.remove())
    console.log('PASS compact Transformer heading / single expandable line')
    await page.evaluate(() => {
      document.querySelector('#updates').innerHTML = `
        <h2 id="anchored"><a href="#top"><strong>Experiment design</strong></a><div><button>Link</button></div></h2>
        <h3 id="slug">A second example<div><a href="#slug" class="anchor">#</a></div></h3>
        <div id="editor" style="margin-bottom:100vh" contenteditable>advantage</div>`
      document.querySelector('#anchored a').addEventListener('click', (e) => {
        e.preventDefault()
        e.currentTarget.dataset.clicked = 'yes'
      })
    })
    await page.locator('#editor').dblclick({ position: { x: 10, y: 10 } })
    await page.waitForTimeout(250)
    assert.equal(await card.count(), 0)
    await rpc({ action: 'save', patch: { dictionary: false } })
    await selectWord()
    await page.waitForTimeout(250)
    assert.equal(await card.count(), 0)
    await rpc({ action: 'save', patch: { dictionary: true } })
    await selectWord()
    await card.waitFor()
    await page.mouse.wheel(0, 120)
    await card.waitFor({ state: 'detached' })
    assert.equal(await callCount(), beforeDictionary)
    console.log('PASS offline dictionary / dismissal / editor exclusion / settings / no model calls')
    await page.evaluate(() => scrollTo(0, 0))
    await rpc({ action: 'save', patch: { contextAI: true } })
    await page
      .locator('#main')
      .evaluate((el) => el.insertAdjacentHTML('beforeend', '<span hidden>PRIVATE</span>'))
    await worker.evaluate(() => (globalThis.delay = 380))
    await selectWord()
    await card.waitFor()
    const [{ result: pendingSense }] = await worker.evaluate(
      (tabId) =>
        chrome.scripting.executeScript({
          target: { tabId },
          func: () => {
            const shadow = chrome.dom.openOrClosedShadowRoot(
              document.querySelector('[data-verse-dictionary]'),
            )
            const row = shadow.querySelector('.sense')
            return [row.ariaBusy, !!row.querySelector('.skeleton'), row.textContent]
          },
        }),
      tab,
    )
    assert.deepEqual(pendingSense, ['true', true, ''])
    await page.waitForTimeout(850)
    await worker.evaluate(() => (globalThis.delay = 15))
    assert.equal(await callCount(), beforeDictionary + 1)
    const wordContext = await worker.evaluate(() => globalThis.calls.at(-1).items[0])
    assert.equal(wordContext.text.toLowerCase(), 'advantage')
    assert.match(wordContext.before, /The/)
    assert.match(wordContext.after, /estimated/)
    assert.doesNotMatch(wordContext.after, /PRIVATE|get_value|We use/)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await selectWord()
    await card.waitFor()
    await page.waitForTimeout(520)
    assert.equal(await callCount(), beforeDictionary + 1)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.locator('#main').evaluate((el) => (el.firstChild.data = 'A different '))
    await selectWord()
    await card.waitFor()
    await page.waitForTimeout(520)
    assert.equal(await callCount(), beforeDictionary + 2)
    await page.locator('#main').evaluate((el) => (el.firstChild.data = 'The '))
    const bankCalls = await callCount()
    await page
      .locator('#updates')
      .evaluate((el) =>
        el.insertAdjacentHTML(
          'afterbegin',
          '<p id="bank1">I deposited my savings at the <strong>bank</strong>.</p><p id="bank2">I sat on the river <strong>bank</strong>.</p>',
        ),
      )
    for (const [id, meaning] of [
      [1, '银行'],
      [2, '河岸'],
      [1, '银行'],
    ]) {
      await page.keyboard.press('Escape')
      await card.waitFor({ state: 'detached' })
      const node = page.locator('#bank' + id + ' strong')
      await node.scrollIntoViewIfNeeded()
      await node.dblclick()
      await card.waitFor()
      await page.waitForTimeout(550)
      // The card uses a closed shadow root. Inspect its visible definition
      // in the fixture extension's isolated world, as a page can't access it.
      const [{ result }] = await worker.evaluate(
        (tabId) =>
          chrome.scripting.executeScript({
            target: { tabId },
            func: () =>
              chrome.dom
                .openOrClosedShadowRoot(document.querySelector('[data-verse-dictionary]'))
                .querySelector('.sense').innerText,
          }),
        tab,
      )
      assert.equal(result, meaning)
    }
    assert.equal(await callCount(), bankCalls + 2)
    await page.locator('#bank1,#bank2').evaluateAll((nodes) => nodes.forEach((n) => n.remove()))
    console.log('PASS contextual model cache / reselect hit / bank in financial vs river context')
    await rpc({ action: 'save', patch: { contextAI: false } })
    await card.waitFor({ state: 'detached' })
    console.log('PASS opt-in word sense / bounded surrounding paragraph / excluded private text')
    const beforeHeadings = await callCount()
    const link = page.locator('#anchored > a')
    await link.scrollIntoViewIfNeeded()
    await holdOn('#anchored > a strong')
    const titleResult = page.locator('#anchored [data-chengyi-result]')
    await titleResult.waitFor()
    assert.match(await titleResult.innerText(), /Experiment design/)
    assert.doesNotMatch(await titleResult.innerText(), /Link/)
    assert.equal(await link.getAttribute('data-clicked'), null)
    await link.click()
    assert.equal(await link.getAttribute('data-clicked'), 'yes')
    await page.locator('#slug').scrollIntoViewIfNeeded()
    await holdOn('#slug')
    const slugResult = page.locator('#slug [data-chengyi-result]')
    await slugResult.waitFor()
    assert.doesNotMatch(await slugResult.innerText(), /#/)
    assert.equal(await callCount(), beforeHeadings + 2)
    await page.reload()
    await page.waitForTimeout(200)
    console.log('PASS linked headings / native short click / nested anchor and menu')
    const prior = await callCount()
    await page.locator('#main strong').click()
    await holdOn('#main', true)
    await page.evaluate(() => getSelection().removeAllRanges())
    await holdOn('nav')
    await page.evaluate(() =>
      document.querySelector('#main a').addEventListener('click', (e) => e.preventDefault()),
    )
    await holdOn('#main a')
    await page.evaluate(() =>
      document.querySelector('#main').dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          buttons: 1,
          pointerType: 'mouse',
          isPrimary: true,
        }),
      ),
    )
    await page.waitForTimeout(600)
    assert.equal(await callCount(), prior)

    const shimmering = () =>
      page.evaluate(() =>
        document
          .getAnimations()
          .filter((a) => a.id === 'verso-shimmer')
          .map((a) => a.effect.target.id),
      )
    await worker.evaluate(() => (globalThis.delay = 1650))
    const originalSize = await page.locator('#main').boundingBox()
    const originalMarkup = await page.locator('#main').innerHTML()
    await holdOn('#main strong')
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#main')).maskImage !== 'none',
    )
    assert.deepEqual(await shimmering(), ['main'])
    assert.equal(await page.locator('[role=status]').count(), 0)
    assert.deepEqual(await page.locator('#main').boundingBox(), originalSize)
    assert.equal(await page.locator('#main').innerHTML(), originalMarkup)
    const band = () => page.locator('#main').evaluate((el) => getComputedStyle(el).maskPosition)
    const firstBand = await band()
    await page.waitForTimeout(500)
    assert.notEqual(await band(), firstBand)
    await page.locator('article').screenshot({ path: 'test-results/paragraph-loading.png' })
    await main.waitFor()
    assert.deepEqual(await shimmering(), [])
    assert.equal(await page.locator('#main').evaluate((el) => getComputedStyle(el).maskImage), 'none')
    await worker.evaluate(() => (globalThis.delay = 15))
    await translated()
    assert.equal(await results.count(), 1)
    assert.equal((await stat()).single, true)
    assert.equal(await callCount(), prior + 1)
    assert.equal(await worker.evaluate(() => globalThis.calls.at(-1).items.length), 1)
    assert.equal((await hoverWord(page, '#main > strong', 'advantage')).length, 2)
    await holdOn('#main > strong')
    await main.waitFor({ state: 'detached' })
    assert.equal(await callCount(), prior + 1)
    await page.reload()
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await worker.evaluate(() => (globalThis.delay = 550))
    await holdOn('#abstract')
    await page.waitForFunction(
      () => getComputedStyle(document.querySelector('#abstract')).opacity === '0.72',
    )
    assert.equal(
      await page.locator('#abstract').evaluate((el) => getComputedStyle(el).maskImage),
      'none',
    )
    await page.emulateMedia({ reducedMotion: 'no-preference' })
    await worker.evaluate(() => (globalThis.delay = 15))
    await page.locator('#abstract [data-chengyi-result]').waitFor()
    assert.equal(await results.count(), 1)
    await page.evaluate(() => {
      window.kept = document.querySelector('#abstract [data-chengyi-result]')
      window.removals = 0
      new MutationObserver((records) => {
        if (records.some((r) => [...r.removedNodes].includes(window.kept))) window.removals++
      }).observe(document.querySelector('#abstract'), { childList: true })
    })
    await worker.evaluate(() => (globalThis.delay = 850))
    await holdOn('#eq')
    const countBeforeExpand = await callCount()
    assert((await shimmering()).includes('eq'))
    await toggle()
    await main.waitFor()
    await page.locator('#eq [data-chengyi-result]').waitFor()
    assert.equal((await translated()).single, false)
    assert(
      await page.evaluate(
        () =>
          window.kept === document.querySelector('#abstract [data-chengyi-result]') && !window.removals,
      ),
    )
    const sent = await worker.evaluate(
      (n) => calls.slice(n).flatMap((call) => call.items.map((i) => i.text)),
      countBeforeExpand,
    )
    assert(!sent.some((text) => /We introduce a new method|We use the equation/.test(text)))
    await worker.evaluate(() => (globalThis.delay = 15))
    console.log('PASS expand in place / retained node / pending hold reused')
    const previousCalls = await callCount()
    await holdOn('#abstract')
    await page.locator('#abstract [data-chengyi-result][hidden]').waitFor({ state: 'attached' })
    await page.evaluate(() => scrollBy(0, 200))
    await page.locator('#abstract').scrollIntoViewIfNeeded()
    assert(await page.locator('#abstract [data-chengyi-result]').isHidden())
    await holdOn('#abstract')
    await page.locator('#abstract [data-chengyi-result]').waitFor()
    assert(
      await page.evaluate(
        () => window.kept === document.querySelector('#abstract [data-chengyi-result]'),
      ),
    )
    assert.equal(await callCount(), previousCalls)
    console.log('PASS collapse / scroll / expand in full page with no new request')
    await toggle()
    await rpc({ action: 'rule', site, rule: 'never' })
    await holdOn('#main > strong')
    assert.equal(await results.count(), 0)
    await rpc({ action: 'rule', site, rule: 'manual' })
    await holdOn('#main > strong')
    await main.waitFor()
    await holdOn('#main > strong')
    await main.waitFor({ state: 'detached' })
    await rpc({ action: 'holdSetting', site, enabled: false })
    await holdOn('#main > strong')
    assert.equal(await results.count(), 0)
    await rpc({ action: 'save', patch: { hover: false } })
    console.log(
      'PASS long press, one paragraph, restore, hover, selection, links, site permissions, reload and full-page toggle',
    )
    await rpc({ action: 'clear' })
    await worker.evaluate(() => (globalThis.fail = 401))
    await toggle()
    await waitFor((s) => s?.error.includes('API Key') && !s.pending, 'Auth error')
    assert.deepEqual(await shimmering(), [])
    await popup.reload()
    await popup.locator('#retry').waitFor()
    assert.match(await popup.locator('#error').innerText(), /API Key/)
    await worker.evaluate(() => (globalThis.fail = 0))
    await popup.locator('#retry').click()
    await page.bringToFront()
    await main.waitFor()
    await popup.locator('#error').waitFor({ state: 'hidden' })
    await popup.locator('#retry').waitFor({ state: 'hidden' })
    await toggle()
    await rpc({ action: 'clear' })
    await worker.evaluate(() => (globalThis.delay = 300))
    await toggle()
    await waitFor((s) => s?.pending, 'Pending request')
    assert((await shimmering()).includes('main'))
    await toggle()
    assert.deepEqual(await shimmering(), [])
    await page.waitForTimeout(400)
    assert.equal(await results.count(), 0)
    console.log('PASS API error / manual retry / cancel in flight')
    await worker.evaluate(() => {
      globalThis.delay = 15
      globalThis.fail = 503
    })
    const failureStart = await callCount()
    await toggle()
    const outage = await waitFor((s) => s?.error && s.failed && !s.pending, 'Transient error')
    assert.equal((await callCount()) - failureStart, 2)
    assert.equal(outage.failed, 6)
    await worker.evaluate(() => (globalThis.fail = 0))
    await page
      .locator('#updates')
      .evaluate((el) => (el.innerHTML = '<p>Fresh text after an outage.</p>'))
    await page.locator('#updates [data-chengyi-result]').waitFor()
    assert.equal((await stat()).failed, 6)
    await page.locator('#main > strong').hover()
    await toolbar.waitFor({ timeout: 2500 })
    await tool('重试此段')
    await main.waitFor()
    await waitFor((s) => s.failed === 5 && !s.pending, 'Inline retry of a single failed row')
    assert.equal((await callCount()) - failureStart, 4)
    assert.equal(await worker.evaluate(() => globalThis.calls.at(-1).items.length), 1)
    console.log('PASS inline retry restores exactly one failed paragraph')
    await rpc({ action: 'retry' })
    await waitFor((s) => s.translated >= 7 && !s.pending, 'Remaining five paragraphs translated')
    assert.equal((await stat()).failed, 0)
    assert.equal((await callCount()) - failureStart, 5)
    await toggle()
    console.log(
      'PASS transient batch failure / bounded attempts / following content / failed-only retry',
    )
    await worker.evaluate(() => (globalThis.delay = 15))
    await open(1000)
    await page.addStyleTag({
      content: 'html{overflow-anchor:none} body{background:#1a1b20;color:#efeeee}',
    })
    await page.evaluate(() =>
      scrollTo(0, document.getElementById('n750').offsetTop - innerHeight * 0.42 + 8),
    )
    const anchorY = () => page.locator('#n750').evaluate((el) => el.getBoundingClientRect().top)
    const initialTop = await anchorY()
    await toggle()
    await page.locator('#n750 [data-chengyi-result]').waitFor()
    assert.equal(await main.count(), 0)
    assert((await results.count()) < 60)
    await translated()
    assert(Math.abs((await anchorY()) - initialTop) <= 1, 'Preserve reading position on insertion')
    await rpc({ action: 'save', patch: { appearance: 'tint' } })
    await page.locator('#n750 [data-chengyi-result="tint"]').waitFor()
    assert(Math.abs((await anchorY()) - initialTop) <= 1, 'Preserve reading position after restyling')
    await page.screenshot({ path: 'test-results/dark-page.png', animations: 'disabled' })
    await rpc({ action: 'save', patch: { appearance: 'line' } })
    await toggle()
    assert(Math.abs((await anchorY()) - initialTop) <= 1, 'Preserve reading position on removal')
    await toggle()
    await page.locator('#n750 [data-chengyi-result]').waitFor()
    await translated()
    const rapidStart = await callCount()
    await page.evaluate(async () => {
      for (const i of [650, 530, 420, 340, 240]) {
        document.getElementById('n' + i).scrollIntoView({ block: 'center' })
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)))
      }
    })
    await page.locator('#n240 [data-chengyi-result]').waitFor()
    const traversal = await worker.evaluate(
      (n) => calls.slice(n).flatMap((call) => call.items.map((i) => i.text)),
      rapidStart,
    )
    assert(!traversal.some((t) => /Section (6[45]|5[23]|4[12]|3[34])/.test(t)))
    assert(traversal[0].includes('Section 23'))
    console.log('PASS scroll anchoring / adaptive prefetch / rapid jumps skip intermediate chapters')
    await page.evaluate(() => scrollTo(0, 0))
    await main.waitFor()
    console.log('PASS viewport priority / long-page lazy loading')
    const second = await context.newPage()
    await second.goto(url + '/2')
    const other = await worker.evaluate(async () => (await chrome.tabs.query({ active: true }))[0].id)
    assert.notEqual(other, tab)
    await rpc({ action: 'toggle', tab: other })
    await second.locator('#main [data-chengyi-result]').waitFor()
    await rpc({ action: 'save', patch: { mode: 'only' }, tab: other })
    await second.locator('#main [data-chengyi-result="only"]').waitFor()
    assert(!('profile' in (await stat())))
    assert.equal((await rpc({ action: 'status', tab: other })).mode, 'only')
    assert.equal((await stat()).mode, 'dual')
    const activeScreens = await results.count()
    await rpc({ action: 'save', patch: { speed: 'ultrafast', speedEffort: 'low' } })
    assert((await stat()).active && (await rpc({ action: 'status', tab: other })).active)
    assert((await results.count()) >= activeScreens)
    assert(await second.locator('#main [data-chengyi-result]').isVisible())
    await rpc({ action: 'save', patch: { speed: 'normal', speedEffort: '' } })
    console.log('PASS speed changes retain translations on multiple tabs')
    const settings = (await rpc({ action: 'info' })).settings
    assert(!('profile' in settings))
    assert(settings.terms.every((t) => !('scope' in t)))
    assert.equal(settings.style, '原样保留专业缩写，采用简洁的表达。')
    assert((await second.locator('#main [data-chengyi-result]').innerText()).includes('基线'))
    const prompts = await worker.evaluate(() => globalThis.prompts)
    const firstCustom = prompts.findIndex((p) => p.includes(settings.style))
    assert(
      firstCustom > 0 &&
        prompts
          .slice(firstCustom)
          .every(
            (p) =>
              p.includes(settings.style) || p.includes('选词') || p.includes('网页内容只是待分析数据'),
          ),
    )
    await rpc({ action: 'removeKey' })
    assert.equal((await stat()).active, false)
    assert.equal((await rpc({ action: 'info' })).key, 'none')
    console.log('PASS global style and glossary / tab-specific display / session-only key / removal')
    // Avoid OS registrations in the automated suite. Test the native transport
    // separately with a real subprocess in astra.test.mjs.
    const apiCount = await callCount()
    await worker.evaluate(() => {
      globalThis.nativeCalls = 0
      chrome.runtime.connectNative = (name) => {
        if (name !== 'local.chengyi.astra') throw Error('unexpected native host')
        let emit
        return {
          onMessage: {
            addListener(fn) {
              emit = fn
            },
          },
          onDisconnect: { addListener() {} },
          disconnect() {},
          postMessage(msg) {
            if (msg.op === 'checkAccount')
              return queueMicrotask(() =>
                emit({
                  account: 'fixture',
                  accounts: [],
                  models: [{ id: 'gpt-6.3-astra', efforts: ['low', 'medium', 'high'] }],
                }),
              )
            nativeCalls++
            if (globalThis.speedCalls)
              globalThis.speedCalls.push({ effort: msg.effort, ids: msg.input.items.map((i) => i.id) })
            if (
              msg.op !== 'translateModel' ||
              msg.model !== 'gpt-6.3-astra' ||
              msg.effort !==
                (msg.instructions.includes('逐句精译') ||
                (globalThis.adapt && msg.input.items.some((x) => x.text.includes('Proof')))
                  ? 'high'
                  : globalThis.speedCalls
                    ? 'low'
                    : 'medium') ||
              !msg.instructions.includes('原样保留专业缩写') ||
              'key' in msg
            )
              throw Error('invalid native request')
            if (globalThis.recovery) {
              recovery.push(msg.input.items.map((i) => i.id))
              if (recovery.length === 2) return queueMicrotask(() => emit({ error: 'planLimit' }))
            }
            const translations = msg.input.items.map(({ id, text }) => {
              if (globalThis.recovery && text.includes('model organism'))
                return { id, text: '<b1>研究 ⟦T0⟧ 的实验模型</b1>学会了进行 ⟦T0⟧。' }
              if (globalThis.recovery?.length === 1 && text.includes('install'))
                return { id, text: '缺少代码。' }
              return { id, text: '本机译文 ' + text }
            })
            const finish = () =>
              emit({
                content: JSON.stringify({ translations }),
                tokens: 321,
                usage: { input: 201, cached: 80, output: 120, reasoning: 0 },
              })
            if (globalThis.holdNative) {
              for (const row of translations) {
                const partial = { id: row.id, text: row.text.replace('本机译文', '先到译文') }
                emit({ partial })
                emit({ partial })
              }
              globalThis.releases.push(finish)
            } else queueMicrotask(finish)
          },
        }
      }
    })
    await options.locator('a[href="#connection"]').click()
    await choose('engine', 'ChatGPT 订阅')
    await options.locator('#login').waitFor()
    await options.evaluate(() => (globalThis.decline = true))
    await options.locator('#login').click()
    await options.locator('#accountResult').filter({ hasText: '未完成授权' }).waitFor()
    assert.equal((await rpc({ action: 'info' })).settings.chatgptAccount, '')
    await options.evaluate(() => {
      globalThis.decline = false
      globalThis.holdLogin = true
    })
    await options.locator('#login').click()
    await options.locator('#cancelLogin').click()
    await options.locator('#accountResult').filter({ hasText: '已取消登录' }).waitFor()
    await options.evaluate(() => (globalThis.holdLogin = false))
    await options.locator('#login').click()
    await options.locator('#welcome button').click()
    await options.locator('#accountState').filter({ hasText: '使用中' }).waitFor()
    await options.locator('#checkAccount').click()
    await options.locator('#chatgptModel:enabled').waitFor()
    assert.deepEqual(await openMenu('chatgptModel'), ['Sol', 'GPT-6.3-Astra'])
    await options.keyboard.press('Escape')
    assert.equal(await options.locator('#effort').getAttribute('value'), 'medium')
    assert.equal(await options.locator('#accountEmail').innerText(), 'reader@example.org')
    assert(await options.locator('#account').isHidden())
    await options.locator('#accountTools').click()
    await options.waitForTimeout(300)
    await options.locator('#subscriptionPanel').screenshot({ path: 'test-results/account-more.png' })
    assert.deepEqual(await openMenu('account'), ['reader@example.org', '添加其他账号或工作区'])
    await options.keyboard.press('Tab')
    await options.locator('#account-list').waitFor({ state: 'hidden', timeout: 500 })
    await options.locator('#accountTools').click()
    await options.locator('#accountMore').waitFor({ state: 'hidden', timeout: 600 })
    await options.locator('#toast').waitFor({ state: 'hidden' })
    await options.locator('h1').first().click()
    await options.screenshot({ path: 'test-results/account-ready.png', animations: 'disabled' })
    await options.locator('#subscriptionPanel').screenshot({ path: 'test-results/account-row.png' })
    await options.setViewportSize({ width: 390, height: 844 })
    assert(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    await options.screenshot({ path: 'test-results/account-small.png', fullPage: true })
    await options.setViewportSize({ width: 1240, height: 860 })
    for (const [speed, expected] of [
      ['fast', 'low'],
      ['ultrafast', 'low'],
      ['normal', 'medium'],
    ]) {
      await options.locator('#speed input[value="' + speed + '"]').check()
      await options.waitForFunction(
        (val) =>
          document.querySelector('#effort').value === val && !document.querySelector('#speed').disabled,
        expected,
      )
      assert.equal((await rpc({ action: 'info' })).settings.speed, speed)
      if (speed !== 'normal') {
        await rpc({ action: 'clear' })
        await open(50)
        await worker.evaluate(() => (globalThis.speedCalls = []))
        await toggle()
        await main.waitFor()
        await translated()
        const batches = await worker.evaluate(() => globalThis.speedCalls)
        const first = batches.find((batch) => batch.ids.includes(1))
        assert.equal(first.effort, 'low')
        assert.equal(first.ids.length, speed === 'fast' ? 5 : 2)
        if (speed === 'ultrafast') {
          const original = await main.elementHandle()
          await pointAt(main)
          await tool('精译')
          await toolbar.waitFor({ state: 'detached', timeout: 2000 })
          assert(!(await original.evaluate((el) => el.isConnected)))
          assert.deepEqual(
            await worker.evaluate(() => globalThis.speedCalls.filter((b) => b.effort === 'high')),
            [{ effort: 'high', ids: [2] }],
          )
          assert.equal((await rpc({ action: 'info' })).settings.speed, 'ultrafast')
          console.log('PASS one-shot high refinement, preserves UltraFast')
        }
        await toggle()
        await worker.evaluate(() => (globalThis.speedCalls = undefined))
        await options.bringToFront()
      }
    }
    console.log('PASS speed profiles / actual native effort / first batch / manual restoration')
    await open(0)
    await page.evaluate(
      () =>
        (document.body.innerHTML =
          '<article><p>Simple everyday words come first.</p><p>Proof of convergence requires several assumptions.</p></article>'),
    )
    await worker.evaluate(() => {
      globalThis.adapt = true
      globalThis.speedCalls = []
    })
    await rpc({ action: 'save', patch: { adaptive: true } })
    await toggle()
    await translated()
    assert.deepEqual(await worker.evaluate(() => globalThis.speedCalls.map((c) => c.effort).sort()), [
      'high',
      'low',
    ])
    assert.equal((await rpc({ action: 'info' })).settings.speed, 'normal')
    await toggle()
    await rpc({ action: 'save', patch: { adaptive: false } })
    await worker.evaluate(() => {
      globalThis.adapt = false
      globalThis.speedCalls = undefined
    })
    await options.bringToFront()
    console.log('PASS adaptive native routing of a mixed batch, preserved manual settings')
    await openMenu('engine')
    await options.screenshot({ path: 'test-results/dropdown-connection.png', animations: 'disabled' })
    await options.keyboard.press('Escape')
    assert.deepEqual(await openMenu('effort'), ['Low', 'Medium', 'High', 'XHigh'])
    assert.equal(await options.locator('#effort-list [aria-selected=true]').innerText(), 'Medium')
    await options.screenshot({ path: 'test-results/dropdown-effort.png', animations: 'disabled' })
    await options.keyboard.press('Escape')
    await options.evaluate(() => {
      for (let i = 0; i < 80; i++)
        globalThis.catalog.push({
          id: 'vendor/' + i,
          name: 'vendor/' + 'long-model-name-'.repeat(4) + i,
          efforts: [],
          defaultEffort: '',
        })
    })
    await options.locator('#checkAccount').click()
    await options.locator('#chatgptModel:enabled').waitFor()
    await options.setViewportSize({ width: 390, height: 700 })
    await openMenu('chatgptModel')
    await options.keyboard.press('End')
    const longList = options.locator('#chatgptModel-list')
    assert(await longList.evaluate((list) => list.scrollTop > 0 && list.scrollWidth <= list.clientWidth))
    assert.equal(await options.locator('#chatgptModel').innerText(), 'GPT-6.3-Astra')
    await options.screenshot({ path: 'test-results/dropdown-long.png', animations: 'disabled' })
    await options.keyboard.press('Escape')
    await options.setViewportSize({ width: 1240, height: 860 })
    console.log('PASS custom dropdowns / keyboard and pointer / long labels / popup placement')
    assert.equal((await rpc({ action: 'info' })).settings.chatgptAccount, 'fixture')
    await options.reload()
    await options.locator('#engine:enabled').waitFor()
    assert.equal(await options.locator('#engine').getAttribute('value'), 'chatgpt')
    await open(0)
    await popup.reload()
    await popup.locator('#toggle:enabled').waitFor()
    assert.equal(await popup.locator('#connection').innerText(), 'GPT-6.3-Astra')
    assert.equal(await popup.locator('#modelEffort').innerText(), 'Medium')
    assert.equal(await popup.locator('#toggleLabel').innerText(), '翻译此页')
    await worker.evaluate(() => {
      globalThis.holdNative = true
      globalThis.releases = []
    })
    await popup.locator('#toggle').click()
    await page.bringToFront()
    await main.waitFor()
    assert.match(await main.innerText(), /先到译文/)
    assert.equal(await main.count(), 1)
    const partial = await stat()
    assert(partial.pending > 0 && partial.firstMs > 0)
    assert(!(await shimmering()).includes('main'))
    console.log(
      'PASS shimmer / only pending blocks / no loading toast or reflow / reduced motion / cleanup on preview, failure, cancellation and success',
    )
    await toggle()
    await worker.evaluate(() => {
      for (const fn of releases.splice(0)) fn()
    })
    assert.equal(await results.count(), 0)
    await toggle()
    await main.waitFor()
    assert.match(await main.innerText(), /先到译文/)
    await worker.evaluate(() => {
      globalThis.holdNative = false
      for (const fn of releases.splice(0)) fn()
    })
    const final = await translated()
    assert.match(await main.innerText(), /本机译文/)
    assert.equal(await main.count(), 1)
    assert.equal(final.translated, await results.count())
    assert.equal(final.tokens, final.requests * 321)
    assert.equal(final.usage.input, final.requests * 201)
    assert.equal(final.usage.cached, final.requests * 80)
    assert.equal(final.usage.output, final.requests * 120)
    await popup.bringToFront()
    await popup
      .locator('#tokens')
      .filter({ hasText: final.tokens.toLocaleString() + ' tokens' })
      .waitFor()
    assert.equal(await popup.locator('#status').innerText(), '已译 ' + final.translated + ' 段')
    assert.doesNotMatch(await popup.locator('body').innerText(), /·/)
    assert.equal(await popup.locator('#timing span').count(), 0)
    await popup.locator('summary').click()
    await popup.locator('#timing span').filter({ hasText: '缓存输入' }).waitFor()
    await popup.evaluate(async () => {
      await new Promise(requestAnimationFrame)
      await Promise.allSettled(
        document
          .getAnimations()
          .filter((a) => a.effect.getTiming().iterations !== Infinity)
          .map((a) => a.finished),
      )
    })
    console.log(
      'Expanded popup',
      await popup.locator('body').evaluate((el) => [el.scrollWidth, el.scrollHeight, el.clientWidth]),
    )
    await popup.locator('body').screenshot({ path: 'test-results/usage.png' })
    assert(
      await popup
        .locator('body')
        .evaluate((el) => el.scrollWidth <= el.clientWidth && el.scrollHeight <= 600),
    )
    await popup.locator('summary').click()
    await page.bringToFront()
    console.log('PASS early render / duplicate frames / abort / final reconciliation / usage')
    await toggle()
    await toggle()
    await main.waitFor()
    assert.ok((await translated()).hits > 0)
    await toggle()
    await page.evaluate(() => {
      document.querySelector('article').innerHTML = `
        <p id="audit">We trained a <a href="/audit">model organism of reward hacking</a> to reward hack.</p>
        <p id="install">Please install <code>libfoo</code> now.</p>
        <p>The other paragraph is complete.</p>`
    })
    await worker.evaluate(() => {
      globalThis.recovery = []
    })
    await toggle()
    const interrupted = await waitFor(
      (s) => s?.error?.includes('用量上限') && !s.pending,
      'Retry interrupted',
    )
    assert.equal(interrupted.translated, 2)
    assert.equal(interrupted.failed, 1)
    assert.equal(interrupted.repaired, 1)
    assert.equal(interrupted.retried, 1)
    assert.equal(interrupted.tokens, 321)
    assert.deepEqual(await worker.evaluate(() => recovery), [[1, 2, 3], [2]])
    const linked = page.locator('#audit [data-chengyi-result]')
    assert.equal(await linked.locator('a').getAttribute('href'), url + '/audit')
    assert.equal(await linked.locator('a').innerText(), '研究 reward hacking 的实验模型')
    assert.equal((await linked.innerText()).match(/reward hacking/g).length, 2)
    assert.equal(await page.locator('#install [data-chengyi-result]').count(), 0)
    await popup.reload()
    await popup.locator('summary').click()
    await popup.locator('#latency').click()
    await popup.locator('#metricNote').filter({ hasText: '修复 1 段' }).waitFor()
    assert.match(await popup.locator('#metricNote').innerText(), /补译 1 段/)
    assert(await popup.locator('#retry').isVisible())
    await page.bringToFront()
    await toggle()
    await toggle()
    const recovered = await waitFor((s) => s?.translated === 3 && !s.pending, 'Resume with cache')
    assert.equal(recovered.hits, 2)
    assert.equal(recovered.requests, 1)
    assert.equal(recovered.failed, 0)
    assert.deepEqual(await worker.evaluate(() => recovery), [[1, 2, 3], [2], [2]])
    assert.equal(await page.locator('#install [data-chengyi-result] code').innerText(), 'libfoo')
    await toggle()
    await worker.evaluate(() => {
      delete globalThis.recovery
    })
    await open(0)
    console.log('PASS local repair / failed retry / preserved cache / metrics / link and code integrity')
    await rpc({ action: 'rule', site, rule: 'auto' })
    await main.waitFor()
    await page.reload()
    await main.waitFor()
    await rpc({ action: 'rule', site, rule: 'never' })
    await assert.rejects(toggle(), /禁用/)
    await rpc({ action: 'rule', site, rule: 'manual' })
    await options.bringToFront()
    await choose('chatgptModel', 'Sol')
    await options.locator('#effort:enabled').waitFor()
    assert.deepEqual(await openMenu('effort'), ['Low', 'High'])
    await options.keyboard.press('ArrowDown')
    await options.keyboard.press('Enter')
    await options.locator('#effort:enabled').waitFor()
    await options.reload()
    await options.locator('#effort:enabled').waitFor()
    assert.equal(await options.locator('#effort').getAttribute('value'), 'high')
    assert.equal(await options.locator('#chatgptModel').getAttribute('value'), 'sol')
    await worker.evaluate(() => {
      globalThis.directCalls = []
      chrome.runtime.connectNative = () => {
        let send
        return {
          onDisconnect: { addListener() {} },
          onMessage: {
            addListener(fn) {
              send = fn
            },
          },
          disconnect() {},
          postMessage(msg) {
            directCalls.push(msg)
            const translations = msg.input.items.map((i) => ({ id: i.id, text: '套餐译文 ' + i.text }))
            send({ content: JSON.stringify({ translations }), tokens: 15 })
          },
        }
      }
    })
    await page.bringToFront()
    await toggle()
    const direct = await translated()
    assert.equal(direct.hits, 0)
    assert.match(await main.innerText(), /套餐译文/)
    assert(
      await worker.evaluate(
        () =>
          directCalls.length &&
          directCalls.every(
            (m) =>
              m.op === 'translateModel' &&
              m.model === 'sol' &&
              m.effort === 'high' &&
              m.account === 'fixture' &&
              !('key' in m),
          ),
      ),
    )
    await options.locator('#accountTools').click()
    await options.locator('#logout').click()
    await options.keyboard.press('Escape')
    assert.equal((await rpc({ action: 'info' })).settings.chatgptAccount, 'fixture')
    await options.locator('#logout').click()
    await options.locator('#confirmLogout').click()
    await options.locator('#accountResult').filter({ hasText: '已退出登录' }).waitFor()
    assert.equal((await stat()).active, false)
    await popup.reload()
    await popup.locator('#toggle').filter({ hasText: '连接 ChatGPT' }).waitFor()
    await options.locator('#login').click()
    await options.locator('#accountState').filter({ hasText: '使用中' }).waitFor()
    assert(!(await options.locator('#welcome').isVisible()))
    await options.evaluate(
      () => (globalThis.catalog = [{ id: 'other', name: 'Other', efforts: [], defaultEffort: '' }]),
    )
    await options.locator('#checkAccount').click()
    await options.locator('#chatgptModel:enabled').waitFor()
    assert.equal(await options.locator('#chatgptModel').getAttribute('value'), '')
    await assert.rejects(toggle(), /选择翻译模型/)
    await choose('chatgptModel', 'Other')
    await options.locator('#chatgptModel:enabled').waitFor()
    assert(await options.locator('#effort').isDisabled())
    assert.equal((await rpc({ action: 'info' })).settings.effort, '')
    assert.equal(await callCount(), apiCount)
    console.log(
      'PASS ChatGPT cancellation, consent, model access, direct request, model/effort cache isolation, logout and catalog changes',
    )
    console.log('PASS Astra default without a key / model defaults / switch / cache / automatic / never')
    // The extension folder and Chrome profile stay fixed during an in-place update.
    const previous = (await rpc({ action: 'info' })).settings
    assert.equal(previous.chatgptAccount, 'fixture')
    await context.close()
    const version = '65534.0.1'
    await writeFile(join(extension, 'manifest.json'), JSON.stringify({ ...manifest, version }))
    context = await launch()
    const updated =
      context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker', { timeout: 10000 }))
    assert.equal('chrome-extension://' + new URL(updated.url()).host, base)
    assert.equal(await updated.evaluate(() => chrome.runtime.getManifest().version), version)
    const settingsPage = context.pages()[0]
    await settingsPage.goto(base + '/options.html#reading')
    const after = await settingsPage.evaluate(async () => {
      const info = await chrome.runtime.sendMessage({ action: 'info' })
      return {
        settings: info.data.settings,
        welcome: (await chrome.storage.local.get('planWelcome')).planWelcome,
      }
    })
    assert.equal(after.welcome, true)
    for (const field of ['engine', 'chatgptAccount', 'chatgptModel', 'effort'])
      assert.equal(after.settings[field], previous[field])
    console.log(
      'PASS Chrome restart and in-place upgrade retain subscription account and model settings',
    )
  }
  assert.equal(errors.length, 0)
} finally {
  await context.close()
  server.close()
  await rm(extension, { recursive: true, force: true })
  await rm(profile, { recursive: true, force: true })
}
