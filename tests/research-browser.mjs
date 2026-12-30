import assert from 'node:assert/strict'
export async function suite({ page, worker, tab, toggle, translated, callCount, rpc, options }) {
  await page.evaluate(() => {
    document.body.innerHTML = `<article><h2>Methods</h2>
<p id="def">We introduce Multi-head Latent Attention (MLA) for efficient decoding.</p>
<p>We compare Mixture of Experts (MoE) and dense models.</p>
<div style="height:920px"></div>
<p id="phrase">We propose Multi-head Latent <span>Attention</span> for this task.</p>
<p id="mla">We use <span>MLA</span> in this paper.</p>
<p id="moe">We also use <span>MoE</span> for efficiency.</p>
<p id="second">We use <span>Attention</span> to score items.</p>
<p id="absent">Compare <span>DSA</span> on this benchmark.</p>
<p id="eqn">With a fixed batch size of 32, compute <span data-tex="x^{2}+y">foo</span> at each step.<span hidden>PRIVATE</span></p>
<div style="height:800px"></div></article>`
  })
  await toggle()
  await translated()
  await rpc({ action: 'setShortcut', id: 'mode', value: 'Alt+M' })
  await page.keyboard.press('Alt+m')
  assert.equal((await rpc({ action: 'status' })).mode, 'only')
  await page.keyboard.press('Alt+m')
  assert.equal((await rpc({ action: 'status' })).mode, 'dual')
  await rpc({ action: 'setShortcut', id: 'mode' })
  console.log('PASS live shortcut switches reading mode and restores bilingual')
  const card = page.locator('[data-verse-dictionary]')
  const wait = (ms = 300) => page.waitForTimeout(ms)
  const run = async (command = '', value) => {
    const [{ result }] = await worker.evaluate(
      ([tabId, command, value]) =>
        chrome.scripting.executeScript({
          target: { tabId },
          args: [command, value],
          func: (command, value) => {
            const host = document.querySelector('[data-verse-dictionary]')
            const root = chrome.dom.openOrClosedShadowRoot(host)
            const sheet = root.querySelector('.view:not([inert])')
            if (command === 'math') return !!root.querySelector('math msup')
            if (command === 'field') {
              sheet.querySelector('input').value = value
              return true
            }
            if (command) {
              const button = [
                ...sheet.querySelectorAll('button'),
                ...root.querySelectorAll('.resize'),
              ].find((b) => b.ariaLabel === command || b.textContent.trim() === command)
              if (!button) return 'missing ' + command + ' ' + sheet.innerText
              button.click()
            }
            return sheet.innerText
          },
        }),
      [tab, command, value ?? null],
    )
    assert(!String(result).startsWith('missing'), String(result))
    return result
  }
  const click = async (b) => {
    await run(b)
    await wait()
  }
  const select = async (id) => {
    await page.mouse.click(12, 14)
    await card.waitFor({ state: 'detached', timeout: 1200 })
    const el = page.locator('#' + id + ' > span:first-child')
    await el.evaluate((el) => el.scrollIntoView({ block: 'center', behavior: 'instant' }))
    await wait(240)
    await el.dblclick()
    await card.waitFor({ timeout: 2000 })
    await wait(320)
  }
  await select('phrase')
  await card.screenshot({ path: 'test-results/phrase.png' })
  await click('Multi-head Latent Attention')
  assert.match(await run(), /多头潜在注意力/)
  await click('返回上一级')
  assert.match(await run(), /Attention/)
  await click('修订词义')
  await run('field', '只用于此段')
  await click('保存')
  await select('second')
  assert.doesNotMatch(await run(), /只用于此段/)
  await select('phrase')
  assert.match(await run(), /只用于此段/)
  console.log('PASS expanded source phrase, return and occurrence-specific correction')
  await select('mla')
  await click('首次定义')
  assert.match(await run(), /Methods[\s\S]*introduce Multi-head Latent Attention/)
  const here = await page.evaluate(() => scrollY)
  await click('前往原句')
  assert((await page.evaluate(() => scrollY)) < here)
  await click('返回阅读位置')
  assert.equal(await page.evaluate(() => scrollY), here)
  await select('absent')
  await click('首次定义')
  assert.match(await run(), /未找到/)
  console.log('PASS original acronym sentence, jump, return and missing definition')
  await select('moe')
  await click('深入解释')
  const initial = await run()
  await click('Router')
  assert.match(await run(), /路由器/)
  await click('Top-K')
  assert.match(await run(), /最高/)
  await click('返回上一级')
  await click('返回上一级')
  assert.equal(await run(), initial)
  await click('固定卡片')
  await page.mouse.wheel(0, 450)
  await wait()
  assert(await card.isVisible())
  const old = page.viewportSize()
  await page.setViewportSize({ width: 320, height: 355 })
  await wait()
  const rect = await card.boundingBox()
  assert(
    rect.x >= 0 && rect.y >= 0 && rect.x + rect.width <= 320 && rect.y + rect.height <= 355,
    JSON.stringify(rect),
  )
  await click('取消固定')
  await page.setViewportSize(old)
  await wait()
  console.log('PASS nested concepts, preserved explanation, pin, scroll and edge constraints')
  await select('eqn')
  assert.equal(await run('math'), true)
  const n = await callCount()
  await click('解释公式')
  assert.match(await run(), /变量示例/)
  assert.equal(await callCount(), n + 1)
  const input = await worker.evaluate(() => calls.at(-1).items[0].text)
  assert(input.includes('32') && !input.includes('PRIVATE'))
  await card.screenshot({ path: 'test-results/equation.png' })
  await page.keyboard.press('Escape')
  await card.waitFor({ state: 'detached' })
  console.log('PASS local MathML and explicit contextual formula explanation')
  await page.evaluate(() => {
    const block = document.createElement('section')
    block.innerHTML =
      '<p>Linear warmup <math alttext="t"><mi>t</mi></math><span hidden>PRIVATE</span></p><table><tr><td><math id="schedule" alttext="x^{2}" display="block"><mi>rate</mi></math></td></tr></table><p>Use <math alttext="steps=4000"><mi>steps</mi></math><code>EXCLUDED</code> per stage.</p>'
    document.querySelector('article').append(block)
    document.querySelector('#schedule').scrollIntoView({ block: 'center' })
  })
  // Let the new surrounding paragraphs finish translating before aiming at the formula.
  await wait(480)
  await translated()
  await page.locator('#schedule mi').dblclick()
  await card.waitFor()
  await wait()
  await click('解释公式')
  const context = JSON.parse(await worker.evaluate(() => calls.at(-1).items[0].text))
  assert.match(context.before, /Linear warmup t/)
  assert.match(context.after, /steps=4000/)
  assert.doesNotMatch(context.before + context.after, /EXCLUDED|PRIVATE/)
  await page.keyboard.press('Escape')
  await page.evaluate(() => document.querySelector('#schedule').closest('section').remove())
  console.log('PASS display math with inline notation, hidden text and code exclusions')
  await page.evaluate(() => {
    const el = document.querySelector('#eqn')
    el.insertAdjacentHTML(
      'afterend',
      '<div id="references"><a href="#def">[12]</a> · <a href="#f">Figure 3</a> · <a href="#eqn">Equation 5</a></div><figure id="f"><canvas width="450" height="180"></canvas><figcaption>Figure 3. A chart of loss.</figcaption></figure>',
    )
    const c = document.querySelector('canvas').getContext('2d')
    c.font = '24px Arial'
    c.fillText('Router', 40, 54)
    // Moving the lower-right crop must change the JPEG, not resample identical white pixels.
    c.fillText('Decoder', 260, 118)
    document.querySelector('#references').scrollIntoView({ block: 'center' })
  })
  await wait(600)
  const before = await callCount()
  const ui = page.locator('[data-verse-layer]')
  const action = async (command) =>
    worker.evaluate(
      async ([tabId, command]) =>
        (
          await chrome.scripting.executeScript({
            target: { tabId },
            args: [command],
            func: (c) => {
              const root = chrome.dom.openOrClosedShadowRoot(
                document.querySelector('[data-verse-layer]'),
              )
              if (c === 'write') {
                const el = root.querySelector('textarea')
                el.value = '手动修改'
                el.dispatchEvent(new Event('input'))
                return true
              }
              if (c === 'text') return root.querySelector('textarea').value
              if (c === 'select') {
                const fields = root.querySelectorAll('.list input')
                fields[0].click()
                fields[1].click()
                return true
              }
              if (c === 'ask') {
                const field = root.querySelector('.ask-box textarea')
                field.value = 'MLA 有什么作用？'
                field.dispatchEvent(new Event('input'))
                root.querySelector('.ask-box button').click()
                return true
              }
              if (c === 'route-open' || c === 'route-done' || c === 'remove-paper') {
                root
                  .querySelector(
                    c === 'route-open'
                      ? '.road-head'
                      : c === 'route-done'
                        ? '.stop [role=checkbox]'
                        : '.pair-entry .icon',
                  )
                  .click()
                return true
              }
              if (c === 'fold') {
                root.querySelector('.tree .icon').click()
                return true
              }
              if (c === 'source') {
                root.querySelector('.panel:not([hidden]) .jump').click()
                return true
              }
              if (c === 'add') {
                root.querySelector('.entry .icon:last-child').click()
                const f = root.querySelector('.entry input')
                f.value = '测试译法'
                f.nextElementSibling.click()
                return true
              }
              if (c === 'art' || c === 'crop' || c === 'figure-region')
                return root
                  .querySelector('.' + c)
                  .getBoundingClientRect()
                  .toJSON()
              if (c === 'proof-state') {
                const section = root.querySelector('section')
                const r = section.getBoundingClientRect()
                const toggle = root.querySelector('.proof-toggle')
                const list = root.querySelector('.regions')
                return {
                  expanded: toggle.ariaExpanded === 'true',
                  inert: !!list.closest('[inert]'),
                  width: r.width,
                  height: r.height,
                  visible: getComputedStyle(list).visibility === 'visible',
                  text: list.querySelector('input:last-child')?.value,
                }
              }
              if (c === 'pin')
                return root.querySelector('.figure-labels button').getBoundingClientRect().toJSON()
              if (c === 'label-visibility')
                return getComputedStyle(root.querySelector('.figure-labels button')).visibility
              if (c === 'pin-text')
                return root.querySelector('.figure-labels button')?.textContent ?? null
              if (c === 'translate') {
                const input = root.querySelector('.regions input:last-child')
                input.value = '新译'
                input.dispatchEvent(new Event('input'))
                return root.querySelector('.figure-labels button').textContent
              }
              if (c === 'focus') return root.activeElement?.ariaLabel
              if (c === 'edit') {
                const el = root.querySelector('.regions input')
                el.value = 'Fixed'
                el.dispatchEvent(new Event('input'))
                return root.querySelector('.figure-labels button').title
              }
              if (c === 'math') return !!root.querySelector('math')
              if (c === 'image') return !!root.querySelector('canvas')
              if (c) {
                const button = [...root.querySelectorAll('button')].find(
                  (b) => b.textContent === c || b.ariaLabel === c,
                )
                if (!button) return 'missing ' + c
                button.click()
              }
              return root.querySelector('section').innerText
            },
          })
        )[0].result,
      [tab, command || ''],
    )
  for (const [i, what] of ['ref', 'image', 'math'].entries()) {
    const link = page.locator('#references a').nth(i)
    if (i === 0) await link.hover()
    else await link.focus()
    const pos = await page.evaluate(() => scrollY)
    await ui.waitFor({ timeout: 1600 })
    await wait(330)
    if (i === 0) assert.match(await action(), /introduce/)
    else assert(await action(what), what)
    await page.keyboard.press('Escape')
    await ui.waitFor({ state: 'detached', timeout: 900 })
    assert.equal(await page.evaluate(() => scrollY), pos)
  }
  console.log('PASS reference, figure and equation preview via pointer and keyboard')
  // Supply only the browser capture result. Run the real crop in the service
  // worker under the shipped CSP, which deliberately excludes data: from connect-src.
  const png = await page.evaluate(() => {
    const out = document.createElement('canvas')
    out.width = 160
    out.height = 100
    const ctx = out.getContext('2d')
    ctx.fillStyle = 'red'
    ctx.fillRect(40, 25, 80, 50)
    return out.toDataURL()
  })
  const crop = await worker.evaluate(
    async ([tabId, data]) => {
      const capture = chrome.tabs.captureVisibleTab
      try {
        chrome.tabs.captureVisibleTab = async () => data
        const [frame] = await chrome.scripting.executeScript({
          target: { tabId },
          func: async () => {
            const reply = await chrome.runtime.sendMessage({
              action: 'crop',
              rect: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 },
            })
            if (!reply.ok) return reply.error
            const img = new Image()
            img.src = reply.data
            await img.decode()
            const ctx = document.createElement('canvas').getContext('2d')
            ctx.drawImage(img, 0, 0)
            return [img.width, img.height, ctx.getImageData(0, 0, 1, 1).data[0] > 240]
          },
        })
        return frame.result
      } finally {
        chrome.tabs.captureVisibleTab = capture
      }
    },
    [tab, png],
  )
  assert.deepEqual(crop, [80, 50, true])
  assert.equal(await callCount(), before)
  console.log('PASS screenshot crop with production CSP and no model request')
  await page.locator('#f canvas').hover()
  const button = page.locator('[data-verse-figure]')
  await button.waitFor({ timeout: 1800 })
  assert.equal(await callCount(), before)
  await button.click({ position: { x: 16, y: 16 } })
  await ui.waitFor({ timeout: 1600 })
  await wait(500)
  assert.equal(await callCount(), before + 1)
  assert.match(await action(), /横轴/)
  assert.doesNotMatch(await action(), /取消选区|拖动框选|拖动重选|点框外看整图/)
  const last = () => worker.evaluate(() => calls.at(-1))
  const req = await last()
  assert(req.image.startsWith('data:image/jpeg;') && req.items[0].text.includes('chart of loss'))
  assert.equal(JSON.parse(req.items[0].text).cropped, false)
  assert.equal(await action('image'), true)
  await action('解读图表')
  const r = await action('art')
  const drag = async (x, y, u, v) => {
    await page.mouse.move(r.x + r.width * x, r.y + r.height * y)
    await page.mouse.down()
    await page.mouse.move(r.x + r.width * u, r.y + r.height * v, { steps: 4 })
    await page.mouse.up()
  }
  await drag(0.07, 0.1, 0.55, 0.73)
  await wait(450)
  assert.equal(await callCount(), before + 2)
  const cropped = await last()
  assert(cropped.image.length < req.image.length && JSON.parse(cropped.items[0].text).cropped)
  assert.match(await action(), /横轴/)
  const initialRect = await action('crop')
  await drag(0.55, 0.73, 0.72, 0.83)
  await wait(450)
  const resized = await action('crop')
  assert(Math.abs(resized.x - initialRect.x) < 2 && resized.width > initialRect.width + 20)
  assert.equal(await callCount(), before + 3)
  // Begin inside an existing crop. Tiny accidental strokes must not discard it.
  await drag(0.48, 0.62, 0.2, 0.2)
  await wait(450)
  const second = await action('crop')
  assert(second.x > initialRect.x + 20 && second.width < initialRect.width)
  await drag(0.05, 0.2, 0.8, 0.21)
  assert.deepEqual(await action('crop'), second)
  await page.mouse.click(r.x + 6, r.y + 10)
  await wait()
  assert.equal((await action('crop')).width, 0)
  assert.equal(await callCount(), before + 4)
  assert.match(await action(), /横轴/)
  console.log(
    'PASS automatic whole figure, redraw inside selection, corner resize, invalid drag and cached whole',
  )
  await worker.evaluate(() => {
    globalThis.delay = 1050
  })
  await drag(0.02, 0.03, 0.65, 0.76)
  await wait(320)
  assert.equal(await callCount(), before + 5)
  await worker.evaluate(() => {
    globalThis.delay = 15
  })
  await drag(0.95, 0.94, 0.5, 0.31)
  await action('识图翻译')
  await wait(1150)
  assert.equal(await callCount(), before + 6)
  assert.doesNotMatch(await action(), /横轴|重试/)
  const checkProof = async (expanded) => {
    await wait(380)
    const state = await action('proof-state')
    assert.equal(state.expanded, expanded)
    assert.equal(state.inert, !expanded)
    assert.equal(state.visible, expanded)
    assert(expanded ? state.height > 70 && state.width > 300 : state.height <= 48 && state.width <= 270)
    return state
  }
  await checkProof(false)
  await action('校对')
  await checkProof(true)
  assert.equal(await action('edit'), 'Fixed')
  await action('校对')
  await checkProof(false)
  await action('查看原图')
  await action('查看译文')
  const pin = await action('pin')
  await page.mouse.click(pin.x + pin.width / 2, pin.y + pin.height / 2)
  await wait(275)
  assert.equal(await action('focus'), '修正原文')
  await checkProof(true)
  assert.equal(await action('image'), false)
  assert.equal(await action('translate'), '新译')
  await page.keyboard.press('Escape')
  await checkProof(false)
  await action('校对')
  assert.equal((await checkProof(true)).text, '新译')
  assert.equal(await callCount(), before + 6)
  console.log('PASS folded OCR toolbar, correction focus, Escape, edit retention and no new requests')
  const originalFrame = await action('figure-region')
  await page.mouse.move(pin.x + pin.width / 2, pin.y + pin.height / 2)
  await page.mouse.down()
  await page.mouse.move(pin.x + pin.width / 2 - 40, pin.y + pin.height / 2 - 15, { steps: 6 })
  await page.mouse.up()
  await wait(480)
  assert.equal(await callCount(), before + 7)
  assert.equal((await last()).items[0].text, '识别选区')
  await checkProof(false)
  await action('校对')
  await checkProof(true)
  assert.equal(await action('edit'), 'Fixed')
  await action('校对')
  await checkProof(false)
  const movedFrame = await action('figure-region')
  assert(Math.abs(movedFrame.x - originalFrame.x + 40) < 2)
  assert.equal(await action('image'), false)
  const billed = await callCount()
  await action('识图翻译')
  await wait()
  assert.equal(await callCount(), billed)
  await ui.screenshot({ path: 'test-results/regions.png' })
  await page.mouse.move(movedFrame.x + 20, movedFrame.y + 45)
  await page.mouse.down()
  await page.mouse.move(movedFrame.x + 60, movedFrame.y + 40, { steps: 6 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  assert.deepEqual(await action('figure-region'), movedFrame)
  await page.keyboard.press('Escape')
  await wait()
  assert.equal(await callCount(), billed)
  console.log('PASS replacement during pending request, OCR label drag, edits, comparison and close')
  const source = page.locator('#f canvas')
  await source.scrollIntoViewIfNeeded()
  const pos = await source.boundingBox()
  const shield = page.locator('[data-verse-gesture]')
  const frame = page.locator('[data-verse-crop]')
  const hold = () => page.keyboard.down('Shift')
  const release = () => page.keyboard.up('Shift')
  const plainDrag = async () => {
    await page.mouse.move(pos.x + 25, pos.y + 20)
    await page.mouse.down()
    await page.mouse.move(pos.x + 140, pos.y + 90, { steps: 5 })
    await page.mouse.up()
  }
  await plainDrag()
  await wait()
  assert.equal(await callCount(), billed)
  assert.equal(await ui.count(), 0)
  await page.mouse.move(pos.x + 25, pos.y + 20)
  await hold()
  await shield.waitFor({ timeout: 1200 })
  assert.equal(await shield.evaluate((el) => getComputedStyle(el).cursor), 'crosshair')
  await page.mouse.down()
  await page.mouse.move(pos.x + 140, pos.y + 90, { steps: 5 })
  await frame.waitFor({ timeout: 1000 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await release()
  assert.equal(await frame.count(), 0)
  assert.equal(await shield.count(), 0)
  assert.equal(await callCount(), billed)
  await page.mouse.move(5, 5)
  await hold()
  await page.mouse.move(pos.x + 125, pos.y + 94)
  await shield.waitFor({ timeout: 1000 })
  await page.mouse.down()
  await page.mouse.move(pos.x + 25, pos.y + 24, { steps: 5 })
  await release()
  await page.mouse.up()
  await ui.waitFor({ timeout: 1200 })
  await wait(420)
  assert.equal(await callCount(), billed + 1)
  assert.equal(await action('image'), false)
  assert.match(await action(), /横轴/)
  assert.doesNotMatch(await action(), /拖动重选|点框外看整图|拖动框选/)
  assert(JSON.parse((await last()).items[0].text).cropped)
  await page.keyboard.press('Escape')
  await ui.waitFor({ state: 'detached' })
  console.log(
    'PASS Shift canvas, crosshair, unmodified drag, reverse drag, Escape and early Shift release',
  )

  // An 800x400 image inside a 400x300 object-fit box, with a native link.
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas')
    canvas.width = 800
    canvas.height = 400
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = 'red'
    ctx.fillRect(0, 0, 800, 400)
    ctx.fillStyle = 'blue'
    ctx.fillRect(400, 0, 400, 400)
    const link = document.createElement('a')
    link.id = 'linked-figure'
    link.href = '/normal-image-link'
    link.dataset.clicks = '0'
    link.onclick = (e) => {
      e.preventDefault()
      link.dataset.clicks = String(Number(link.dataset.clicks) + 1)
    }
    const img = new Image()
    img.style.cssText = 'width:400px;height:300px;display:block;object-fit:contain;max-width:none'
    img.src = canvas.toDataURL()
    window.viewerEvents = []
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dragstart'])
      img.addEventListener(type, () => window.viewerEvents.push(type))
    link.append(img)
    document.querySelector('#f').append(link)
    await img.decode()
    img.scrollIntoView({ block: 'center' })
  })
  const link = page.locator('#linked-figure')
  const img = link.locator('img')
  await wait(300)
  await img.click({ position: { x: 50, y: 130 } })
  assert.equal(await link.getAttribute('data-clicks'), '1')
  assert.deepEqual(await page.evaluate(() => window.viewerEvents.splice(0)), [
    'pointerdown',
    'mousedown',
    'pointerup',
    'mouseup',
    'click',
  ])
  const linkRect = await img.boundingBox()
  const drawOnLink = async (x, y, u, v) => {
    await page.mouse.move(linkRect.x + x, linkRect.y + y)
    await page.mouse.down()
    await page.mouse.move(linkRect.x + u, linkRect.y + v, { steps: 6 })
    await page.mouse.up()
  }
  await page.mouse.move(linkRect.x + 75, linkRect.y + 80)
  await hold()
  await page.mouse.down()
  await page.mouse.move(linkRect.x + 180, linkRect.y + 180, { steps: 6 })
  await page.mouse.wheel(0, 2)
  await wait(500)
  await page.mouse.up()
  await release()
  assert.deepEqual(await page.evaluate(() => window.viewerEvents.splice(0)), [])
  assert.equal(await page.locator('[data-verse-crop]').count(), 0)
  assert.equal(await link.getAttribute('data-clicks'), '1')
  assert.equal(await callCount(), billed + 1)
  Object.assign(linkRect, await img.boundingBox())
  await hold()
  await drawOnLink(220, 80, 360, 200)
  await release()
  assert.deepEqual(await page.evaluate(() => window.viewerEvents.splice(0)), [])
  await ui.waitFor({ timeout: 1200 })
  await wait(500)
  assert.equal(await link.getAttribute('data-clicks'), '1')
  assert.equal(await callCount(), billed + 2)
  const decoded = async () =>
    page.evaluate(
      async (data) => {
        const image = new Image()
        image.src = data
        await image.decode()
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.drawImage(image, 0, 0)
        const [red] = ctx.getImageData(2, 2, 1, 1).data
        return [image.width, image.height, red > 220]
      },
      (await last()).image,
    )
  assert.deepEqual(await decoded(), [280, 240, false])
  await hold()
  await drawOnLink(40, 115, 170, 205)
  await release()
  await wait(550)
  assert.equal(await link.getAttribute('data-clicks'), '1')
  assert.equal(await callCount(), billed + 3)
  assert.deepEqual(await decoded(), [260, 180, true])
  const checkFrame = async (x, y, w, h) => {
    const rect = await action('figure-region')
    const base = await img.boundingBox()
    assert.deepEqual([rect.x - base.x, rect.y - base.y, rect.width, rect.height].map(Math.round), [
      x,
      y,
      w,
      h,
    ])
  }
  await checkFrame(40, 115, 130, 90)
  await page.mouse.move(linkRect.x + 95, linkRect.y + 150)
  await page.mouse.down()
  await page.mouse.move(linkRect.x + 265, linkRect.y + 150, { steps: 10 })
  await wait()
  await checkFrame(210, 115, 130, 90)
  assert.equal(await callCount(), billed + 3)
  await page.mouse.up()
  await wait(400)
  assert.equal(await callCount(), billed + 4)
  assert.deepEqual(await decoded(), [260, 180, false])
  await drawOnLink(210, 150, 170, 150)
  await wait(400)
  await checkFrame(170, 115, 170, 90)
  assert.equal(await callCount(), billed + 5)
  assert.deepEqual(await decoded(), [340, 180, true])
  await drawOnLink(340, 205, 380, 225)
  await wait(400)
  await checkFrame(170, 115, 210, 110)
  assert.equal(await callCount(), billed + 6)
  assert.deepEqual(await decoded(), [420, 220, true])
  await page.mouse.click(linkRect.x + 203, linkRect.y + 171)
  await page.mouse.down()
  await page.mouse.move(linkRect.x + 90, linkRect.y + 160, { steps: 5 })
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await wait()
  await checkFrame(170, 115, 210, 110)
  assert.equal(await callCount(), billed + 6)
  assert.equal(await link.getAttribute('data-clicks'), '1')
  await page.evaluate(() => window.scrollBy(0, -60))
  await wait()
  await checkFrame(170, 115, 210, 110)
  await img.evaluate((el) => (el.style.width = '320px'))
  await wait()
  await checkFrame(136, 122, 168, 88)
  assert.equal(await callCount(), billed + 6)
  assert.match(await action(), /横轴/)
  console.log(
    'PASS persistent source region, move, side/corner resize, Escape rollback, scroll and reflow',
  )
  assert.equal(await action('image'), false)
  await action('识图翻译')
  await wait(650)
  assert.equal(await callCount(), billed + 7)
  assert.equal(await action('image'), false)
  const checkLabel = async () => {
    const label = await action('pin'),
      bounds = await action('figure-region')
    assert(Math.abs(label.x - bounds.x - bounds.width * 0.06) < 2)
    assert(Math.abs(label.y - bounds.y - bounds.height * 0.03) < 2)
    assert(Math.abs(label.width - bounds.width * 0.46) < 2)
    assert(Math.abs(label.height - bounds.height * 0.16) < 2)
  }
  await checkLabel()
  assert.equal(await action('pin-text'), '路由器')
  await action('查看原图')
  assert.equal((await action('pin')).width, 0)
  await action('查看译文')
  await page.evaluate(() => window.scrollBy(0, 40))
  await img.evaluate((el) => (el.style.width = '400px'))
  await wait()
  await checkLabel()
  await checkFrame(170, 115, 210, 110)
  await checkProof(false)
  await action('校对')
  await checkProof(true)
  assert.equal(await action('translate'), '新译')
  await action('解读图表')
  await wait()
  assert.equal(await action('image'), false)
  assert.match(await action(), /横轴/)
  await checkFrame(170, 115, 210, 110)
  assert.equal(await action('pin-text'), null)
  await action('识图翻译')
  assert.equal(await action('pin-text'), '新译')
  await checkProof(false)
  assert.equal(await callCount(), billed + 7)
  console.log(
    'PASS original-image OCR, no duplicate preview, label coordinates, comparison, edits and cached reading',
  )
  await action('关闭')
  await ui.waitFor({ state: 'detached' })
  await img.click({ position: { x: 52, y: 135 } })
  assert.equal(await link.getAttribute('data-clicks'), '2')
  await img.hover()
  await button.waitFor({ timeout: 1600 })
  await button.click({ position: { x: 16, y: 48 } })
  await ui.waitFor({ timeout: 1600 })
  await wait(480)
  assert.equal(await callCount(), billed + 8)
  assert.equal((await last()).items[0].text, '识别选区')
  assert.deepEqual(await decoded(), [800, 400, true])
  assert.equal(await action('image'), false)
  assert.equal(await action('pin-text'), '路由器')
  assert.equal(await link.getAttribute('data-clicks'), '2')
  await checkProof(false)
  await page.keyboard.down('Alt')
  await wait(200)
  assert.equal(await action('label-visibility'), 'hidden')
  await page.keyboard.up('Alt')
  assert.equal(await action('label-visibility'), 'visible')
  await rpc({ action: 'setShortcut', id: 'original', value: 'Alt+O' })
  await page.keyboard.down('Alt')
  await wait(180)
  assert.equal(await action('label-visibility'), 'visible')
  await page.keyboard.down('o')
  await wait(180)
  assert.equal(await action('label-visibility'), 'hidden')
  await rpc({ action: 'setShortcut', id: 'original', value: '' })
  assert.equal(await action('label-visibility'), 'visible')
  await page.keyboard.up('o')
  await page.keyboard.up('Alt')
  await rpc({ action: 'setShortcut', id: 'original' })
  const editAt = await action('pin')
  const dbl = () => page.mouse.dblclick(editAt.x + editAt.width / 2, editAt.y + editAt.height / 2)
  await dbl()
  assert.equal(await action('focus'), '编辑图上译文')
  await page.keyboard.insertText('取消这条')
  await page.keyboard.press('Escape')
  assert.equal(await action('pin-text'), '路由器')
  await dbl()
  assert.equal(await action('focus'), '编辑图上译文')
  await page.keyboard.insertText('路由模块')
  await page.keyboard.press('Enter')
  assert.equal(await action('pin-text'), '路由模块')
  assert.equal((await checkProof(false)).text, '路由模块')
  await action('固定卡片')
  await action('校对')
  await checkProof(true)
  await action('校对')
  await checkProof(false)
  await action('关闭')
  await ui.waitFor({ state: 'detached' })
  console.log(
    'PASS lower image button starts only full-image OCR, no link activation, folded pinned toolbar',
  )
  const reopen = async (extra) => {
    await page.mouse.move(2, 2)
    await img.hover()
    await button.waitFor({ timeout: 1600 })
    await button.click({ position: { x: 16, y: 48 } })
    await ui.waitFor({ timeout: 1600 })
    assert.equal((await checkProof(false)).text, '路由模块')
    assert.equal(await action('pin-text'), '路由模块')
    assert.equal(await callCount(), billed + 8 + extra)
    assert.equal(await link.getAttribute('data-clicks'), '2')
    await action('关闭')
    await ui.waitFor({ state: 'detached' })
  }
  await reopen(0)
  await rpc({ action: 'save', patch: { cache: false } })
  await reopen(1)
  await rpc({ action: 'save', patch: { cache: true } })
  await reopen(1)
  await rpc({ action: 'clear' })
  await reopen(2)
  console.log(
    'PASS Alt original, double-click in-place edit/cancel, cached reopen, cache opt-out and clear preserve corrections',
  )
  await link.evaluate((el) => el.remove())
  console.log(
    'PASS direct linked image, object-fit letterboxing, native click, redraw and original resolution',
  )
  await source.scrollIntoViewIfNeeded()
  Object.assign(pos, await source.boundingBox())
  await rpc({ action: 'save', patch: { figureGesture: 'direct' } })
  await plainDrag()
  await ui.waitFor({ timeout: 1300 })
  await wait(370)
  assert.equal(await callCount(), billed + 11)
  assert.equal(await action('image'), false)
  await page.keyboard.press('Escape')
  await ui.waitFor({ state: 'detached' })
  await rpc({ action: 'save', patch: { figureGesture: 'shift' } })
  await plainDrag()
  await wait()
  assert.equal(await callCount(), billed + 11)
  await assert.rejects(rpc({ action: 'save', patch: { figureGesture: 'unexpected' } }), /阅读偏好/)
  console.log('PASS live figure gesture switch, restore Shift and reject invalid settings')
  await toggle()
  await rpc({ action: 'holdSetting', site: 'http://127.0.0.1', enabled: true })
  const patch = async (patch) => rpc({ action: 'save', patch })
  await patch({ hover: true, remember: true, onDemand: true })
  await page.reload()
  await wait(480)
  const strong = page.locator('#main strong').first()
  const count = await callCount()
  await strong.hover()
  await wait(60)
  await page.mouse.move(0, 0)
  await wait(520)
  assert.equal(await callCount(), count)
  await strong.hover()
  await page.locator('[data-verse-layer="句子翻译"]').waitFor({ timeout: 1800 })
  await wait(250)
  assert.equal(await callCount(), count + 1)
  const peek = await worker.evaluate(() => calls.at(-1).items[0].text)
  assert(peek.startsWith('The advantage') && peek.includes('baseline') && !peek.includes('get_value'))
  await page.mouse.move(0, 0)
  await ui.waitFor({ state: 'detached', timeout: 1200 })
  console.log('PASS dwell translation skips fleeting pointer movement')
  await patch({ onDemand: false })
  await strong.hover()
  await page.mouse.down()
  await wait(720)
  await page.mouse.up()
  const bilingual = page.locator('#main [data-chengyi-result]')
  await bilingual.waitFor({ timeout: 2000 })
  await wait(640)
  await page.reload()
  await bilingual.waitFor({ timeout: 3800 })
  await wait(340)
  assert((await rpc({ action: 'status' })).single)
  await toggle()
  await translated()
  await wait(450)
  const total = await callCount()
  await patch({ typography: { size: 130, line: 170, font: 'serif', opacity: 75, gap: 60 } })
  await wait(120)
  assert.equal(await bilingual.evaluate((el) => getComputedStyle(el).opacity), '0.75')
  assert.equal(await callCount(), total)
  await strong.click()
  await page.mouse.move(4, 4)
  await wait(100)
  assert.equal(await page.evaluate(() => CSS.highlights.get('verso-paired-reading')?.size), 2)
  await page.keyboard.press('Escape')
  assert.equal(await page.evaluate(() => CSS.highlights.has('verso-paired-reading')), false)
  console.log('PASS live typography without requests and sentence locking')
  await strong.hover()
  await page.mouse.down()
  await wait(710)
  await page.mouse.up()
  await bilingual.waitFor({ state: 'hidden', timeout: 1300 })
  await wait(600)
  await page.reload()
  await page.locator('#abstract [data-chengyi-result]').waitFor({ timeout: 3700 })
  await bilingual.waitFor({ state: 'attached', timeout: 2000 })
  assert(await bilingual.isHidden())
  await wait(300)
  assert.equal((await rpc({ action: 'status' })).single, false)
  await toggle()
  await wait(320)
  console.log('PASS single and full-page reading restore')
  await toggle()
  await translated()
  const revise = page.locator('#abstract [data-chengyi-result]')
  await revise.waitFor({ timeout: 2300 })
  await revise.dblclick()
  await ui.waitFor({ timeout: 1200 })
  await wait(250)
  const change = async (name) => {
    const x = await action(name)
    assert(x !== undefined && !String(x).startsWith('missing'), name + ': ' + x)
    await wait(360)
  }
  const start = await callCount()
  await change('直译')
  await change('意译')
  await change('精译')
  await change('直译')
  assert.equal(await callCount(), start + 3)
  await change('质量检查')
  assert.match(await action(), /数字/)
  assert.doesNotMatch(await revise.innerText(), /批量/)
  await change('采用建议')
  assert.equal(await action('text'), '批量为 32。')
  await action('write')
  await change('保存修订')
  assert.equal(await revise.innerText(), '手动修改')
  await ui.screenshot({ path: 'test-results/revisions.png' })
  await wait(420)
  await page.reload()
  await revise.waitFor({ timeout: 3700 })
  assert.equal(await revise.innerText(), '手动修改')
  const beforeRewrite = await callCount()
  await revise.evaluate((el) => {
    const n = el.firstChild
    getSelection().setBaseAndExtent(n, 0, n, 1)
  })
  await page.keyboard.press('Shift+ArrowRight')
  const tools = page.locator('[data-verse-tools]')
  await tools.waitFor({ timeout: 2000 })
  await wait(320)
  assert.equal(await callCount(), beforeRewrite)
  const [rewrite] = await worker.evaluate(
    (tabId) =>
      chrome.scripting.executeScript({
        target: { tabId },
        func: () => {
          const root = chrome.dom.openOrClosedShadowRoot(document.querySelector('[data-verse-tools]'))
          const b = [...root.querySelectorAll('button')].find((el) => el.textContent === '局部重译')
          if (!b) return root.innerText
          b.click()
          return true
        },
      }),
    tab,
  )
  assert.equal(rewrite.result, true)
  await ui.waitFor({ timeout: 2000 })
  await wait(500)
  assert.equal(await action('text'), '人工修改')
  assert.equal(await revise.innerText(), '手动修改')
  assert.equal(await callCount(), beforeRewrite + 1)
  await ui.screenshot({ path: 'test-results/fragment.png' })
  await change('撤销重译')
  assert.equal(await action('text'), '手动修改')
  await change('局部重译')
  assert.equal(await action('text'), '人工修改')
  await change('保存修订')
  assert.equal(await revise.innerText(), '人工修改')
  await page.reload()
  await revise.waitFor({ timeout: 3700 })
  assert.equal(await revise.innerText(), '人工修改')
  await revise.dblclick()
  await wait(320)
  await change('撤销修订')
  assert.equal(await revise.innerText(), '手动修改')
  console.log(
    'PASS selected translation, draft undo, retry, save, reload and prior manual correction restored',
  )
  await change('撤销修订')
  assert.notEqual(await revise.innerText(), '手动修改')
  await page.keyboard.press('Escape')
  console.log('PASS double-click editor, three cached variants, review opt-in, persistence and undo')
  await wait(320)
  await page.locator('#main > strong').dblclick()
  await card.waitFor({ timeout: 1800 })
  await click('高亮与批注')
  await ui.waitFor({ timeout: 1500 })
  await change('湖蓝')
  await action('write')
  await change('保存')
  await wait(480)
  assert.equal(await page.evaluate(() => CSS.highlights.get('verso-note-blue')?.size), 1)
  await page.reload()
  await wait(900)
  assert.equal(await page.evaluate(() => CSS.highlights.get('verso-note-blue')?.size), 1)
  const mark = await worker.evaluate(async () =>
    (await chrome.storage.local.get('notebook')).notebook.find((n) => n.kind === 'highlight'),
  )
  assert.equal(mark.note, '手动修改')
  const jump = page.context().waitForEvent('page')
  await rpc({ action: 'openNote', id: mark.id })
  const opened = await jump
  await opened.waitForFunction(() => CSS.highlights.has('verso-jump'), {}, { timeout: 3800 })
  await opened.close()
  await page.bringToFront()
  console.log('PASS colored annotation, recovery and return to original quote')
  await page.locator('#main > strong').dblclick()
  await card.waitFor({ timeout: 2500 })
  await click('收藏')
  await page.keyboard.press('Escape')
  await page.evaluate(() =>
    document
      .querySelector('article')
      .insertAdjacentHTML(
        'afterbegin',
        '<h1>Research</h1><h2>Attention models</h2><p>Multi-head Latent Attention (MLA) is a method for inference.</p><p>Mixture of Experts (MoE) is also used with MLA.</p>',
      ),
  )
  await wait(700)
  await rpc({ action: 'desk' })
  await ui.waitFor({ timeout: 1500 })
  await wait(280)
  assert.match(await action(), /Attention models/)
  await change('fold')
  assert.doesNotMatch(await action(), /Attention models/)
  await change('fold')
  await change('Attention models')
  await change('术语')
  assert.match(await action(), /MLA/)
  await change('MLA')
  await change('下一处')
  await action('add')
  await wait(360)
  assert((await rpc({ action: 'info' })).settings.terms.some((t) => t.target === '测试译法'))
  await change('章节摘要')
  await change('总结当前章节')
  assert.match(await action(), /解码开销/)
  await action('source')
  await change('方法对比')
  await action('select')
  await change('生成对比')
  assert.match(await action(), /实验条件/)
  await ui.screenshot({ path: 'test-results/desk.png' })
  await change('跨论文')
  await change('加入对比')
  assert.match(await action(), /已保存本文节选/)
  await change('remove-paper')
  assert.doesNotMatch(await action(), /已保存本文节选/)
  await change('目录')
  await change('route-open')
  await change('route-done')
  assert.match(await action(), /快速了解 · 1/)
  await change('问答')
  await change('ask')
  assert.match(await action(), /用于推理的方法/)
  assert.match(await action(), /原句/)
  console.log('PASS article route, local shelf and cited answer through extension worker')
  const download = page.waitForEvent('download', { timeout: 3000 })
  await action('导出本文笔记')
  const text = await (await import('node:fs/promises')).readFile(await (await download).path(), 'utf8')
  assert(text.includes('手动修改') && text.includes('^verso-'))
  console.log('PASS outline, index jumps and glossary, cited summary, comparison and article export')
  await options.bringToFront()
  await options.locator('nav a[href="#book"]').click()
  const word = options.locator('#entries article').first()
  await word.waitFor({ timeout: 2300 })
  await word.locator('summary').click()
  await word.locator('input').first().fill('学习')
  await word.locator('input').first().blur()
  await word.locator('input').last().fill('重点，模型')
  await word.locator('input').last().blur()
  await wait(260)
  for (const [id, text] of [
    ['byArticle', 'Learn RL'],
    ['byTheme', '学习'],
    ['byTag', '重点'],
  ]) {
    await options.locator('#' + id).click()
    await options.getByRole('option', { name: text, exact: true }).click({ timeout: 1200 })
  }
  assert.equal(await options.locator('#entries article').count(), 1)
  const dl = options.waitForEvent('download', { timeout: 3000 })
  await options.locator('#export-md').click()
  const value = await (await import('node:fs/promises')).readFile(await (await dl).path(), 'utf8')
  assert(value.includes('重点') && !value.includes('手动修改'))
  await options.locator('#review').click({ timeout: 2500 })
  const study = options.locator('#studyCards')
  assert.equal(await study.locator('.gloss').count(), 0)
  await study.getByText('查看语境义').click()
  assert(await study.locator('.gloss').isVisible())
  await wait(350)
  await options.screenshot({ path: 'test-results/review.png' })
  await study.getByText('已掌握').click()
  await wait(400)
  assert.equal(
    await worker.evaluate(
      async () => (await chrome.storage.local.get('notebook')).notebook[0].review.interval,
    ),
    4,
  )
  console.log('PASS combined library filters, filtered download and staged spaced review')
  await page.bringToFront()
  await page.keyboard.press('Escape')
}
