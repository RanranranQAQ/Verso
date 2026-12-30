import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
try {
  const page = await browser.newPage({ viewport: { width: 940, height: 650 } })
  let progress
  const result = page.locator('#focus [data-chengyi-result]')
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  let changed = false
  await page.route('http://127.0.0.1/**', (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<style>body{margin:0 auto;width:620px;font:18px/1.6 Georgia}</style><article><h1>Routing</h1><div style="height:2700px"></div><p>Experts are selected by the router.</p><p id="focus">This approach ${changed ? 'decreases' : 'increases'} accuracy.</p><p>We compare results on a standard benchmark.</p><div style="height:1700px"></div></article>`,
    }),
  )
  async function open() {
    await page.goto('http://127.0.0.1/article')
    await page.evaluate((p) => {
      const original = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        const root = original.call(this, o)
        this.testRoot = root
        return root
      }
      const listeners = []
      window.emit = (m) => listeners.forEach((f) => f(m, {}, () => {}))
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: {
            addListener(f) {
              listeners.push(f)
            },
            removeListener() {},
          },
          sendMessage: async (m) => {
            let data
            if (m.action === 'preferences')
              data = {
                progress: p,
                authorized: true,
                remember: true,
                typography: { font: 'inherit', size: 100, line: 165, gap: 48, opacity: 100 },
              }
            if (m.action === 'position') window.position = m.value
            if (m.action === 'resume')
              window.emit({
                action: 'resume',
                full: p.full,
                display: { mode: 'dual', appearance: 'line' },
                terms: [],
              })
            if (m.action === 'batch')
              data = {
                translations: m.blocks.map((b) => ({ ...b, text: '译文 ' + b.text })),
                requests: 1,
                tokens: 0,
                hits: 0,
                cacheMs: 0,
                modelMs: 0,
              }
            if (m.action === 'explain') {
              if (m.kind === 'followup') window.question = JSON.parse(m.text)
              data = { text: '此方法指上一段的专家选择机制。', tokens: 1 }
            }
            return { data, ok: true }
          },
        },
      }
    }, progress)
    for (const s of ['reading-ui', 'research', 'paired', 'actions', 'content', 'dictionary'])
      await page.evaluate(await readFile('dist/' + s + '.js', 'utf8'))
  }
  await open()
  await page.evaluate(() => {
    document.querySelector('#focus').scrollIntoView({ block: 'start' })
    scrollBy(0, -64)
    window.versoHold = { target: document.querySelector('#focus') }
    emit({ action: 'paragraph', terms: [], display: { mode: 'dual', appearance: 'line' } })
  })
  await result.waitFor({ timeout: 2500 })
  await page.waitForFunction(() => window.position?.rows?.length === 1, null, { timeout: 2000 })
  progress = await page.evaluate(() => window.position)
  assert(progress.mark && progress.offset < 100)
  await open()
  await result.waitFor({ timeout: 2600 })
  assert(
    Math.abs(
      (await page.locator('#focus').evaluate((n) => n.getBoundingClientRect().top)) - progress.offset,
    ) < 2,
  )
  const toolbar = page.locator('[data-verse-tools]')
  await result.hover()
  await toolbar.waitFor({ timeout: 2000 })
  await toolbar.hover()
  await page.waitForTimeout(300)
  const click = async (s) => toolbar.evaluate((host, s) => host.testRoot.querySelector(s).click(), s)
  await click('nav button')
  await page.waitForTimeout(450)
  await click('.prompt button')
  await page.keyboard.insertText('this approach 指什么？')
  await page.keyboard.press('Enter')
  await page.waitForFunction(() => window.question, null, { timeout: 2000 })
  const q = await page.evaluate(() => question)
  assert(
    q.paragraph.includes('This approach') &&
      q.context.previous.includes('router') &&
      q.context.section === 'Routing',
  )
  await click('.pin')
  await page.waitForTimeout(300)
  await page.mouse.wheel(0, 450)
  await page.setViewportSize({ width: 340, height: 360 })
  await page.waitForTimeout(300)
  const rect = await toolbar.evaluate((host) =>
    host.testRoot.querySelector('header button:last-child').getBoundingClientRect().toJSON(),
  )
  assert(rect.x > 0 && rect.right <= 340 && rect.y > 0 && rect.bottom <= 360, JSON.stringify(rect))
  await page.mouse.click(rect.x + 10, rect.y + 8)
  await page.waitForTimeout(310)
  assert(await toolbar.evaluate((h) => !h.testRoot.querySelector('nav').inert))
  await page.setViewportSize({ width: 940, height: 650 })
  changed = true
  await open()
  await page.waitForTimeout(650)
  assert.equal(await result.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS exact scroll recovery, changed text rejected, this approach context, pinned discussion and keyboard-safe collapse',
  )
} finally {
  await browser.close()
}
