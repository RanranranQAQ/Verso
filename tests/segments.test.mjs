import test from 'node:test'
import assert from 'node:assert/strict'
import { conceptRows } from '../src/segments.ts'
test('解释与例子按完整行渐进返回，保留术语且不重复推送', () => {
  const updates = []
  const group = conceptRows([{ source: 'cache', target: '缓存' }], (s) => updates.push(s))
  const list = [
    { id: 1, text: 'cache 复用已计算的结果。' },
    { id: 2, text: '例子：缓存可避免重复读取。' },
  ]
  for (const row of list) {
    group.preview(row)
    group.preview(row)
  }
  assert.deepEqual(updates, [
    '缓存 复用已计算的结果。',
    '缓存 复用已计算的结果。\n例子：缓存可避免重复读取。',
  ])
  assert.equal(group.complete(list), updates.at(-1))
})
test('乱序时不先显示例子，严格核对终帧，兼容非流式单行响应', () => {
  const updates = []
  const group = conceptRows([], (s) => updates.push(s))
  const list = [
    { id: 1, text: '核心解释。' },
    { id: 2, text: '例句。' },
  ]
  group.preview(list[1])
  group.preview({ id: 1, text: '<think>hidden</think>' })
  assert.deepEqual(updates, [])
  group.preview(list[0])
  assert.deepEqual(updates, ['核心解释。\n例子：例句。'])
  assert.equal(group.complete([list[0]]), '核心解释。')
  for (const rows of [[list[1]], [list[0], list[0]], [{ id: 1, text: '⟦1⟧' }], []])
    assert.equal(group.complete(rows), '')
})

import { modelSense } from '../src/sense.ts'
import { defaults } from '../src/shared.ts'
import { explain } from '../src/study.ts'

test('订阅连接只转发请求中的编号，核心义先校验再预览，解释、例子按顺序抵达', async () => {
  const prev = globalThis.chrome
  const sent = []
  let rows = [{ id: 1, text: '河岸。' }]
  const settings = { ...defaults, engine: 'chatgpt', chatgptAccount: 'fixture' }
  const signal = new AbortController().signal
  globalThis.chrome = {
    runtime: {
      connectNative() {
        let receive
        return {
          onMessage: {
            addListener(f) {
              receive = f
            },
          },
          onDisconnect: { addListener() {} },
          disconnect() {},
          postMessage(msg) {
            const ids = new Set(msg.input.items.map((item) => item.id))
            sent.push([...ids])
            for (const partial of rows) if (ids.delete(partial.id)) receive({ partial })
            receive({ content: JSON.stringify({ translations: rows }), tokens: 10 })
          },
        }
      },
    },
  }
  try {
    const results = []
    const update = (text) => results.push(text)
    assert.equal(
      await modelSense('bank', { before: 'river ', after: '.' }, settings, '', signal, false, update),
      '河岸',
    )
    assert.deepEqual(results, ['河岸'])
    rows = [
      { id: 1, text: '解释该词。' },
      { id: 2, text: '假设河水漫过堤岸。' },
    ]
    const answer = await explain('concept', 'bank', settings, '', signal, undefined, update)
    assert.deepEqual(sent, [[1], [1, 2]])
    assert.deepEqual(results, ['河岸', '解释该词。', '解释该词。\n例子：假设河水漫过堤岸。'])
    assert.equal(answer.text, results.at(-1))
    rows = [{ id: 1, text: 'bad <think>' }]
    await assert.rejects(
      modelSense('bank', { before: 'river ', after: '.' }, settings, '', signal, false, update),
    )
    assert.equal(results.length, 3)
  } finally {
    globalThis.chrome = prev
  }
})
