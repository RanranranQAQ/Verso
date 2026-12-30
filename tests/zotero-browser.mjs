import assert from 'node:assert/strict'
import { chromium } from 'playwright'
import { cp, rm, mkdtemp, readFile, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { defaults } from '../src/shared.ts'
await mkdir('test-results', { recursive: true })
const dir = await mkdtemp(tmpdir() + '/verso-zotero-'),
  ext = dir + '/dist'
await cp('dist', ext, { recursive: true })
const manifest = JSON.parse(await readFile(ext + '/manifest.json', 'utf8'))
manifest.host_permissions = ['https://api.zotero.test/*']
await writeFile(ext + '/manifest.json', JSON.stringify(manifest))
const bundle = await readFile(ext + '/options.js', 'utf8')
assert(bundle.includes('https://api.zotero.org'))
await writeFile(
  ext + '/options.js',
  bundle.replaceAll('https://api.zotero.org', 'https://api.zotero.test'),
)
const ctx = await chromium.launchPersistentContext(dir + '/profile', {
  headless: true,
  executablePath: process.env.VERSO_TEST_BROWSER,
  viewport: { width: 1280, height: 850 },
  args: ['--disable-extensions-except=' + ext, '--load-extension=' + ext],
})
try {
  const worker = ctx.serviceWorkers()[0] || (await ctx.waitForEvent('serviceworker'))
  const title = 'Attention Is All You Need'
  const item = {
    key: 'ABCDEF23',
    version: 9,
    data: { title, itemType: 'conferencePaper', DOI: '10.1234/attention' },
    meta: { creatorSummary: 'Vaswani et al.', parsedDate: '2017-06-12' },
  }
  const base = {
    title,
    url: 'https://arxiv.org/abs/1706.03762?session=private#foo',
    example: '',
    meaning: '',
    translation: '',
    note: '',
    section: '3.2 Attention',
    time: Date.now(),
  }
  const notebook = [
    {
      ...base,
      kind: 'word',
      id: 'a',
      word: 'self-attention',
      meaning: '自注意力',
      example: 'Self-attention relates different positions of a single sequence.',
    },
    {
      ...base,
      kind: 'highlight',
      id: 'b',
      color: 'amber',
      word: 'The Transformer',
      meaning: '高亮摘录',
      example: 'The Transformer allows for significantly more parallelization.',
      note: '重点关注训练成本。',
    },
    {
      ...base,
      kind: 'image',
      id: 'c',
      word: '图表 · The Transformer',
      photo: { caption: 'Figure 1. The Transformer model architecture.' },
      meaning: '编码器在左，解码器在右。两者通过交叉注意力传递信息。',
      example: 'Multi-Head Attention',
      translation: '多头注意力',
    },
    {
      ...base,
      kind: 'paragraph',
      id: 'd',
      word: '段落 · Model Architecture',
      meaning: '残差连接和归一化让训练更稳定。',
      note: '<img src="bad"> & weights',
    },
    {
      ...base,
      title: 'A Visual Guide to Looped Transformers',
      id: 'e',
      word: 'Loop',
      url: 'https://example.org/loop',
    },
  ]
  await worker.evaluate(({ settings, notebook }) => chrome.storage.local.set({ settings, notebook }), {
    settings: defaults,
    notebook,
  })
  let fail = '',
    posted = [],
    reads = [],
    remote = new Map()
  await ctx.route('https://api.zotero.test/**', async (r) => {
    const req = r.request()
    const url = new URL(req.url())
    assert(!req.url().includes('private'))
    assert(!req.url().includes('MockKey'))
    assert.equal(req.headers()['zotero-api-version'], '3')
    assert.equal(req.headers()['zotero-api-key'], 'MockKey1234')
    reads.push(url.pathname)
    if (url.pathname === '/keys/current')
      return r.fulfill({
        json: {
          userID: 12,
          username: 'Reader',
          access: { user: { notes: true, library: true, write: true } },
        },
      })
    if (url.pathname === '/users/12/items/top')
      return r.fulfill({
        json: [
          {
            ...item,
            key: 'PAPER222',
            data: { ...item.data, title: 'Efficient Attention in Transformers', DOI: '' },
          },
          item,
        ],
      })
    if (url.pathname === '/users/12/items/ABCDEF23') return r.fulfill({ json: item })
    assert.equal(url.pathname, '/users/12/items')
    if (req.method() === 'GET') {
      const keys = url.searchParams.get('itemKey').split(',')
      assert.equal(url.searchParams.get('includeTrashed'), '1')
      return r.fulfill({ json: keys.map((k) => remote.get(k)).filter(Boolean) })
    }
    const docs = req.postDataJSON()
    posted.push(docs)
    const successful = {},
      failed = {}
    docs.forEach((d, i) => {
      if (fail && d.note.includes(fail)) {
        failed[i] = { code: 412 }
        return
      }
      assert.equal(d.version, remote.get(d.key)?.version || 0)
      if (!d.version) assert.equal(d.parentItem, item.key)
      const data = { ...remote.get(d.key)?.data, ...d, note: '<div>' + d.note + '</div>' }
      successful[i] = { key: d.key, version: 10 + d.version, data }
      remote.set(d.key, successful[i])
    })
    return r.fulfill({ json: { successful, failed } })
  })
  const page = await ctx.newPage()
  page.setDefaultTimeout(3800)
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.goto(worker.url().replace('background.js', 'options.html#book'))
  const modal = page.locator('dialog.zotero')
  const btn = (name) => modal.getByRole('button', { name, exact: true })
  const open = () => page.locator('#toZotero').click()
  const wait = (ms) => new Promise((r) => setTimeout(r, ms))
  const shot = async (name) => {
    await wait(400)
    await page.screenshot({ path: 'test-results/zotero-' + name + '.png' })
  }
  const check = modal.locator('.z-row input')
  await page.locator('#entries article').first().waitFor()
  await open()
  await shot('connect')
  await modal.locator('input').fill('MockKey1234')
  await btn('连接').click()
  async function match() {
    await modal.locator('.z-choice').first().click()
    assert.equal(await modal.locator('.z-query').inputValue(), title)
    await btn('搜索').click()
    await modal.locator('.z-badge').waitFor()
    assert.equal(await modal.locator('.z-choice strong').first().innerText(), title)
    await modal.locator('.z-choice').first().click()
    await check.first().waitFor()
  }
  await modal.locator('.z-choice').first().waitFor()
  assert.deepEqual(reads, ['/keys/current'])
  await match()
  assert.equal(posted.length, 0)
  await check.nth(3).uncheck()
  await modal.locator('.z-expand').nth(2).click()
  await shot('preview')
  await btn('同步 3 条').dblclick()
  await btn('同步 0 条').waitFor()
  assert.equal(posted.length, 1)
  assert.equal(posted[0].length, 3)
  assert(!JSON.stringify(posted).includes('private'))
  assert(posted[0][2].note.includes('多头注意力'))
  assert(posted[0][1].note.includes('琥珀'))
  await check.nth(3).check()
  await btn('同步 1 条').waitFor()
  assert.equal(await modal.locator('.same').count(), 3)
  await btn('同步 1 条').click()
  await btn('完成').click()
  await modal.waitFor({ state: 'detached' })
  assert(posted[1][0].note.includes('&lt;img'))
  assert.equal(remote.size, 4)
  await open()
  await match()
  assert(await btn('没有待同步项').isDisabled())
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  assert(await page.locator('#toZotero').evaluate((el) => el === document.activeElement))
  const changed = posted[0][1].key
  remote.get(changed).data.note = 'User wrote this'
  notebook[0].note = '更新词义'
  notebook[2].note = '更新图片'
  await worker.evaluate((notebook) => chrome.storage.local.set({ notebook }), notebook)
  await page.reload()
  await page.locator('#entries article').first().waitFor()
  await open()
  await modal.locator('input').fill('MockKey1234')
  await btn('连接').click()
  await match()
  assert.equal(await modal.locator('.conflict').count(), 1)
  assert.equal(await modal.locator('.update').count(), 2)
  await page.setViewportSize({ width: 375, height: 660 })
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' })
  await shot('dark')
  assert(
    await modal.evaluate((el) =>
      [el, ...el.querySelectorAll('.z-pane,.z-line,.z-foot')].every(
        (node) => node.scrollWidth <= node.clientWidth + 1,
      ),
    ),
  )
  fail = '更新图片'
  await btn('同步 2 条').click()
  await btn('重新核对').waitFor()
  assert((await modal.locator('.z-message').textContent()).includes('1 条未确认'))
  fail = ''
  await btn('重新核对').click()
  await btn('同步 1 条').waitFor()
  assert.equal(await modal.locator('.same').count(), 2)
  await btn('同步 1 条').click()
  await btn('完成').waitFor()
  assert.equal(remote.get(changed).data.note, 'User wrote this')
  assert.equal(remote.size, 4)
  assert.equal(posted[2][0].version, 10)
  assert.equal(posted[3].length, 1)
  await btn('完成').click()
  await modal.waitFor({ state: 'detached' })
  const longList = Array.from({ length: 51 }, (_, i) => ({
    ...notebook[0],
    id: 'extra' + i,
    word: 'Unique term ' + i,
  }))
  await worker.evaluate((notebook) => chrome.storage.local.set({ notebook }), longList)
  await page.locator('#bookCount').getByText('51 条').waitFor()
  await open()
  await btn('搜索').click()
  await modal.locator('.z-choice').first().click()
  await btn('同步 50 条').waitFor()
  await btn('下一批').click()
  await btn('同步 1 条').waitFor()
  assert.equal(await check.count(), 1)
  longList[50].note = 'new text after preview'
  const countBefore = posted.length
  await worker.evaluate((notebook) => chrome.storage.local.set({ notebook }), longList)
  await btn('同步 1 条').click()
  await modal
    .locator('.z-message')
    .getByText(/本机笔记已变更/)
    .waitFor()
  assert.equal(countBefore, posted.length)
  await page.keyboard.press('Escape')
  await modal.waitFor({ state: 'detached' })
  await page.locator('#findNote').fill('term 50')
  await open()
  await btn('搜索').click()
  await modal.locator('.z-choice').first().click()
  await btn('同步 1 条').waitFor()
  await modal.locator('.z-expand').click()
  await modal.getByText('new text after preview').waitFor()
  await btn('断开').click()
  assert.equal(await modal.locator('.z-key').inputValue(), '')
  assert(
    !(
      await worker.evaluate(async () =>
        JSON.stringify([await chrome.storage.local.get(), await chrome.storage.session.get()]),
      )
    ).includes('MockKey'),
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS Zotero connection, matching, preview, filtered writes, duplicate suppression, partial retry, conflicts, dark mobile and focus',
  )
} finally {
  await ctx.close()
  await rm(dir, { recursive: true, force: true })
}
