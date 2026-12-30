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
      viewport: dark ? { width: 370, height: 744 } : { width: 1130, height: 790 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(3800)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.route('**/*', (r) => r.abort())
    await page.setContent(`<!doctype html><style>body{margin:5vw;color:${dark ? '#fff;background:#222126' : '#262226'};font:19px/1.6 Georgia}h2{font-size:25px}article{max-width:555px}::highlight(verso-term){background:#ecb84077}</style>
 <article><h2>2.1　Attention mechanisms</h2>
 <p>Multi-head Latent <em>Attention</em> (MLA) reduces the memory required for the KV cache.</p>
 <p>We combine MLA with Mixture of Experts (MoE) to improve inference efficiency.</p>
 <p>We use Multi-head Latent Attention in every layer. The second model combines MLA and MoE.</p>
 <p>Each neural network uses a different learning rate.</p>
 <p hidden>PRIVATE PRIVATE</p><p data-chengyi-result>译文不计入统计。 TRANSLATION</p>
 <h2>References</h2><p>HIDDENREF, 2025. Efficient inference for long contexts.</p></article>`)
    if (mode === 'paper')
      await page.evaluate((html) => {
        const doc = new DOMParser().parseFromString(html, 'text/html')
        const article = doc.querySelector('article') || doc.body
        for (const el of article.querySelectorAll('script,link,img,iframe,object,style,svg')) el.remove()
        const contents = document.querySelector('article')
        contents.replaceChildren(...article.querySelectorAll('h1,h2,h3,p,figcaption'))
      }, paper)
    await page.evaluate(() => {
      const orig = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = orig.call(this, o))
      }
      window.messages = []
      const terms = [{ source: 'KV cache', target: '' }]
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            messages.push(m)
            if (m.action === 'glossary') return { ok: true, data: [...terms] }
            if (m.action === 'addTerm') {
              terms.push(m)
              return { ok: true }
            }
            return { ok: true, data: null }
          },
        },
      }
    })
    for (const s of ['reading-ui', 'research', 'desk'])
      await page.evaluate(await readFile('dist/' + s + '.js', 'utf8'))
    const host = page.locator('[data-verse-layer="文章研读"]')
    const click = (selector) => host.evaluate((el, s) => el.testRoot.querySelector(s).click(), selector)
    const wait = () => page.waitForTimeout(dark ? 64 : 360)
    const entries = () =>
      host.evaluate((el) =>
        [...el.testRoot.querySelectorAll('.entry')].map((n) => ({
          name: n.querySelector('.term-title button').textContent,
          desc: n.querySelector('.found').textContent,
          count: n.querySelector('.term-title button:nth-child(2)').textContent,
          review: n.querySelector('.term-decisions button').textContent,
        })),
      )
    const search = async (word) => {
      await host.evaluate((el, word) => {
        const q = el.testRoot.querySelector('.index-top input')
        q.value = word
        q.dispatchEvent(new Event('input'))
      }, word)
      await wait()
    }
    const ready = () =>
      page.waitForFunction(() =>
        document.querySelector('[data-verse-layer]').testRoot.querySelector('.term-list .entry'),
      )
    await click('.tabs button:nth-child(2)')
    await ready()
    await wait()
    const list = await entries()
    const find = (name) => list.find((t) => t.name === name)
    if (mode === 'paper') {
      assert(find('BLEU') || find('Transformer'))
      console.log('PASS paper term index', list.length)
      await host.screenshot({ path: 'test-results/domain-paper.png' })
      await page.close()
      continue
    }
    assert.equal(find('MLA').count, '3 处')
    assert.equal(find('MLA').desc, 'Multi-head Latent Attention')
    assert.equal(find('MLA').review, '建议 · 保留英文')
    assert.equal(find('KV cache').review, '已设置 · 保留英文')
    assert.doesNotMatch(JSON.stringify(list), /HIDDENREF|TRANSLATION|PRIVATE/)
    assert.deepEqual(await page.evaluate(() => messages.map((m) => m.action)), ['glossary'])
    await host.screenshot({ path: 'test-results/domain-' + mode + '.png' })
    await search('multi-head latent')
    await click('.term-title button:first-child')
    assert.equal(
      await page.evaluate(() => [...CSS.highlights.get('verso-term')][0].toString()),
      'Multi-head Latent Attention',
    )
    await click('.term-title .icon')
    assert.equal((await entries())[0].count, '2 / 2')
    await click('.term-decisions button')
    await wait()
    const state = () =>
      host.evaluate((el) => {
        const root = el.testRoot,
          box = root.querySelector('section'),
          input = root.querySelector('.term-save input')
        return {
          open: !!root.querySelector('.term-drawer:not([inert])'),
          value: input?.value,
          overflow: box.scrollWidth - box.offsetWidth,
        }
      })
    assert.equal((await state()).value, '多头潜在注意力')
    assert((await state()).overflow <= 0)
    await page.keyboard.press('Escape')
    await wait()
    assert(!(await state()).open)
    assert(
      await host.evaluate((el) =>
        el.testRoot.activeElement?.matches('.term-title button,.term-decisions button'),
      ),
    )
    assert.equal(await page.evaluate(() => messages.some((m) => m.action === 'addTerm')), false)
    await click('.term-decisions button')
    await wait()
    await click('.term-edit input[type=checkbox]')
    await host.screenshot({ path: 'test-results/domain-editor-' + mode + '.png' })
    await click('.term-save button')
    await wait()
    const saved = await page.evaluate(() => messages.filter((m) => m.action === 'addTerm'))
    assert.deepEqual(saved, [
      {
        action: 'addTerm',
        source: 'Multi-head Latent Attention',
        target: '多头潜在注意力',
        mode: 'both',
        range: 'article',
      },
    ])
    await search('')
    await click('.index-filter button:nth-child(3)')
    assert.equal((await entries()).length, 2)
    await click('.index-filter button:first-child')
    await page.evaluate(() =>
      document
        .querySelector('article h2')
        .insertAdjacentHTML('afterend', '<p>Scaled Dot Product (SDP) is now used.</p>'),
    )
    await click('.index-top button')
    await ready()
    await wait()
    assert((await entries()).some((t) => t.name === 'SDP'))
    assert.deepEqual(errors, [])
    console.log(
      'PASS article index, definitions, phrase across tags, filtering, cancel, explicit scoped save and rescan',
      mode,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
