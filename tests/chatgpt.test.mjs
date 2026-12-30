import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, rm, copyFile, stat, readFile, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { SignJWT, generateKeyPair, exportJWK } from 'jose'
import { chatgpt } from '../native/chatgpt.mjs'
import { install } from '../scripts/install-native.mjs'
import { resolveSettings } from '../src/migrate.ts'
import { cacheContext } from '../src/cache.ts'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const request = {
  op: 'translateModel',
  model: 'gpt-6.3-astra',
  effort: 'medium',
  instructions: '把 text 翻译成中文。',
  input: { items: [{ id: 1, text: 'Sample.' }] },
  stream: true,
}
const pair = await generateKeyPair('RS256')
const jwk = await exportJWK(pair.publicKey)
const token = 'access-fixture'
const scope = 'openid profile email resource.invoke chatgpt.tokens.use.direct'
const json = Response.json.bind(Response)
async function fixture(t, installedDir) {
  const dir = installedDir ?? (await mkdtemp(join(tmpdir(), 'verso-oidc-')))
  if (!installedDir) {
    t.after(() => rm(dir, { recursive: true, force: true }))
    for (const file of ['instructions.txt', 'output.json'])
      await copyFile(join('native', file), join(dir, file))
  }
  const state = {
    refreshes: 0,
    exchanges: 0,
    catalogs: 0,
    revoke: 0,
    profile: 'A',
    scope,
    dir,
    events: [],
  }
  let query
  const http = async (url, options) => {
    const form = options.body
    if (url === issuer + '/.well-known/jwks.json') return json({ keys: [jwk] })
    if (url === issuer + '/.well-known/openid-configuration')
      return json({ issuer, revocation_endpoint: issuer + '/revoke' })
    if (url === issuer + '/revoke') {
      state.revoke++
      assert.equal(form.get('token_type_hint'), 'refresh_token')
      assert.equal(form.get('token'), state.refreshes ? 'rotated' : 'refresh-fixture')
      return new Response(null, { status: state.offline ? 503 : 200 })
    }
    if (url === issuer + '/api/accounts/oauth/token') {
      assert.equal(form.get('resource'), resource)
      if (form.get('grant_type') === 'refresh_token') {
        state.refreshes++
        assert.equal(form.get('refresh_token'), 'refresh-fixture')
        if (state.onRefresh) return state.onRefresh(options.signal)
        return json({ access_token: 'new-access', refresh_token: 'rotated', expires_in: 3600 })
      }
      state.exchanges++
      assert.equal(form.get('code'), 'code')
      assert.equal(form.get('redirect_uri'), query.get('redirect_uri'))
      assert.equal(
        createHash('sha256').update(form.get('code_verifier')).digest('base64url'),
        query.get('code_challenge'),
      )
      const id_token = await new SignJWT({
        nonce: state.badNonce ? 'wrong' : query.get('nonce'),
        email: 'reader@example.org',
      })
        .setProtectedHeader({ alg: 'RS256' })
        .setSubject(state.profile)
        .setIssuer(issuer)
        .setAudience(form.get('client_id'))
        .setExpirationTime('10m')
        .sign(pair.privateKey)
      return json({
        id_token,
        access_token: token,
        refresh_token: 'refresh-fixture',
        expires_in: 3600,
        scope: state.scope,
      })
    }
    if (url === resource + '/models') {
      state.catalogs++
      return json({
        models: state.models ?? [{ slug: 'gpt-6.3-astra', visibility: state.hidden ? 'hide' : 'list' }],
      })
    }
    if (url === resource + '/responses') {
      assert.equal(options.headers.Authorization, 'Bearer ' + (state.refreshes ? 'new-access' : token))
      const data = JSON.parse(form)
      assert.equal(data.model, state.model ?? 'gpt-6.3-astra')
      assert.equal(data.reasoning?.effort ?? '', state.effort ?? 'medium')
      state.request = data
      assert.equal(data.store, false)
      assert.equal(data.stream, true)
      assert.equal(data.text.format.strict, true)
      if (state.image)
        assert.deepEqual(data.input[0].content, [
          { type: 'input_text', text: JSON.stringify(request.input) },
          { type: 'input_image', image_url: state.image, detail: 'high' },
        ])
      else assert.deepEqual(JSON.parse(data.input[0].content), request.input)
      const raw = JSON.stringify({ translations: [{ id: 1, text: '示例。' }] })
      const events = [...raw].map((delta) => ({ type: 'response.output_text.delta', delta }))
      if (state.limit)
        events.push({
          type: 'response.failed',
          response: { error: { code: 'subscription_sharing_usage_limit_exceeded' } },
        })
      else if (!state.incomplete)
        events.push({
          type: 'response.completed',
          response: {
            model: data.model,
            status: 'completed',
            usage: { input_tokens: 8, output_tokens: 6, total_tokens: 14 },
          },
        })
      return new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''))
    }
    throw Error('Unexpected transport')
  }
  state.call = (msg, send = (e) => state.events.push(e), signal = AbortSignal.timeout(6000)) =>
    chatgpt(msg, send, signal, dir, http)
  state.login = async (account, overrides = {}) => {
    const ready = Promise.withResolvers()
    const done = state.call({ op: 'signIn', account }, ready.resolve)
    const { loginUrl } = await ready.promise
    assert.match(loginUrl, /^http:\/\/127\.0\.0\.1:\d+\/start\//)
    const first = await fetch(loginUrl, { redirect: 'manual' })
    assert.equal(first.status, 302)
    const auth = new URL(first.headers.get('location'))
    assert.equal(auth.origin, issuer)
    query = auth.searchParams
    state.query = query
    assert.equal(query.get('client_id'), account ? 'oaiapp_A' : 'dynamic_agent_client')
    assert.equal(query.get('agent_name_hint'), account ? null : 'Verso')
    assert.match(query.get('ext_agent_host_id'), /^urn:uuid:/)
    const cb = new URL(query.get('redirect_uri'))
    assert.equal((await fetch(cb + '?state=wrong')).status, 400)
    const args = new URLSearchParams({
      state: query.get('state'),
      code: 'code',
      ...(!account ? { client_id: 'oaiapp_' + state.profile } : {}),
      ...overrides,
    })
    const result = await fetch(cb + '?' + args)
    assert.equal(result.status, 200)
    assert.doesNotMatch(await result.text(), /fixture|nonce|client_id|code=/)
    return await done
  }
  return state
}

