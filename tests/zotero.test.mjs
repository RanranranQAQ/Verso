import assert from 'node:assert/strict'
import test from 'node:test'
import { Zotero, noteBody, noteHTML, suggestQuery, exactMatch, batchSize } from '../src/zotero.ts'
const fixture = {
  kind: 'image',
  id: 'abc',
  word: '图表 · Training',
  photo: { caption: 'lr < 1.0', place: { identity: 'NEVER_SEND' } },
  url: 'https://example.org/test?session=NEVER_SEND#NEVER_SEND',
  title: '[1706.03762v1] Attention Is All You Need | arXiv',
  example: 'Encoder',
  translation: '编码器',
  meaning: '图表解读',
  note: '<img src="text">\n&',
  tags: ['研究'],
  section: 'Introduction',
}
const parent = { key: 'ABCD2345', version: 4, title: 'Attention Is All You Need', doi: '10.1234/abc.d' }
const account = { userID: 45, access: { user: { notes: true, library: true, write: true } } }
const noReceipts = async () => ({})
function mock(t, handler) {
  const requests = []
  t.mock.method(globalThis, 'fetch', async (url, opts) => {
    const ref = new URL(url)
    assert.equal(ref.origin, 'https://api.zotero.org')
    assert.equal(opts.redirect, 'error')
    assert.equal(opts.credentials, 'omit')
    assert.equal(opts.headers['Zotero-API-Key'], 'MockKey1234')
    assert(!url.includes('MockKey'))
    requests.push({ ref, opts })
    const data = handler(ref, opts)
    return data instanceof Response ? data : Response.json(data)
  })
  return { client: new Zotero('MockKey1234'), requests }
}
test('Zotero strips URL parameters, escapes markup, preserves notes, and prioritizes DOI', () => {
  const html = noteHTML(noteBody(fixture))
  assert(!html.includes('NEVER_SEND'))
  for (const s of ['&lt;img', '图表解读', '研究', '编码器', 'lr &lt;', '<br/>'])
    assert(html.includes(s), s)
  for (const url of ['file:///private.pdf', 'https://u:p@private.org', 'javascript:test'])
    assert.equal(noteBody({ ...fixture, url }).url, '')
  assert.equal(suggestQuery(fixture), parent.title)
  assert(exactMatch(parent, 'attention IS all you need!'))
  assert(!exactMatch(parent, 'attention'))
  assert.equal(suggestQuery({ ...fixture, url: 'https://doi.org/10.1234/AbC.d?foo=1' }), parent.doi)
  assert(exactMatch(parent, 'https://doi.org/10.1234/ABC.D'))
})
test('missing personal note access or writes cannot connect or search', async (t) => {
  const { client, requests } = mock(t, () => ({
    userID: 123,
    access: { user: { write: true, library: true } },
  }))
  await assert.rejects(client.connect(), /权限/)
  await assert.rejects(client.search('hello'), /先连接/)
  assert.equal(requests.length, 1)
})
test('search excludes attachments, sorts exact DOI, and respects server Backoff', async (t) => {
  const { client, requests } = mock(t, (url) => {
    if (url.pathname === '/keys/current') return account
    assert.equal(url.searchParams.get('qmode'), 'everything')
    const paper = { ...parent, data: { itemType: 'book', title: parent.title, DOI: parent.doi } }
    return Response.json(
      [
        { ...paper, key: 'ABCDEF24', data: { title: 'A different book', itemType: 'book' } },
        paper,
        { ...paper, data: { ...paper.data, itemType: 'attachment' } },
      ],
      { headers: { Backoff: '30' } },
    )
  })
  await client.connect()
  const hits = await client.search(parent.doi)
  assert.equal(hits.length, 2)
  assert.equal(hits[0].key, parent.key)
  await assert.rejects(client.search('Again'), /秒后重试/)
  assert.equal(requests.length, 2)
})
test('every parent has distinct stable identifiers, changed parent and duplicate selections are rejected', async (t) => {
  const { client, requests } = mock(t, (url) =>
    url.pathname === '/keys/current'
      ? account
      : url.pathname.endsWith(parent.key)
        ? { ...parent, version: 7, data: { title: parent.title } }
        : [],
  )
  await client.connect()
  const preview = (notes) => client.preview(parent, notes, noReceipts)
  const [one] = await preview([fixture])
  const [again] = await preview([{ ...fixture, meaning: 'changed' }])
  const [different] = await client.preview({ ...parent, key: 'ABCD2356' }, [fixture], noReceipts)
  assert.equal(one.key, again.key)
  assert.notEqual(one.key, different.key)
  await assert.rejects(preview([fixture, fixture]), /重复/)
  await assert.rejects(preview(Array(batchSize + 1).fill(fixture)), /请选择/)
  await assert.rejects(client.write(parent, [one, one]), /重新勾选/)
  await assert.rejects(client.write(parent, [one]), /变更/)
  assert(!requests.some((r) => r.opts.method === 'POST'))
})
test('trashed, absent after previous sync, reassigned, unrelated and changed remote notes are protected', async (t) => {
  let rows = []
  const { client } = mock(t, (url) => (url.pathname === '/keys/current' ? account : rows))
  await client.connect()
  const [one] = await client.preview(parent, [fixture], noReceipts)
  const receipt = async (keys) => ({ [keys[0]]: { id: one.id, local: 'local', remote: 'remote' } })
  const remote = { itemType: 'note', parentItem: parent.key, note: one.html }
  for (const data of [
    null,
    { ...remote, deleted: 1 },
    { ...remote, itemType: 'book' },
    { ...remote, parentItem: 'ABCD8888' },
    { ...remote, note: 'edited elsewhere' },
  ]) {
    rows = data ? [{ key: one.key, version: 9, data }] : []
    const [next] = await client.preview(parent, [fixture], receipt)
    assert.equal(next.state, 'conflict')
    await assert.rejects(client.write(parent, [next]), /重新预览/)
  }
})
test('v3 keys-only receipt is verified against the actual child, with create version zero', async (t) => {
  let row
  const { client } = mock(t, (url, opts) => {
    if (url.pathname === '/keys/current') return account
    if (url.pathname.endsWith(parent.key)) return { ...parent, data: { title: parent.title } }
    if (opts.method === 'GET') return row ? [row] : []
    const [obj] = JSON.parse(opts.body)
    assert.equal(obj.version, 0)
    assert.equal(obj.parentItem, parent.key)
    row = { key: obj.key, version: 10, data: obj }
    return { success: { 0: obj.key } }
  })
  await client.connect()
  const drafts = await client.preview(parent, [fixture], noReceipts)
  const saved = await client.write(parent, drafts)
  assert.equal(Object.keys(saved).length, 1)
  assert.equal((await client.preview(parent, [fixture], async () => saved))[0].state, 'same')
  assert(!JSON.stringify(saved).includes('图表'))
})
