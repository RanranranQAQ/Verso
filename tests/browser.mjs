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
      const { items } = JSON.parse(body.messages[1].content)
      const translations = items
        .map((i) => ({
          id: i.id,
          text: i.text.startsWith('We replay a real session.')
            ? '我们回放一段真实会话。模型只能看到前 50 个 ⟦T0⟧。接下来，它会继续对话。另一个模型负责给回答打分。'
            : '译文 ' + i.text,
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
      if (new URL(url).hostname !== '127.0.0.1') throw Error('Unexpected URL')
      if (url.endsWith('/models')) return realFetch(url, init)
      if (!url.endsWith('/v1/chat/completions')) throw Error('Unexpected path')
      const body = JSON.parse(init.body)
      const request = JSON.parse(body.messages[1].content)
      const { items } = request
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
  assert.equal(await options.locator('[role=combobox]').count(), 7)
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
  await options.screenshot({ path: 'test-results/settings.png' })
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
  await options.locator('a[href="#reading"]').click()
  await options.locator('#shortcut').waitFor()
  assert.equal(await options.locator('#hover').isChecked(), false)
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
  assert(await options.locator('#appearance-list').isHidden())
  assert.match(await options.locator('#keys').innerText(), /当前快捷键/)
  await options.locator('a[href="#terms"]').click()
  await options.locator('#rows input').first().waitFor()
  assert.equal(await options.locator('#terms select').count(), 0)
  assert((await options.locator('#style').inputValue()).includes('术语一致'))
  await options.locator('#toast').waitFor({ state: 'hidden' })
  await options.screenshot({ path: 'test-results/terms.png' })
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
  if (perf) {
    if (hoverBenchmark) await rpc({ action: 'save', patch: { hover: true } })
    const measurements = []
    for (let i = 0; i < 6; i++) {
      if (!(i % 2)) await rpc({ action: 'clear' })
      await toggle()
      await waitFor((s) => s?.scanned >= 5010 && !s.pending && s.translated, 'Long page scan')
      await page.waitForTimeout(190)
      const s = await stat()
      assert(s.translated < 60 && s.requests <= 5 && s.peakPending <= 2)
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
    await options.locator('a[href="#reading"]').click()
    await choose('appearance', '侧边线')
    await options.locator('#hover').check()
    await options.locator('#saveReading').click()
    await options.locator('#toast').filter({ hasText: '阅读偏好已保存' }).waitFor()
    assert.equal((await rpc({ action: 'info' })).settings.hover, true)
    await options.locator('a[href="#terms"]').click()
    await page.bringToFront()
    const pair = await hoverWord(page, '#main > a', 'baseline')
    assert.equal(pair.length, 2)
    assert(pair.every((line) => line.includes('advantage') && line.includes('get_value()')))
    assert.deepEqual(await hoverWord(page, '#main [data-chengyi-result] strong', 'advantage'), pair)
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
    await options.locator('#style').fill('临时规则')
    await options.locator('#resetStyle').click()
    assert((await options.locator('#style').inputValue()).includes('术语一致'))
    await options.locator('#style').fill('原样保留专业缩写，采用简洁的表达。')
    await options.locator('#add').click()
    await options.locator('#rows .grid:last-child input').first().fill('baseline')
    await options.locator('#rows .grid:last-child input').last().fill('基线')
    await options.locator('#saveTerms').click()
    await waitFor((s) => !s?.active, 'Stop after glossary update')
    await page.bringToFront()
    await toggle()
    await main.waitFor()
    assert((await main.innerText()).includes('基线'))
    assert.equal((await translated()).hits, 0)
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
    await worker.evaluate(() => (globalThis.fail = 401))
    await toggle()
    await waitFor((s) => s?.error.includes('API Key'), 'Auth error')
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
    await toggle()
    await page.waitForTimeout(400)
    assert.equal(await results.count(), 0)
    console.log('PASS API error / manual retry / cancel in flight')
    await worker.evaluate(() => (globalThis.delay = 15))
    await open(1000)
    await page.locator('#n750').scrollIntoViewIfNeeded()
    await toggle()
    await page.locator('#n750 [data-chengyi-result]').waitFor()
    assert.equal(await main.count(), 0)
    assert((await results.count()) < 60)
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
    const settings = (await rpc({ action: 'info' })).settings
    assert(!('profile' in settings))
    assert(settings.terms.every((t) => !('scope' in t)))
    assert.equal(settings.style, '原样保留专业缩写，采用简洁的表达。')
    assert((await second.locator('#main [data-chengyi-result]').innerText()).includes('基线'))
    const prompts = await worker.evaluate(() => globalThis.prompts)
    const firstCustom = prompts.findIndex((p) => p.includes(settings.style))
    assert(firstCustom > 0 && prompts.slice(firstCustom).every((p) => p.includes(settings.style)))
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
            nativeCalls++
            if (
              msg.op !== 'translateModel' ||
              msg.model !== 'gpt-6.3-astra' ||
              msg.effort !== 'medium' ||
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
    assert.deepEqual(await openMenu('account'), ['reader@example.org', '添加其他账号或工作区'])
    await options.keyboard.press('Tab')
    assert(await options.locator('#account-list').isHidden())
    await options.locator('#toast').waitFor({ state: 'hidden' })
    await options.screenshot({ path: 'test-results/account-ready.png' })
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
    assert.equal(await popup.locator('#connection').innerText(), 'GPT-6.3-Astra-medium')
    assert.equal(await popup.locator('#toggle').innerText(), '翻译此页')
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
    await popup.getByText('缓存输入').waitFor()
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
    await popup.getByText('本地修复段数').waitFor()
    await popup.getByText('自动补译段数').waitFor()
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
    await options.locator('#logout').click()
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
