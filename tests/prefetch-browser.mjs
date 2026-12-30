import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
try {
  const bundles = await Promise.all(
    ['reading-ui', 'research', 'paired', 'actions', 'content'].map((name) =>
      readFile((process.env.VERSO_PREFETCH_DIR || 'dist') + '/' + name + '.js', 'utf8'),
    ),
  )
  for (const [ms, requests, expected] of [
    [120, 1, false],
    [1500, 1, true],
    [1500, 0, false],
    [1500, 2, false],
  ]) {
    const page = await browser.newPage({ viewport: { width: 940, height: 650 } })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('http://127.0.0.1/**', (route) =>
      route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><style>body{margin:0;height:6000px}p{margin:0;position:absolute;left:20px;width:700px}</style><article>
    <p style="top:180px" id="a">Visible first paragraph in the article.</p>
    <p style="top:1250px" id="b">Predicted next section for a slow response.</p>
    <p style="top:1500px" id="c">Distant section beyond the prefetch window.</p>
    <p style="top:4100px" id="d">Destination after a rapid change of chapters.</p>
    </article>`,
      }),
    )
    await page.goto('http://127.0.0.1/reading')
    await page.evaluate(
      ({ ms, requests }) => {
        window.calls = []
        const listeners = []
        window.start = () =>
          listeners.forEach((fn) =>
            fn(
              { action: 'start', terms: [], display: { mode: 'dual', appearance: 'line' } },
              {},
              () => {},
            ),
          )
        window.chrome = {
          runtime: {
            id: 'test',
            onMessage: {
              addListener(fn) {
                listeners.push(fn)
              },
              removeListener() {},
            },
            async sendMessage(m) {
              if (m.action === 'preferences') return { ok: true, data: { remember: false } }
              if (m.action !== 'batch') return { ok: true }
              window.calls.push(...m.blocks.map((b) => b.text))
              return {
                ok: true,
                data: {
                  requests,
                  cacheMs: 0,
                  hits: requests ? 0 : 1,
                  tokens: 0,
                  modelMs: ms,
                  translations: m.blocks.map((b) => ({ ...b, text: '译文' })),
                },
              }
            },
          },
        }
      },
      { ms, requests },
    )
    for (const script of bundles) await page.evaluate(script)
    await page.evaluate(() => window.start())
    const result = (id) => page.locator('#' + id + ' [data-chengyi-result]')
    await result('a').waitFor({ timeout: 2500 })
    await page.waitForTimeout(180)
    assert.equal(await result('b').count(), 0)
    await page.evaluate(() => window.scrollTo(0, 70))
    await page.waitForTimeout(300)
    assert.equal(await result('b').count(), Number(expected), JSON.stringify({ ms, requests }))
    assert.equal(await result('c').count(), 0)
    await page.evaluate(() => window.scrollTo(0, 4000))
    await result('d').waitFor({ timeout: 2700 })
    assert(!(await page.evaluate(() => calls.some((s) => s.includes('Distant')))))
    assert.deepEqual(errors, [])
    await page.close()
  }
  console.log(
    'PASS same scroll at different model latency, cache and retries excluded, jump destination only',
  )
} finally {
  await browser.close()
}
