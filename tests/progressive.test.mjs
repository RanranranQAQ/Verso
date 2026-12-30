import test from 'node:test'
import assert from 'node:assert/strict'
import { translateBatch, protector } from '../src/translate.ts'
import { callApi } from '../src/api.ts'
import { defaults } from '../src/shared.ts'
import { effectiveTerms, termRenderer } from '../src/terms.ts'
import { readingTerms } from '../src/study.ts'
import { arrange, edges } from '../src/label-layout.ts'
import { positionCard } from '../src/placement.ts'

test('整篇、长标签与公式共用文章优先的术语，保护原文、网址、代码和数学标记', () => {
  const rules = [
    ...defaults.terms,
    { source: 'Router', target: '路由器' },
    { source: 'Router', target: '门控', scope: 'site:https://example.org' },
    { source: 'Router', target: '路由模块', scope: 'article:https://example.org/p' },
    { source: 'MLA', target: '多头潜在注意力', bilingual: true },
  ]
  const terms = effectiveTerms(rules, 'https://example.org/p#1')
  const word = 'Router uses tokens and KV-cache'
  assert.deepEqual(protector(terms)({ id: 2, text: word }).values, ['路由模块', 'tokens', 'KV-cache'])
  assert.equal(
    readingTerms('1|2|3|4|' + word + '|Router 使用词元和键值缓存', 'ocr', terms),
    '1|2|3|4|' + word + '|路由模块 使用 token 和 KV cache',
  )
  assert.equal(
    readingTerms('使用 Router 和 MLA。MLA 的维度为 $Router$，保留 `Router`。', 'formula', terms),
    '使用 路由模块 和 多头潜在注意力（MLA）。多头潜在注意力 的维度为 $Router$，保留 `Router`。',
  )
  assert.equal(
    readingTerms('1|2|3|4|Inkling 2 Mini|迷你版', 'ocr', terms),
    '1|2|3|4|Inkling 2 Mini|Inkling 2 Mini',
  )
  assert.equal(
    termRenderer(terms)('https://example.org/Router x_Router ⟦T0⟧'),
    'https://example.org/Router x_Router ⟦T0⟧',
  )
  assert.equal(
    readingTerms('Router', 'followup', effectiveTerms(rules, 'https://example.org/q')),
    '门控',
  )
  assert.equal(
    readingTerms('Router', 'concept', effectiveTerms(rules, 'https://example.net/p')),
    '路由器',
  )
})
test('纵排、相邻标签、图框和箭头边界、编号避让', () => {
  const w = 300,
    h = 170,
    data = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) data[(y * w + 105) * 4] = 255
  const cost = edges(data, w, h)
  const row = (x, y, a, b, translation) => ({
    x: (x / w) * 1000,
    y: (y / h) * 1000,
    w: (a / w) * 1000,
    h: (b / h) * 1000,
    translation,
    source: 'Source',
  })
  const result = arrange(
    [
      row(22, 16, 21, 116, '计算流程'),
      row(55, 18, 48, 22, '四个汉字'),
      row(81, 76, 19, 10, '太长无法放下'),
      row(75, 76, 20, 11, '小文字'),
      row(160, 132, 90, 20, 'Source'),
    ],
    w,
    h,
    (s) => s.length,
    cost,
  )
  assert(result[0].vertical && !result[0].badge)
  assert(!result[1].badge && result[1].x + result[1].w < 106)
  assert(result[2].badge && result[3].badge && result[4].unchanged)
  for (const b of result.filter((b) => b.badge)) {
    assert.equal(cost(b, w, h), 0)
    assert(b.x >= 0 && b.y >= 0 && b.x + b.w <= w && b.y + b.h <= h)
    for (const r of result)
      if (r !== b) assert(r.x + r.w <= b.x || b.x + b.w <= r.x || r.y + r.h <= b.y || b.y + b.h <= r.y)
  }
})
test('浮层同时避开选区、固定卡片与鼠标，窄窗口保留边距', () => {
  const p = positionCard(
    { width: 900, height: 620 },
    { width: 284, height: 216 },
    { x: 605, y: 15 },
    { left: 10, right: 500, top: 0, bottom: 600 },
    [{ left: 554, right: 900, top: 0, bottom: 270 }],
    { x: 670, y: 300 },
  )
  assert(p.x >= 510 && p.y > 306)
  assert.deepEqual(
    positionCard({ width: 320, height: 280 }, { width: 300, height: 260 }, { x: 300, y: 200 }),
    { x: 10, y: 10 },
  )
})
const frame = (content) => 'data: ' + JSON.stringify({ choices: [{ delta: { content } }] }) + '\r\n\r\n'
const server = async (t, onCall) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    calls.push(body)
    return onCall(body, calls.length)
  })
  return calls
}
const stream = (s) =>
  new Response(
    new ReadableStream({
      start(c) {
        const bytes = new TextEncoder().encode(s)
        for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7))
        c.close()
      },
    }),
    { headers: { 'Content-Type': 'text/event-stream; charset=utf-8' } },
  )
