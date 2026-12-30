import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { cp, rm, mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { defaults } from '../src/shared.ts'
await mkdir('test-results', { recursive: true })
const dir = await mkdtemp(tmpdir() + '/verso-gesture-'),
  ext = dir + '/dist'
await cp('dist', ext, { recursive: true })
const manifest = JSON.parse(await readFile(ext + '/manifest.json', 'utf8'))
manifest.host_permissions = ['http://127.0.0.1/*']
await writeFile(ext + '/manifest.json', JSON.stringify(manifest))
const ctx = await chromium.launchPersistentContext(dir + '/profile', {
  headless: true,
  executablePath: process.env.VERSO_TEST_BROWSER,
  viewport: { width: 1280, height: 850 },
  args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
})
try {
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  await worker.evaluate(
    async (settings) => {
      await chrome.storage.local.set({ settings })
      globalThis.captures = 0
      chrome.tabs.captureVisibleTab = () => {
        globalThis.captures++
        throw Error('Unexpected screenshot')
      }
      globalThis.requests = 0
      chrome.runtime.connectNative = () => {
        let reply
        return {
          postMessage: (msg) => {
            if (msg.op === 'translateModel') {
              requests++
              const text =
                msg.input.items[0].text === '识别选区'
                  ? '120|240|300|135|Layer|层\n420|420|340|100|Scores|得分'
                  : '两层网络依次计算输入的注意力得分。'
              setTimeout(
                () =>
                  reply({ tokens: 88, content: JSON.stringify({ translations: [{ id: 1, text }] }) }),
                110,
              )
            }
          },
          disconnect: () => {},
          onMessage: { addListener: (fn) => (reply = fn) },
          onDisconnect: { addListener: () => {} },
        }
      }
    },
    {
      ...defaults,
      chatgptModel: 'gpt-6.1-sol',
      speed: 'ultrafast',
      chatgptAccount: 'test',
      holdSites: ['http://127.0.0.1'],
    },
  )
  const url = 'http://127.0.0.1/sample'
  let changed = false
  await ctx.route('http://127.0.0.1/**', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>Research notes on attention</title><style>body{max-width:870px;margin:60px auto;color:#33232c}figure{margin:20px 0 1000px}figcaption{font:15px/2 Georgia}</style>
   <article><h2>Attention layers</h2><figure id="arch"><img width="480" height="330"><figcaption>Figure 1. Scaled dot-product attention</figcaption></figure></article>
   <script>
    const c=document.createElement('canvas')
    c.width=960
    c.height=660
    const g=c.getContext('2d')
    g.fillStyle='${changed ? '#ccc' : '#fff'}'
    g.fillRect(0,0,c.width,c.height)
    g.textAlign='center'
    g.font='34px Georgia'
    for(const [i,word] of ['Input','Attention layer','Scores'].entries()){
      g.fillStyle=['#efe6e3','#ffe6ae','#c7ebd3'][i]
      g.beginPath()
      g.roundRect(140,52+i*210,680,120,25)
      g.fill()
      g.fillStyle='#34222d'
      g.fillText(word,480,125+i*210)
      if(i!==2)g.fillRect(478,172+i*210,4,90)
    }
    document.querySelector('img').src=c.toDataURL()
   </script>`,
    }),
  )
  await worker.evaluate(async () =>
    chrome.scripting.registerContentScripts([
      {
        id: 'photo-test',
        matches: ['http://127.0.0.1/*'],
        js: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
        runAt: 'document_idle',
      },
    ]),
  )
  const page = await ctx.newPage()
  page.setDefaultTimeout(3600)
  await page.goto(url)
  const tab = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id,
  )
  const wait = (ms = 320) => page.waitForTimeout(ms)
  const get = async () =>
    worker.evaluate(async () => (await chrome.storage.local.get('notebook')).notebook || [])
  const card = page.locator('[data-verse-layer="图表解读"]')
  const act = async (cmd = '') =>
    worker.evaluate(
      async ([tabId, cmd]) =>
        (
          await chrome.scripting.executeScript({
            target: { tabId },
            args: [cmd],
            func: (cmd) => {
              const host = document.querySelector('[data-verse-layer="图表解读"]')
              const root = chrome.dom.openOrClosedShadowRoot(host)
              const btn = root.querySelector('.photo-save')
              if (cmd === 'edit') {
                const field = root.querySelector('.regions input:last-child')
                field.value = '校订图层'
                field.dispatchEvent(new Event('input'))
              } else if (cmd) root.querySelector(cmd).click()
              const section = root.querySelector('section')
              const header = root.querySelector('header')
              return {
                label: btn.ariaLabel,
                pending: btn.ariaDisabled,
                overflow: header.scrollWidth - header.clientWidth,
                width: section.offsetWidth,
                text: section.innerText,
              }
            },
          })
        )[0].result,
      [tab, cmd],
    )
  const img = page.locator('img')
  await img.hover()
  await page.locator('[data-verse-figure]').click({ position: { x: 14, y: 48 } })
  await card.waitFor()
  await wait(520)
  const initial = await act()
  assert.equal(initial.pending, 'false')
  assert(initial.overflow <= 1 && initial.width <= 270, JSON.stringify(initial))
  await act('.photo-save')
  await wait()
  assert.equal((await act()).label, '更新图片笔记')
  await card.screenshot({ path: 'test-results/photo-toolbar.png' })
  await act('.proof-toggle')
  await wait()
  await act('edit')
  await act('.explain')
  await wait(490)
  await act('.photo-save')
  await wait()
  const [first] = await get()
  assert.equal((await get()).length, 1)
  assert.match(first.translation, /校订图层/)
  assert.match(first.meaning, /两层网络/)
  assert.equal(first.photo.place.fragment, 'arch')
  assert.doesNotMatch(JSON.stringify(first), /data:image/)
  await act('header > button:last-child')
  await card.waitFor({ state: 'detached' })
  const b = await img.boundingBox()
  await page.keyboard.down('Shift')
  await page.mouse.move(b.x + 48, b.y + 33)
  await page.mouse.down()
  await page.mouse.move(b.x + 432, b.y + 231, { steps: 16 })
  await page.mouse.up()
  await page.keyboard.up('Shift')
  await card.waitFor()
  await wait(540)
  await act('.photo-save')
  await wait()
  const notes = await get()
  assert.equal(notes.length, 2)
  const crop = notes[0]
  assert.match(crop.word, /选区/)
  const requests = await worker.evaluate(() => requests)
  const options = await ctx.newPage()
  options.setDefaultTimeout(4200)
  await options.goto(worker.url().replace('background.js', 'options.html#book'))
  const cleared = await options.evaluate(() => chrome.runtime.sendMessage({ action: 'clear' }))
  assert(cleared.ok)
  await options.reload()
  await options.locator('#imageNotes').click()
  await options.locator('#findNote').fill('校订图层')
  await options.locator('.photo-thumb:enabled').first().waitFor()
  assert.equal(await options.locator('.photo-note').count(), 1)
  await options.locator('.photo-toggle').click()
  await wait()
  assert.match(await options.locator('.photo-pair').last().innerText(), /校订图层/)
  await options.screenshot({ path: 'test-results/photo-library.png' })
  await options.locator('.photo-thumb').click()
  await options.locator('dialog[open] img').waitFor()
  await options.keyboard.press('Escape')
  await options.locator('dialog.photo-viewer').waitFor({ state: 'detached' })
  await options.locator('#findNote').fill('选区')
  await options.locator('.photo-thumb:enabled').waitFor()
  const size = await options
    .locator('.photo-thumb img')
    .evaluate((el) => [el.naturalWidth, el.naturalHeight])
  assert.deepEqual(size, [768, 396])
  const open = async () => {
    const next = ctx.waitForEvent('page', { timeout: 4500 })
    await options.locator('.photo-note .source a').click()
    const target = await next
    target.setDefaultTimeout(5600)
    await target.waitForURL(url + '*')
    await target.waitForLoadState('domcontentloaded')
    return target
  }
  const next = await open()
  const frame = next.locator('[data-verse-photo]')
  await frame.waitFor()
  const pos = await frame.boundingBox()
  const source = await next.locator('img').boundingBox()
  assert(Math.abs(pos.width - 384) < 2 && Math.abs(pos.height - 198) < 2)
  assert(Math.abs(pos.x - source.x - 48) < 2 && Math.abs(pos.y - source.y - 33) < 2)
  await wait()
  await next.screenshot({ path: 'test-results/photo-return.png' })
  await next.close()
  changed = true
  const replaced = await open()
  await replaced.locator('[data-verse-layer="未能定位图片"]').waitFor()
  assert.equal(await replaced.locator('[data-verse-photo]').count(), 0)
  await replaced.close()
  await options.bringToFront()
  await options.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await options.setViewportSize({ width: 390, height: 800 })
  await wait()
  await options.screenshot({ path: 'test-results/photo-small.png' })
  assert(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  options.once('dialog', (d) => d.accept())
  await options.locator('.photo-note .row button').click()
  await options.locator('.photo-note').waitFor({ state: 'detached' })
  assert.equal((await get()).length, 1)
  const ids = await options.evaluate(
    () =>
      new Promise((resolve, reject) => {
        const open = indexedDB.open('verso-photos')
        open.onsuccess = () => {
          const read = open.result.transaction('photos').objectStore('photos').getAllKeys()
          read.onsuccess = () => resolve(read.result)
          read.onerror = () => reject(read.error)
        }
      }),
  )
  assert.deepEqual(ids, [first.id])
  assert.equal(await worker.evaluate(() => requests), requests)
  assert.equal(await worker.evaluate(() => captures), 0)
  console.log(
    'PASS whole, crop, merge with proof and reading, image search, size, lightbox, source restore, stale image rejection and blob deletion',
  )
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
