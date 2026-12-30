import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
import { mkdir } from 'node:fs/promises'
import { defaults } from '../src/shared.ts'
await mkdir('test-results', { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({
      viewport: { width: 348, height: 600 },
      colorScheme,
      reducedMotion: colorScheme === 'light' ? 'no-preference' : 'reduce',
      deviceScaleFactor: 2,
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(4200)
    await page.addInitScript((settings) => {
      const info = {
        settings: { ...settings, chatgptAccount: 'test', chatgptModel: 'GPT-6.1-Sol' },
        key: 'local',
      }
      window.state = {
        active: true,
        single: false,
        translated: 36,
        requests: 6,
        tokens: 2431,
        firstMs: 437,
        modelMs: 7120,
        busyMs: 3690,
        scanned: 193,
        scanMs: 2.4,
        maxScanMs: 1.2,
        prepareMs: 8,
        renderMs: 23,
        cacheMs: 17,
        lookups: 36,
        cacheHits: 15,
        hits: 15,
        mode: 'dual',
        repaired: 2,
        retried: 1,
        shared: 2,
        usage: { input: 1561, cached: 530, output: 870, reasoning: 126 },
      }
      const scenario = location.hash.slice(1)
      if (scenario === 'home' || scenario === 'long' || scenario === 'setup') state.active = false
      if (scenario === 'home') Object.assign(info.settings, { speed: 'ultrafast', speedEffort: 'low' })
      if (scenario === 'setup') info.settings.chatgptAccount = ''
      if (scenario === 'long') {
        info.settings.engine = 'api'
        info.settings.apiModel =
          'research-cluster/long-name-v7.3-custom-edition-with-version-information'
      }
      if (scenario === 'busy') state.pending = 2
      if (scenario === 'failed')
        Object.assign(state, { error: '已达到 ChatGPT 用量上限，请稍后重试。', failed: 3 })
      window.chrome = {
        commands: {
          getAll: async () => [
            { name: 'toggle', shortcut: scenario === 'long' ? 'Ctrl+Shift+U' : '⌥A' },
          ],
        },
        tabs: {
          query: async () => [
            {
              id: 123,
              url:
                scenario === 'long'
                  ? 'https://very.long.hostname.letters.and.details.example.com/'
                  : 'https://arxiv.org/html/article',
            },
          ],
          create: async (obj) => (window.target = obj.url),
        },
        runtime: {
          getURL: (p) => p,
          sendMessage: async (m) => ({ ok: true, data: m.action === 'info' ? info : window.state }),
        },
      }
    }, defaults)
    await page.goto(pathToFileURL(resolve('dist/popup.html')).href)
    const summary = page.locator('summary')
    await summary.waitFor()
    let baseline
    const shot = async (name) => {
      await page.waitForTimeout(330)
      const size = await page.locator('body').evaluate((b) => [b.scrollWidth, b.scrollHeight])
      baseline ??= size[1]
      assert.equal(size[1], baseline, 'changing tabs should not move other controls')
      await page
        .locator('body')
        .screenshot({ path: 'test-results/metrics-' + name + '-' + colorScheme + '.png' })
      assert(size[0] <= 348 && size[1] <= 600)
    }
    const capture = async (name) => {
      await page.mouse.move(3, 3)
      await page.waitForTimeout(290)
      const size = await page.locator('body').evaluate((el) => [el.scrollWidth, el.scrollHeight])
      await page
        .locator('body')
        .screenshot({ path: 'test-results/popup-' + name + '-' + colorScheme + '.png' })
      assert(size[0] <= 348 && size[1] <= 600)
    }
    await capture('active')
    const anchor = (await summary.boundingBox()).y
    await summary.press('Enter')
    await page.locator('#timing span').first().waitFor()
    assert.equal(await page.locator('#hitRate').textContent(), '41.7%')
    await shot('usage')
    assert.equal((await summary.boundingBox()).y, anchor)
    await page.locator('#latency').click()
    await shot('time')
    assert.match(await page.locator('#timing').innerText(), /3.69 s/)
    await summary.evaluate((el) => {
      el.click()
      el.click()
    })
    await page.waitForTimeout(280)
    assert(await page.locator('#metrics').evaluate((el) => el.open && !el.classList.contains('closing')))
    await page.locator('#amount').click()
    await page.evaluate(() =>
      Object.assign(state, {
        tokens: 0,
        estimated: 2700,
        estimatedInput: 1988,
        lookups: 0,
        cacheHits: 0,
        usage: undefined,
      }),
    )
    await page.locator('#tokens').filter({ hasText: '约' }).waitFor()
    assert.equal(await page.locator('#hitRate').textContent(), '—')
    await shot('estimate')
    await summary.click()
    await page.locator('#timing').waitFor({ state: 'hidden' })
    for (const scenario of ['home', 'long', 'setup', 'busy', 'failed']) {
      await page.goto(pathToFileURL(resolve('dist/popup.html')).href + '?s=' + scenario + '#' + scenario)
      await page.locator('#toggle:enabled').waitFor()
      if (scenario === 'home') {
        assert.equal(await page.locator('#modelEffort').innerText(), 'UltraFast')
        await page.locator('#modelLink').click()
        assert.equal(await page.evaluate(() => window.target), 'options.html#connection')
        assert.equal(await page.locator('#toggleKey').innerText(), '⌥ A')
      }
      if (scenario === 'setup') assert(await page.locator('#toggleKey').isHidden())
      if (scenario === 'long')
        assert(await page.locator('#policy > span').evaluate((el) => el.scrollWidth <= el.clientWidth))
      await capture(scenario)
      if (scenario === 'failed') {
        const position = (await summary.boundingBox()).y
        await summary.click()
        await capture('error-metrics')
        assert.equal((await summary.boundingBox()).y, position)
        assert(await page.locator('#manageUsage').isVisible())
        await page.evaluate(() => (state.error += '请检查账户信息。'.repeat(30)))
        await page.locator('#error').filter({ hasText: '账户信息' }).waitFor()
        await page.locator('#latency').click()
        await capture('error-long')
        assert(
          await page
            .locator('#error')
            .evaluate(
              (el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === 'auto',
            ),
        )
      }
    }
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log(
    'PASS popup verified counts and estimates, overlap timing and cache denominator, reversal, dark and reduced',
  )
} finally {
  await browser.close()
}
