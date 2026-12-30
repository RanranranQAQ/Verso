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
    await page.setContent(`<!doctype html><title>Efficient Decoding</title><style>body{margin:5vw;color:${dark ? '#fff;background:#222126' : '#262226'};font:19px/1.6 Georgia}h2{font-size:25px}article{max-width:555px}::highlight(verso-term){background:#ecb84077}</style>
 <article><h2>Abstract</h2><p>We study a new method for efficient decoding.</p><h2>Model architecture</h2><h2>2.1　Attention mechanisms</h2>
 <p>Multi-head Latent <em>Attention</em> (MLA) reduces the memory required for the KV cache.</p>
 <p>We combine MLA with Mixture of Experts (MoE) to improve inference efficiency.</p>
 <p>We use Multi-head Latent Attention in every layer. The second model combines MLA and MoE.</p>
 <p>Each neural network uses a different learning rate.</p>
 <p hidden>PRIVATE PRIVATE</p><p data-chengyi-result>译文不计入统计。 TRANSLATION</p>
 <div style="height:900px"></div><h2>Training</h2><p id="target">We trained our models on one machine with 8 NVIDIA P100 GPUs.</p><h2>Results</h2><p>We saw an improvement in performance.</p><h2>References</h2><p>HIDDENREF, 2025. Efficient inference for long contexts.</p></article>`)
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
      window.progress = null
      const terms = [{ source: 'KV cache', target: '' }]
      window.chrome = {
        runtime: {
          id: 'test',
          onMessage: { addListener() {}, removeListener() {} },
          async sendMessage(m) {
            messages.push(structuredClone(m))
            if (m.action === 'readRoute') {
              if (m.value) progress = structuredClone(m.value)
              return { ok: true, data: { value: progress, remember: true } }
            }
            if (m.action === 'paperShelf') {
              const archived = {
                title: 'Training Attention Models',
                id: 'old',
                url: 'https://papers.example.org/old',
                blocks: [{ id: 1, text: 'Our models were trained on four GPUs.', heading: 'Training' }],
              }
              if (m.op === 'read') return { ok: true, data: archived }
              const papers = [archived]
              if (m.op === 'add') papers.push({ id: 'new', title: m.title })
              return { ok: true, data: { current: 'new', papers } }
            }
            if (m.kind === 'pair') {
              const { A, B } = JSON.parse(m.text)
              const t = A.find((b) => b.text.includes('8 NVIDIA P100 GPUs'))
              if (!t) return { ok: false, error: 'missing GPU evidence' }
              return {
                ok: true,
                data: {
                  text:
                    'A|训练方法|' +
                    t.id +
                    '|在一台配备 8 块 GPU 的机器上训练。|原文|We trained our models on one machine with 8 NVIDIA P100 GPUs.\nB|训练方法|1|使用四块 GPU 进行训练。|原文|' +
                    B[0].text +
                    '\nB|局限性|1|错误归属|原文|' +
                    t.text,
                },
              }
            }
            if (m.action === 'study') {
              if (m.kind === 'searchTerms') return { ok: true, data: { text: 'GPU' } }
              const { blocks, question } = JSON.parse(m.text)
              const target = blocks.find((b) => b.text.includes('8 NVIDIA P100 GPUs'))
              if (question.includes('等')) await new Promise((r) => setTimeout(r, 500))
              const quote = 'We trained our models on one machine with 8 NVIDIA P100 GPUs.'
              return {
                ok: true,
                data: {
                  text:
                    target && !question.includes('未知')
                      ? target.id +
                        '|训练使用一台配备 8 块 NVIDIA P100 GPU 的机器。|原文|' +
                        quote +
                        '\n' +
                        target.id +
                        '|虚构 50 块。|推断|' +
                        quote
                      : '-',
                },
              }
            }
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
    const read = (sel) => host.evaluate((el, s) => el.testRoot.querySelector(s)?.innerText, sel)
    const shot = async (name) => {
      await wait()
      assert(
        await host.evaluate((el) => {
          const panel = el.testRoot.querySelector('.content')
          return panel.scrollWidth <= panel.clientWidth + 1
        }),
      )
      await host.screenshot({ path: 'test-results/' + name + '-' + mode + '.png' })
    }
    await click('.road-head')
    await wait()
    assert.doesNotMatch(await read('.road-steps'), /References/)
    await click('.road-mode button:last-child')
    await click('.stop [role=checkbox]')
    await shot('route')
    assert.match(await read('.road-head'), /复现实验 · 1/)
    assert.doesNotMatch(JSON.stringify(await page.evaluate(() => progress)), /Training|Architecture/)
    await click('.road-mode button:first-child')
    assert.match(await read('.road-head'), /快速了解 · 0/)
    await click('.road-mode button:last-child')
    assert.match(await read('.road-head'), /复现实验 · 1/)
    await click('.tabs button:nth-child(2)')
    await wait()
    await host.evaluate(
      (el, word) => {
        const field = el.testRoot.querySelector('.index-top input')
        field.value = word
        field.dispatchEvent(new Event('input'))
      },
      mode === 'paper' ? 'Transformer' : 'MLA',
    )
    await click('.index-filter button:nth-child(4)')
    await shot('map')
    assert.doesNotMatch(await read('.graph-example'), /\uFFFC/)
    assert.equal(
      await host.evaluate((el) => el.testRoot.querySelectorAll('.graph-example mark').length),
      2,
    )
    await click('.graph-example button:last-child')
    assert(await page.evaluate(() => CSS.highlights.has('verso-term')))
    const before = await read('.graph-head strong')
    await click('.node .icon')
    assert.notEqual(await read('.graph-head strong'), before)
    await click('.graph-head .icon')
    assert.equal(await read('.graph-head strong'), before)
    await click('.tabs button:nth-child(4)')
    await click('.pair-choices button:nth-child(2)')
    await wait()
    await click('.pair-current button')
    await wait()
    assert(await page.evaluate(() => messages.some((m) => m.op === 'add' && m.blocks.length)))
    assert.equal(await page.evaluate(() => messages.filter((m) => m.action === 'study').length), 0)
    await click('.pair-bar button')
    await wait()
    assert.match(await read('.pair-answer'), /四块 GPU/)
    assert.doesNotMatch(await read('.pair-answer'), /错误归属/)
    await click('.pair-line button[aria-expanded].jump:not(.trace button)')
    await shot('pair')
    assert.match(
      await host.evaluate((el) => el.testRoot.querySelector('.pair-quote a').href),
      /^https:\/\/papers.example.org\/old#:~:text=Our/,
    )
    assert(await host.evaluate((el) => el.testRoot.querySelector('.pair-editor').inert))
    await click('.choose-again')
    await wait()
    await click('.pair-entry:last-child .icon')
    await wait()
    assert.equal(await read('.pair-answer'), '')
    await click('.tabs button:last-child')
    const ask = async (q) => {
      await host.evaluate((el, value) => {
        const field = el.testRoot.querySelector('.ask-box textarea')
        field.value = value
        field.dispatchEvent(new Event('input'))
        field.focus()
      }, q)
      await page.keyboard.press('Enter')
    }
    await ask('模型训练用了多少 GPU？')
    await wait()
    const raw = await page.evaluate(() => messages.find((m) => m.kind === 'question')?.text)
    assert(raw)
    assert.doesNotMatch(raw, /PRIVATE|HIDDENREF|TRANSLATION/)
    assert(JSON.parse(raw).blocks.length <= 12)
    assert.match(await read('.responses'), /NVIDIA/)
    assert.doesNotMatch(await read('.responses'), /虚构/)
    await click('.responses .jump')
    await shot('qa')
    assert.match(await read('.responses'), /返回原处/)
    await click('.responses .jump')
    await click('.ask-title')
    assert(await host.evaluate((el) => el.testRoot.querySelector('.responses .response').inert))
    if (mode !== 'paper') {
      await ask('未知 GPU 数据')
      await wait()
      assert.match(await read('.responses article'), /没有提供可核对/)
      await ask('飞碟')
      await wait()
      assert(await page.evaluate(() => messages.some((m) => m.kind === 'searchTerms')))
      await ask('等 GPU 数据')
      await page.waitForTimeout(40)
      await click('.ask-box button')
      assert.match(await read('.responses article'), /停止/)
      await ask('等 GPU 数据')
      await page.waitForTimeout(100)
      await page.locator('#target').evaluate((el) => (el.textContent = 'changed'))
      await page.waitForTimeout(560)
      assert.match(await read('.responses article'), /原文已变化/)
      assert.match(await read('.responses article:nth-child(2)'), /停止/)
      assert(await page.evaluate(() => messages.some((m) => m.action === 'cancel')))
    }
    await click('header > button[aria-label="关闭"]')
    await host.waitFor({ state: 'detached' })
    await page.evaluate(await readFile('dist/desk.js', 'utf8'))
    await click('.road-head')
    await wait()
    assert.match(await read('.road-head'), /复现实验 · 1/)
    assert.deepEqual(errors, [])
    await page.close()
    console.log('PASS paper QA and reading routes', mode)
  }
} finally {
  await browser.close()
}
