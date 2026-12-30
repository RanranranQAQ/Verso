import { test } from 'node:test'
import assert from 'node:assert/strict'
import { translationStream } from '../native/stream.mjs'
import { registerStreams } from '../src/stream-port.ts'
import { stablePrefix } from '../src/prefix.ts'
import { explain } from '../src/study.ts'
import { defaults } from '../src/shared.ts'
import { protector, translationPrefix, translateBatch } from '../src/translate.ts'
import { modelSense } from '../src/sense.ts'

test('reading ports isolate tabs, accept one request, and stop delivery on disconnect', async (t) => {
  const event = () => {
    const handlers = new Set()
    return {
      addListener: (fn) => handlers.add(fn),
      removeListener: (fn) => handlers.delete(fn),
      fire: (data) => {
        for (const fn of handlers) fn(data)
      },
    }
  }
  const onConnect = event()
  const previous = globalThis.chrome
  t.after(() => {
    if (previous === undefined) delete globalThis.chrome
    else globalThis.chrome = previous
  })
  globalThis.chrome = { runtime: { onConnect } }
  const pending = new Map()
  registerStreams(async (message, sender, progress) => {
    assert.equal(message.action, 'study')
    const id = sender.tab.id
    assert(!pending.has(id))
    progress.update('draft', id, true)
    return new Promise((resolve) => pending.set(id, { progress, resolve }))
  })
  const open = (id, frameId = 0, action = 'study') => {
    const onMessage = event(),
      onDisconnect = event(),
      replies = []
    const disconnect = () => onDisconnect.fire()
    onConnect.fire({
      name: 'verso-stream',
      sender: { tab: { id }, frameId },
      onMessage,
      onDisconnect,
      disconnect,
      postMessage: (value) => replies.push(value),
    })
    onMessage.fire({ action })
    onMessage.fire({ action: 'study' })
    return { disconnect, replies }
  }
  open(10, 1)
  open(11, 0, 'save')
  const first = open(1),
    second = open(2)
  assert.deepEqual([...pending.keys()], [1, 2])
  first.disconnect()
  assert(pending.get(1).progress.signal.aborted)
  assert(!pending.get(2).progress.signal.aborted)
  pending.get(1).progress.update('late')
  pending.get(1).resolve('discard')
  pending.get(2).resolve('done')
  await new Promise((resolve) => setImmediate(resolve))
  assert.deepEqual(first.replies, [{ text: 'draft', id: 1, draft: true }])
  assert.deepEqual(second.replies, [
    { text: 'draft', id: 2, draft: true },
    { ok: true, data: 'done' },
  ])
})

const cfg = { ...defaults, engine: 'api', apiBase: 'http://localhost/v1', apiModel: 'mock' }
const head = '{"translations":[{"id":1,"text":"'
test('incomplete Unicode, cross-chunk escape, nested metadata and out-of-schema fields are never drafts', () => {
  const seen = [],
    rows = []
  const push = translationStream(
    (r) => rows.push(r),
    (r) => seen.push(r),
  )
  push(head + '\\uD8')
  push('3d\\ude')
  push('03\\')
  assert.deepEqual(seen, [])
  push('"好')
  assert.deepEqual(seen, [{ id: 1, text: '😃"好' }])
  push('","phrases":{"F1":"other')
  push('"}},{"id":2,"extra":"secret')
  push('","text":"text2"}]}')
  assert.equal(seen.length, 1)
  assert.deepEqual(rows, [
    { id: 1, text: '😃"好' },
    { id: 2, text: 'text2' },
  ])
})
test('hold delimiters across every boundary and reconstitute whole math, bold, code and highlights', () => {
  for (const unit of [
    '**参数**',
    '==高亮==',
    '`return x`',
    '$$x_{i}$$',
    '$x_i$',
    '$2$',
    '\\begin{aligned}x&=2\\end{aligned}',
    '```a\nb```',
    '\\(x_i\\)',
    '\\[x_i\\]',
    '⟦C12⟧',
  ]) {
    for (let i = 1; i < unit.length; i++)
      assert.equal(stablePrefix('开头' + unit.slice(0, i)), '开头', unit + ' at ' + i)
    assert.equal(stablePrefix('开头' + unit), '开头' + unit)
  }
  assert.equal(stablePrefix('A < B，价格 $12 和 $30。'), 'A < B，价格 $12 和 $30。')
  const item = protector([{ source: 'token', target: '' }])({ id: 1, text: 'Use ⟦1⟧token ⟦C2⟧⟦/1⟧.' })
  assert.equal(translationPrefix(item, '使用<b1>⟦T0⟧ ⟦C'), '使用 ⟦1⟧token ')
  assert.equal(translationPrefix(item, '使用<b1>⟦T0⟧ ⟦C2⟧</b'), '使用 ⟦1⟧token ⟦C2⟧')
  for (const value of ['⟦C9⟧', '⟦C2⟧', '<b1>⟦T0⟧⟦T0⟧', '<think>reasoning</think>'])
    assert.equal(translationPrefix(item, value), '')
})
const controller = new AbortController()
const frame = (s) =>
  'data: ' +
  JSON.stringify({ choices: [{ delta: { content: s, reasoning_content: 'private' } }] }) +
  '\n\n'