test('首次登录核对账号、模型和套餐权限，回调中的 client_id 不得替换原有账号', async (t) => {
  const f = await fixture(t)
  const info = await f.login()
  assert.equal(info.accounts[0].state, 'ready')
  assert.equal(f.catalogs, 1)
  assert.doesNotMatch(JSON.stringify(info), /fixture|oaiapp|token|clientId|session|nonce|urn:uuid/)
  assert.equal((await stat(join(f.dir, 'chatgpt.json'))).mode & 0o777, 0o600)
  const host = f.query.get('ext_agent_host_id')
  const state = f.query.get('state')
  assert.equal((await f.login(info.account, { client_id: 'oaiapp_Else' })).error, 'identity')
  assert.equal(f.query.get('ext_agent_host_id'), host)
  assert.notEqual(f.query.get('state'), state)
  assert.equal(f.exchanges, 1)
  f.profile = 'B'
  assert.equal((await f.login(info.account)).error, 'identity')
  const second = await f.login()
  assert.equal(second.accounts.length, 2)
  assert.notEqual(info.account, second.account)
  assert.equal((await f.call({ op: 'signOut', account: info.account })).revoked, true)
  assert.deepEqual(
    (await f.call({ op: 'accounts' })).accounts.map((a) => a.state),
    ['signedOut', 'ready'],
  )
  f.profile = 'A'
  assert.equal((await f.login(info.account)).account, info.account)
})

test('取消、错误 nonce、未授予套餐权限和模型不可用均不能调用翻译', async (t) => {
  const f = await fixture(t)
  assert.equal((await f.login(undefined, { error: 'access_denied' })).error, 'declined')
  assert.equal(f.exchanges, 0)
  f.badNonce = true
  assert.equal((await f.login()).error, 'identity')
  f.badNonce = false
  f.scope = 'openid'
  const no = await f.login()
  assert.equal(no.accounts[0].state, 'noPlan')
  assert.equal((await f.call({ ...request, account: no.account })).error, 'noPlan')
  assert.equal(f.catalogs, 0)
  f.scope = scope
  f.hidden = true
  const unavailable = await f.login(no.account)
  assert.equal(f.query.get('prompt'), 'consent')
  assert.equal(unavailable.accounts[0].state, 'unavailable')
  assert.equal((await f.call({ ...request, account: no.account })).error, 'modelUnavailable')
  assert.deepEqual(f.events, [])
})

