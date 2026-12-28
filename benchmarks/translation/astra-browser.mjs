import { chromium } from 'playwright'
import { mkdtemp, mkdir, rm, cp, readFile, writeFile, realpath } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir, tmpdir } from 'node:os'
import assert from 'node:assert/strict'
// Opt-in only. Uses a temporary profile with an interactive subscription login.
import { install, extensionId } from '../../scripts/install-native.mjs'
import { alignmentSample } from './alignment-sample.mjs'
if (!process.argv.includes('--live')) throw Error('该测试会使用 ChatGPT 套餐额度，请显式指定 --live。')
const testTerms = process.argv.includes('--terms')
const content = testTerms ? '' : await alignmentSample()
const title = testTerms ? 'LLM rollout training' : content.match(/<title>(.*?)<\/title>/)[1]
await mkdir('test-results', { recursive: true })
const pfx = 'test-results/' + (testTerms ? 'technical-terms' : 'astra-article') + '-' + Date.now()
const profile = await mkdtemp(join(tmpdir(), 'chengyi-browser-'))
let ctx
try {
  const ext = join(await realpath(profile), 'extension')
  await cp(resolve('dist'), ext, { recursive: true })
  const mf = JSON.parse(await readFile(join(ext, 'manifest.json')))
  mf.host_permissions.push('http://127.0.0.1/*')
  await writeFile(join(ext, 'manifest.json'), JSON.stringify(mf))
  const installed = await install({
    id: await extensionId(ext),
    installRoot: join(profile, 'host'),
    chromeRoot: profile,
  })
  const env = {
    HOME: homedir(),
    USER: process.env.USER,
    PATH: '/usr/bin:/bin:/usr/sbin:/sbin',
    TMPDIR: tmpdir(),
    LANG: 'en_US.UTF-8',
  }
  ctx = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: false,
    env,
    viewport: { width: 1600, height: 1640 },
    args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
  })
  const sw = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  const base = 'chrome-extension://' + new URL(sw.url()).host + '/'
  assert.deepEqual(installed.allowed_origins, [base])
  const ui = ctx.pages()[0]
  await ui.goto(base + 'options.html')
  await ui.locator('#engine:enabled').waitFor({ timeout: 5000 })
  assert.equal(await ui.locator('#engine').getAttribute('value'), 'chatgpt')
  console.log('请在临时浏览器中登录 ChatGPT 并确认模型为 GPT-6.3-Astra Medium。')
  await ui.locator('#accountState').filter({ hasText: '使用中' }).waitFor({ timeout: 600000 })
  await ui.locator('#welcome button').click()
  assert.equal(await ui.locator('#chatgptModel').getAttribute('value'), 'gpt-6.3-astra')
  assert.equal(await ui.locator('#effort').getAttribute('value'), 'medium')
  const page = await ctx.newPage()
  const data = testTerms
    ? '<article><p id="T1">The tokenizer splits a prompt into tokens. Each token has a logit, and the model records logprobs. We store the KV cache on each worker.</p><p id="T2">In reinforcement learning, we observed reward hacking after 120 microbatches. The trainer detached the learner during the run. The reward-hacking model received a higher reward.</p><p id="T3">The 4,096-token context window includes input tokens and output tokens. The token budget excludes cached tokens. The KV-cache stores previous keys and values.</p><p id="T4">After the prompt is tokenized and the tokens are embedded, the resulting vectors pass through the decoder layers.</p></article>'
    : content.slice(content.indexOf('<article>'))
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><title>${title} · astra1</title>
<style>body{font:14px/1.48 system-ui;margin:18px auto;max-width:1460px;color:#18382e;padding:0 16px}nav{display:flex;gap:18px;align-items:center;padding:8px 0;background:white;border-bottom:1px solid #c8ded7}output{margin-left:auto} article{font:13px/1.4 system-ui;columns:2;column-gap:2.2em}article p{break-inside:avoid;margin:0 0 .8em}p:before{content:attr(id);color:#0a735c;margin-right:9px;font-weight:bold}</style>
<body><nav translate="no">澄译 · astra1</nav>${data}</body></html>`
  await page.route('http://127.0.0.1:8784/astra1', (r) =>
    r.fulfill({ contentType: 'text/html; charset=utf-8', body: html }),
  )
  await page.goto('http://127.0.0.1:8784/astra1')
  await page.evaluate(() => {
    const rows = [...document.querySelectorAll('article p')]
    window.stamps = {}
    const observer = new MutationObserver(() => {
      const now = performance.now()
      rows.forEach((p) => {
        if (p.querySelector('[data-chengyi-result]')) window.stamps[p.id] ??= now
      })
    })
    rows.forEach((p) => observer.observe(p, { childList: true }))
  })
  await page.bringToFront()
  const granted = await ui.evaluate(async () =>
    chrome.permissions.contains({ origins: ['http://127.0.0.1/*'] }),
  )
  assert(granted)
  const tab = await sw.evaluate(
    async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id,
  )
  const rpc = async (action) => {
    const r = await ui.evaluate((m) => chrome.runtime.sendMessage(m), { action, tab })
    assert(r.ok, r.error)
    return r.data
  }
  const info = await rpc('info')
  console.log(ctx.browser().version(), base, info.settings.engine, info.settings.terms.length, info.key)

  assert.equal(info.settings.engine, 'chatgpt')
  assert.equal(info.key, 'none')
  const count = testTerms ? 4 : 10
  const results = []
  for (const pass of ['cold', 'warm']) {
    await page.evaluate(() => (window.stamps = {}))
    const before = Date.now()
    await rpc('toggle')
    let s,
      mark = '',
      sawStream = false
    while (Date.now() - before < 115000) {
      await new Promise((r) => setTimeout(r, 110))
      s = await rpc('status')
      const tick = JSON.stringify([s.pending, s.translated, s.failed, s.error])
      if (tick !== mark) {
        mark = tick
        console.log(pass, Date.now() - before, mark)
      }
      if (s.error || s.failed || (!s.pending && s.translated)) break
      if (s.pending && s.translated > 0 && s.translated < count) sawStream = true
    }
    const end = Date.now() - before
    const records = await page.evaluate(() =>
      [...document.querySelectorAll('article p')].map((p) => {
        const r = p.querySelector(':scope > [data-chengyi-result]')
        return {
          id: p.id,
          ms: window.stamps[p.id] - Math.min(...Object.values(window.stamps)),
          count: p.querySelectorAll('[data-chengyi-result]').length,
          text: r?.textContent,
          marks: r ? [...r.querySelectorAll('a,strong,em')].map((e) => [e.tagName, e.textContent]) : [],
        }
      }),
    )
    const rows = records.map((v) => v.text)
    const allShownMs = s.firstMs + Math.max(...records.map((r) => r.ms))
    const out = { pass, stats: s, allShownMs, end, sawStream, records }
    console.log(JSON.stringify({ s, allShownMs, end, sawStream }))
    results.push(out)
    await writeFile(pfx + '.json', JSON.stringify(results, null, 2))
    if (pass === 'cold') await page.screenshot({ path: pfx + '.png', fullPage: true })
    assert.equal(s.error, '')
    assert.equal(s.failed, 0)
    assert.equal(s.translated, count)
    assert(records.every((r) => r.count === 1 && /[\u4e00-\u9fff]/.test(r.text)))
    if (pass === 'warm') {
      assert.equal(s.requests, 0)
      assert.equal(s.hits, count)
      assert.deepEqual(
        rows,
        results[0].records.map((r) => r.text),
      )
    } else {
      assert(sawStream)
      assert.equal(s.requests, 1)
      assert.equal(s.usage.input + s.usage.output, s.tokens)
    }
    if (testTerms) {
      assert.doesNotMatch(rows.join(' '), /词元|奖励投机/)
      assert.match(rows[3], /\btokens\b/i)
      for (const term of [
        'token',
        'tokens',
        'tokenizer',
        'reward hacking',
        'reward-hacking',
        'logit',
        'logprobs',
        'KV cache',
        'KV-cache',
      ])
        assert(rows.join(' ').toLowerCase().includes(term.toLowerCase()), term)
    } else {
      assert.match(rows[0], /中途|途中|中间某/)
      assert.doesNotMatch(rows[0], /一半|中点/)
      assert.match(rows[1], /0\.72.*0\.62/)
      assert.match(rows[5], /reward hacking/)
      assert.doesNotMatch(rows[5], /模式生物|奖励投机/)
    }
    await rpc('toggle')
    assert.equal(await page.locator('[data-chengyi-result]').count(), 0)
  }
} finally {
  if (ctx) {
    const ui = ctx.pages().find((page) => page.url().endsWith('/options.html'))
    if (
      await ui
        ?.locator('#logout')
        .isVisible()
        .catch(() => false)
    ) {
      await ui
        .locator('#logout')
        .click({ timeout: 3000 })
        .catch(() => {})
      await ui
        .locator('#login')
        .waitFor({ timeout: 15000 })
        .catch(() => {})
    }
    await ctx.close()
  }
  await rm(profile, { force: true, recursive: true })
}
