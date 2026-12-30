import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
const paper = process.env.VERSO_PAPER ? await readFile(process.env.VERSO_PAPER, 'utf8') : ''
await mkdir('test-results', { recursive: true })
try {
  for (const mode of ['light', 'dark', ...(paper ? ['paper'] : [])]) {
    const dark = mode === 'dark'
    const page = await browser.newPage({
      viewport: dark ? { width: 372, height: 745 } : { width: 1270, height: 850 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(3500)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) => r.abort())
    await page.setContent(`<style>body{font:18px/1.65 Georgia;margin:6vw 4vw;background:${dark ? '#232326;color:white' : 'white;color:#22232a'}}article{width:fit-content;max-width:60vw;overflow:auto}table{border-collapse:collapse}td,th{border-bottom:1px solid #9996;padding:9px 16px;text-align:right}td:first-child,th:first-child{text-align:left}th{font-weight:550}caption{text-align:left;padding:10px 0}td math{font-size:16px}</style><article><table><caption>Ablation study on the validation set.</caption><thead><tr><th rowspan="2">Model</th><th colspan="2">Quality</th><th rowspan="2">Latency ↓</th><th rowspan="2">Params</th></tr><tr><th>Acc. ↑</th><th>F1</th></tr></thead><tbody>
  <tr><td>Baseline</td><td>88.2%</td><td>87.3</td><td>41 ms</td><td>12M</td></tr>
  <tr><td>Full model<span hidden>PRIVATE</span></td><td>91.4%</td><td>89.0</td><td>38 ms</td><td>15M</td></tr>
  <tr><td>− Attention</td><td>89.1%</td><td>88.4</td><td>32 ms</td><td>13M</td></tr>
  <tr><td>− Gate</td><td>89.1%</td><td>—</td><td>32 ms</td><td>12M</td></tr>
  </tbody></table></article>`)
    if (mode === 'paper')
      await page.evaluate((raw) => {
        const doc = new DOMParser().parseFromString(raw, 'text/html')
        document.querySelector('article').replaceChildren(doc.getElementById('S6.T2.2'))
      }, paper)
    await page.evaluate(() => {
      const original = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (opts) {
        return (this.testRoot = original.call(this, opts))
      }
      window.sent = []
      window.chrome = {
        runtime: {
          id: 'fixture',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            if (m.action === 'study') {
              sent.push(m)
              return new Promise(
                (done) =>
                  (window.resolveStudy = () => done({ ok: true, data: { text: '模型分析结果' } })),
              )
            }
            if (m.action === 'imagePins') return { ok: true, data: [] }
            return { ok: true }
          },
        },
      }
    })
    for (const script of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + script + '.js', 'utf8'))
    const wait = () => page.waitForTimeout(dark ? 75 : 360)
    await page.mouse.move(3, 3)
    await page.locator('tbody tr').nth(2).locator('td').first().hover()
    await page.locator('[data-verse-table]').click()
    const host = page.locator('[data-verse-layer="实验表格"]')
    await host.waitFor()
    await wait()
    const view = () =>
      host.evaluate((el) => {
        const root = el.testRoot
        return {
          headers: [...root.querySelectorAll('th')].map(
            (n) =>
              n.querySelector('button')?.getAttribute('aria-label').split(' · 越')[0] || n.textContent,
          ),
          rows: [...root.querySelectorAll('tbody tr')].map((r) =>
            [...r.cells].map((cell) => Number(cell.dataset.rank) || 0),
          ),
          diff: root.querySelector('.comparison')?.innerText,
          text: root.querySelector('section').innerText,
          cross: root.querySelectorAll('.metrics .cross').length,
          light: !root.querySelector('.table-lights')?.hidden,
          clip: root.querySelector('section').scrollWidth - root.querySelector('section').clientWidth,
        }
      })
    const click = (selector) =>
      host.evaluate((el, selector) => el.testRoot.querySelector(selector).click(), selector)
    const info = await view()
    assert(info.clip <= 1, JSON.stringify(info))
    if (mode === 'paper') {
      assert.deepEqual(info.headers.slice(0, 3), ['Model', 'BLEU · EN-DE', 'BLEU · EN-FR'])
      assert(info.text.includes('× 10²⁰'))
      assert.equal(info.rows.length > 6, true)
      assert(info.rows.some((r) => r[1] === 1))
      assert(info.rows.some((r) => r[3] === 1))
      await page.screenshot({ path: 'test-results/experiment-paper.png' })
      console.log('PASS paper, grouped language pairs, BLEU and FLOPs')
      await page.close()
      continue
    }
    assert.deepEqual(info.rows, [
      [0, 0, 0, 0, 0],
      [0, 1, 1, 2, 0],
      [0, 2, 2, 1, 0],
      [0, 2, 0, 1, 0],
    ])
    if (!dark) {
      await page.locator('tbody tr').first().locator('td').nth(1).hover()
      const cross = await view()
      assert(cross.light && cross.cross === 9, JSON.stringify(cross))
    }
    await click('tbody tr:nth-child(2) button')
    await click('tbody tr:nth-child(3) button')
    await wait()
    const selected = await view()
    assert.match(selected.diff, /-2.3 个百分点 · 下降/)
    assert.match(selected.diff, /-6 ms · 提升/)
    await page.screenshot({ path: 'test-results/experiment-' + mode + '.png' })
    await click('th:last-child button')
    assert.equal((await view()).rows[1][4], 1)
    await click('th:last-child button')
    assert.equal((await view()).rows[0][4], 1)
    for (const [i, ext] of ['csv', 'md'].entries()) {
      const got = page.waitForEvent('download')
      await click('.export button:nth-child(' + (i + 1) + ')')
      const d = await got
      assert(d.suggestedFilename().endsWith('.' + ext))
      const text = await readFile(await d.path(), 'utf8')
      assert(
        text.includes('Quality · Acc. ↑') && text.includes('Full model') && !text.includes('PRIVATE'),
      )
    }
    assert.equal(await page.evaluate(() => sent.length), 0)
    await click('.experiment-footer button')
    const sent = await page.evaluate(() => sent)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].kind, 'experiment')
    assert(!sent[0].text.includes('PRIVATE'))
    assert.equal(JSON.parse(sent[0].text).rows.length, 2)
    await click('.legend button')
    await page.evaluate(() => resolveStudy())
    await wait()
    assert(!(await view()).text.includes('模型分析结果'))
    await click('.experiment-footer button')
    await page.evaluate(() => resolveStudy())
    await wait()
    assert((await view()).text.includes('模型分析结果'))
    await click('.trace .jump')
    assert((await view()).text.includes('返回原处'))
    await click('.trace .jump')
    await page.keyboard.press('Escape')
    await host.waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    console.log(
      'PASS table row, cross, ties, A/B, manual direction, downloads and scoped inference',
      mode,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
