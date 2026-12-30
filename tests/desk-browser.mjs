import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
await mkdir('test-results', { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: dark ? { width: 340, height: 600 } : { width: 1070, height: 680 },
      deviceScaleFactor: 2,
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setContent(`<!doctype html><style>body{background:${dark ? '#222;color:white' : '#fff;color:#222'};margin:50px;font:18px/1.6 Georgia}article{max-width:500px}h2{font:600 28px system-ui}section{min-height:760px}</style>
 <article><section><h2>What Is a Looped Transformer?</h2>
 <p>A looped Transformer reuses the same decoder layers across multiple steps, sharing their parameters.</p>
 <p>A conventional Transformer uses a separate set of weights at each layer of the decoder.</p>
 <p>The two networks can have the same effective depth.</p>
 <p>In the looped model, eight layers form three groups.</p>
 <p>The first two layers process the input.</p>
 <p>The last two layers map the result to the output.</p></section>
 <section><h2>Comparing model architectures and memory consumption across multiple decoding steps</h2>
 <p>Repeated blocks reduce the number of stored parameters.</p>
 <p>The model uses a separate KV cache for every step.</p>
 ${'<p>Long paragraphs wrap inside the available viewport without horizontal scrolling.</p>'.repeat(12)}</section></article>`)
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = attach.call(this, o))
      }
      window.calls = []
      window.chrome = {
        runtime: {
          id: 'desk',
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
                if (m.kind === 'summary') receive({ text: '1|循环模型在多个步骤中复用解码层' })
                else if (m.kind === 'compare') {
                  receive({
                    text: '2|常规 Transformer|每层使用独立权重。|原文未说明|原文未说明|原文未说明\n1|循环 Transformer|多次复用',
                  })
                  await new Promise((done) => {
                    window.finishCompare = done
                  })
                }
                receive(await chrome.runtime.sendMessage(m))
              },
            }
          },
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            if (m.action === 'study') {
              const { title, blocks } = JSON.parse(m.text)
              calls.push({ title, blocks })
              if (m.kind === 'summary')
                return new Promise((resolve) => {
                  window.reply = () =>
                    resolve({
                      ok: true,
                      data: {
                        text:
                          '1|循环模型在多个步骤中复用解码层，共享同一组参数。|原文|' +
                          blocks[0].text +
                          '\n2|常规模型的每一层都有独立权重。|原文|' +
                          blocks[1].text,
                      },
                    })
                })
              return {
                ok: true,
                data: {
                  text: '2|常规 Transformer|每层使用独立权重。|原文未说明|原文未说明|原文未说明\n1|循环 Transformer|多次复用同一组解码层。|原文未说明|原文未说明|原文未说明',
                },
              }
            }
            if (m.action === 'articleNotes') return { ok: true, data: { count: 0, text: '' } }
            return { ok: true }
          },
        },
      }
    })
    for (const name of ['reading-ui', 'research', 'desk'])
      await page.evaluate(await readFile('dist/' + name + '.js', 'utf8'))
    const host = page.locator('[data-verse-layer="文章研读"]')
    const act = (sel, op = 'click', index = 0) =>
      host.evaluate(
        (el, [sel, op, i]) => {
          const node = el.testRoot.querySelectorAll(sel)[i]
          if (op === 'text') return node.textContent
          if (op === 'focus') return node.focus()
          if (op === 'scroll') return (node.scrollTop = 410)
          if (op === 'top') return node.getBoundingClientRect().top
          if (op === 'height') return node.clientHeight
          if (op === 'width') return node.scrollWidth - node.clientWidth
          if (op === 'disabled') return node.disabled
          if (op === 'count') return el.testRoot.querySelectorAll(sel).length
          return node.click()
        },
        [sel, op, index],
      )
    const wait = () => page.waitForTimeout(dark ? 65 : 330)
    const shot = async (name) => {
      await wait()
      await host.screenshot({ path: 'test-results/desk-' + name + (dark ? '-dark' : '') + '.png' })
      assert.equal(await act('.content', 'width'), 0)
    }
    await wait()
    assert.equal(await act('header .utilities button:not([hidden])', 'count'), 2)
    await act('header [aria-label="导出本文笔记"]')
    await wait()
    assert.match(await act('.feedback', 'text'), /暂无/)
    await page.waitForTimeout(4050)
    await act('.tabs button:nth-child(3)')
    await shot('chapter')
    await act('.chapter-top button:last-child')
    assert.match(await act('.chapter h3', 'text'), /Comparing/)
    await act('.chapter-top button:first-of-type')
    await page.evaluate(() => document.querySelector('section:nth-child(2)').scrollIntoView())
    await wait()
    assert.match(await act('.chapter h3', 'text'), /Comparing/)
    await page.evaluate(() => scrollTo(0, 0))
    await wait()
    await act('.chapter .primary')
    await page.evaluate(() => document.querySelector('section:nth-child(2)').scrollIntoView())
    await wait()
    assert.match(await act('.chapter h3', 'text'), /Looped/)
    assert.equal(await act('.chapter .summary-point p', 'text'), '循环模型在多个步骤中复用解码层')
    assert.equal(await act('.chapter .trace', 'count'), 0)
    await page.evaluate(() => window.reply())
    await page.evaluate(() => scrollTo(0, 0))
    await shot('summary')
    assert.equal(await act('.summary-point', 'count'), 2)
    await act('.chapter-top button:last-child')
    await act('.chapter-top button:nth-child(3)')
    assert.equal(await act('.summary-point', 'count'), 2)
    await act('.tabs button:nth-child(4)')
    await wait()
    const row = '.study-row input'
    await act(row)
    assert.equal(await act('.pick-bar .primary', 'disabled'), true)
    await act(row, 'click', 1)
    await shot('choice')
    const height = await act('.study-row span', 'height')
    await act('.study-row button')
    await wait()
    assert((await act('.study-row span', 'height')) > height)
    await act('.study-row button')
    await wait()
    assert.equal(await act('.study-row span', 'height'), height)
    const top = await act('.pick-tools', 'top')
    await act('.content', 'scroll')
    await wait()
    assert(Math.abs((await act('.pick-tools', 'top')) - top) < 2)
    await act('.pick-bar .icon')
    await wait()
    await page.keyboard.type('KV cache')
    assert.equal(await act('.study-row:not([hidden])', 'count'), 1)
    await act('.review')
    await wait()
    assert.equal(await act('.study-row:not([hidden])', 'count'), 2)
    await act('.pick-bar .primary')
    await wait()
    assert.equal(await act('.local-result .pair-line>div', 'text', 2), '多次复用')
    assert.doesNotMatch(await act('.local-result', 'text'), /\|/)
    await page.evaluate(() => window.finishCompare())
    await shot('compare')
    assert.match(await act('.local-result .pair-line', 'text'), /循环 Transformer/)
    assert.deepEqual(await page.evaluate(() => calls.map((x) => x.blocks.length)), [6, 2])
    await act('.pick-bar button:last-child')
    await page.keyboard.press('Escape')
    await wait()
    assert.equal(await act('.study-row:not([hidden])', 'count'), 1)
    await page.keyboard.press('Escape')
    await wait()
    assert.equal(await act('.study-row:not([hidden])', 'count'), 20)
    for (let i = 2; i < 5; i++) await act(row, 'click', i)
    assert.equal(await act(row, 'disabled', 5), true)
    await act(row)
    assert.equal(await act(row, 'disabled', 5), false)
    assert.deepEqual(errors, [])
    console.log('PASS desk header, summary tracking, comparison selection and narrow results', dark)
    await page.close()
  }
} finally {
  await browser.close()
}
