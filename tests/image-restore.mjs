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
                msg.input.items[0].text === '识别选区' ? '120|240|300|135|English|中文' : '图表说明'
              setTimeout(
                () =>
                  reply({ tokens: 88, content: JSON.stringify({ translations: [{ id: 1, text }] }) }),
                900,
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
  const page = await ctx.newPage()
  await page.route('**/*', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: `<article><figure><a href="#detail"><img width="480" height="330" style="cursor:zoom-in"></a></figure></article>
 <script>const img=document.querySelector('img'),c=document.createElement('canvas');c.width=480;c.height=330;c.getContext('2d').fillRect(40,40,120,90);img.src=c.toDataURL();window.seen=[];for(const type of ['pointerdown','mousedown','pointerup','mouseup','click','dragstart'])img.addEventListener(type,e=>seen.push(type));document.querySelector('a').onclick=e=>e.preventDefault()</script>`,
    }),
  )
  await page.goto('http://127.0.0.1/sample')
  await page.bringToFront()
  const tab = await worker.evaluate(
    async () => (await chrome.tabs.query({ url: 'http://127.0.0.1/*' }))[0].id,
  )
  await worker.evaluate(
    (tabId) =>
      chrome.scripting.executeScript({
        target: { tabId },
        files: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
      }),
    tab,
  )
  const assert = (await import('node:assert/strict')).default
  const mouse = page.mouse
  const layer = page.locator('[data-verse-layer="图表解读"]')
  const inspect = async (cmd = '') =>
    (
      await worker.evaluate(
        ([tabId, cmd]) =>
          chrome.scripting.executeScript({
            target: { tabId },
            args: [cmd],
            func: (cmd) => {
              const root = chrome.dom.openOrClosedShadowRoot(
                document.querySelector('[data-verse-layer]'),
              )
              const button = [...root.querySelectorAll('button')].find(
                (b) => b.textContent === cmd || b.ariaLabel === cmd,
              )
              if (cmd) button.click()
              const label = root.querySelector('.figure-labels button')
              return {
                scanning: getComputedStyle(root.querySelector('.figure-labels'), '::after')
                  .animationName,
                hidden: root.querySelector('section').hidden,
                keep: root.querySelector('.keep-labels').ariaChecked,
                label: label?.textContent,
                rect: label?.getBoundingClientRect().toJSON(),
                preview: !!root.querySelector('canvas'),
                focus: root.activeElement?.ariaLabel,
              }
            },
          }),
        [tab, cmd],
      )
    )[0].result
  const img = page.locator('img')
  await img.hover()
  await page.locator('[data-verse-figure]').click({ position: { x: 16, y: 48 }, timeout: 3000 })
  await layer.waitFor({ timeout: 2000 })
  await page.waitForTimeout(320)
  assert.equal((await inspect()).scanning, 'scan')
  await page.waitForTimeout(850)
  assert.equal((await inspect()).scanning, 'none')
  assert.equal(await worker.evaluate(() => requests), 1)
  const wait = (ms) => page.waitForTimeout(ms)

  const refresh = async () => {
    await page.reload()
    await worker.evaluate(
      (tabId) =>
        chrome.scripting.executeScript({
          target: { tabId },
          files: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
        }),
      tab,
    )
    await wait(500)
  }
  const { rect } = await inspect()
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2
  await mouse.dblclick(x, y)
  await page.keyboard.insertText('修改后')
  await page.screenshot({ path: 'test-results/inline.png' })
  await page.keyboard.press('Enter')
  assert.equal((await inspect()).label, '修改后')
  await inspect('校对')
  await wait(340)
  await inspect('关闭后保留译文')
  await wait(360)
  assert.equal((await inspect()).keep, 'true')
  await page.screenshot({ path: 'test-results/keep.png' })
  await inspect('关闭')
  await wait(360)
  assert.equal((await inspect()).hidden, true)
  assert.equal((await inspect()).label, '修改后')
  await mouse.click(1200, 700)
  assert.equal((await inspect()).hidden, true)
  await refresh()

  assert.equal((await inspect()).hidden, true)
  assert.equal((await inspect()).label, '修改后')
  assert.equal(await worker.evaluate(() => requests), 1)
  await page.route('**/sample', (r) =>
    r.fulfill({
      contentType: 'text/html',
      body: '<img width="480" height="330"><script>const c=document.createElement("canvas");c.width=480;c.height=330;c.getContext("2d").fillRect(18,0,120,90);document.querySelector("img").src=c.toDataURL()</script>',
    }),
  )
  await refresh()
  assert.equal(await layer.count(), 0)
  assert.equal(await worker.evaluate(() => requests), 1)
  await page.unroute('**/sample')
  await refresh()
  await mouse.click(x, y)
  await wait(570)
  assert.equal((await inspect()).hidden, false)
  await inspect('关闭后保留译文')
  await wait(320)
  assert.equal((await inspect()).keep, 'false')
  await inspect('关闭')
  await layer.waitFor({ state: 'detached', timeout: 1600 })
  await refresh()
  assert.equal(await layer.count(), 0)
  assert.equal(await worker.evaluate(() => requests), 1)
  assert.equal(await worker.evaluate(() => captures), 0)
  console.log(
    'PASS inline edit + keep, automatic restore on reload, changed content ignored, cancel retention, no model or screenshot on reload',
  )
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
