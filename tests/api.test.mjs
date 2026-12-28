import { test } from 'node:test'
import assert from 'node:assert/strict'
import { apiPermission, normalizeBase, discoverModels } from '../src/api.ts'
import { cacheContext } from '../src/cache.ts'
import { resolveSettings } from '../src/migrate.ts'
import { connectionError, defaults } from '../src/shared.ts'

test('API 地址保留版本、路径和端口，禁止凭据、查询参数和外部明文 HTTP', () => {
  for (const end of ['', '/', '/chat/completions/', '/models']) {
    const base = normalizeBase('https://API.example.org:8443/vendor/v1' + end)
    assert.equal(base, 'https://api.example.org:8443/vendor/v1')
    assert.equal(apiPermission(base), 'https://api.example.org/*')
  }
  assert.equal(normalizeBase('http://127.0.0.1:9000/v1'), 'http://127.0.0.1:9000/v1')
  for (const bad of [
    'file:///tmp',
    'http://example.org/v1',
    'http://localhost.example.org',
    'https://reader@example.org',
    'https://example.org?key=invalid',
    'https://example.org/#token',
    'x',
  ])
    assert.throws(() => normalizeBase(bad))
})
test('API 模型保序去重、同源分页，不跟随重定向，不传网页或 Cookie', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    calls.push(url)
    assert.equal(options.redirect, 'error')
    assert.equal(options.method, 'GET')
    assert.equal(options.credentials, 'omit')
    assert.equal(options.body, undefined)
    assert.equal(options.headers.Authorization, 'Bearer mock-key')
    return Response.json(
      calls.length === 1
        ? { data: [{ id: 'M1' }, { id: 'test/2' }], has_more: true, last_id: 'test/2' }
        : { data: [{ id: 'test/2' }, null, { id: 'M3' }], has_more: false },
    )
  })
  const models = await discoverModels('https://example.org/v1', 'mock-key')
  assert.deepEqual(calls, [
    'https://example.org/v1/models',
    'https://example.org/v1/models?after=test%2F2',
  ])
  assert.deepEqual(models, ['M1', 'test/2', 'M3'])
})
test('空列表、错误结构或无效密钥不显示虚构模型，不暴露服务器响应内容', async (t) => {
  const fake = t.mock.method(globalThis, 'fetch', async () => Response.json({ data: [] }))
  await assert.rejects(discoverModels('https://example.org', 'mock-key'), /没有可用模型/)
  fake.mock.mockImplementation(async () => Response.json({ error: 'mock-key' }))
  await assert.rejects(discoverModels('https://example.org', 'mock-key'), /无法识别模型列表/)
  fake.mock.mockImplementation(async () => new Response('mock-key', { status: 401 }))
  await assert.rejects(
    discoverModels('https://example.org', 'mock-key'),
    (e) => e.message.includes('API Key') && !e.message.includes('mock-key'),
  )
})
test('订阅按账号、模型和推理强度分离缓存，API 按服务、密钥实例和模型分离', () => {
  const sub = { ...defaults, chatgptAccount: 'one' }
  const api = {
    ...defaults,
    engine: 'api',
    apiBase: 'https://a.example',
    apiModel: 'chat',
    apiKeyId: 'first',
  }
  const keys = [
    sub,
    { ...sub, chatgptAccount: 'two' },
    { ...sub, effort: 'low' },
    { ...sub, chatgptModel: 'sol' },
    api,
    { ...api, apiKeyId: 'second' },
    { ...api, apiModel: 'x' },
    { ...api, apiBase: 'https://b.example' },
  ].map((s) => cacheContext(s, 'title'))
  assert.equal(new Set(keys).size, 8)
  assert.equal(cacheContext({ ...api, effort: 'low' }, 'title'), cacheContext(api, 'title'))
})
test('旧 CLI 连接不会启用闲置账号，旧 API 密钥需要重新确认模型', () => {
  const cli = resolveSettings({ engine: 'astra', astraConnection: 'cli', chatgptAccount: 'dormant' })
  assert.equal(cli.engine, 'chatgpt')
  assert.equal(cli.chatgptAccount, '')
  assert.equal(cli.chatgptModel, 'gpt-6.3-astra')
  assert.equal(cli.effort, 'medium')
  const chat = resolveSettings({ engine: 'astra', astraConnection: 'chatgpt', chatgptAccount: 'ready' })
  assert.equal(chat.chatgptAccount, 'ready')
  const api = resolveSettings({ engine: 'flash' })
  assert.equal(api.engine, 'api')
  assert.equal(api.apiBase, 'https://api.deepseek.com')
  assert.match(connectionError(api, true), /选择翻译模型/)
})
