import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: dark ? { width: 370, height: 745 } : { width: 1140, height: 800 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(3200)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) => r.abort())
    await page.setContent(`<!doctype html><style>body{margin:5vw;background:${dark ? '#242326;color:#fff' : '#fff;color:#272324'};font:19px/1.6 Georgia}article{max-width:595px}figure{margin:30px 0}figcaption{font-size:16px}a{color:#983853}h2{font-size:29px}#plot{height:95px;border-radius:12px;display:grid;place-items:center;background:#97827614;color:#80536b;font:20px math}</style>
  <article><h2>3.2　Scaled Dot-Product Attention</h2>
  <p id="a">The score is scaled by the square root of the key dimension. See <a href="#fig">Figure 2</a> and <a href="#eq">Eq. (1)</a>.<span hidden>PRIVATE</span></p>
  <figure id="fig"><div id="plot">QKᵀ → Scale → Softmax → V</div><figcaption>Figure 2. Scaled dot-product attention.</figcaption></figure>
  <p>Scaling may help control the variance.</p><p>There is no accuracy result for this ablation.</p>
  <div style="height:970px"></div>
  <p id="b">Keys and queries have the same dimension.</p>
  <div id="eq" class="ltx_equation"><math alttext="QK^T"><mi>Q</mi><msup><mi>K</mi><mi>T</mi></msup></math></div>
  <div style="height:970px"></div></article>`)
    await page.evaluate(() => {
      const orig = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = orig.call(this, o))
      }
      window.calls = []
      window.chrome = {
        runtime: {
          id: 'example',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            if (m.action === 'study') {
              calls.push(m)
              const idx = JSON.parse(m.text).blocks.find((b) => b.text.includes('Keys and queries')).id
              return {
                ok: true,
                data: {
                  text: [
                    '1|将分数除以键向量维度的平方根。|原文|The score is scaled by the square root of the key dimension.',
                    '3|缩放可能有助于控制方差。|推断|Scaling may help control the variance.',
                    '4|这项消融是否提高了准确率，文中未给出数据。|未说明|-',
                    idx + '|键和查询的维度相同。|原文|Keys and queries have the same dimension.',
                    '4|无法核对这项说法。|原文|The model improved by 8 percent.',
                    '999|不可显示|原文|PRIVATE',
                  ].join('\n'),
                },
              }
            }
            return { ok: true }
          },
        },
      }
    })
    for (const script of ['reading-ui', 'research', 'desk'])
      await page.evaluate(await readFile('dist/' + script + '.js', 'utf8'))
    const host = page.locator('[data-verse-layer="文章研读"]')
    const run = (sel, action = 'click') =>
      host.evaluate(
        (el, [s, a]) => {
          const e = el.testRoot.querySelector(s)
          if (a === 'point') {
            const r = e.getBoundingClientRect()
            return [r.left + r.width / 2, r.top + r.height / 2]
          }
          if (a === 'text') return e.innerText
          if (a === 'height') return e.offsetHeight
          if (a === 'focus') return e.focus({ preventScroll: true })
          e.click()
        },
        [sel, action],
      )
    const wait = () => page.waitForTimeout(dark ? 60 : 420)
    await run('.tabs button:nth-child(3)')
    await run('.panel:not([hidden]) button.primary')
    await wait()
    const result = await run('.panel:not([hidden])', 'text')
    assert.match(result, /模型推断/)
    assert.match(result, /未匹配原句/)
    assert.match(result, /原文未说明/)
    assert.doesNotMatch(result, /不可显示|PRIVATE|8 percent/)
    const row = '.summary-point:first-child'
    const b = row + ' button.jump'
    await page.mouse.move(...(await run(b, 'point')))
    await wait()
    assert.match(await run(row, 'text'), /score is scaled/)
    assert.match(await run(row, 'text'), /3.2/)
    assert.match(await run(row, 'text'), /图 2/)
    assert.match(await run(row, 'text'), /公式 1/)
    await page.screenshot({ path: 'test-results/evidence-' + (dark ? 'dark' : 'light') + '.png' })
    await page.mouse.move(1, 1)
    await page.waitForTimeout(460)
    assert.equal(await run(row + ' .peek-source', 'height'), 0)
    const target = '.summary-point:nth-child(4) button.jump'
    const y = await page.evaluate(() => scrollY)
    await run(target, 'focus')
    await page.keyboard.press('Enter')
    await wait()
    assert((await page.evaluate(() => scrollY)) > 700)
    assert.match(await run(target, 'text'), /返回原处/)
    await page.keyboard.press('Enter')
    await wait()
    assert.equal(await page.evaluate(() => scrollY), y)
    await run(row + ' button.jump:nth-of-type(3)')
    assert((await page.evaluate(() => scrollY)) > 700)
    await run(row + ' button.jump:nth-of-type(3)')
    assert.equal(await page.evaluate(() => scrollY), y)
    await page.evaluate(() => {
      document.querySelector('#b').textContent = 'changed text'
    })
    await run(target)
    await wait()
    assert.match(await run('.summary-point:nth-child(4)', 'text'), /原文已变化/)
    assert.equal(await page.evaluate(() => scrollY), y)
    assert.deepEqual(await page.evaluate(() => [calls.length, calls[0].text.includes('PRIVATE')]), [
      1,
      false,
    ])
    assert.deepEqual(errors, [])
    console.log(
      'PASS traced summary and inference, preview, local links, keyboard, exact restore, changed quote, hidden text',
      dark,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
