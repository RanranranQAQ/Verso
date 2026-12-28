// Replay saved Astra translations on the original, sanitized article sample.
// No Chrome profile, extension account, network requests or inference needed.
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { build } from 'esbuild'
import { alignmentSample } from './alignment-sample.mjs'

const files = process.argv.slice(2)
if (!files.length) throw Error('Pass saved astra-browser result JSON files.')
const html = await alignmentSample()
const code = await build({
  stdin: {
    contents: `import {PairedHover} from './src/hover.ts'
      import {installStyle} from './src/dom.ts'
      installStyle()
      window.read = views=>new PairedHover(views)`,
    resolveDir: process.cwd(),
  },
  bundle: true,
  write: false,
  minify: true,
})
const browser = await chromium.launch({ channel: 'chromium' })
try {
  for (const file of files) {
    const records = JSON.parse(await readFile(file, 'utf8'))[0].records
    const page = await browser.newPage({ viewport: { width: 960, height: 1000 } })
    await page.route('**/*', (route) => route.abort())
    await page.setContent(html)
    await page.addStyleTag({
      content: `
      body{max-width:776px;margin:32px auto;font:18px/1.55 Georgia,serif;color:#2e2928}
      [data-chengyi-result]{font: 16px/1.85 system-ui!important}
      p{margin:0 0 32px}a{color:#802f42}`,
    })
    await page.addScriptTag({ content: code.outputFiles[0].text })
    const res = await page.evaluate(async (rows) => {
      const views = new Map()
      for (const { id, text, marks } of rows) {
        const el = document.getElementById(id)
        const out = document.createElement('span')
        out.dataset.chengyiResult = 'line'
        let pos = 0
        for (const [tag, word] of marks) {
          const index = text.indexOf(word, pos)
          if (index < 0) continue
          out.append(text.slice(pos, index))
          const node = document.createElement(['A', 'EM', 'STRONG'].includes(tag) ? tag : 'span')
          node.textContent = word
          if (tag === 'A') node.href = '#reference'
          out.append(node)
          pos = index + word.length
        }
        out.append(text.slice(pos))
        el.append(out)
        views.set(el, out)
      }
      const hover = window.read(views)
      const samples = []
      const raf = window.requestAnimationFrame.bind(window)
      window.requestAnimationFrame = (cb) =>
        raf((t) => {
          const start = performance.now()
          cb(t)
          samples.push(performance.now() - start)
        })
      async function point(el, word) {
        const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        let n
        while ((n = walk.nextNode())) {
          const at = n.data.indexOf(word)
          if (at < 0) continue
          const r = new Range()
          r.setStart(n, at)
          r.setEnd(n, at + word.length)
          const rect = r.getClientRects()[0]
          n.parentElement.dispatchEvent(
            new PointerEvent('pointermove', {
              bubbles: true,
              clientX: rect.left + 3,
              clientY: rect.top + rect.height / 2,
              pointerType: 'mouse',
            }),
          )
          await new Promise((resolve) => raf(resolve))
          return Array.from(CSS.highlights.get('verso-paired-reading') || [], (r) => r.toString().trim())
        }
        throw Error('Missing sample text: ' + word)
      }
      const checks = [
        ['E1', 'cut each session', 'prefill'],
        ['E2', '(left)', '（左）'],
        ['E2', '(right)', '（右）'],
        ['E2', 'Error bars', '误差'],
        ['E6', 'reward hacking', 'reward hacking'],
      ]
      for (const [id, src, tgt] of checks) {
        const el = document.getElementById(id)
        const first = await point(el, src)
        if (!first[0]?.includes(src) || !first[1]?.includes(tgt)) throw Error('Mismatched pair: ' + src)
        if (id === 'E2' && first[0].includes('Model 7')) throw Error('Unexpected surrounding sentence')
        const second = await point(views.get(el), tgt)
        if (first.join() !== second.join()) throw Error('Asymmetric pair: ' + src)
      }
      const previous = views.get(document.getElementById('E1'))
      await point(previous, 'prefill')
      window.clean = () => hover.stop()
      return { pairs: checks.length, samples }
    }, records)
    assert.equal(res.samples.length, 11)
    console.log(
      file,
      res.pairs,
      'bidirectional pairs, frame callback times (ms)',
      res.samples.map((t) => +t.toFixed(2)),
    )
    await page.locator('#E1').screenshot({ path: 'test-results/hover-anthropic.png' })
    await page.evaluate(() => window.clean())
    await page.close()
  }
} finally {
  await browser.close()
}