test('并发续期只用一次 refresh token，SSE 必须完整，退出后清除凭据并保留注册', async (t) => {
  const f = await fixture(t)
  const { account } = await f.login()
  const file = join(f.dir, 'chatgpt.json')
  const saved = JSON.parse(await readFile(file, 'utf8'))
  saved.accounts[0].session.expires = 0
  await writeFile(file, JSON.stringify(saved))
  const translate = () => f.call({ ...request, account })
  for (const response of await Promise.all([translate(), translate()])) {
    assert.equal(JSON.parse(response.content).translations[0].text, '示例。')
    assert.equal(response.tokens, 14)
  }
  assert.equal(f.refreshes, 1)
  assert.deepEqual(f.events, [
    { partial: { id: 1, text: '示例。' } },
    { partial: { id: 1, text: '示例。' } },
  ])
  assert.doesNotMatch(await readFile(file, 'utf8'), /refresh-fixture/)
  f.limit = true
  assert.equal((await translate()).error, 'planLimit')
  f.limit = false
  f.incomplete = true
  assert.equal((await translate()).error, 'response')
  f.offline = true
  assert.equal((await f.call({ op: 'signOut', account })).revoked, false)
  assert.equal(f.revoke, 2)
  assert.doesNotMatch(await readFile(file, 'utf8'), /rotated|new-access|session/)
  assert.equal((await translate()).error, 'signedOut')
})
test('原地更新助手保持会话文件、设备注册和账号 ID，续用时无需二次登录', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'verso-upgrade-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const config = {
    chromeRoot: join(root, 'chrome'),
    installRoot: join(root, 'app'),
    id: 'abcdefghijklmnopabcdefghijklmnop',
  }
  const installed = await install(config)
  const dir = join(config.installRoot, config.id)
  const f = await fixture(t, dir)
  const { account } = await f.login()
  const file = join(dir, 'chatgpt.json')
  const before = await readFile(file)
  const original = await stat(file)
  assert.deepEqual(await install(config), installed)
  assert.equal((await stat(file)).ino, original.ino)
  assert.deepEqual(await readFile(file), before)
  const { chatgpt: upgraded } = await import(join(dir, 'chatgpt.mjs'))
  const status = await upgraded({ op: 'accounts' }, () => {}, AbortSignal.timeout(1000))
  assert.equal(status.accounts[0].id, account)
  assert.equal(status.accounts[0].state, 'ready')
  assert.equal((await f.call({ ...request, account })).tokens, 14)
  assert.equal(f.exchanges, 1)
  assert.equal(f.refreshes, 0)
})

async function expiringSession(t) {
  const f = await fixture(t)
  const { account } = await f.login()
  const file = join(f.dir, 'chatgpt.json')
  const read = async () => JSON.parse(await readFile(file, 'utf8'))
  const db = await read()
  db.accounts[0].session.expires = Date.now() + 30000
  await writeFile(file, JSON.stringify(db))
  return { f, account, read, db }
}

test('续期途中扩展断开仍保存轮换后的凭据，不再发送已取消的翻译', async (t) => {
  const { f, account, read, db } = await expiringSession(t)
  const controller = new AbortController()
  f.onRefresh = async (signal) => {
    controller.abort()
    await Promise.resolve()
    signal.throwIfAborted()
    return json({ access_token: 'new-access', refresh_token: 'rotated', expires_in: 3600 })
  }
  await f.call({ ...request, account }, undefined, controller.signal)
  assert.equal(f.request, undefined)
  assert.deepEqual(f.events, [])
  const next = await read()
  assert.equal(next.host, db.host)
  assert.equal(next.accounts[0].session.refresh, 'rotated')
  assert.equal((await f.call({ ...request, account })).tokens, 14)
  assert.equal(f.refreshes, 1)
  assert.equal(f.exchanges, 1)
})

