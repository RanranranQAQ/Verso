// Compare two encodings of the same synthetic article. The real content script
// hands its extracted blocks to a local echo. This measures input, not model quality.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

const js = (
  await Promise.all(
    ['reading-ui', 'research', 'paired', 'actions', 'content'].map((name) =>
      readFile(new URL('../../dist/' + name + '.js', import.meta.url), 'utf8'),
    ),
  )
).join('\n;')
const browser = await chromium.launch({
  channel: 'chromium',
  executablePath: process.env.VERSO_TEST_BROWSER,
})
const labels = ['episode duration', 'source network', 'full matrix']
const keys = ['reference run', 'new run', 'end point']
const note = 'The secondary sample was larger.'
const parent = 'Repeated selection can distort scores.'
const child = 'The team reused one test many times.'

function fixture(control) {
  const label = (i) =>
    control
      ? '<strong>' + labels[i] + '</strong>'
      : '<strong><a role="button" href="#detail' + i + '">' + labels[i] + '</a></strong>'
  const lead = '<strong>Selection.</strong> ' + parent
  return `<!doctype html><html lang="en"><title>Evaluation study</title>
  <style>.legend { display:flex;gap:10px }.legend > span {display:flex}</style>
  <body><main>
  <p>We ran an evaluation.${control ? '' : '<note-ref>' + note + '</note-ref>'} We then checked the result.</p>
  <figure><figcaption>Compare ${label(0)} and ${label(1)}. See ${label(2)}.</figcaption></figure>
  <ul><li>${control ? '<p>' + lead + '</p>' : lead}<ul><li>${child}</li></ul></li></ul>
  <div class="legend">${keys.map((x) => '<span>' + x + '</span>').join(control ? ' · ' : '')}</div>
  <button>Do not send this control</button>
  <a role="button" href="#detail"><span lang="en">Do not send this control</span></a>
  <p>Visible in<em>line</em> text.<strong><button>Do not send this control</button></strong><a role="button" aria-hidden="true" href="#">Do not send this control</a><a role="button" translate="no" href="#">Do not send this control</a></p>
  <div><span>Multi</span><span>word heading</span></div>
  <table><tr><td><a href="#x"><div>First label</div><div>Second label</div>Details</a></td></tr></table>
  <ol><li>${note}</li></ol>
  <p>End of the article.</p></main></body></html>`
}
async function probe(control) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 1500 } })
  try {
    await page.route('**/*', (route) => route.abort())
    await page.setContent(fixture(control))
    await page.evaluate(() => {
      const host = document.querySelector('note-ref')
      if (host)
        host.attachShadow({ mode: 'open' }).innerHTML =
          '<aside hidden><slot></slot></aside><sup><span>1</span></sup>'
      window.blocks = []
      window.chrome = {
        runtime: {
          onMessage: {
            addListener(f) {
              window.receive = f
            },
          },
          async sendMessage(m) {
            if (m.action !== 'batch') return { ok: true }
            window.blocks.push(...m.blocks.map((b) => b.text))
            return {
              ok: true,
              data: { translations: m.blocks, requests: 0, tokens: 0, hits: 0, cacheMs: 0, modelMs: 0 },
            }
          },
        },
      }
    })
    const original = await page.locator('body').innerHTML()
    await page.evaluate(js)
    await page.evaluate(() =>
      window.receive({ action: 'start', display: { mode: 'dual', appearance: 'line' } }, null, () => {}),
    )
    await page.waitForFunction(
      () => window.blocks.some((t) => t.includes('End of the article.')),
      undefined,
      { timeout: 3000 },
    )
    const payload = await page.evaluate(() => window.blocks)
    const clean = payload.map((t) => t.replace(/⟦[^⟧]+⟧/g, ''))
    const count = (term) => clean.filter((t) => t.includes(term)).length
    assert.equal(count(child), 1)
    assert.equal(count('Do not send this control'), 0)
    assert.equal(count('Multiword heading'), 1)
    assert.equal(count('First label · Second label · Details'), 1)
    assert.equal(count(keys.join(' · ')), 1)
    assert.equal(
      payload.some((t) => /⟦(\d+)⟧\s*⟦\/\1⟧/.test(t)),
      false,
    )
    await page.locator('main > p:last-child > [data-chengyi-result]').waitFor()
    for (const mode of ['only', 'dual']) {
      await page.evaluate(
        (mode) => window.receive({ action: 'display', display: { mode } }, null, () => {}),
        mode,
      )
      const caption = page.locator('figcaption > [data-chengyi-result]')
      assert.deepEqual(await caption.locator('strong').allTextContents(), labels)
      assert.equal(await caption.locator('a,button,[role=button]').count(), 0)
      const outer = page.locator('main > ul > li')
      const lead = outer.locator(
        control ? ':scope > p > [data-chengyi-result]' : ':scope > [data-chengyi-result]',
      )
      const nested = outer.locator(':scope > ul > li > [data-chengyi-result]')
      assert.equal(await lead.isVisible(), true)
      assert.equal(await nested.isVisible(), true)
      assert.ok((await lead.boundingBox()).y < (await nested.boundingBox()).y)
      if (!control)
        assert.equal(
          await page
            .locator('main > p:first-child > [data-chengyi-result] sup')
            .innerText({ timeout: 1500 }),
          '1',
        )
    }
    await page.evaluate(() => window.receive({ action: 'stop' }, null, () => {}))
    assert.equal(await page.locator('body').innerHTML(), original)
    return {
      captionLabels: labels.filter((l) => count(l) === 1).length,
      noteCopies: count(note),
      parentCopies: count(parent),
      childCopies: count(child),
      legendJoined: count(keys.join('')) > 0,
      ...(process.argv.includes('--show-input') ? { payload } : {}),
    }
  } finally {
    await page.close()
  }
}
try {
  const article = await probe(false)
  const control = await probe(true)
  console.log(JSON.stringify({ article, control }, null, 2))
  for (const row of process.argv.includes('--check') ? [control, article] : [control]) {
    assert.equal(row.captionLabels, 3)
    assert.equal(row.noteCopies, 1)
    assert.equal(row.parentCopies, 1)
    assert.equal(row.legendJoined, false)
  }
} finally {
  await browser.close()
}
