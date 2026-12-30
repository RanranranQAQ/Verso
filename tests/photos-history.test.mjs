import test from 'node:test'
import assert from 'node:assert/strict'
import { photoNote } from '../src/photo-note.ts'
import { articleMarkdown } from '../src/notebook.ts'
import { filterHistory, withCounts, pagePercent, recordVisit } from '../src/history-data.ts'
import { removeVisit, saveVisit } from '../src/history-store.ts'
const url = 'https://example.test/paper'
const base = {
  title: 'Study',
  section: 'Attention',
  photo: {
    region: [0, 0, 1, 1],
    caption: 'MLA network',
    place: { kind: 'img', slot: 1, identity: 'a'.repeat(16), sample: '', fragment: 'f1' },
  },
}
test('image notes preserve both modes, only finished answers, cleaned modules, existing user annotations', () => {
  const item = photoNote(
    {
      ...base,
      reading: '摘要\n@区域|1|0|0|80|80|MLA|压缩缓存',
      exchanges: [
        { question: '原理', answer: '压缩' },
        { question: '未完成', answer: '' },
      ],
    },
    url,
  )
  assert.match(item.meaning, /MLA · 压缩缓存/)
  assert.doesNotMatch(item.meaning, /@区域|未完成/)
  const next = photoNote({ ...base, recognition: [{ source: 'source', translation: '修订' }] }, url, {
    ...item,
    tags: ['模型'],
    note: '手写',
  })
  assert.equal(next.id, item.id)
  assert.equal(next.note, '手写')
  assert.deepEqual(next.tags, ['模型'])
  assert.equal(next.meaning, item.meaning)
  assert.match(articleMarkdown([next]), /摘要[\s\S]*压缩/)
  assert.equal(next.translation, '修订')
})
test('invalid image coordinates and unsafe anchors rejected, no binary data in the note', () => {
  const photo = base.photo
  for (const region of [
    [0, 0, 1.1, 1],
    [0, -1, 1, 1],
    [0, 0, 1, 0],
    [0.7, 0.1, 0.4, 0.4],
    [0, 0, NaN, 1],
  ])
    assert.throws(() => photoNote({ ...base, photo: { ...photo, region } }, url))
  assert.throws(() =>
    photoNote({ ...base, photo: { ...photo, place: { ...photo.place, slot: -1 } } }, url),
  )
  const item = photoNote(
    {
      ...base,
      photo: {
        ...photo,
        region: [0.2, 0.1, 0.4, 0.8],
        place: { ...photo.place, image: 'data:image/jpeg' },
      },
    },
    url,
  )
  assert.match(item.word, /选区/)
  assert.doesNotMatch(JSON.stringify(item), /data:image/)
})
test('history filters by actual saved notes, keeps most recent visit and handles short pages', () => {
  assert.deepEqual(
    [
      pagePercent(0, 2000, 800),
      pagePercent(-600, 1400, 800),
      pagePercent(-1200, 800, 800),
      pagePercent(0, 500, 800),
    ],
    [0, 50, 100, 100],
  )
  const trail = { title: 'Study', section: '注意力', percent: 64, quote: 'MLA' }
  const earlier = recordVisit([], 'a', url + '#heading', 'x', trail)
  const both = recordVisit(earlier, 'b', url + '?lang=fr', 'z', { ...trail, percent: 100 })
  const result = recordVisit(both, 'a', url + '#new', 'y', trail)
  const rows = withCounts(result, [{ url: url + '#tip' }, { url }])
  assert.equal(rows.length, 2)
  assert.equal(rows[0].saved, 2)
  assert(!('documentId' in rows[0]))
  assert.equal(filterHistory(rows, 2, '注意力').length, 1)
  assert.equal(filterHistory(rows, 1, 'mla').length, 1)
  assert.equal(filterHistory(rows, 0, 'fr').length, 1)
  assert.equal(recordVisit(result, 'c', 'file:///tmp/x', 'd', trail), result)
  assert.equal(recordVisit(result, 'c', 'https://user:secret@example.test/q', 'd', trail), result)
})
test('removed positions stay removed in the current document, new visits and other articles are independent', async (t) => {
  const store = () => {
    const values = {}
    return {
      values,
      get: async () => structuredClone(values),
      set: async (v) => Object.assign(values, structuredClone(v)),
      remove: async (key) => delete values[key],
    }
  }
  const local = store(),
    session = store()
  const prev = globalThis.chrome
  t.after(() => {
    if (prev) globalThis.chrome = prev
    else delete globalThis.chrome
  })
  globalThis.chrome = { storage: { local, session } }
  const trail = { title: 'A', section: '', quote: '', percent: 26 }
  await saveVisit('a', url, 'doc', trail, { mark: 'A' })
  await removeVisit('a')
  await saveVisit('a', url, 'doc', trail, { mark: 'A' })
  assert.equal(local.values.recentReadings.length, 0)
  assert(!local.values['progress:a'])
  await saveVisit('b', url + '2', 'doc', trail)
  await saveVisit('a', url, 'doc2', trail)
  assert.equal(local.values.recentReadings.length, 2)
})
