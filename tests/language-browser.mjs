import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { mkdir, readFile } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: dark ? { width: 366, height: 725 } : { width: 940, height: 870 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    page.setDefaultTimeout(3500)
    await page.setContent(`<style>body{font:19px/1.65 Georgia;background:${dark ? '#202124;color:white' : 'white'};margin:20px}article{margin:auto;max-width:620px}</style>
 <article><p>PRIVATE before heading.</p><h2>Efficient decoding</h2>
 <p id="proof">We propose a <b>sparse</b> decoder.</p>
 <p hidden>HIDDEN</p><p data-chengyi-result>TRANSLATED</p><p style="display:none">PRIVATE</p><form><p>FORM</p></form>
 <div style="height:920px"></div>
 <p><span id="it">It</span> reduces memory use.</p>
 <p id="sentence">When training ends, the <strong>model</strong> predicts tokens rapidly.</p>
 <p>We compare MLA and MHA. <span id="former">The former</span> reduces cache size.</p>
 <p><span id="method">This method</span> is effective.</p>
 <div style="height:1200px"></div></article>`)
    await page.evaluate(() => {
      const orig = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = orig.call(this, o))
      }
      window.messages = []
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            messages.push(m)
            if (m.action === 'lookup')
              return {
                ok: true,
                data: { word: m.word, definition: 'pron. 它', base: '', phonetic: '', auto: false },
              }
            if (m.action === 'selectionInfo') return { ok: true, data: { auto: false } }
            if (m.action === 'selection') {
              if (m.kind === 'sentence')
                return {
                  ok: true,
                  data: {
                    text: '@逻辑|训练结束后，模型开始预测。\n@主干|the model predicts tokens|主语 model 执行预测动作。\n@从句|When training ends|时间状语从句，限定预测发生的时间。\n@修饰|rapidly|修饰动词 predicts，说明速度。\n@从句|unsupported|错误片段。',
                  },
                }
              if (window.pending) await new Promise((r) => (window.release = r))
              return {
                ok: true,
                data: {
                  text: window.invalid
                    ? '-'
                    : '0|sparse decoder|We propose a sparse decoder.|前句提出了这一解码器，后句说明它能降低内存占用。',
                },
              }
            }
            if (m.action === 'imagePins') return { ok: true, data: [] }
            return { ok: true, data: null }
          },
        },
      }
    })
    for (const s of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + s + '.js', 'utf8'))
    const host = page.locator('[data-verse-dictionary]')
    const wait = () => page.waitForTimeout(dark ? 90 : 325)
    const select = async (selector) => {
      await page.evaluate((s) => {
        getSelection().removeAllRanges()
        document.querySelector(s).scrollIntoView({ block: 'center', behavior: 'instant' })
      }, selector)
      await page.waitForTimeout(80)
      const p = await page.evaluate((s) => {
        const el = document.querySelector(s),
          rect = el.getBoundingClientRect()
        const r = document.createRange()
        r.selectNodeContents(el)
        getSelection().addRange(r)
        return [rect.left + 4, rect.top + 6]
      }, selector)
      await page.mouse.move(...p)
      await page.mouse.up()
      await host.waitFor()
      await wait()
    }
    const click = async (s) => {
      const xy = await host.evaluate((el, s) => {
        const b = el.testRoot.querySelector(s)
        if (!b) throw Error(s + ' ' + el.testRoot.textContent.slice(0, 180))
        b.scrollIntoView({ behavior: 'instant', block: 'nearest' })
        const rect = b.getBoundingClientRect()
        return [rect.x + rect.width / 2, rect.y + rect.height / 2]
      }, s)
      await page.mouse.click(...xy)
      await wait()
    }
    const state = () =>
      host.evaluate((el) => {
        const r = el.testRoot
        return {
          text: r.textContent,
          clip: r.querySelector('section').scrollWidth - r.querySelector('section').clientWidth,
          answer: r.querySelector('.answer mark,.quote mark')?.textContent,
          rows: r.querySelectorAll('.syntax .piece').length,
          hot: [...CSS.highlights.keys()]
            .filter((n) => n.includes('clause'))
            .map((n) => [...CSS.highlights.get(n)][0].toString()),
          home: scrollY,
          requests: messages.filter((m) => m.action === 'selection'),
        }
      })
    const esc = async () => {
      await page.keyboard.press('Escape')
      await wait()
    }
    await select('#it')
    const start = await state()
    assert.equal(start.requests.length, 0)
    await click('.path button')
    const ready = await state()
    assert.equal(ready.answer, 'sparse decoder')
    assert.equal(ready.requests.length, 1)
    assert.doesNotMatch(ready.requests[0].text, /PRIVATE|HIDDEN|TRANSLATED|FORM/)
    assert(ready.clip <= 0)
    await host.screenshot({ path: 'test-results/reference-' + (dark ? 'dark' : 'light') + '.png' })
    await click('.trace .jump')
    assert((await state()).home < start.home - 250)
    await click('.trace .jump')
    assert.equal((await state()).home, start.home)
    await esc()
    await click('.path button')
    assert.equal((await state()).requests.length, 1)
    await esc()
    await esc()
    await select('#former')
    await click('.path button')
    assert.equal((await state()).answer, 'MLA')
    assert.equal((await state()).requests.length, 1)
    await esc()
    await esc()
    await select('#method')
    await page.evaluate(() => (window.invalid = true))
    await click('.path button')
    assert.match((await state()).text, /无法确定指代/)
    await esc()
    await esc()
    await select('#it')
    await page.evaluate(() => {
      window.pending = true
      window.invalid = false
    })
    await click('.path button')
    await esc()
    await page.evaluate(() => release())
    await wait()
    assert(await page.evaluate(() => messages.some((m) => m.action === 'cancel')))
    assert.equal((await state()).answer, undefined)
    await esc()
    await select('#sentence')
    await click('nav button[aria-controls=analysis]')
    const sentence = await state()
    assert.equal(sentence.rows, 3)
    assert.deepEqual(sentence.hot, ['the model predicts tokens'])
    assert(sentence.clip <= 0)
    await host.screenshot({ path: 'test-results/structure-' + (dark ? 'dark' : 'light') + '.png' })
    await click('.syntax .piece:nth-last-child(2) button')
    assert.deepEqual((await state()).hot, ['When training ends'])
    await click('nav button[aria-controls=analysis]')
    assert.deepEqual((await state()).hot, [])
    await click('nav button[aria-controls=analysis]')
    assert.deepEqual((await state()).hot, ['When training ends'])
    await page.evaluate(() => (document.querySelector('strong').textContent = 'system'))
    await wait()
    assert.deepEqual((await state()).hot, [])
    await click('.syntax .piece:last-child button')
    assert.deepEqual((await state()).hot, [])
    assert.match((await state()).text, /无法定位/)
    await esc()
    assert.deepEqual(errors, [])
    console.log(
      'PASS scoped reference, citation, restore, local pair, unverifiable, cancellation, clause highlighting, nested markup and stale content',
      dark ? 'dark' : 'light',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