const cfg = { ...defaults, engine: 'api', apiBase: 'http://localhost/v1', apiModel: 'test' }
const batch = [
  { id: 1, text: 'First token' },
  { id: 2, text: 'Second paragraph' },
]
const ok = (rows) =>
  Response.json({ choices: [{ message: { content: JSON.stringify({ translations: rows }) } }] })
const first = { id: 1, text: '首段 ⟦T0⟧' },
  second = { id: 2, text: '第二段' }
test('API 流式分片只展示校验成功的整段，损坏段单独重试', async (t) => {
  const calls = await server(t, (b, n) =>
    n === 1
      ? stream(
          frame('{"translations":[' + JSON.stringify(first) + ',') +
            frame('{"id":2,"text":"⟦C9⟧"}]}') +
            'data: [DONE]\n\n',
        )
      : ok([second]),
  )
  const seen = [],
    stats = { requests: 0, tokens: 0 }
  const output = await translateBatch('mock', batch, '', cfg, new AbortController().signal, stats, (v) =>
    seen.push(v),
  )
  assert.deepEqual(seen, [{ id: 1, text: '首段 token' }])
  assert.deepEqual(output, [...seen, second])
  assert.deepEqual(
    calls.map((b) => b.stream),
    [true, false],
  )
  assert.deepEqual(
    JSON.parse(calls[1].messages[1].content).items.map((i) => i.id),
    [2],
  )
})
test('API 明确不支持流时退回原请求，统计真实请求数', async (t) => {
  await server(t, (b, n) =>
    n === 1 ? Response.json({ error: { param: 'stream' } }, { status: 400 }) : ok([first, second]),
  )
  const stats = { requests: 0, tokens: 0 }
  const output = await translateBatch(
    'mock',
    batch,
    '',
    cfg,
    new AbortController().signal,
    stats,
    () => {},
  )
  assert.equal(output.length, 2)
  assert.equal(stats.requests, 2)
})
test('API 断流保留已验证段落，取消后不处理迟到帧', async (t) => {
  const partial = frame('{"translations":[' + JSON.stringify(first) + ',')
  const calls = await server(t, (b, n) =>
    n === 1
      ? stream(partial)
      : n === 2
        ? ok([second])
        : stream(partial + frame(JSON.stringify(second) + ']}') + 'data: [DONE]\n\n'),
  )
  const output = await translateBatch(
    'mock',
    batch,
    '',
    cfg,
    new AbortController().signal,
    { requests: 0, tokens: 0 },
    () => {},
  )
  assert.equal(output.length, 2)
  assert.equal(JSON.parse(calls[1].messages[1].content).items.length, 1)
  const c = new AbortController(),
    seen = []
  await assert.rejects(
    callApi(cfg.apiBase, 'mock', 'test', [], c.signal, (r) => {
      seen.push(r.id)
      c.abort()
    }),
    { name: 'AbortError' },
  )
  assert.deepEqual(seen, [1])
})
