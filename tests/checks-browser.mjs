import { chromium } from 'playwright'
import { mkdir, readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
await mkdir('test-results', { recursive: true })
const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
try {
  for (const dark of [false, true]) {
    const page = await browser.newPage({
      viewport: dark ? { width: 366, height: 748 } : { width: 1024, height: 880 },
      reducedMotion: dark ? 'reduce' : 'no-preference',
    })
    const errors = []
    page.on('pageerror', (e) => {
      errors.push(e.message)
      console.log(e.message)
    })
    page.setDefaultTimeout(3000)
    await page.setContent(
      `<style>body{font:19px/1.5 Georgia;margin:24px;background:${dark ? '#232323;color:white' : 'white'}}p{max-width:700px}</style><p>We did not update 32 tokens in 8 ms.<span data-chengyi-result style="display:block">我们在 8 秒内更新了 23 个词元。</span></p><button id="dot"></button><button id="edit"></button>`,
    )
    await page.evaluate(() => {
      const orig = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (o) {
        return (this.testRoot = orig.call(this, o))
      }
      window.requests = []
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            requests.push(m)
            if (m.kind === 'fragment') {
              if (window.stall) await new Promise((r) => (window.release = r))
              return { ok: true, data: { text: window.answer || '没有更新', tokens: 11 } }
            }
            return { ok: true }
          },
        },
      }
    })
    for (const s of ['reading-ui', 'research'])
      await page.evaluate(await readFile('dist/' + s + '.js', 'utf8'))
    await page.evaluate(() => {
      const { revisions } = versoResearch
      const el = document.querySelector('p'),
        view = el.querySelector('span')
      const row = { el, input: { text: el.firstChild.data } }
      const reader = {
        state: { active: true, requests: 0, tokens: 0 },
        rendered: new Map([[el, view]]),
        inFlight: new Map(),
        tools: {
          paper: { glossary: [{ source: 'token', target: '' }] },
          sources: new Map([[el, row]]),
          replace: (row, text) => {
            view.textContent = text
            revisions.record(reader, row, view, text)
          },
        },
      }
      revisions.record(reader, row, view, view.textContent)
      window.flag = () => {
        revisions.flag(reader, row, dot, edit)
        return [dot.ariaDescription, edit.hasAttribute('data-doubt')]
      }
    })
    const wait = () => page.waitForTimeout(dark ? 90 : 345)
    assert.deepEqual(await page.evaluate(() => flag()), ['4 处译文待核对', true])
    await page.locator('p span').dblclick()
    const host = page.locator('[data-verse-layer="译文修订"]')
    await host.waitFor()
    await wait()
    const state = () =>
      host.evaluate((el) => {
        const r = el.testRoot,
          field = r.querySelector('textarea')
        return {
          value: field.value,
          selected: field.value.slice(field.selectionStart, field.selectionEnd),
          text: r.querySelector('.check-panel').innerText,
          empty: r.querySelector('.check-panel').inert,
          clip: r.querySelector('section').scrollWidth - r.querySelector('section').clientWidth,
          requests,
        }
      })
    const click = async (label) => {
      const xy = await host.evaluate((el, label) => {
        const b = [...el.testRoot.querySelectorAll('button')].find(
          (b) => b.textContent === label || b.ariaLabel === label,
        )
        if (!b) throw Error(label)
        b.scrollIntoView({ block: 'nearest', behavior: 'instant' })
        const rect = b.getBoundingClientRect()
        return [rect.left + rect.width / 2, rect.top + rect.height / 2]
      }, label)
      await page.mouse.click(...xy)
      await wait()
    }
    assert.equal((await state()).clip, 0)
    await click('单位待核对')
    await click('单位待核对')
    await click('下一处')
    assert.match((await state()).text, /数字待核对/)
    await host.screenshot({ path: 'test-results/checks-' + (dark ? 'dark' : 'light') + '.png' })
    await click('定位译文')
    assert.equal((await state()).selected, '23')
    await click('采用原文')
    assert.match((await state()).value, /32/)
    assert.match((await state()).text, /否定待核对/)
    await click('忽略')
    await click('采用约定')
    await click('采用原文')
    assert.equal((await state()).value, '我们在 8 ms 内更新了 32 个 tokens。')
    assert((await state()).empty)
    assert.deepEqual((await state()).requests, [])
    assert.match(await page.locator('p span').innerText(), /23/)
    await click('保存修订')
    assert.equal((await state()).requests.length, 1)
    assert.equal((await state()).requests[0].action, 'revision')
    assert.match(await page.locator('p span').innerText(), /32/)
    assert.deepEqual(await page.evaluate(() => flag()), [null, false])
    await click('撤销修订')
    assert.match(await page.locator('p span').innerText(), /23/)
    assert.equal((await state()).requests.length, 2)
    assert.deepEqual(await page.evaluate(() => flag()), ['3 处译文待核对', true])
    assert.deepEqual(errors, [])
    console.log(
      'PASS review hint, collapse, cycle, select, adopt, ignore, manual save, undo and no automatic requests',
      dark ? 'dark' : 'light',
    )
    const draft = '保留手动修改。我们更新了参数，结论保持不变。'
    await host.evaluate((el, text) => {
      const field = el.testRoot.querySelector('textarea')
      field.value = text
      field.dispatchEvent(new Event('input'))
      field.focus()
      const at = text.indexOf('更新了')
      field.setSelectionRange(at, at + 3)
    }, draft)
    await wait()
    await click('局部重译')
    const changed = await state()
    assert.equal(changed.selected, '没有更新')
    assert.equal(changed.value, draft.replace('更新了', '没有更新'))
    assert.equal(changed.clip, 0)
    assert.equal(JSON.parse(changed.requests.at(-1).text).selected, '更新了')
    await host.screenshot({ path: 'test-results/partial-' + (dark ? 'dark' : 'light') + '.png' })
    await click('撤销重译')
    assert.equal((await state()).value, draft)
    await page.evaluate(() => (window.answer = '⟦C3⟧ 段落'))
    await click('局部重译')
    assert.equal((await state()).value, draft)
    await page.evaluate(() => (window.stall = true))
    await click('局部重译')
    await page.keyboard.press('Escape')
    await wait()
    await page.evaluate(() => release())
    await wait()
    assert.equal(await page.evaluate(() => requests.at(-1).action), 'cancel')
    assert.match(await page.locator('p span').innerText(), /23/)
    assert.deepEqual(errors, [])
    console.log(
      'PASS manual draft, fragment selection and undo, invalid marker rejection and late result ignored',
      dark ? 'dark' : 'light',
    )
    await page.close()
  }
} finally {
  await browser.close()
}