test('断网及上游错误保留会话，恢复后按需续期', async (t) => {
  const { f, account, read, db } = await expiringSession(t)
  const check = () => f.call({ op: 'checkAccount', account })
  f.onRefresh = () => {
    throw Error('offline')
  }
  assert.equal((await check()).error, 'connection')
  assert.deepEqual(await read(), db)
  f.onRefresh = () => json({ error: 'invalid_grant' }, { status: 503 })
  assert.equal((await check()).error, 'unavailable')
  assert.deepEqual(await read(), db)
  delete f.onRefresh
  assert.equal((await check()).accounts[0].state, 'ready')
  assert.equal(f.exchanges, 1)
})

test('续期明确失效后只清理失效会话，保留设备和账号注册', async (t) => {
  const { f, account, read, db } = await expiringSession(t)
  f.onRefresh = () => json({ error: { code: 'refresh_token_expired' } }, { status: 400 })
  assert.equal((await f.call({ ...request, account })).error, 'signedOut')
  const next = await read()
  assert.equal(next.host, db.host)
  assert.equal(next.accounts[0].id, account)
  assert.equal(next.accounts[0].clientId, db.accounts[0].clientId)
  assert.equal(next.accounts[0].session, undefined)
  assert.equal((await f.call({ op: 'accounts' })).accounts[0].state, 'signedOut')
  assert.equal(f.request, undefined)
})

test('新安装与旧 CLI 配置默认连接 ChatGPT，每个登录账号的缓存相互独立', () => {
  const current = resolveSettings()
  const old = resolveSettings({ engine: 'astra' })
  assert.equal(current.engine, 'chatgpt')
  assert.equal(old.engine, 'chatgpt')
  assert.equal(
    new Set(
      [old, { ...current, chatgptAccount: 'a' }, { ...current, chatgptAccount: 'b' }].map((s) =>
        cacheContext(s, 't'),
      ),
    ).size,
    3,
  )
})

test('订阅目录取可见项目并保序，严格校验模型和推理强度，翻译不重复拉取目录', async (t) => {
  const f = await fixture(t)
  f.models = [
    { slug: 'hidden', visibility: 'hide' },
    {
      slug: 'test-sol',
      display_name: 'Sol',
      visibility: 'list',
      supported_reasoning_levels: [{ effort: 'low' }, { effort: 'high' }],
      default_reasoning_level: 'low',
    },
    { slug: 'test-sol', visibility: 'list' },
    { slug: 'plain', visibility: 'list' },
  ]
  const session = await f.login()
  const { account, models } = session
  assert.deepEqual(
    models.map((m) => m.id),
    ['test-sol', 'plain'],
  )
  assert.equal(models[0].name, 'Sol')
  assert.equal(models[0].defaultEffort, 'low')
  assert.equal(session.accounts[0].state, 'ready')
  assert.equal((await f.call({ ...request, account })).error, 'modelUnavailable')
  f.model = 'test-sol'
  assert.equal((await f.call({ ...request, account, model: f.model })).error, 'effort')
  f.effort = 'high'
  assert.equal((await f.call({ ...request, account, model: f.model, effort: f.effort })).tokens, 14)
  f.model = 'plain'
  f.effort = ''
  assert.equal((await f.call({ ...request, account, model: f.model, effort: '' })).tokens, 14)
  assert(!('reasoning' in f.request))
  assert.equal(f.catalogs, 1)
  f.models = [{ slug: 'other', visibility: 'list' }]
  const next = await f.call({ op: 'checkAccount', account })
  assert.equal(next.models[0].id, 'other')
  assert.equal(
    (await f.call({ ...request, account, model: f.model, effort: '' })).error,
    'modelUnavailable',
  )
})

test('助手仅在主动提供图片时发送视觉输入', async (t) => {
  const f = await fixture(t)
  const { account } = await f.login()
  f.image = 'data:image/jpeg;base64,/9j/2Q=='
  assert.equal((await f.call({ ...request, account, image: f.image })).tokens, 14)
})

test('订阅助手按需转发未闭合的文本，再交付校验所需的完整行', async (t) => {
  const f = await fixture(t)
  const { account } = await f.login()
  const result = await f.call({ ...request, account, drafts: true })
  assert.equal(JSON.parse(result.content).translations[0].text, '示例。')
  assert.deepEqual(f.events[0], { draft: { id: 1, text: '示' } })
  assert.deepEqual(f.events.at(-1), { partial: { id: 1, text: '示例。' } })
})
