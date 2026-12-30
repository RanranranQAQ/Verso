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
  const site = 'http://127.0.0.1'
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  await worker.evaluate(
    async (settings) => {
      await chrome.storage.local.set({ settings })
      await chrome.scripting.registerContentScripts([
        {
          id: 'history-test',
          matches: ['http://127.0.0.1/*'],
          js: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
          runAt: 'document_idle',
        },
      ])
    },
    { ...defaults, remember: false, holdSites: [site] },
  )
  const titles = [
    'Attention Is All You Need',
    'DeepSeek-V2: A Strong, Economical, and Efficient Mixture-of-Experts Language Model',
    'A Visual Guide to Looped Transformers',
  ]
  await ctx.route(site + '/**', (r) => {
    const id = Number(new URL(r.request().url()).pathname.substring(1))
    return r.fulfill({
      contentType: 'text/html',
      body: `<!doctype html><title>${titles[id]}</title>
    <style>article{max-width:740px;margin:0 auto}body{margin:0;font:20px/1.6 Georgia}p{height:92px;margin:0}</style>
    <article><h1>${titles[id]}</h1>${['Introduction', 'Model Architecture', 'Training Data', 'Results'].map((t, i) => '<h2>' + t + '</h2>' + Array.from({ length: 14 }, (_, j) => '<p>Sentence ' + (14 * i + j) + ' describes the training progress.</p>').join('')).join('')}</article>`,
    })
  })
  const list = () =>
    worker.evaluate(async () => (await chrome.storage.local.get('recentReadings')).recentReadings || [])
  const options = await ctx.newPage()
  options.setDefaultTimeout(4400)
  await options.goto(worker.url().replace('background.js', 'options.html#reading'))
  const open = async (i) => {
    const url = site + '/' + i
    const page = await ctx.newPage()
    page.setDefaultTimeout(3200)
    await page.goto(url)
    await wait(380)
    const tab = await worker.evaluate(async (url) => (await chrome.tabs.query({ url }))[0].id, url)
    const status = await options.evaluate(
      (tab) => chrome.runtime.sendMessage({ action: 'desk', tab }),
      tab,
    )
    assert(status.ok, status.error)
    await page.locator('[data-verse-layer="文章研读"]').waitFor()
    return page
  }
  const move = async (page, top) => {
    await page.evaluate((y) => window.scrollTo(0, y), top)
    await wait(580)
  }
  const first = await open(0)
  await move(first, 1800)
  assert.deepEqual(await list(), [])
  await options.bringToFront()
  await options.locator('#remember').check()
  await wait(480)
  await first.bringToFront()
  await move(first, 2300)
  const [a] = await list()
  assert(a && a.percent > 10 && a.percent < 100, JSON.stringify(a))
  const second = await open(1)
  await move(second, 100000)
  assert.equal((await list())[0].percent, 100)
  const third = await open(2)
  await move(third, 900)
  await worker.evaluate(
    (url) =>
      chrome.storage.local.set({
        notebook: [
          {
            id: 'sample',
            kind: 'word',
            title: 'Attention Is All You Need',
            url: url + '#method',
            word: 'attention',
            example: 'attention mechanism',
            translation: '',
            note: '',
            section: 'Methods',
            time: Date.now(),
            meaning: '注意力',
          },
        ],
      }),
    site + '/0',
  )
  await options.bringToFront()
  await options.locator('nav a[href="#book"]').click()
  await options.locator('a[href="#history"]').click()
  const visits = options.locator('.visit')
  await visits.first().waitFor()
  assert.equal(await visits.count(), 3)
  await wait(380)
  await options.screenshot({ path: 'test-results/history-light.png' })
  const filter = options.locator('.history-tabs button')
  await filter.nth(1).click()
  assert.equal(await visits.count(), 2)
  await filter.nth(2).click()
  assert.equal(await visits.count(), 1)
  await options.locator('.visit-notes').click()
  await options.locator('#entries article').waitFor()
  assert.equal(await options.locator('#byArticle').evaluate((el) => el.value), site + '/0')
  await options.locator('a[href="#history"]').click()
  await visits.first().waitFor()
  const jumped = ctx.waitForEvent('page')
  await options.locator('.visit-title').click()
  const dest = await jumped
  await dest.waitForURL(site + '/0')
  await wait(780)
  assert(Math.abs((await dest.evaluate(() => scrollY)) - 2300) <= 3, 'precise position')
  await dest.close()
  await filter.first().click()
  await options.locator('#findVisit').fill('Looped')
  assert.equal(await visits.count(), 1)
  await options.locator('#findVisit').fill('')
  await options.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await options.setViewportSize({ width: 390, height: 800 })
  await options.screenshot({ path: 'test-results/history-dark.png' })
  assert(await options.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  const remove = visits.filter({ hasText: 'Attention Is All You Need' }).locator('.delete-visit')
  await remove.click()
  await options.keyboard.press('Escape')
  assert.equal(await remove.getAttribute('aria-expanded'), 'false')
  await remove.click()
  await remove.click()
  await remove.waitFor({ state: 'detached' })
  await first.bringToFront()
  await move(first, 3200)
  assert.equal((await list()).length, 2)
  const after = await worker.evaluate(
    async (k) => await chrome.storage.local.get(['notebook', k]),
    'progress:' + a.key,
  )
  assert.equal(after.notebook.length, 1)
  assert(!after['progress:' + a.key])
  console.log(
    'PASS opt-in history, scroll progress, desk restoration, filters, jump to notes, search, confirm, deleted row stays deleted',
  )
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
