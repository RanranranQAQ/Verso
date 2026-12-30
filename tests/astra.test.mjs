import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, readFile } from 'node:fs/promises'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { translationStream } from '../native/stream.mjs'
import { defaults as baseDefaults, styleV013, technicalTerms } from '../src/shared.ts'
import { resolveSettings } from '../src/migrate.ts'
import { cacheContext } from '../src/cache.ts'
import { translateBatch } from '../src/translate.ts'
import { localHttpsProxy } from '../native/network.mjs'
import { install, hostName } from '../scripts/install-native.mjs'

const defaults = { ...baseDefaults, chatgptAccount: 'fixture' }

test('未指定模型的旧设置默认使用 Astra Medium，保留个人规则和显式选择，缓存按模型分离', () => {
  const prev = {
    style: styleV013,
    terms: [{ source: 'abc', target: '算法' }],
    rules: { 'https://example.com': 'auto' },
  }
  const s = resolveSettings(prev)
  assert.equal(s.engine, 'chatgpt')
  assert.equal(s.style, defaults.style)
  assert.match(s.style, /同等精度/)
  assert.deepEqual(s.terms.slice(0, prev.terms.length), prev.terms)
  assert.deepEqual(
    s.terms.slice(prev.terms.length).map((t) => t.source),
    technicalTerms,
  )
  assert.deepEqual(s.rules, prev.rules)
  assert.equal(resolveSettings({ ...prev, style: '自定义' }).style, '自定义')
  const alt = resolveSettings({ ...prev, engine: 'flash' })
  assert.equal(alt.engine, 'api')
  assert.notEqual(cacheContext(s, 'a'), cacheContext(alt, 'a'))
  assert.match(cacheContext(s, 'a'), /gpt-6.3-astra:medium/)
})

