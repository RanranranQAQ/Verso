import { chromium } from 'playwright'
import katex from 'katex'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'
const tex = String.raw`\mathrm{Attention}(Q,K,V)=\mathrm{softmax}(\frac{QK^{T}}{\sqrt{d_{k}}})V`
const reply = String.raw`给每个查询分配一组权重，再对值向量做加权求和。
@符号|Q|查询矩阵|推断 · n × dₖ
@符号|K|键矩阵|推断 · m × dₖ
@符号|V|值矩阵|推断 · m × dᵥ
@符号|d_{k}|每个查询与键的维度|-
@步骤|QK^{T}|S=QK^{T}|计算查询与各键的匹配程度
@步骤|\frac{QK^{T}}{\sqrt{d_{k}}}|Z=\frac{S}{\sqrt{d_{k}}}|按维度缩放分数
@步骤|\mathrm{softmax}(\frac{QK^{T}}{\sqrt{d_{k}}})V|Y=\mathrm{softmax}(Z)V|将归一化权重应用到值向量`
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const reduced of [false, true]) {
    const page = await browser.newPage({
      viewport: reduced ? { width: 370, height: 715 } : { width: 1060, height: 860 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    page.setDefaultTimeout(3500)
    await page.route('**/*', (r) => r.abort())
    await page.setContent(
      `<style>body{font:19px/1.7 Georgia;margin:24px;background:${reduced ? '#242326;color:white' : 'white;color:#24232a'}}article{margin:auto;max-width:720px}math{font-size:20px}table{margin:auto}h2{font-size:25px}</style><article><p hidden>Q is a PRIVATE definition.</p><p data-chengyi-result>Q is a translated definition.</p><p>We use Q and K below.</p><div id="terms"></div><div style="height:900px"></div><section><h2>Scaled Dot-Product Attention</h2><div id="formula"></div><p>Each row gives a distribution over input positions.</p></section><div style="height:900px"></div></article>`,
    )
    const raw = process.env.VERSO_PAPER ? await readFile(process.env.VERSO_PAPER, 'utf8') : ''
    await page.evaluate(
      ({ raw, tex }) => {
        const terms = document.querySelector('#terms'),
          f = document.querySelector('#formula')
        if (raw) {
          const paper = new DOMParser().parseFromString(raw, 'text/html')
          for (const id of ['S3.SS2.SSS1.p1.1', 'S3.SS2.SSS1.p2.1'])
            terms.append(paper.getElementById(id))
          f.append(paper.getElementById('S3.E1.m1'))
        } else {
          terms.innerHTML =
            '<p>Let <math><mi>Q</mi></math> be the matrix of queries. K represents the keys. V denotes the values.</p><p>Queries and keys of dimension <math alttext="d_{k}"><msub><mi>d</mi><mi>k</mi></msub></math>.</p>'
          f.innerHTML =
            '<math display="block"><mi>Attention</mi><mo>(</mo><mi>Q</mi><mo>,</mo><mi>K</mi><mo>,</mo><mi>V</mi><mo>)</mo></math>'
          f.firstChild.setAttribute('alttext', tex)
        }
        document.querySelector('h2').scrollIntoView({ block: 'start', behavior: 'instant' })
        scrollBy(0, -60)
      },
      { raw, tex },
    )
    await page.exposeFunction('katexRender', (v) =>
      katex.renderToString(v, { output: 'mathml', displayMode: true, trust: false }),
    )
    await page.evaluate((reply) => {
      const orig = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (opts) {
        return (this.testRoot = orig.call(this, opts))
      }
      window.messages = []
      Object.defineProperty(navigator, 'clipboard', {
        value: { writeText: async (s) => (window.copied = s) },
      })
      window.chrome = {
        runtime: {
          id: 'fixture',
          onMessage: { addListener() {}, removeListener() {} },
          connect() {
            let receive
            return {
              onMessage: {
                addListener(f) {
                  receive = f
                },
              },
              onDisconnect: { addListener() {} },
              disconnect() {},
              async postMessage(m) {
                const res = await chrome.runtime.sendMessage(m)
                if (m.kind === 'formula') {
                  receive({ text: res.data.text.split('\n').slice(0, 6).join('\n') })
                  await new Promise((done) => (window.finishFormula = done))
                }
                receive(res)
              },
            }
          },
          async sendMessage(m) {
            if (m.action === 'selectionInfo') return { ok: true, data: { auto: false } }
            if (m.action === 'typeset') return { ok: true, data: await katexRender(m.tex) }
            if (m.action === 'selection') {
              messages.push(m)
              return {
                ok: true,
                data: {
                  text: reply,
                  evidence: {
                    kind: '推断',
                    quote: 'Each row gives a distribution over input positions.',
                  },
                },
              }
            }
            if (m.action === 'imagePins') return { ok: true, data: [] }
            return { ok: true }
          },
        },
      }
    }, reply)
    for (const script of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + script + '.js', 'utf8'))
    await page.locator('#formula mi').first().dblclick()
    const card = page.locator('[data-verse-dictionary]')
    await card.waitFor()
    const wait = () => page.waitForTimeout(reduced ? 70 : 360)
    const point = async (selector) =>
      card.evaluate((el, s) => {
        const b = el.testRoot.querySelector(s)
        if (!b) throw Error(s + ' missing ' + el.testRoot.textContent.slice(0, 200))
        const r = b.getBoundingClientRect()
        return [r.x + r.width * 0.5, r.y + r.height * 0.5]
      }, selector)
    const click = async (s) => page.mouse.click(...(await point(s)))
    const get = async () =>
      card.evaluate((el) => {
        const root = el.testRoot
        return {
          hot: [...root.querySelectorAll('.equation .hot-math:not(mfrac,msqrt,mroot)')]
            .map((n) => n.textContent)
            .join(''),
          symbol: root.querySelector('.variable-panel')?.innerText,
          visible: root.querySelector('.definition-link')?.hidden === false,
          steps: root.querySelectorAll('.math-drawer:not([inert]) math').length,
          content: root.querySelector('section').innerText,
          clip: root.querySelector('section').scrollWidth - root.querySelector('section').clientWidth,
        }
      })
    await wait()
    assert.equal(await page.evaluate(() => messages.length), 0)
    await click('[aria-label="复制 LaTeX"]')
    assert.equal(await page.evaluate(() => copied), tex)
    await click('.main')
    await page.waitForFunction(() =>
      document
        .querySelector('[data-verse-dictionary]')
        .testRoot.querySelector('.formula-body[inert] .variable-list math'),
    )
    await wait()
    const draft = await get()
    assert.match(draft.content, /计算查询与各键的匹配程度/)
    assert.match(draft.symbol, /查询矩阵/)
    assert.doesNotMatch(draft.content, /@符号|@步骤|按维度缩放分数/)
    assert.equal(draft.clip, 0)
    if (!reduced) await card.screenshot({ path: 'test-results/stream-formula.png' })
    await page.evaluate(() => window.finishFormula())
    await page.waitForFunction(() =>
      document
        .querySelector('[data-verse-dictionary]')
        .testRoot.querySelector('.formula-body:not([inert]) .variable-list button'),
    )
    await wait()
    const state = await get()
    assert.equal(state.clip, 0)
    assert(!state.content.includes('@符号'))
    assert.match(state.symbol, /查询矩阵/)
    assert.equal(state.visible, true, JSON.stringify(state))
    const home = await page.evaluate(() => scrollY)
    await click('.definition-link')
    await wait()
    assert((await page.evaluate(() => scrollY)) < home - 100)
    assert.doesNotMatch((await get()).symbol, /PRIVATE|translated definition/)
    await click('.definition-link')
    await wait()
    assert.equal(await page.evaluate(() => scrollY), home)
    await page.mouse.move(...(await point('.equation [data-variable="1"]')))
    await wait()
    assert.match((await get()).symbol, /键矩阵/)
    await page.mouse.move(...(await point('.variable-list button:last-child')))
    await wait()
    assert.equal((await get()).hot, 'dk')
    assert((await get()).visible)
    await click('.derivation button')
    await wait()
    assert.equal((await get()).steps, 1)
    assert.equal((await get()).hot, 'QKT')
    await card.evaluate((el) => el.testRoot.querySelectorAll('.derivation button')[1].click())
    await wait()
    assert.equal((await get()).steps, 1)
    assert.equal((await get()).hot, 'QKTdk')
    assert(await card.evaluate((el) => !!el.testRoot.querySelector('mfrac.hot-math msqrt.hot-math')))
    await page.screenshot({ path: 'test-results/formula-' + (reduced ? 'dark' : 'light') + '.png' })
    assert.match(state.content, /原句/)
    for (let k = 0; k < 2; k++) {
      await card.evaluate((el) => el.testRoot.querySelector('.trace .jump').click())
      await wait()
      if (!k) assert.match((await get()).content, /返回原处/)
    }
    assert.equal(await page.evaluate(() => scrollY), home)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => messages.length), 1)
    assert.deepEqual(errors, [])
    console.log(
      'PASS formula copy, source definition and return, scripts, step switch, MathML, dark/reduce',
      reduced,
      raw ? 'paper' : 'fixture',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
