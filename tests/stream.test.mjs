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

test('only direct rows under translations survive a transport cut, never metadata or duplicates', async (t) => {
  const rows = []
  for (const wrong of [
    '{"metadata":{"example":{"id":1,"text":"占位"}},',
    '{"translations":[[{"id":1,"text":"占位"}]]}',
    '{"translations":{"row":{"id":1,"text":"占位"}}}',
  ]) {
    const feed = translationStream(
      (r) => rows.push(r),
      (r) => rows.push(r),
    )
    assert.throws(() => {
      for (const c of wrong) feed(c)
    })
  }
  assert.deepEqual(rows, [])
  const calls = []
  const streams = [
    '{"metadata":{"example":{"id":1,"text":"示例"}},',
    head + '有效译文"}]}',
    head + '冲突一"},{"id":1,"text":"冲突二"},',
    head + '重试译文"}]}',
    head + '第一行"},{"id":2,"text":"未完成',
    '{"translations":[{"id":2,"text":"第二行"}]}',
  ]
  t.mock.method(globalThis, 'fetch', async (_, opts) => {
    calls.push(JSON.parse(JSON.parse(opts.body).messages[1].content).items.map((i) => i.id))
    const chunk = streams.shift()
    return calls.length % 2
      ? new Response(frame(chunk), { headers: { 'Content-Type': 'text/event-stream' } })
      : response([chunk])
  })
  for (const expected of [['有效译文'], ['重试译文'], ['第一行', '第二行']]) {
    const blocks = expected.map((_, i) => ({ id: i + 1, text: 'A complete sentence number ' + i }))
    const result = await translateBatch(
      'fixture',
      blocks,
      '',
      cfg,
      controller.signal,
      { requests: 0, tokens: 0 },
      () => {},
      undefined,
      false,
      () => {},
    )
    assert.deepEqual(
      result.map((r) => r.text),
      expected,
    )
  }
  assert.deepEqual(calls, [[1], [1], [1], [1], [1, 2], [2]])
})

test('final study answers enforce preview filters but retain valid inequalities', async (t) => {
  let chunks
  t.mock.method(globalThis, 'fetch', async (_, init) =>
    JSON.parse(init.body).stream
      ? response(chunks)
      : Response.json({ choices: [{ message: { content: chunks.join('') } }] }),
  )
  const go = (update) => explain('formula', 'a', cfg, 'fixture', controller.signal, undefined, update)
  for (const bad of ['<think>占位</think>结果', '<analysis data-x="1">占位', '结果\0内容']) {
    const encoded = JSON.stringify(bad).slice(1, -1)
    chunks = [head + encoded.slice(0, 3), encoded.slice(3) + '"}]}']
    const seen = []
    await assert.rejects(
      go((s) => seen.push(s)),
      /有效解释/,
    )
    assert(!seen.some((s) => s.includes('占位') || s.includes('\0')))
    await assert.rejects(go(), /有效解释/)
  }
  chunks = [head + '当 $x < 3$ 时成立。"}]}']
  assert.match((await go(() => {})).text, /x < 3/)
})

test('dense OCR accepts 80 complete lines, protects partial rows and limits oversized results', async (t) => {
  const { regions } = await import('../src/regions.ts')
  const lines = Array.from({ length: 121 }, (_, i) =>
    [
      (i % 4) * 250,
      Math.floor(i / 4) * 25,
      240,
      20,
      'Decoder ' + i + ' processes the input sequence in one step',
      '解码器 ' + i + ' 一次处理输入序列',
    ].join('|'),
  )
  const text = lines.slice(0, 80).join('\n')
  assert(text.length > 5000)
  const json = JSON.stringify({ translations: [{ id: 1, text }] })
  const split = json.lastIndexOf('Decoder')
  t.mock.method(globalThis, 'fetch', async () => response([json.slice(0, split), json.slice(split)]))
  const seen = []
  const reply = await explain('ocr', 'example', cfg, 'fixture', controller.signal, undefined, (s) =>
    seen.push(regions(s).length),
  )
  assert.equal(regions(reply.text).length, 80)
  assert.deepEqual(seen, [79, 80])
  assert.equal(regions(lines.join('\n')).length, 120)
  assert.equal(
    regions(['1|2|3|4|foo|', '1|2|3|4|foo|' + 'x'.repeat(2050), lines[0]].join('\n')).length,
    1,
  )
  assert(regions(lines.map((l) => l + '甲'.repeat(400)).join('\n')).length < 60)
})
