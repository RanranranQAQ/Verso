import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { cp, rm, mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { defaults } from '../src/shared.ts'
await mkdir('test-results', { recursive: true })
const dir = await mkdtemp(tmpdir() + '/verso-schedule-'),
  ext = dir + '/dist'
await cp('dist', ext, { recursive: true })
const manifest = JSON.parse(await readFile(ext + '/manifest.json', 'utf8'))
manifest.host_permissions = ['http://127.0.0.1/*']
await writeFile(ext + '/manifest.json', JSON.stringify(manifest))
const ctx = await chromium.launchPersistentContext(dir + '/profile', {
  headless: true,
  executablePath: process.env.VERSO_TEST_BROWSER,
  viewport: { width: 1280, height: 850 },
  args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
})
try {
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  const site = 'http://127.0.0.1'
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const errors = []
  ctx.on('weberror', (e) => errors.push(e.error().message))
  await worker.evaluate(async (settings) => {
    const apiBase = 'http://127.0.0.1/v1'
    await chrome.storage.local.set({
      settings: {
        ...settings,
        apiBase,
        apiModel: 'schedule-test',
        engine: 'api',
        cache: false,
        apiKeyId: 'unit',
        terms: [],
        hover: false,
        connectionVersion: 1,
      },
      key: { base: apiBase, id: 'unit', secret: 'sk-mock-testing' },
    })
    const original = globalThis.fetch.bind(globalThis)
    globalThis.calls = []
    globalThis.auto = false
    globalThis.fetch = async (url, init) => {
      if (url.startsWith(chrome.runtime.getURL('dictionary/'))) return original(url, init)
      if (url !== apiBase + '/chat/completions') throw Error('Unexpected test request')
      const { items } = JSON.parse(JSON.parse(init.body).messages[1].content)
      const row = { items, done: false, aborted: false }
      calls.push(row)
      if (!globalThis.auto)
        await new Promise((resolve, reject) => {
          row.go = resolve
          init.signal.addEventListener(
            'abort',
            () => {
              row.aborted = true
              reject(init.signal.reason)
            },
            { once: true },
          )
        })
      row.done = true
      const translations = items.map((i) => ({ id: i.id, text: '译文 ' + i.text }))
      return Response.json({ choices: [{ message: { content: JSON.stringify({ translations }) } }] })
    }
  }, defaults)
  await ctx.route(site + '/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Scheduling</title><style>body{margin:0;overflow-anchor:none}p{margin:0;height:24px;font:16px/24px sans-serif}</style><article>${Array.from({ length: 26 }, (_, i) => '<p id="p' + i + '">Here is a detailed discussion of topic ' + ([1, 8, 14].includes(i) ? 'shared' : i) + ' in the article.</p>').join('')}<div style="height:4900px"></div><p id="end">Destination at the end of the document.</p><div style="height:1600px"></div></article>`,
    }),
  )
  const options = ctx.pages()[0]
  await options.goto(worker.url().replace('background.js', 'options.html#reading'))
  const page = await ctx.newPage()
  page.setDefaultTimeout(4300)
  await page.goto(site + '/article')
  const tab = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id,
  )
  const rpc = async (action) =>
    options.evaluate(
      async (msg) => {
        const response = await chrome.runtime.sendMessage(msg)
        if (!response.ok) throw Error(response.error)
        return response.data
      },
      { action, tab },
    )
  const calls = () =>
    worker.evaluate(() =>
      globalThis.calls.map(({ items, done, aborted }) => ({
        texts: items.map((i) => i.text),
        done,
        aborted,
      })),
    )
  async function until(fn) {
    for (let i = 0; i < 100; i++) {
      if (await fn()) return
      await wait(45)
    }
    throw Error(JSON.stringify([await calls(), await rpc('status'), errors]))
  }
  await rpc('toggle')
  await until(async () => (await calls()).length === 3)
  const first = await calls()
  assert.equal(first.flatMap((r) => r.texts).filter((s) => s.includes('shared')).length, 1)
  assert.equal((await rpc('status')).pending, 3)
  const manual = worker.evaluate(async (tab) => {
    await chrome.scripting.executeScript({
      target: { tabId: tab },
      func: () => {
        globalThis.versoHold = { target: document.querySelector('#p24') }
      },
    })
    return chrome.tabs.sendMessage(tab, {
      action: 'paragraph',
      terms: [],
      display: { mode: 'dual', appearance: 'line' },
      engine: 'api',
      connectionVersion: 1,
    })
  }, tab)
  void manual.catch(() => {})
  await until(async () => (await rpc('status')).pending === 4)
  await wait(70)
  assert.equal((await calls()).length, 3)
  await worker.evaluate(() => globalThis.calls[0].go())
  await until(async () => (await calls()).length === 4)
  assert.match((await calls())[3].texts[0], /topic 24 /)
  await page.evaluate(() => scrollTo(0, 5350))
  await until(async () => (await calls()).filter((r) => r.aborted).length === 2)
  await until(async () => (await calls()).some((r) => r.texts[0].includes('Destination')))
  assert.equal((await calls())[3].aborted, false)
  await worker.evaluate(() => {
    globalThis.auto = true
    for (const r of calls) if (!r.done && !r.aborted) r.go()
  })
  assert.equal(await manual, '')
  await page.locator('#end [data-chengyi-result]').waitFor()
  await page.locator('#p24 [data-chengyi-result]').waitFor({ state: 'attached' })
  await until(async () => !(await rpc('status')).pending)
  assert.equal((await rpc('status')).failed, 0)
  assert.equal(
    await page
      .locator('p')
      .evaluateAll(
        (ps) => ps.flatMap((p) => p.getAnimations()).filter((a) => a.id === 'verso-shimmer').length,
      ),
    0,
  )
  await page.evaluate(() => scrollTo(0, 0))
  await until(async () => (await page.locator('p [data-chengyi-result]').count()) === 27)
  const state = await rpc('status')
  assert.equal(state.failed, 0)
  assert(!state.error)
  assert.equal(state.requests, (await calls()).length)
  assert.equal(state.lookups, 0)
  assert(state.estimated > state.estimatedInput && state.estimatedInput > 0)
  assert.equal(state.tokens, 0)
  assert(state.busyMs > 0 && state.modelMs > state.busyMs)
  await wait(170)
  assert.equal((await rpc('status')).busyMs, state.busyMs)
  assert.equal((await calls()).flatMap((r) => r.texts).filter((s) => s.includes('topic 24 ')).length, 1)
  await rpc('toggle')
  await worker.evaluate(async () => {
    const { settings } = await chrome.storage.local.get('settings')
    await chrome.storage.local.set({ settings: { ...settings, cache: true } })
  })
  await rpc('toggle')
  await until(async () => {
    const s = await rpc('status')
    return s.translated >= 26 && !s.pending
  })
  const cold = await rpc('status')
  assert.equal(cold.lookups, 26)
  assert(cold.requests > 0)
  await rpc('toggle')
  await rpc('toggle')
  await until(async () => {
    const s = await rpc('status')
    return s.translated >= 26 && !s.pending
  })
  const warm = await rpc('status')
  assert.equal(warm.lookups, 26)
  assert.equal(warm.cacheHits, 26)
  assert.equal(warm.requests, 0)
  assert.equal(warm.estimated, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS three busy slots, cross-batch dedup, manual priority, stale network abort, shimmer cleanup and scroll back',
  )
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