function stubNative(t, respond) {
  const calls = []
  let closed = 0
  const runtime = {
    connectNative(host) {
      assert.equal(host, hostName)
      let deliver, disconnect
      return {
        onMessage: {
          addListener(fn) {
            deliver = fn
          },
        },
        onDisconnect: {
          addListener(fn) {
            disconnect = fn
          },
        },
        postMessage(msg) {
          calls.push(msg)
          respond(msg, deliver, disconnect)
        },
        disconnect() {
          closed++
        },
      }
    },
  }
  const old = globalThis.chrome
  globalThis.chrome = { runtime }
  t.after(() => {
    if (old) globalThis.chrome = old
    else delete globalThis.chrome
  })
  t.mock.method(globalThis, 'fetch', () => assert.fail('No silent fallback to API'))
  return { runtime, calls, closed: () => closed }
}
test('Astra 只重试失败段落一次，保留术语和代码，不传密钥', async (t) => {
  const mock = stubNative(t, (msg, deliver) => {
    const translations = msg.input.items.map((i) => ({
      id: i.id,
      text: i.id === 1 ? '⟦T0⟧ 调用 ⟦C1⟧' : '如果校验成功，请退出。',
    }))
    deliver({ content: JSON.stringify({ translations }), tokens: 123 })
  })
  const stats = { requests: 0, tokens: 0 }
  const out = await translateBatch(
    'sk-DO-NOT-PASS',
    [
      { id: 1, text: 'worker calls ⟦C1⟧' },
      { id: 2, text: 'Exit ⟦1⟧if validation succeeds⟦/1⟧.' },
    ],
    'Training',
    defaults,
    new AbortController().signal,
    stats,
  )
  assert.deepEqual(out, [{ id: 1, text: 'worker 调用 ⟦C1⟧' }])
  assert.deepEqual(stats, {
    requests: 2,
    tokens: 246,
    diagnostics: [
      { id: 2, attempt: 1, reason: 'invalid-phrase', action: 'retry' },
      { id: 2, attempt: 2, reason: 'invalid-phrase', action: 'failed' },
    ],
  })
  assert.deepEqual(
    mock.calls.map((m) => m.input.items.map((i) => i.id)),
    [[1, 2], [2]],
  )
  assert.equal(mock.closed(), 2)
  assert.doesNotMatch(mock.calls[0].instructions, /请修正格式/)
  assert.match(mock.calls[1].instructions, /请修正格式/)
  assert.doesNotMatch(JSON.stringify(mock.calls), /sk-DO-NOT-PASS/)
  assert.match(mock.calls[0].instructions, /同等精度/)
  assert.match(mock.calls[0].input.items[1].text, /<b1>/)
})
test('本机组件出错不切换模型，取消会立即断开端口', async (t) => {
  const mock = stubNative(t, (msg, deliver) => {
    if (msg.input.title === 'error') deliver({ error: 'response' })
  })
  const run = (title, c) =>
    translateBatch('', [{ id: 1, text: 'Hello' }], title, defaults, c.signal, { tokens: 0, requests: 0 })
  await assert.rejects(run('error', new AbortController()), /ChatGPT/)
  const c = new AbortController()
  const request = run('abort', c)
  c.abort()
  await assert.rejects(request, { name: 'AbortError' })
  assert.equal(mock.closed(), 3)
  assert.deepEqual(
    mock.calls.map((c) => c.input.title),
    ['error', 'error', 'abort'],
  )
  assert.equal(new Set(mock.calls.map((c) => c.model)).size, 1)
})
test('原生组件只接受指定来源，拒绝旧协议并解析分段输入', async (t) => {
  if (process.platform === 'win32') return t.skip()
  const dir = await mkdtemp(join(tmpdir(), 'chengyi-host-test-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const id = 'abcdefghijklmnopabcdefghijklmnop'
  const m = await install({ chromeRoot: dir, installRoot: dir, id })
  assert.deepEqual(m.allowed_origins, ['chrome-extension://' + id + '/'])
  assert.deepEqual(
    JSON.parse(await readFile(join(dir, 'NativeMessagingHosts', hostName + '.json'), 'utf8')),
    m,
  )
  const bad = spawn(m.path, ['chrome-extension://' + 'b'.repeat(32) + '/'])
  assert.equal((await once(bad, 'close'))[0], 1)
  const child = spawn(m.path, m.allowed_origins)
  const chunks = []
  child.stdout.on('data', (c) => chunks.push(c))
  const raw = Buffer.from(
    JSON.stringify({
      op: 'translate',
      stream: true,
      instructions: '翻译',
      input: { items: [{ id: 1, text: 'unsafe --model alternate' }] },
    }),
  )
  const header = Buffer.alloc(4)
  header.writeUInt32LE(raw.length)
  child.stdin.write(header.subarray(0, 2))
  child.stdin.write(header.subarray(2))
  child.stdin.write(raw)
  await once(child, 'close')
  const bytes = Buffer.concat(chunks)
  assert.equal(bytes.readUInt32LE(), bytes.length - 4)
  assert.deepEqual(JSON.parse(bytes.subarray(4)), { error: 'request' })
  const host = spawn(m.path, m.allowed_origins)
  const accounts = []
  host.stdout.on('data', (chunk) => accounts.push(chunk))
  const probe = Buffer.from(JSON.stringify({ op: 'accounts' }))
  header.writeUInt32LE(probe.length)
  host.stdin.write(Buffer.concat([header, probe]))
  await once(host, 'close')
  assert.deepEqual(JSON.parse(Buffer.concat(accounts).subarray(4)), { catalogVersion: 1, accounts: [] })
})

test('沿用 macOS 已启用的本机 HTTPS 代理，不猜测地址或端口', () => {
  const config = '  HTTPSEnable : 1\n  HTTPSProxy : 127.0.0.1\n  HTTPSPort : 8001\n'
  assert.equal(localHttpsProxy(config), 'http://127.0.0.1:8001')
  for (const s of [
    config.replace('127.0.0.1', 'remote.invalid'),
    config.replace('8001', '81000'),
    config.replace('Enable : 1', 'Enable : 0'),
    config + ' ProxyAutoConfigEnable : 1\n',
    '',
  ])
    assert.equal(localHttpsProxy(s), undefined)
})

test('流式 JSON 只交付完整对象，正确处理跨块的反斜杠、引号和括号', () => {
  const rows = [
    { id: 1, text: '带有 "}" 和 {[]}, 以及反斜杠 ' + String.fromCharCode(92) },
    { id: 2, text: '换行\n中文' },
  ]
  const raw = JSON.stringify({ translations: rows })
  const seen = []
  const feed = translationStream((v) => seen.push(v))
  for (const c of raw.slice(0, -3)) feed(c)
  assert.deepEqual(seen, rows.slice(0, 1))
  feed(raw.slice(-3))
  assert.deepEqual(seen, rows)
  assert.throws(() => translationStream(() => {})('x'.repeat(100001)))
})

test('同一批逐段校验，非法标记不展示，统计不重复计入缓存与推理', async (t) => {
  const rows = [
    { id: 1, text: '首段 ⟦T0⟧' },
    { id: 2, text: '<b2>非法</b2>' },
  ]
  stubNative(t, (_, deliver) => {
    for (const partial of [...rows, { id: 99, text: '多余' }]) deliver({ partial })
    deliver({
      content: JSON.stringify({ translations: rows }),
      tokens: 20,
      usage: { input: 12, cached: 4, output: 8, reasoning: 3 },
    })
  })
  const seen = [],
    stats = { requests: 0, tokens: 0 }
  const result = await translateBatch(
    '',
    [
      { id: 1, text: 'First token' },
      { id: 2, text: '⟦1⟧Hello⟦/1⟧' },
    ],
    '',
    defaults,
    new AbortController().signal,
    stats,
    (x) => seen.push(x),
  )
  assert.deepEqual(seen, [{ id: 1, text: '首段 token' }])
  assert.deepEqual(result, seen)
  assert.deepEqual(stats, {
    tokens: 40,
    requests: 2,
    usage: { input: 24, cached: 8, output: 16, reasoning: 6 },
    diagnostics: [
      { id: 2, attempt: 1, reason: 'unknown-tag', action: 'retry' },
      { id: 2, attempt: 2, reason: 'unknown-tag', action: 'failed' },
    ],
  })
})
test('升级补全技术词，尊重个人译法和升级后手动删除', () => {
  const terms = [
    { source: 'Token', target: '自定义' },
    { source: 'my word', target: '用户术语' },
  ]
  const v = resolveSettings({ engine: 'astra', terms, style: '个人要求' })
  assert.deepEqual(v.terms.slice(0, 2), terms)
  assert.equal(v.terms.filter((t) => t.source.toLowerCase() === 'token').length, 1)
  assert(v.terms.some((t) => t.source === 'reward hacking'))
  assert.equal(v.style, '个人要求')
  assert.deepEqual(resolveSettings({ ...v, terms }), { ...v, terms })
})

const audit = {
  id: 6,
  text: 'A ⟦1⟧model organism of reward hacking⟦/1⟧ was trained to reward hack. See ⟦2⟧the study⟦/2⟧.',
}
const correct = '<b1>研究 ⟦T0⟧ 的实验模型</b1>接受了进行 reward hacking 的训练。见<b2>研究</b2>。'
const duplicate = correct.replace('reward hacking', '⟦T0⟧')
const expanded = correct.replace('⟦T0⟧', 'reward hacking')
const translated = {
  id: 6,
  text: '⟦1⟧研究 reward hacking 的实验模型⟦/1⟧接受了进行 reward hacking 的训练。见⟦2⟧研究⟦/2⟧。',
}
test('链接内原文术语和重复标记在本地修复，流式与最终译文一致，不加请求、不重复统计', async (t) => {
  const mock = stubNative(t, ({ input }, deliver) => {
    const row = { id: 6, text: { normal: correct, duplicate, expanded }[input.title] }
    deliver({ partial: row })
    deliver({ partial: row })
    deliver({ content: JSON.stringify({ translations: [row] }), tokens: 70 })
  })
  for (const [title, reason] of [
    ['normal', undefined],
    ['duplicate', 'duplicate-term'],
    ['expanded', 'missing-term'],
  ]) {
    const seen = [],
      stats = { requests: 0, tokens: 0 }
    const result = await translateBatch(
      '',
      [audit],
      title,
      defaults,
      new AbortController().signal,
      stats,
      (row) => seen.push(row),
    )
    assert.deepEqual(seen, [translated])
    assert.deepEqual(result, seen)
    assert.equal(stats.requests, 1)
    assert.equal(stats.tokens, 70)
    assert.deepEqual(
      stats.diagnostics,
      reason ? [{ id: 6, attempt: 1, reason, action: 'repaired' }] : undefined,
    )
  }
  assert.equal(mock.closed(), 3)
})

test('十段中只有丢失的段落重试，补译不能覆写成功段落，保留章节及原 id', async (t) => {
  const blocks = Array.from({ length: 10 }, (_, i) =>
    i === 5 ? { ...audit, section: 'Section six' } : { id: i + 1, text: 'PRIVATE paragraph ' + i },
  )
  const mock = stubNative(t, ({ input }, deliver) => {
    const retry = input.items.length === 1
    const rows = retry
      ? [
          { id: 6, text: correct },
          { id: 1, text: '覆盖' },
        ]
      : input.items.filter((i) => i.id !== 6).map(({ id }) => ({ id, text: '译文 ' + id }))
    for (const partial of rows) deliver({ partial })
    deliver({ content: JSON.stringify({ translations: rows }), tokens: retry ? 30 : 300 })
  })
  const seen = [],
    stats = { requests: 0, tokens: 0 }
  const output = await translateBatch(
    '',
    blocks,
    'Test',
    defaults,
    new AbortController().signal,
    stats,
    (row) => seen.push(row),
  )
  assert.deepEqual(
    mock.calls.map((m) => m.input.items.map((i) => i.id)),
    [[1, 2, 3, 4, 5, 6, 7, 8, 9, 10], [6]],
  )
  assert.equal(mock.calls[1].input.section, 'Section six')
  assert.doesNotMatch(JSON.stringify(mock.calls[1]), /PRIVATE/)
  assert.deepEqual(output, seen)
  assert.equal(output.length, 10)
  assert.deepEqual(output.at(-1), translated)
  assert.deepEqual(output[0], { id: 1, text: '译文 1' })
  assert.deepEqual(stats, {
    requests: 2,
    tokens: 330,
    diagnostics: [{ id: 6, attempt: 1, reason: 'missing-id', action: 'retry' }],
  })
})

test('补译断线时保留首轮成功段落，并报告错误；取消时不再发请求', async (t) => {
  const mock = stubNative(t, ({ input }, deliver) => {
    if (input.items.length === 1) return deliver({ error: 'planLimit' })
    deliver({
      content: JSON.stringify({
        translations: [
          { id: 4, text: '成功' },
          { id: 6, text: '<b1>实验模型</b1>⟦T0⟧。见<b2>研究</b2>。' },
        ],
      }),
      tokens: 55,
    })
  })
  const blocks = [{ id: 4, text: 'Success' }, audit]
  const stats = { requests: 0, tokens: 0 },
    seen = []
  const out = await translateBatch('', blocks, '', defaults, new AbortController().signal, stats, (x) =>
    seen.push(x),
  )
  assert.deepEqual(out, [{ id: 4, text: '成功' }])
  assert.deepEqual(seen, out)
  assert.match(stats.error, /用量上限/)
  assert.deepEqual(stats.diagnostics, [
    { id: 6, attempt: 1, reason: 'misplaced-term', action: 'retry' },
    { id: 6, attempt: 2, reason: 'request-failed', action: 'failed' },
  ])
  assert.equal(stats.tokens, 55)
  assert.deepEqual(
    mock.calls.map((m) => m.input.items.map((i) => i.id)),
    [[4, 6], [6]],
  )
  const c = new AbortController()
  await assert.rejects(
    translateBatch('', blocks, '', defaults, c.signal, { requests: 0, tokens: 0 }, () => c.abort()),
    { name: 'AbortError' },
  )
  assert.equal(mock.closed(), 3)
})

test('流式连接暂时中断时只重试未完成的段落，保留已验证结果', async (t) => {
  const mock = stubNative(t, (msg, deliver) => {
    if (msg.input.items.length === 2) {
      deliver({ partial: { id: 1, text: '第一段。' } })
      deliver({ error: 'connection' })
    } else
      deliver({ content: JSON.stringify({ translations: [{ id: 2, text: '第二段。' }] }), tokens: 10 })
  })
  const stats = { requests: 0, tokens: 0 }
  const output = await translateBatch(
    '',
    [
      { id: 1, text: 'First paragraph.' },
      { id: 2, text: 'Second paragraph.' },
    ],
    'article',
    defaults,
    new AbortController().signal,
    stats,
    () => {},
  )
  assert.deepEqual(output, [
    { id: 1, text: '第一段。' },
    { id: 2, text: '第二段。' },
  ])
  assert.deepEqual(
    mock.calls.map((c) => c.input.items.map((i) => i.id)),
    [[1, 2], [2]],
  )
  assert.equal(stats.requests, 2)
})
