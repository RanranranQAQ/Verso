import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const reduced of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1080, height: 620 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
      deviceScaleFactor: 2,
    })
    page.setDefaultTimeout(2900)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setContent(`<!doctype html><style>body{margin:4vw;background:${reduced ? '#242427;color:white' : '#fff;color:#212121'};font:18px/1.5 Georgia}article{max-width:545px}h2{font-size:22px}</style>
    <article><p>A model uses <span>attention</span> to evaluate a sequence.</p>${Array.from({ length: 42 }, (_, i) => '<h2>' + (i + 1) + '. Model architecture and training</h2><p>Attention layers use shared projections for the input.</p>').join('')}</article>`)
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = attach.call(this, o))
      }
      window.calls = []
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            calls.push(m.action)
            if (m.action === 'lookup')
              return {
                ok: true,
                data: {
                  word: m.word,
                  definition: 'n. 关注，留心\nn. 立正姿势',
                  hint: { text: '注意力机制' },
                },
              }
            if (m.action === 'selection')
              return new Promise(
                (done) =>
                  (window.reply = () =>
                    done({
                      ok: true,
                      data: {
                        text:
                          '模型根据上下文调整每个词的权重。\n' +
                          '输入向量经过投影后，用相关性分数决定各位置的贡献。\n'.repeat(14),
                      },
                    })),
              )
            if (m.action === 'glossary') return { ok: true, data: [] }
            return { ok: true }
          },
        },
      }
    })
    for (const name of ['reading-ui', 'research', 'dictionary', 'desk'])
      await page.evaluate(await readFile('dist/' + name + '.js', 'utf8'))
    const wait = () => page.waitForTimeout(reduced ? 55 : 315)
    const desk = page.locator('[data-verse-layer="文章研读"]')
    const card = page.locator('[data-verse-dictionary]')
    const click = async (host, sel) =>
      host.evaluate((el, s) => {
        const b = el.testRoot.querySelector(s)
        b.focus({ preventScroll: true })
        b.click()
      }, sel)
    const scroll = async (host, sel, top) =>
      host.evaluate(
        (el, [s, y]) => {
          const box = el.testRoot.querySelector(s)
          if (y !== undefined) box.scrollTop = y
          return box.scrollTop
        },
        [sel, top],
      )
    const active = async (host) => host.evaluate((el) => el.testRoot.activeElement?.ariaLabel)
    await wait()
    const tabTop = () =>
      desk.evaluate((el) => el.testRoot.querySelector('.tabs').getBoundingClientRect().top)
    const top = await tabTop()
    assert.equal(await scroll(desk, '.content', 336), 336)
    await wait()
    assert.equal(await tabTop(), top)
    await click(desk, '.tabs button:nth-child(2)')
    await wait()
    assert.equal(await scroll(desk, '.content'), 0)
    await click(desk, '.tabs button:first-child')
    await wait()
    assert.equal(await scroll(desk, '.content'), 336)
    assert.equal(await tabTop(), top)
    await click(desk, '.tabs button:first-child')
    assert.equal(await scroll(desk, '.content'), 336)
    await page.locator('p span').dblclick()
    await card.waitFor()
    await wait()
    await click(card, '.main')
    await page.waitForFunction(() => !!window.reply)
    await page.waitForTimeout(50)
    await click(card, '.main')
    await page.evaluate(() => reply())
    await wait()
    assert(await card.evaluate((el) => el.testRoot.querySelector('#analysis').inert))
    await click(card, '.main')
    await wait()
    assert.equal(await scroll(card, '.body', 167), 167)
    await click(card, '.more')
    await page.waitForTimeout(65)
    await click(card, '.main')
    await wait()
    assert.equal(await scroll(card, '.body'), 167)
    await click(card, '[aria-label="加入术语表"]')
    await page.waitForTimeout(42)
    await card.evaluate((el) => (el.testRoot.querySelector('.terms input').value = 'attention layer'))
    await page.keyboard.press('Escape')
    await wait()
    assert.equal(await active(card), '加入术语表')
    assert.equal(await scroll(card, '.body'), 167)
    assert.equal(await scroll(desk, '.content'), 336)
    await click(card, '[aria-label="加入术语表"]')
    await wait()
    assert.equal(
      await card.evaluate((el) => el.testRoot.querySelector('.terms input').value),
      'attention layer',
    )
    await page.keyboard.press('Escape')
    await wait()
    await click(card, '.main')
    await wait()
    await click(card, '.main')
    await wait()
    assert.equal(await scroll(card, '.body'), 167)
    assert.equal(await page.evaluate(() => calls.filter((c) => c === 'selection').length), 1)
    assert.equal(await page.evaluate(() => window.scrollY), 0)
    await page.mouse.move(8, 8)
    await page.screenshot({ path: 'test-results/motion-' + (reduced ? 'dark' : 'light') + '.png' })
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    assert.equal(await scroll(desk, '.content'), 336)
    const selections = await page.evaluate(() => calls.filter((x) => x === 'lookup').length)
    assert.equal(await page.evaluate(() => getSelection().toString().trim()), 'attention')
    const dest = await desk.evaluate((el) => {
      const r = el.testRoot.querySelector('.tabs button:nth-child(2)').getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })
    await page.mouse.click(...dest)
    await page.waitForTimeout(340)
    assert.equal(await card.count(), 0)
    assert.equal(await page.evaluate(() => calls.filter((x) => x === 'lookup').length), selections)
    assert.equal(await page.evaluate(() => getSelection().toString().trim()), 'attention')
    await page.keyboard.press('Escape')
    await desk.waitFor({ state: 'detached' })
    assert.deepEqual(errors, [])
    console.log(
      'PASS independent tab scroll, late response, reversed dictionary, draft, single Escape, focus and page position',
      reduced,
    )
    await page.close()
  }
} finally {
  await browser.close()
}
