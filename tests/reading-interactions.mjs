import { chromium } from 'playwright'
import { readFile, mkdir } from 'node:fs/promises'
import assert from 'node:assert/strict'

const browser = await chromium.launch({ executablePath: process.env.VERSO_TEST_BROWSER })
await mkdir('test-results', { recursive: true })
try {
  for (const reduced of [false, true]) {
    const page = await browser.newPage({
      viewport: { width: 1280, height: 710 },
      reducedMotion: reduced ? 'reduce' : 'no-preference',
    })
    page.setDefaultTimeout(3000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    await page.setContent(
      `<style>body{font:20px/1.6 Georgia;margin:48px;color:#24212b}canvas{display:block}p{margin:12px 0}</style><article><p>The <span>bank</span> provides loans to local businesses.</p><p>We sat along the <span>bank</span> of the river.</p><canvas width="770" height="420"></canvas></article>`,
    )
    await page.evaluate(() => {
      const attach = Element.prototype.attachShadow
      Element.prototype.attachShadow = function (opts) {
        return (this.testRoot = attach.call(this, opts))
      }
      const ctx = document.querySelector('canvas').getContext('2d')
      ctx.fillStyle = '#fcfaf7'
      ctx.fillRect(0, 0, 770, 420)
      const lines = []
      function label(x, y, w, h, s, t, vertical = false) {
        ctx.save()
        ctx.fillStyle = '#233242'
        ctx.font = '550 ' + Math.min(18, Math.floor((vertical ? w : h) * 0.66)) + 'px system-ui'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.translate(x + w / 2, y + h / 2)
        if (vertical) ctx.rotate(-Math.PI / 2)
        ctx.fillText(s, 0, 0, vertical ? h - 2 : w - 2)
        ctx.restore()
        lines.push([x / 0.77, y / 0.42, w / 0.77, h / 0.42, s, t].join('|'))
      }
      label(60, 25, 204, 28, 'Decoder architecture', '解码器架构')
      label(22, 150, 26, 128, 'Data flow', '数据流向', true)
      for (let i = 0; i < 3; i++) {
        const x = 78 + 220 * i
        ctx.fillStyle = ['#e1efe8', '#e5edfa', '#f8e6db'][i]
        ctx.strokeStyle = '#586979'
        ctx.fillRect(x, 100, 174, 195)
        ctx.strokeRect(x, 100, 174, 195)
        label(
          x + 12,
          126,
          150,
          26,
          ['Embedding', 'Attention', 'Output layer'][i],
          ['嵌入层', '注意力机制', '输出层'][i],
        )
        label(x + 17, 180, 140, 25, 'KV cache', 'KV cache')
        label(x + 40, 238, 23, 14, 'Wq', '查询权重矩阵')
        label(x + 67, 238, 23, 14, 'Wk', '键权重矩阵')
        label(x + 94, 238, 23, 14, 'Wv', '值权重矩阵')
        if (i < 2) {
          ctx.beginPath()
          ctx.moveTo(x + 174, 191)
          ctx.lineTo(x + 218, 191)
          ctx.lineTo(x + 211, 186)
          ctx.moveTo(x + 218, 191)
          ctx.lineTo(x + 211, 196)
          ctx.stroke()
        }
      }
      label(68, 340, 170, 22, 'Shared parameters', '跨层共享参数')
      window.requests = []
      window.pending = []
      window.questions = []
      window.clicks = 0
      document.querySelector('canvas').onclick = () => clicks++
      window.chrome = {
        runtime: {
          id: 'fixture',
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
                const value = await chrome.runtime.sendMessage(m)
                if (
                  m.action === 'figure' &&
                  !m.followup &&
                  (m.ocr ? !window.sawOCR : !window.sawReading)
                ) {
                  if (m.ocr) window.sawOCR = true
                  else window.sawReading = true
                  receive({ text: m.ocr ? lines.slice(0, 3).join('\n') : '嵌入层把 token 映射为向量' })
                  await new Promise((done) => {
                    window.continueFlow = done
                  })
                }
                receive(value)
              },
            }
          },
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            requests.push(m.action)
            if (m.action === 'lookup')
              return {
                ok: true,
                data: {
                  word: m.word,
                  auto: true,
                  base: '',
                  phonetic: 'bæŋk',
                  definition: 'n. 银行，岸边',
                  hint: { text: '银行' },
                },
              }
            if (m.action === 'sense')
              return new Promise((done) => pending.push((text) => done({ ok: true, data: text })))
            if (m.action === 'figure' && m.followup) {
              questions.push(JSON.parse(m.text))
              if (questions.at(-1).question === '取消此问')
                return new Promise(
                  (done) => (window.resolveLate = () => done({ ok: true, data: { text: '覆盖了' } })),
                )
              return {
                ok: true,
                data: {
                  text:
                    questions.length === 1
                      ? '输出层合并了局部注意力与全局注意力两个分支的结果。'
                      : '局部分支关注邻近位置，全局分支则可以利用完整上下文。',
                },
              }
            }
            if (m.action === 'figure' && !m.ocr)
              return {
                ok: true,
                data: {
                  evidence: {
                    kind: '原文',
                    quote: 'Local and global branches combine before the next step.',
                  },
                  text: [
                    '嵌入层把 token 映射为向量，经过注意力计算后送入输出层。',
                    '@区域|1|101|238|226|464|嵌入层|把 token 编码成输入向量。',
                    '@区域|2|387|238|226|218|局部注意力|关注相邻位置。',
                    '@区域|2|387|485|226|217|全局注意力|整合较远的上下文。',
                    '@区域|3|673|238|226|464|输出层|合并两条路径的结果。',
                    '@区域|4|101|238|226|464|再次嵌入|开始下一轮计算。',
                  ].join('\n'),
                },
              }
            if (m.action === 'imagePins') return { ok: true, data: [] }
            if (m.action === 'figure')
              return {
                ok: true,
                data: { text: lines.join('\n'), fingerprint: 'b'.repeat(64), edits: {} },
              }
            return { ok: true }
          },
        },
      }
    })
    for (const script of ['reading-ui', 'research', 'dictionary'])
      await page.evaluate(await readFile('dist/' + script + '.js', 'utf8'))
    const wait = () => page.waitForTimeout(reduced ? 70 : 320)
    await page.locator('canvas').hover()
    await page.locator('[data-verse-figure]').click({ position: { x: 16, y: 48 } })
    const layer = page.locator('[data-verse-layer="图表解读"]')
    await layer.waitFor()
    await wait()
    await page.waitForFunction(() => window.sawOCR)
    assert.equal(
      await layer.evaluate(
        (el) => el.testRoot.querySelectorAll('.figure-labels .draft-label[inert]').length,
      ),
      3,
    )
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelectorAll('.regions input').length), 0)
    await page.evaluate(() => window.continueFlow())
    await wait()
    const rects = await layer.evaluate((el) =>
      [...el.testRoot.querySelectorAll('.figure-labels button')].map((b) => {
        const r = b.getBoundingClientRect()
        return {
          x: r.x,
          y: r.y,
          w: r.width,
          h: r.height,
          vertical: b.style.writingMode.startsWith('vertical'),
          badge: b.classList.contains('badge'),
          overflow: b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1,
        }
      }),
    )
    assert.equal(rects.length, 18, JSON.stringify(errors))
    assert(rects[1].vertical && !rects[1].badge)
    assert.equal(rects.filter((b) => b.badge).length, 9)
    for (const a of rects) {
      assert(!a.overflow, JSON.stringify(a))
      for (const b of rects)
        if (a !== b) assert(a.x + a.w <= b.x || a.y + a.h <= b.y || b.x + b.w <= a.x || b.y + b.h <= a.y)
    }
    const b = rects.find((b) => b.badge)
    await page.mouse.move(b.x + 9, b.y + 9)
    await wait()
    const css = await layer.evaluate((el) => {
      const s = getComputedStyle(el.testRoot.querySelector('.badge+.location'))
      return [s.opacity, s.transitionDuration]
    })
    assert.equal(css[0], '1')
    assert.equal(css[1] === '0s', reduced)
    await page.mouse.click(b.x + 9, b.y + 9)
    await page.waitForFunction(
      () =>
        document.querySelector('[data-verse-layer]').testRoot.querySelector('.proof-toggle')
          .ariaExpanded === 'true',
    )
    await wait()
    assert.equal(
      await layer.evaluate((el) => el.testRoot.querySelector('.proof-toggle').ariaExpanded),
      'true',
    )
    await page.screenshot({ path: 'test-results/dense.png' })
    const offset = await layer.evaluate((el) => {
      const body = el.testRoot.querySelector('.content')
      body.scrollTop = 177
      return body.scrollTop
    })
    assert(offset > 0)
    await page.keyboard.press('Escape')
    await page.waitForTimeout(60)
    assert(
      await layer.evaluate(
        (el) => el.testRoot.activeElement === el.testRoot.querySelector('.proof-toggle'),
      ),
    )
    await page.keyboard.press('Enter')
    await wait()
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelector('.content').scrollTop), offset)
    await page.keyboard.press('Escape')
    await wait()
    await page.keyboard.press('Escape')
    await layer.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => requests.filter((r) => r === 'figure').length), 1)
    console.log('PASS dense figure labels, edges, badge location, proof, reduced motion', reduced)
    await page.evaluate(() => {
      const paragraphs = document.querySelectorAll('article p')
      window.distinctContexts = Array.from(paragraphs, (p) => p.innerHTML)
      paragraphs[0].textContent = 'Parallel attention paths'
      paragraphs[0].style.cssText = 'font:600 24px/32px Georgia'
      paragraphs[1].textContent = 'Figure 1. Local and global branches combine before the next step.'
      const ctx = document.querySelector('canvas').getContext('2d')
      ctx.fillStyle = '#fbfaf8'
      ctx.fillRect(0, 0, 770, 420)
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      function block(x, y, h, color, name, sub) {
        ctx.fillStyle = color
        ctx.beginPath()
        ctx.roundRect(x, y, 174, h, 9)
        ctx.fill()
        ctx.fillStyle = '#252434'
        ctx.font = '600 15px system-ui'
        ctx.fillText(name, x + 87, y + h / 2 - 12)
        ctx.fillStyle = '#545469'
        ctx.font = '13px system-ui'
        ctx.fillText(sub, x + 87, y + h / 2 + 13)
      }
      block(78, 100, 195, '#deece5', 'Embedding', 'Input tokens')
      block(298, 100, 92, '#e0e7f4', 'Local attention', 'Nearby positions')
      block(298, 204, 91, '#e0e7f4', 'Global attention', 'Full context')
      block(518, 100, 195, '#f6e6da', 'Output layer', 'Merge branches')
      ctx.lineWidth = 1.5
      ctx.lineJoin = 'round'
      ctx.strokeStyle = '#716975'
      ctx.stroke(
        new Path2D(
          'M252 198h22V146H298l-6 -4m6 4l-6 4M274 198V250H298l-6 -4m6 4l-6 4M472 146H495V250H472M495 198H518l-6 -4m6 4l-6 4',
        ),
      )
      ctx.setLineDash([5, 4])
      ctx.stroke(new Path2D('M605 295V356H165V296'))
      ctx.setLineDash([])
      ctx.stroke(new Path2D('M161 302L165 296L169 302'))
      ctx.fillStyle = '#fbfaf8'
      ctx.fillRect(341, 343, 88, 24)
      ctx.fillStyle = '#716975'
      ctx.fillText('Next step', 385, 355)
    })
    await page.locator('canvas').hover()
    await page.locator('[data-verse-figure]').click({ position: { x: 16, y: 16 } })
    await layer.waitFor()
    await wait()
    await page.waitForFunction(() => window.sawReading)
    assert.match(
      await layer.evaluate((el) => el.testRoot.querySelector('.prose').textContent),
      /映射为向量/,
    )
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelectorAll('.flow-area').length), 0)
    await page.evaluate(() => window.continueFlow())
    await wait()
    console.log(
      'PASS provisional OCR labels and streaming narrative before interactive controls',
      reduced,
    )
    const info = () =>
      layer.evaluate((el) => {
        const root = el.testRoot
        return {
          areas: root.querySelectorAll('.flow-area.lit').length,
          labels: [...root.querySelectorAll('.flow-parts .lit')].map((n) => n.innerText),
          step: root.querySelector('.step')?.innerText,
          text: root.querySelector('.flow-thread')?.innerText,
          detail: root.querySelector('.flow-detail')?.innerText,
        }
      })
    const center = (sel) =>
      layer.evaluate((el, s) => {
        const b = el.testRoot.querySelector(s)
        if (!b) throw Error('Missing ' + s)
        const r = b.getBoundingClientRect()
        return [r.x + r.width / 2, r.y + r.height / 2]
      }, sel)
    const press = async (sel) => page.mouse.click(...(await center(sel)))
    assert.match(
      await layer.evaluate((el) => el.testRoot.querySelector('.trace-links').innerText),
      /原句/,
    )
    await press('.trace-links .jump')
    await wait()
    assert.match(
      await layer.evaluate((el) => el.testRoot.querySelector('.trace').innerText),
      /Local and global/,
    )
    await press('.trace-links .jump')
    await page.mouse.move(2, 2)
    await wait()
    const figure = await page.locator('canvas').boundingBox()
    await page.mouse.move(figure.x + 170, figure.y + 140)
    await wait()
    assert.deepEqual((await info()).labels, ['嵌入层'])
    await press('.focus-part:not([hidden])')
    await wait()
    assert.match((await info()).detail, /输入向量/)
    await page.mouse.move(...(await center('.flow-ref:last-of-type')))
    await wait()
    assert.deepEqual((await info()).labels, ['输出层'])
    await press('.flow-bar .next')
    await wait()
    assert.equal((await info()).areas, 2)
    assert.deepEqual((await info()).labels, ['局部注意力', '全局注意力'])
    assert.equal(await page.evaluate(() => requests.filter((r) => r === 'figure').length), 2)
    await page.screenshot({ path: 'test-results/flow.png' })
    await press('.flow-bar .play')
    await wait()
    assert.match((await info()).step, /3 \/ 4/)
    await press('.flow-bar .play')
    await press('.flow-bar .next')
    assert.match((await info()).step, /4 \/ 4/)
    const question = async (text, enter = true) => {
      await layer.evaluate((el) => el.testRoot.querySelector('.flow-ask input').focus())
      await page.keyboard.insertText(text)
      if (enter) await page.keyboard.press('Enter')
      else await press('.flow-ask button')
      await wait()
    }
    await question('合并了什么？')
    assert.match((await info()).text, /分支/)
    await question('有什么区别？', false)
    const qa = await page.evaluate(() => questions)
    assert.equal(qa.length, 2)
    assert.equal(qa[1].previous.length, 1)
    assert.equal(qa[1].previous[0].question, '合并了什么？')
    assert.equal(qa[1].figure.cropped, false)
    await page.screenshot({ path: 'test-results/flow-ask.png' })
    await question('取消此问')
    await press('.modes [aria-pressed="false"]')
    await wait()
    await page.evaluate(() => resolveLate())
    await press('.modes .explain')
    await wait()
    assert.doesNotMatch((await info()).text, /覆盖了/)
    assert.match((await info()).text, /有什么区别/)
    assert.equal(
      await layer.evaluate((el) => el.testRoot.querySelector('.flow-ask input').value),
      '取消此问',
    )
    await press('.image-preview')
    await wait()
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelector('.art').inert), false)
    await press('.image-preview')
    await wait()
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelector('.art').inert), true)
    await page.keyboard.press('Escape')
    await layer.waitFor({ state: 'detached' })
    await page.mouse.move(figure.x + 60, figure.y + 78)
    await page.keyboard.down('Shift')
    await page.mouse.down()
    await page.mouse.move(figure.x + 490, figure.y + 304, { steps: 6 })
    await page.mouse.up()
    await page.keyboard.up('Shift')
    await layer.waitFor()
    await wait()
    assert.equal(await layer.evaluate((el) => el.testRoot.querySelector('canvas')), null)
    const cropped = await layer.evaluate((el) => {
      const r = el.testRoot.querySelector('.flow-map').getBoundingClientRect()
      return [Math.round(r.width), Math.round(r.height)]
    })
    assert.deepEqual(cropped, [430, 226])
    await question('这个局部呢？')
    const last = await page.evaluate(() => questions.at(-1))
    assert.equal(last.figure.cropped, true)
    assert.deepEqual(last.previous, [])
    await page.keyboard.press('Escape')
    await layer.waitFor({ state: 'detached' })
    assert.equal(await page.evaluate(() => clicks), 0)
    console.log(
      'PASS source module, phrase, parallel, merge and loop, multi-turn text and draft preserved, late reply ignored',
      reduced,
    )
    await page.evaluate(() =>
      document.querySelectorAll('article p').forEach((p, i) => {
        p.innerHTML = distinctContexts[i]
        p.removeAttribute('style')
      }),
    )
    if (reduced) await page.setViewportSize({ width: 368, height: 620 })
    const card = page.locator('[data-verse-dictionary]')
    const click = (sel) => card.evaluate((el, s) => el.testRoot.querySelector(s).click(), sel)
    const state = () =>
      card.evaluate((el) => {
        const s = el.testRoot
        return [
          s.querySelector('.sense').textContent,
          s.querySelector('#senses').textContent,
          s.querySelector('section').offsetHeight,
        ]
      })
    const lookup = async (i, k) => {
      await page.locator('span').nth(i).dblclick()
      await page.waitForFunction((k) => pending.length === k, k)
      await wait()
    }
    await lookup(0, 1)
    assert.equal((await state())[0], '')
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await lookup(1, 2)
    await click('.more')
    await wait()
    const before = await state()
    assert(before[1].includes('银行'))
    await page.evaluate(() => {
      pending[1]('河岸')
      pending[0]('银行')
    })
    await wait()
    assert.deepEqual(await state(), ['河岸', before[1], before[2]])
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await lookup(0, 3)
    await click('[aria-label="修订词义"]')
    await wait()
    await card.evaluate((el) => {
      const field = el.testRoot.querySelector('[aria-label="修订本段词义"]')
      field.value = '商业银行'
      field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }))
    })
    await wait()
    await page.evaluate(() => pending[2]('迟到的结果'))
    await wait()
    assert.equal((await state())[0], '商业银行')
    assert.deepEqual(errors, [])
    console.log('PASS stale context ignored, drawer height stable, manual meaning wins', reduced)
    await page.close()
  }
} finally {
  await browser.close()
}
