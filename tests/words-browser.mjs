import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { wordGlosses } from '../src/lexicon.ts'
globalThis.chrome = {
  runtime: {
    getURL: (path) => 'data:application/gzip;base64,' + readFileSync('dist/' + path).toString('base64'),
  },
}
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: dark ? { width: 385, height: 820 } : { width: 960, height: 545 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) => r.abort())
    await page.exposeFunction('glosses', wordGlosses)
    await page.setContent(`<!doctype html><style>body{background:${dark ? '#232225;color:#f6f4ee' : '#fff;color:#24222a'};margin:4.5vw auto;width:88vw;max-width:730px;font:19px/1.6 Georgia}h2{font-size:24px;margin:0 0 20px}p{margin:0 0 23px}span[data-chengyi-result]{display:block;margin-top:9px;font:16px/1.75 system-ui}strong{font-weight:550}code{font-size:13px}</style>
 <article><h2>3.2　Attention and inference</h2>
 <p id="row">The <strong>neural</strong> network reduces latency by 3.5%. We measure the temperature of each device.<span data-chengyi-result="inline">这套神经网络将延迟降低了 3.5%。我们测量每台设备的温度。</span></p>
 <p id="next">The <b>gate</b> directs requests to the appropriate expert. A model can teach a second model.<span data-chengyi-result="inline">路由门（gate）将请求分配给合适的专家。一个模型可以教另一个模型。</span></p>
 <p id="mask">Check <code>secretValue</code> before training.<span hidden>private</span><span data-chengyi-result="inline">训练前检查 <code>secretValue</code>。</span></p></article>`)
    await page.evaluate(() => {
      window.calls = []
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          sendMessage: async (m) => {
            calls.push(m)
            if (m.action === 'wordPairs') {
              const data = await glosses(m.words)
              if (m.words.includes('temperature')) await new Promise((done) => (window.release = done))
              return { ok: true, data }
            }
            return { ok: true }
          },
        },
      }
    })
    for (const name of ['reading-ui', 'research', 'paired'])
      await page.evaluate(await readFile('dist/' + name + '.js', 'utf8'))
    await page.evaluate(() => {
      versoResearch.installStyle()
      const rules = [{ source: 'gate', target: '路由门', bilingual: true }]
      window.reader = new versoPaired(
        new Map(
          [...document.querySelectorAll('p')].map((n) => [n, n.querySelector('[data-chengyi-result]')]),
        ),
        new versoResearch.WordHover(() => rules),
      )
    })
    const hover = async (selector, text) => {
      const pos = await page.locator(selector).evaluate((el, str) => {
        const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        while (w.nextNode()) {
          const n = w.currentNode,
            k = n.data.indexOf(str)
          if (k < 0) continue
          const r = new Range()
          r.setStart(n, k)
          r.setEnd(n, k + str.length)
          const rect = r.getClientRects()[0]
          return [rect.left + rect.width / 2, rect.top + rect.height / 2]
        }
      }, text)
      await page.mouse.move(...pos)
      await page.waitForTimeout(65)
      return pos
    }
    const selected = async (key = 'verso-word') =>
      page.evaluate((id) => [...(CSS.highlights.get(id) || [])].map((r) => r.toString()), key)
    const html = await page.locator('article').innerHTML()
    await hover('#row strong', 'neural')
    assert.deepEqual(await selected(), ['neural network', '神经网络'])
    await page.screenshot({ path: 'test-results/words-' + (dark ? 'dark' : 'light') + '.png' })
    const pos = await hover('#row span', '神经')
    assert.deepEqual(await selected(), ['neural network', '神经网络'])
    await page.mouse.click(...pos)
    await hover('#row', 'latency')
    assert.deepEqual(await selected(), ['neural network', '神经网络'])
    await page.keyboard.press('Escape')
    assert.deepEqual(await selected(), [])
    await hover('#row span', '降低')
    assert.deepEqual(await selected(), ['reduces', '降低'])
    await hover('#row', 'temperature')
    await page.waitForFunction(() => window.release, undefined, { timeout: 5000 })
    await hover('#next', 'gate')
    await page.evaluate(() => release())
    await page.waitForTimeout(100)
    assert.deepEqual(await selected(), ['gate', '路由门（gate）'])
    await hover('#row span', '温度')
    assert.deepEqual(await selected(), ['temperature', '温度'])
    await hover('#next', 'model')
    assert.deepEqual(await selected(), [])
    assert.equal((await selected('verso-paired-reading')).length, 2)
    await hover('#mask > code', 'secretValue')
    await page.waitForTimeout(220)
    assert.deepEqual(await selected(), [])
    assert.equal(await page.locator('article').innerHTML(), html)
    const calls = await page.evaluate(() => calls)
    assert(calls.every((m) => m.action === 'wordPairs'))
    assert.doesNotMatch(JSON.stringify(calls), /private|secretvalue/i)
    await page.evaluate(() => reader.stop())
    assert.deepEqual(await selected('verso-paired-reading'), [])
    assert.deepEqual(errors, [])
    console.log(
      'PASS linked phrase across tags, both directions, click lock, deferred ECDICT, exact glossary, ambiguity, shielded code and cleanup',
      dark,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
