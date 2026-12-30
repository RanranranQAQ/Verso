import { chromium } from 'playwright'
import { strict as assert } from 'node:assert'
import { cp, readFile, writeFile, mkdtemp, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createServer } from 'node:http'
const folder = await mkdtemp(join(tmpdir(), 'verso-keys-'))
const extension = join(folder, 'extension')
await cp('dist', extension, { recursive: true })
const manifest = JSON.parse(await readFile(join(extension, 'manifest.json'), 'utf8'))
manifest.host_permissions = ['http://127.0.0.1/*']
await writeFile(join(extension, 'manifest.json'), JSON.stringify(manifest))
// Headless keyboard events target the tab. Also exercise the installed browser
// command callback directly, including its initial injection into a blank tab.
const bg = join(extension, 'background.js')
await writeFile(
  bg,
  'const registerCommand=chrome.commands.onCommand.addListener.bind(chrome.commands.onCommand);chrome.commands.onCommand.addListener=f=>{globalThis.testCommand=f;registerCommand(f)};\n' +
    (await readFile(bg, 'utf8')),
)
let requests = 0
const server = createServer(async (req, res) => {
  if (req.url === '/v1/chat/completions') {
    requests++
    let body = ''
    for await (const part of req) body += part
    const items = JSON.parse(JSON.parse(body).messages[1].content).items
    const translations = items.map(({ id, text }) => ({ id, text: '译文 ' + text }))
    res.setHeader('Content-Type', 'application/json')
    return res.end(
      JSON.stringify({ choices: [{ message: { content: JSON.stringify({ translations }) } }] }),
    )
  }
  res.setHeader('Content-Type', 'text/html; charset=utf-8')
  res.end(
    '<!doctype html><style>body{font:20px Georgia;margin:60px}article{width:440px}</style><article><h2>Attention and memory</h2><p>A decoder attends to all previous keys in the sequence.</p><input><div contenteditable="true">Edit</div></article>',
  )
})
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const url = 'http://127.0.0.1:' + server.address().port
const context = await chromium.launchPersistentContext(join(folder, 'user'), {
  channel: 'chromium',
  executablePath: process.env.VERSO_TEST_BROWSER,
  headless: true,
  viewport: { width: 1180, height: 860 },
  deviceScaleFactor: 2,
  args: ['--disable-extensions-except=' + extension, '--load-extension=' + extension],
})
context.setDefaultTimeout(4300)
const errors = []
context.on('weberror', (e) => errors.push(e.error().message))
try {
  await mkdir('test-results', { recursive: true })
  const worker = context.serviceWorkers()[0] || (await context.waitForEvent('serviceworker'))
  const base = 'chrome-extension://' + new URL(worker.url()).host
  const options = context.pages()[0]
  await options.goto(base + '/options.html#reading')
  const key = (id, sel = '.record-key') => options.locator('[data-command="' + id + '"] ' + sel)
  const press = async (id, value) => {
    await key(id).click()
    await options.keyboard.press(value)
    await options
      .locator('#keyRows[aria-busy=false] [data-command="' + id + '"] [aria-pressed=false]')
      .waitFor()
  }
  const native = await worker.evaluate(() => chrome.commands.getAll())
  assert(native.find((c) => c.name === 'palette')?.shortcut)
  await key('toggle').waitFor()
  await options.locator('.hotkeys').screenshot({ path: 'test-results/hotkeys-default.png' })
  const page = await context.newPage()
  await page.goto(url)
  const tabId = await worker.evaluate(
    async () => (await chrome.tabs.query({ active: true, currentWindow: true }))[0].id,
  )
  const invoke = (name) =>
    worker.evaluate(
      async ([tabId, name]) => testCommand(name, await chrome.tabs.get(tabId)),
      [tabId, name],
    )
  const read = (layer, selector) =>
    worker.evaluate(
      async ([tabId, layer, selector]) =>
        (
          await chrome.scripting.executeScript({
            target: { tabId },
            args: [layer, selector],
            func: (layer, selector) => {
              const h = document.querySelector('[data-verse-layer="' + layer + '"]:not([inert])')
              if (!h) return null
              const root = chrome.dom.openOrClosedShadowRoot(h)
              return root.querySelector(selector)?.textContent
            },
          })
        )[0].result,
      [tabId, layer, selector],
    )
  const wait = () => page.waitForTimeout(340)
  const palette = page.locator('[data-verse-layer="快捷命令"]')
  const desk = page.locator('[data-verse-layer="文章研读"]')
  await invoke('palette')
  await palette.waitFor()
  await wait()
  assert.doesNotMatch(await read('快捷命令', '.content'), /仅译文|失败段落|悬浮/)
  await page.keyboard.press('ArrowUp')
  assert.equal(await read('快捷命令', '[aria-selected=true] span'), '阅读偏好')
  await page.keyboard.insertText('summary')
  await page.keyboard.press('Enter')
  await desk.waitFor()
  await wait()
  assert.equal(await read('文章研读', '.tabs [aria-pressed=true]'), '章节摘要')
  await page.keyboard.press('Escape')
  await desk.waitFor({ state: 'detached' })
  console.log(
    'PASS browser command, wrap navigation, inactive reader filtering, search and desk injection',
  )
  await options.bringToFront()
  await press('desk', 'Alt+j')
  await key('ask').click()
  await options.keyboard.press('Alt+j')
  assert.match(await options.locator('#keyMessage').innerText(), /冲突/)
  await options.locator('.hotkeys').screenshot({ path: 'test-results/hotkeys-conflict.png' })
  await options.keyboard.press('Escape')
  await press('palette', 'Alt+k')
  await press('summary', 'Alt+u')
  await press('mode', 'Alt+m')
  await press('original', 'Alt+o')
  await key('toggle', '.remove-key').click()
  await key('toggle', '.restore-key').waitFor()
  await options.reload()
  await key('toggle', '.restore-key').waitFor()
  assert.match(await key('toggle').innerText(), /停用/)
  await options.locator('.hotkeys').screenshot({ path: 'test-results/hotkeys.png' })
  await page.bringToFront()
  await invoke('palette')
  assert.equal(await palette.count(), 0)
  for (const sel of ['input', '[contenteditable]']) {
    await page.locator(sel).focus()
    await page.keyboard.press('Alt+k')
    assert.equal(await palette.count(), 0)
  }
  await page.locator('body').click({ position: { x: 2, y: 2 } })
  await page.keyboard.press('Alt+k')
  await palette.waitFor()
  await wait()
  await palette.screenshot({ path: 'test-results/commands.png' })
  await page.keyboard.insertText('xxxx')
  assert.match(await read('快捷命令', '.content'), /没有匹配/)
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'detached' })
  await page.keyboard.press('Alt+j')
  await desk.waitFor()
  await page.keyboard.press('Alt+u')
  await wait()
  assert.equal(await read('文章研读', '.tabs [aria-pressed=true]'), '章节摘要')
  await page.keyboard.press('Alt+k')
  await palette.waitFor()
  await page.keyboard.insertText('问答')
  await page.keyboard.press('Enter')
  await wait()
  assert.equal(await read('文章研读', '.tabs [aria-pressed=true]'), '问答')
  await page.keyboard.press('Alt+u')
  assert.equal(await read('文章研读', '.tabs [aria-pressed=true]'), '问答')
  await page.keyboard.press('Escape')
  await desk.waitFor({ state: 'detached' })
  await options.bringToFront()
  await options.setViewportSize({ width: 360, height: 810 })
  await options.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await options.locator('.hotkeys').screenshot({ path: 'test-results/hotkeys-dark.png' })
  assert(await options.locator('.hotkeys').evaluate((el) => el.scrollWidth <= el.clientWidth))
  const send = async (msg) => {
    const reply = await options.evaluate((m) => chrome.runtime.sendMessage(m), msg)
    assert(reply.ok, reply.error)
    return reply.data
  }
  await send({ action: 'save', patch: { engine: 'api' } })
  await send({
    action: 'saveApi',
    base: url + '/v1',
    secret: 'sk-local-mock',
    model: 'vendor/test-model',
    remember: false,
  })
  await press('toggle', 'Alt+y')
  await page.bringToFront()
  await invoke('toggle')
  await wait()
  assert.equal(requests, 0)
  await page.keyboard.press('Alt+y')
  await page.locator('p [data-chengyi-result]').first().waitFor()
  await wait()
  const billed = requests
  assert(billed > 0)
  await page.keyboard.press('Alt+k')
  await palette.waitFor()
  await wait()
  const menu = await read('快捷命令', '.content')
  assert.match(menu, /恢复原文/)
  assert.match(menu, /切换到仅译文/)
  assert.match(menu, /悬浮对照/)
  assert.doesNotMatch(menu, /重试失败段落/)
  await palette.screenshot({ path: 'test-results/commands-reading.png' })
  await page.keyboard.insertText('仅译文')
  await page.keyboard.press('Enter')
  await palette.waitFor({ state: 'detached' })
  assert.equal((await send({ action: 'status', tab: tabId })).mode, 'only')
  await page.keyboard.press('Alt+k')
  await palette.waitFor()
  assert.doesNotMatch(await read('快捷命令', '.content'), /悬浮对照/)
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'detached' })
  await page.keyboard.press('Alt+m')
  assert.equal((await send({ action: 'status', tab: tabId })).mode, 'dual')
  assert.equal(requests, billed)
  await page.keyboard.press('Alt+y')
  await page.locator('[data-chengyi-result]').first().waitFor({ state: 'detached' })
  await options.bringToFront()
  console.log(
    'PASS overriding a global shortcut, page toggle, reader-specific menu, changing modes without new requests',
  )
  await key('toggle', '.restore-key').click()
  await key('toggle', '.remove-key').waitFor()
  await options.locator('#resetKeys').click()
  await options.locator('#resetKeys').waitFor({ state: 'hidden' })
  assert.deepEqual(
    await worker.evaluate(async () => (await chrome.storage.local.get('settings')).settings.shortcuts),
    {},
  )
  await page.bringToFront()
  await page.keyboard.press('Alt+k')
  await wait()
  assert.equal(await palette.count(), 0)
  await page.setViewportSize({ width: 342, height: 485 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await page.evaluate(() => {
    document.body.style.cssText = 'background:#232224;color:white;margin:15px'
    document.querySelector('article').style.width = 'auto'
  })
  await invoke('palette')
  await palette.waitFor()
  await page.keyboard.insertText('章节')
  await wait()
  assert.deepEqual(await read('快捷命令', '.content'), '章节目录章节摘要')
  await palette.screenshot({ path: 'test-results/commands-dark.png' })
  const bounds = await palette.boundingBox()
  assert(bounds.x >= 0 && bounds.x + bounds.width <= 342 && bounds.y + bounds.height <= 485)
  await invoke('palette')
  await palette.waitFor({ state: 'detached' })
  await page.evaluate(() => document.querySelector('article').remove())
  await invoke('palette')
  await palette.waitFor()
  assert.doesNotMatch(await read('快捷命令', '.content'), /章节|目录|对比|笔记/)
  await page.keyboard.press('Escape')
  await palette.waitFor({ state: 'detached' })
  await options.evaluate(() =>
    chrome.runtime.sendMessage({ action: 'rule', site: 'http://127.0.0.1', rule: 'never' }),
  )
  await invoke('palette')
  await wait()
  assert.equal(await palette.count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS editing conflicts, disable, reload, live rebinding, editable guard, reset and native restoration',
  )
} finally {
  await context.close()
  server.close()
  await rm(folder, { recursive: true, force: true })
}
