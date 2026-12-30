import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'

export async function studySuite({
  worker,
  tab,
  page,
  options,
  rpc,
  toggle,
  open,
  callCount,
  translated,
}) {
  const settings = (await rpc({ action: 'info' })).settings
  const save = (terms) => rpc({ action: 'save', patch: { terms } })
  const gloss = { source: 'GradientFlow', target: '梯度流', bilingual: true }
  await save([...settings.terms, gloss])
  await page.bringToFront()
  await page.evaluate(() => {
    document.body.innerHTML = `<article class="ltx_document">
      <div class="ltx_authors"><p>PRIVATE_AUTHOR GradientFlow</p></div>
      <h2>Abstract</h2><p id="first">The GradientFlow model is based on GradientFlow.</p>
      <pre>PRIVATE_ALGORITHM</pre><div style="height:8000px"></div>
      <h2>Methods</h2><p id="next">We analyze GradientFlow here.</p>
      <p id="refs">See the results in <a href="#fig1">Figure 1</a>, <a href="#tab2">Table 2</a>, <a href="#alg3">Algorithm 3</a> and <a href="#eq4">Equation (4)</a> <a role="doc-biblioref" href="#bib1">[1]</a>.</p>
      <p id="sentence"><span>When learning accelerates, the model reaches the goal.</span></p>
      <p id="select">We apply <span>deep learning</span> to the <b>LLM</b>. More deep learning, LLM. <span data-tex="F=ma">ForceEquation</span></p>
      <p id="untouched">This paragraph should stay the same.</p>
      <h2>References</h2><ol><li>PRIVATE_REFERENCE from a journal.</li></ol>
      </article>`
    window.scrollTo(0, document.body.scrollHeight)
  })
  const get = (id) => page.locator('#' + id + ' [data-chengyi-result]')
  await toggle()
  await get('next').waitFor({ timeout: 4000 })
  await translated()
  assert.match(await get('next').innerText(), /梯度流/)
  assert.doesNotMatch(await get('next').innerText(), /GradientFlow/)
  assert.equal(await get('first').count(), 0)
  assert.equal(
    await page.locator('ol [data-chengyi-result],.ltx_authors [data-chengyi-result]').count(),
    0,
  )
  assert.deepEqual(
    await get('refs')
      .locator('a')
      .evaluateAll((a) => a.map((x) => x.textContent + x.hash)),
    ['[1]#bib1', 'Equation (4)#eq4', 'Algorithm 3#alg3', 'Table 2#tab2', 'Figure 1#fig1'],
  )
  const calls = JSON.stringify(await worker.evaluate(() => globalThis.calls))
  assert(calls.includes('Methods'))
  assert(!/PRIVATE_AUTHOR|PRIVATE_REFERENCE|PRIVATE_ALGORITHM|ForceEquation|F=ma/.test(calls))
  await page.evaluate(() => scrollTo(0, 0))
  await get('first').waitFor({ timeout: 4000 })
  assert.equal((await get('first').innerText()).match(/梯度流（GradientFlow）/g)?.length, 1)
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
  await translated()
  const unchanged = await get('untouched').elementHandle()
  const before = await callCount()
  await save([...settings.terms, { ...gloss, target: '梯度流动' }])
  await get('next').filter({ hasText: '梯度流动' }).waitFor({ timeout: 4000 })
  await get('first').filter({ hasText: '梯度流动' }).waitFor({ timeout: 4000 })
  assert.equal(await callCount(), before + 2)
  assert(await unchanged.evaluate((n) => n.isConnected))
  await save([...settings.terms, gloss])
  await get('first').filter({ hasText: '梯度流（GradientFlow）' }).waitFor({ timeout: 3500 })
  await translated()
  assert.equal(await callCount(), before + 2)
  console.log(
    'PASS paper sections, reordered references, first bilingual occurrence, local glossary refresh & cache',
  )
  const card = page.locator('[data-verse-dictionary]')
  const read = async (command = '') => {
    const [{ result }] = await worker.evaluate(
      ([tabId, command]) =>
        chrome.scripting.executeScript({
          target: { tabId },
          args: [command],
          func: (command) => {
            const root = chrome.dom.openOrClosedShadowRoot(
              document.querySelector('[data-verse-dictionary]'),
            )
            if (command) {
              const b = [...root.querySelectorAll('button')].find(
                (x) => x.textContent === command || x.ariaLabel === command,
              )
              if (!b) return 'missing ' + command
              b.click()
            }
            return root.querySelector('section').innerText
          },
        }),
      [tab, command],
    )
    assert(!result?.startsWith('missing'), result)
    return result
  }
  async function answer(pattern) {
    const start = performance.now()
    let text
    do {
      await page.waitForTimeout(50)
      text = await read()
      if (pattern.test(text)) return
    } while (performance.now() - start < 3500)
    assert.match(text, pattern)
  }
  const select = async (selector) => {
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    await page.locator(selector).evaluate((el) => {
      const n = el.firstChild
      getSelection().setBaseAndExtent(n, 0, n, n.length - 1)
    })
    await page.keyboard.press('Shift+ArrowRight')
    await card.waitFor({ timeout: 2500 })
    await page.waitForTimeout(240)
  }
  await select('#select > span:first-child')
  assert.match(await read(), /强化学习|深度学习/)
  const first = await card.boundingBox()
  const openTerm = async () => {
    await read('加入术语表')
    await page.waitForTimeout(80)
    const mid = await card.boundingBox()
    await page.waitForTimeout(260)
    const end = await card.boundingBox()
    assert(first.height < mid.height && mid.height < end.height, JSON.stringify({ first, mid, end }))
    assert(Math.abs(end.y - first.y) < 1 || Math.abs(end.y + end.height - first.y - first.height) < 1)
    return end
  }
  const form = await openTerm()
  await read('返回释义')
  await page.waitForTimeout(90)
  const back = await card.boundingBox()
  assert(back.height > first.height && back.height < form.height)
  await page.waitForTimeout(245)
  assert.deepEqual(await card.boundingBox(), first)
  await openTerm()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ArrowDown')
  await answer(/保留英文/)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(190)
  assert.match(await read(), /保存术语/)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(280)
  assert.deepEqual(await card.boundingBox(), first)
  await openTerm()
  console.log('PASS anchored term editor, animated return, custom choices and Escape order')
  await card.screenshot({ path: 'test-results/form.png' })
  assert.match(await read('高频术语'), /LLM · 2/)
  await read('保存术语')
  await page.waitForTimeout(300)
  assert(
    (await rpc({ action: 'info' })).settings.terms.some(
      (t) => t.source === 'deep learning' && t.bilingual && t.scope === 'article:' + page.url(),
    ),
  )
  await read('返回释义')
  await options.locator('#rows small').first().waitFor({ state: 'attached', timeout: 2000 })
  await select('#select > b')
  assert.match(await read(), /Large Language Model/)
  await read('收藏')
  await page.waitForTimeout(180)
  await options.bringToFront()
  await options.locator('nav a[href="#book"]').click()
  const note = options.locator('#entries article').first()
  await note.waitFor({ timeout: 2500 })
  assert.match(await note.innerText(), /Large Language Model/)
  assert.match(await note.innerText(), /Methods/)
  assert.match(await note.innerText(), /We apply deep learning/)
  assert.equal(await note.locator('a').getAttribute('href'), page.url())
  await note.locator('textarea').fill('中文笔记，保留来源')
  await note.locator('textarea').blur()
  await options.waitForFunction(async () =>
    (await chrome.storage.local.get('notebook')).notebook[0].note.includes('中文笔记'),
  )
  await options.reload()
  await note.waitFor({ timeout: 3000 })
  assert.match(await note.locator('textarea').inputValue(), /中文笔记/)
  await options.screenshot({ path: 'test-results/notes.png' })
  for (const fmt of ['md', 'anki', 'obsidian']) {
    const [download] = await Promise.all([
      options.waitForEvent('download'),
      options.locator('#export-' + fmt).click(),
    ])
    const text = await readFile(await download.path(), 'utf8')
    for (const value of ['大语言模型', '中文笔记', page.url(), 'We apply deep learning', 'Methods'])
      assert(text.includes(value), text)
    if (fmt === 'anki') assert.equal(text.trim().split('\n').at(-1).split('\t').length, 2)
    if (fmt === 'obsidian') assert(text.includes('^verso-'))
  }
  console.log('PASS bookmark with context, notes persist, real Markdown / Anki / Obsidian downloads')
  await options.locator('a[href="#terms"]').click()
  await page.bringToFront()
  await select('#select > b')
  const compact = await card.boundingBox()
  const selected = await page.locator('#select > b').boundingBox()
  const upward = compact.y < selected.y
  const bounds = async () => {
    const r = await card.boundingBox()
    assert(
      Math.abs((upward ? r.y + r.height : r.y) - (upward ? compact.y + compact.height : compact.y)) < 1,
      JSON.stringify({ compact, r }),
    )
    return r.height
  }
  const startRequests = await callCount()
  await worker.evaluate(() => (globalThis.delay = 950))
  await read('深入解释')
  await page.waitForTimeout(65)
  const partial = await bounds()
  await page.waitForTimeout(245)
  const loading = await bounds()
  assert(compact.height < partial && partial < loading, JSON.stringify({ compact, partial, loading }))
  await read('其他释义')
  await page.waitForTimeout(310)
  const otherHeight = await bounds()
  assert(otherHeight > compact.height)
  await page.waitForTimeout(550)
  assert.equal(await bounds(), otherHeight)
  assert.doesNotMatch(await read(), /预测接下来/)
  await worker.evaluate(() => (globalThis.delay = 15))
  await read('深入解释')
  await answer(/预测接下来/)
  await page.waitForTimeout(290)
  const detailed = await bounds()
  assert(detailed > loading)
  await card.screenshot({ path: 'test-results/concept.png' })
  await read('加入术语表')
  await page.waitForTimeout(90)
  await read('返回释义')
  await page.waitForTimeout(300)
  assert.equal(await bounds(), detailed)
  assert.match(await read(), /预测接下来/)
  await read('收起解释')
  await page.waitForTimeout(90)
  const shrinking = await bounds()
  assert(shrinking > compact.height && shrinking < detailed)
  await read('深入解释')
  await page.waitForTimeout(275)
  assert.equal(await bounds(), detailed)
  await read('收起解释')
  await page.waitForTimeout(275)
  assert.equal(await bounds(), compact.height)
  assert.doesNotMatch(await read(), /预测接下来/)
  await read('深入解释')
  await answer(/预测接下来/)
  assert.equal(await callCount(), startRequests + 1)
  console.log('PASS dictionary transitions, reversal, selection anchoring and delayed answer reuse')
  // Pause a real SSE body after a complete explanation, before the example.
  // The reader may close or change drawers without losing the pending response.
  await select('#select > span:first-child')
  await worker.evaluate(() => {
    globalThis.previousFetch = globalThis.fetch
    globalThis.dictionaryRequests = 0
    globalThis.fetch = async (url, init) => {
      if (!String(url).endsWith('/chat/completions')) return previousFetch(url, init)
      const request = JSON.parse(init.body)
      if (!request.messages[0].content.includes('说明术语')) return previousFetch(url, init)
      if (!request.stream) throw Error('concept did not request SSE')
      dictionaryRequests++
      const encoder = new TextEncoder()
      const stream = new ReadableStream({
        start(controller) {
          const write = (content) =>
            controller.enqueue(
              encoder.encode('data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\n\n'),
            )
          write('{"translations":[{"id":1,"text":"神经网络逐层学习')
          write('特征。"},')
          globalThis.finishExplanation = () => {
            write('{"id":2,"text":"图像模型先学习边缘，再组合成轮廓。"}]}')
            controller.enqueue(encoder.encode('data: [DONE]\n\n'))
            controller.close()
          }
        },
      })
      return new Response(stream, { headers: { 'Content-Type': 'text/event-stream' } })
    }
  })
  await read('深入解释')
  await answer(/神经网络逐层学习特征/)
  assert.doesNotMatch(await read(), /图像模型/)
  await page.waitForTimeout(330)
  await card.screenshot({ path: 'test-results/meaning-early.png' })
  await read('收起解释')
  await page.waitForTimeout(280)
  await worker.evaluate(() => finishExplanation())
  await page.waitForTimeout(270)
  assert.doesNotMatch(await read(), /图像模型|逐层学习特征/)
  await read('深入解释')
  await answer(/图像模型/)
  await page.waitForTimeout(300)
  assert.equal((await read()).split('神经网络逐层学习特征').length, 2)
  assert.equal(
    await worker.evaluate(() => {
      globalThis.fetch = previousFetch
      return dictionaryRequests
    }),
    1,
  )
  await card.screenshot({ path: 'test-results/meaning-full.png' })
  console.log('PASS SSE dictionary explanation, complete-row streaming, folded example, single request')
  await select('#sentence > span:first-child')
  await read('翻译句子')
  await answer(/学习速度加快/)
  await read('分析句子')
  await answer(/时间状语从句/)
  await page.waitForTimeout(220)
  await card.screenshot({ path: 'test-results/sentence.png' })
  const count = await callCount()
  await select('#select > span[data-tex]')
  assert.equal(await callCount(), count)
  await read('解释公式')
  await answer(/变量示例/)
  assert((await worker.evaluate(() => globalThis.calls.at(-1).items[0].text)).includes('F=ma'))
  await page.keyboard.press('Escape')
  await toggle()
  await save(settings.terms)
  await open(0)
  console.log(
    'PASS phrase, concept, high-frequency suggestions, scoped save, sentence and opt-in formula',
  )
}