function response(parts) {
  return new Response(parts.map(frame).join('') + 'data: [DONE]\n\n', {
    headers: { 'Content-Type': 'text/event-stream' },
  })
}
test('all reading actions deliver a safe preview before the full structured reply', async (t) => {
  let parts
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    assert.equal(JSON.parse(init.body).stream, true)
    return response(parts)
  })
  for (const [kind, first, last, expected] of [
    ['paragraph', '主要发现。\n@依', '据|原文|source', '主要发现。'],
    ['figure', '可见峰值。\n@区', '域|1|0|5|5|5|plot|peak', '可见峰值。'],
    ['formula', '权重归一化。\n@符号|x|均', '值|-', '权重归一化。'],
    ['summary', '1|发现', '变化|原文|original source', '1|发现'],
    ['compare', '1|方法 A|共', '享|无|无|无', '1|方法 A|共'],
    ['ocr', '1|2|3|4|X|甲\n5|4|3', '|2|Y|乙', '1|2|3|4|X|甲'],
    ['question', '1|首项|原文|quoted sentence\n2|另', '一项', '1|首项|原文|quoted sentence'],
    [
      'pair',
      'A|评测条件|1|首项|原文|quoted sentence\nB|另',
      '一项',
      'A|评测条件|1|首项|原文|quoted sentence',
    ],
    ...[
      'followup',
      'figureQuestion',
      'experiment',
      'translation',
      'concept',
      'review',
      'fragment',
      'sentence',
      'antecedent',
    ].map((k) => [k, '已有', '内容。', '已有']),
  ]) {
    parts = [head + JSON.stringify(first).slice(1, -1), JSON.stringify(last).slice(1, -1) + '"}]}']
    const seen = []
    const result = await explain(kind, 'example', cfg, 'fixture', controller.signal, undefined, (v) =>
      seen.push(v),
    )
    assert.equal(seen[0], expected, kind)
    assert(!seen.includes('private'))
    assert(result.text)
  }
  parts = [head + '银行', '机构"}]}']
  const seen = []
  assert.equal(
    await modelSense(
      'bank',
      { before: 'the', after: 'loan' },
      cfg,
      'fixture',
      controller.signal,
      false,
      (s) => seen.push(s),
    ),
    '银行机构',
  )
  assert.deepEqual(seen, ['银行', '银行机构'])
})
test('an interrupted provisional row cannot become a validated translation or survive retry', async (t) => {
  let n = 0
  t.mock.method(globalThis, 'fetch', async () =>
    ++n === 1
      ? new Response(frame(head + '未写完'), { headers: { 'Content-Type': 'text/event-stream' } })
      : response([head + '重试后的完整结果"}]}']),
  )
  const previews = [],
    done = []
  const list = await translateBatch(
    'fixture',
    [{ id: 1, text: 'Sample' }],
    '',
    cfg,
    controller.signal,
    { requests: 0, tokens: 0 },
    (r) => done.push(r),
    undefined,
    false,
    (r) => previews.push(r),
  )
  assert.deepEqual(previews, [{ id: 1, text: '未写完' }])
  assert.deepEqual(done, [{ id: 1, text: '重试后的完整结果' }])
  assert.deepEqual(list, done)
})

test('LaTeX delimited by brackets and multi-line math stay outside the glossary', async () => {
  const { termRenderer } = await import('../src/terms.ts')
  const change = termRenderer([{ source: 'Router', target: '路由模块' }])
  for (const expr of ['\\(Router\\)', '\\[Router\\]', '$$Router\n+Router$$', '```\nRouter\n```'])
    assert.equal(change('Router ' + expr), '路由模块 ' + expr)
})
