import { createServer } from 'node:http'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { readFile, mkdir } from 'node:fs/promises'
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 820, height: 600 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    await page.setContent(
      `<style>body{font:20px/1.6 Georgia;margin:90px;background:${dark ? '#252427' : '#fff'};color:${dark ? '#fff' : '#252427'}}p{margin:0}</style><article><p>Models use <span>attention</span> to weigh context.</p></article>`,
    )
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (opts) {
        const root = attach.call(this, opts)
        this.testRoot = root
        return root
      }
      window.chrome = {
        runtime: {
          id: 'fixture',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            if (m.action === 'lookup')
              return {
                ok: true,
                data: {
                  word: m.word,
                  base: '',
                  phonetic: 'əˈtenʃən',
                  definition: 'n. 注意，关注，照料\nn. 立正姿势',
                  hint: { text: '注意力机制' },
                },
              }
            if (m.action === 'selection')
              return new Promise(
                (done) =>
                  (window.release = () =>
                    done({
                      ok: true,
                      data: {
                        text: '注意力机制可以根据上下文调整每个词的权重。\n比如在这个例子中，模型会把重点放在相关词上。',
                      },
                    })),
              )
            return { ok: true }
          },
        },
      }
    })
    for (const script of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + script + '.js', 'utf8'))
    await page.locator('span').dblclick()
    const card = page.locator('[data-verse-dictionary]')
    await card.waitFor({ timeout: 1500 })
    const wait = async (ms = 300) => page.waitForTimeout(dark ? 45 : ms)
    await wait()
    const point = (sel) =>
      card.evaluate((el, s) => {
        const r = el.testRoot.querySelector(s).getBoundingClientRect()
        return [r.x + r.width * 0.45, r.y + r.height * 0.5]
      }, sel)
    const click = async (sel) => page.mouse.click(...(await point(sel)))
    const drag = async (sel, dx, dy) => {
      const [x, y] = await point(sel)
      await page.mouse.move(x, y)
      await page.mouse.down()
      await page.mouse.move(x + dx, y + dy, { steps: 12 })
      await page.mouse.up()
      await wait()
    }
    const first = await card.boundingBox()
    await drag('header strong', 90, 56)
    const moved = await card.boundingBox()
    assert(
      Math.abs(moved.x - first.x - 90) < 3 && Math.abs(moved.y - first.y - 56) < 3,
      JSON.stringify({ first, moved }),
    )
    await drag('.resize', 70, 80)
    const larger = await card.boundingBox()
    assert(
      larger.width > moved.width + 60 && larger.height > moved.height + 65,
      JSON.stringify({ larger, moved }),
    )
    await page.mouse.dblclick(...(await point('.resize')))
    await wait()
    assert.deepEqual(await card.boundingBox(), first)
    await click('.main')
    await wait()
    assert(
      await card.evaluate(
        (el) =>
          !!el.testRoot.querySelector('.drawer .skeleton') &&
          el.testRoot.querySelector('.sense').innerText === '注意力机制',
      ),
    )
    await page.evaluate(() => release())
    await wait()
    await page.screenshot({ path: 'test-results/reading-' + (dark ? 'dark' : 'light') + '.png' })
    await card.evaluate((el) => {
      const root = el.testRoot
      const p = root.querySelector('#analysis p')
      p.textContent = p.textContent.repeat(18)
    })
    await wait(410)
    const railState = () =>
      card.evaluate((el) => {
        const body = el.testRoot.querySelector('.body'),
          rail = el.testRoot.querySelector('.rail')
        return [
          body.scrollTop,
          body.clientWidth,
          body.scrollWidth,
          rail.hidden,
          rail.getBoundingClientRect().left - body.getBoundingClientRect().right,
          getComputedStyle(rail).opacity,
        ]
      })
    const initial = await railState()
    assert.equal(initial[3], false)
    assert(initial[4] >= 0)
    assert.equal(initial[1], initial[2])
    await drag('.rail i', 0, 55)
    assert((await railState())[0] > initial[0])
    await page.mouse.move(...(await point('.sense')))
    await card.evaluate((el) => el.testRoot.querySelector('.body').focus({ preventScroll: true }))
    await page.keyboard.press('Home')
    await page.waitForTimeout(350)
    assert.equal((await railState())[0], 0)
    await card.evaluate((el) => el.testRoot.querySelector('.body').blur())
    await page.mouse.move(5, 10)
    await page.waitForTimeout(1650)
    assert.equal((await railState())[5], '0')
    console.log('PASS custom thumb stays in margin, drag, keyboard, idle fade')
    await click('.pin')
    await wait()
    await page.setViewportSize({ width: 310, height: 280 })
    await wait()
    const rect = await card.boundingBox()
    assert(
      rect.y >= 0 && rect.x >= 0 && rect.x + rect.width <= 310 && rect.y + rect.height <= 281,
      JSON.stringify(rect),
    )
    const [x, y] = await point('button[aria-label="关闭词典"]')
    assert(x < 310 && y < 280)
    if (dark)
      assert.equal(await card.evaluate((el) => el.testRoot.getAnimations({ subtree: true }).length), 0)
    await page.mouse.click(x, y)
    await card.waitFor({ state: 'detached', timeout: 900 })
    console.log(
      'PASS',
      dark ? 'dark/reduced' : 'light/motion',
      'drag, resize, reset, scoped shimmer and edge close',
    )
    await page.close()
  }
  // Different ports give the two documents distinct origins. Use actual
  // browser CORS enforcement instead of mocking the canvas security check.
  let allow = false,
    anonymous = 0
  const site = createServer((req, res) => {
    res.setHeader('Content-Type', 'text/html')
    res.end(
      '<article><img width=320 height=180 src="http://127.0.0.1:' +
        cdn.address().port +
        '/chart"></article>',
    )
  })
  const cdn = createServer((req, res) => {
    res.setHeader('Content-Type', 'image/svg+xml')
    res.setHeader('Cache-Control', 'no-store')
    if (req.headers.origin) {
      anonymous++
      if (allow) res.setHeader('Access-Control-Allow-Origin', '*')
    }
    res.end(
      '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180"><rect width="320" height="180" fill="green"/></svg>',
    )
  })
  try {
    for (const server of [site, cdn]) await new Promise((r) => server.listen(0, '127.0.0.1', r))
    const page = await browser.newPage()
    await page.goto('http://127.0.0.1:' + site.address().port)
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (opts) {
        const root = attach.call(this, opts)
        this.testRoot = root
        return root
      }
      window.calls = []
      window.chrome = {
        runtime: {
          id: 'local',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            if (!['marks', 'preferences'].includes(m.action)) calls.push(m.action)
            if (m.action === 'imagePins') return { ok: true, data: [] }
            if (m.action === 'figure')
              return { ok: true, data: { text: m.ocr ? 'unexpected OCR' : '整图解读成功' } }
            return { ok: false, error: '截图需要当前标签页权限' }
          },
        },
      }
    })
    for (const file of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + file + '.js', 'utf8'))
    await page.locator('img').hover()
    await page.locator('[data-verse-figure]').click({ position: { x: 16, y: 16 }, timeout: 1600 })
    await page.waitForFunction(
      () =>
        document.querySelector('[data-verse-layer]')?.testRoot.textContent.includes('当前标签页权限'),
      null,
      { timeout: 2100 },
    )
    assert.deepEqual(await page.evaluate(() => calls), ['imagePins', 'crop'])
    allow = true
    await page.waitForTimeout(400)
    const [x, y] = await page.evaluate(() => {
      const retry = [
        ...document.querySelector('[data-verse-layer]').testRoot.querySelectorAll('button'),
      ].find((b) => b.textContent === '重试')
      const r = retry.getBoundingClientRect()
      return [r.x + r.width / 2, r.y + r.height / 2]
    })
    await page.mouse.click(x, y)
    await page.waitForFunction(
      () => document.querySelector('[data-verse-layer]:not([inert])')?.testRoot.querySelector('canvas'),
      null,
      { timeout: 2600 },
    )
    assert.equal(anonymous, 2)
    // Once retry succeeds, the upper action should run the requested reading exactly once.
    assert.deepEqual(await page.evaluate(() => calls), ['imagePins', 'crop', 'figure'])
    assert.deepEqual(
      await page.evaluate(() => {
        const reply = document.querySelector('[data-verse-layer]').testRoot.querySelector('.prose')
        return {
          text: Array.from(reply.querySelectorAll(':scope > p'), (p) => p.textContent).join('\n'),
          origin: reply.querySelector('.trace .jump')?.textContent,
        }
      }),
      { text: '整图解读成功', origin: '原图' },
    )
    console.log('PASS cross-origin denial without model request, retry and one whole-figure reading')
    await page.close()
  } finally {
    site.close()
    cdn.close()
  }
} finally {
  await browser.close()
}
