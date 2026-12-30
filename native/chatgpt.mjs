// Only loaded by the local Native Messaging host. Nothing from the token
// response, PKCE transaction, or raw model errors is forwarded to Chrome.
import { randomBytes, randomUUID, createHash } from 'node:crypto'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { readFileSync, writeFileSync, renameSync, unlinkSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as sleep } from 'node:timers/promises'
import { createLocalJWKSet, jwtVerify } from 'jose'
import { createParser } from 'eventsource-parser'
import { translationStream } from './stream.mjs'

const issuer = 'https://auth.openai.com'
const resource = 'https://api.openai.com/v1'
const grant = 'chatgpt.tokens.use.direct'
const expiredGrants = new Set([
  'invalid_grant',
  'invalid_refresh_token',
  'token_expired',
  'refresh_token_expired',
  'refresh_token_invalidated',
  'refresh_token_reused',
])
const random = () => randomBytes(32).toString('base64url')
class ConnectionError extends Error {}
function fail(code) {
  throw new ConnectionError(code)
}

function read(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') fail('storage')
    return { accounts: [] }
  }
}

// Each Chrome port has its own process. Only credential mutations take this
// lock. Never hold it while waiting for consent or streaming translations.
async function update(file, signal, mutate) {
  const lock = file + '.lock'
  const start = Date.now()
  for (;;) {
    signal.throwIfAborted()
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx', mode: 0o600 })
      break
    } catch (error) {
      if (error.code !== 'EEXIST') fail('storage')
      try {
        if (Date.now() - statSync(lock).mtimeMs > 120000) unlinkSync(lock)
      } catch (e) {
        if (e.code !== 'ENOENT') fail('storage')
      }
      if (Date.now() - start > 24000) fail('busy')
      await sleep(75, undefined, { signal })
    }
  }
  const tmp = file + '.' + randomUUID()
  try {
    const db = read(file)
    const result = await mutate(db)
    writeFileSync(tmp, JSON.stringify(db), { flag: 'wx', mode: 0o600 })
    renameSync(tmp, file)
    return result
  } finally {
    try {
      unlinkSync(tmp)
    } catch {}
    unlinkSync(lock)
  }
}

// Keep the catalog per account. Never forward raw provider metadata or account tokens.
export function visibleModels(rows) {
  const seen = new Set()
  const result = []
  for (const row of rows) {
    const id = row?.slug
    if (row?.visibility !== 'list' || typeof id !== 'string' || !id.trim() || seen.has(id)) continue
    seen.add(id)
    const name = (typeof row.display_name === 'string' && row.display_name.trim()) || id
    const levels = row.supported_reasoning_levels ?? row.supported_reasoning_efforts
    const efforts = Array.isArray(levels)
      ? [
          ...new Set(
            levels
              .map((l) => (typeof l === 'string' ? l : l?.effort))
              .filter((l) => typeof l === 'string' && /^[a-z][a-z0-9_-]{0,30}$/.test(l)),
          ),
        ]
      : id === 'gpt-6.3-astra'
        ? ['low', 'medium', 'high', 'xhigh', 'max']
        : []
    const preferred = row.default_reasoning_level ?? row.default_reasoning_effort
    const defaultEffort =
      efforts.includes('medium') && id === 'gpt-6.3-astra'
        ? 'medium'
        : efforts.includes(preferred)
          ? preferred
          : efforts.includes('medium')
            ? 'medium'
            : ''
    result.push({ id, name, efforts, defaultEffort })
  }
  return result
}

function accounts(db) {
  return db.accounts.map(({ id, email, session, models }) => ({
    id,
    email,
    state: !session
      ? 'signedOut'
      : !session.scopes.includes(grant)
        ? 'noPlan'
        : models?.length
          ? 'ready'
          : Array.isArray(models)
            ? 'unavailable'
            : 'unchecked',
  }))
}
function selected(db, id) {
  return db.accounts.find((a) => a.id === id) || fail('signedOut')
}

const headers = {
  'Content-Type': 'text/html; charset=utf-8',
  'Cache-Control': 'no-store',
  'Content-Security-Policy':
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}
async function authorize(host, account, signal, emit) {
  const state = random(),
    nonce = random(),
    verifier = random(),
    start = '/start/' + random()
  const server = createServer()
  const close = () => {
    server.close()
    server.closeAllConnections()
  }
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening', { signal })
    const local = 'http://127.0.0.1:' + server.address().port
    const redirect = local + '/auth/callback'
    const query = new URLSearchParams({
      client_id: account?.clientId || 'dynamic_agent_client',
      ...(!account ? { agent_name_hint: 'Verso' } : {}),
      ...(account?.session && !account.session.scopes.includes(grant) ? { prompt: 'consent' } : {}),
      ext_agent_host_id: host,
      response_type: 'code',
      redirect_uri: redirect,
      scope: 'openid profile email offline_access resource.invoke ' + grant,
      resource,
      state,
      nonce,
      code_challenge_method: 'S256',
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
    })
    let opened = false,
      received = false,
      completion
    const finishPath = '/finished/' + random()
    const result = new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true })
      server.on('request', (req, res) => {
        if (req.headers.host !== local.slice(7) || req.method !== 'GET') return res.writeHead(403).end()
        let url
        try {
          url = new URL(req.url, local)
        } catch {
          return res.writeHead(400).end()
        }
        if (url.origin !== local) return res.writeHead(400).end()
        if (url.pathname === start && !opened) {
          opened = true
          return res
            .writeHead(302, { ...headers, Location: issuer + '/api/accounts/authorize?' + query })
            .end()
        }
        if (url.pathname === finishPath && completion) {
          const { message, complete } = completion
          completion = undefined
          const html =
            '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Verso</title><style>body{font:16px/1.7 system-ui;color:#292324;background:#faf8f6}main{margin:14vh auto;max-width:480px;padding:24px}b{font:700 30px Georgia;color:#802f42}</style><main><b>Verso</b><p>' +
            message +
            '</p></main></html>'
          return res.writeHead(200, headers).end(html, complete)
        }
        const q = url.searchParams
        if (
          !opened ||
          received ||
          url.pathname !== '/auth/callback' ||
          q.get('state') !== state ||
          ['state', 'client_id', 'code', 'error'].some((key) => q.getAll(key).length > 1)
        )
          return res.writeHead(400, headers).end('无效或过期的授权请求。')
        received = true
        const clientId = q.get('client_id') ?? account?.clientId
        const code = q.get('code')
        const error = q.has('error')
          ? 'declined'
          : !code ||
              !clientId ||
              clientId === 'dynamic_agent_client' ||
              (account && clientId !== account.clientId)
            ? 'identity'
            : ''
        const message = error
          ? '未完成授权，请返回 Verso 设置。'
          : '请返回 Verso 设置查看连接结果。你可以关闭此标签页。'
        // Redirect the browser off the authorization code before rendering.
        const complete = () => {
          clearTimeout(timer)
          if (error) reject(new ConnectionError(error))
          else resolve({ clientId, code, nonce, verifier, redirect })
        }
        const timer = setTimeout(complete, 2000)
        completion = { message, complete }
        res.writeHead(303, { ...headers, Location: finishPath }).end()
      })
    })
    signal.throwIfAborted()
    emit({ loginUrl: local + start })
    return await result
  } finally {
    close()
  }
}

function denied(status, code) {
  if (code === 'model_not_found') fail('modelUnavailable')
  if (status === 401 || code === 'subscription_sharing_invalid_user') fail('signedOut')
  if (status === 429 || code === 'subscription_sharing_usage_limit_exceeded') fail('planLimit')
  if (status === 403 || code === 'subscription_sharing_user_not_eligible') fail('policy')
  if (code === 'subscription_sharing_usage_unavailable' || status >= 500) fail('unavailable')
  fail('response')
}

function credentials(data, prev) {
  const scopes = typeof data.scope === 'string' ? data.scope.split(/\s+/) : (prev?.scopes ?? [])
  if (!data.access_token || !Number.isFinite(data.expires_in) || data.expires_in <= 0) fail('identity')
  return {
    access: data.access_token,
    refresh: data.refresh_token || prev?.refresh,
    expires: Date.now() + data.expires_in * 1000,
    scopes,
  }
}

async function translate(account, request, send, http, dir) {
  const { model, effort } = request
  const selection = account.models?.find((m) => m.id === model)
  if (!selection) fail('modelUnavailable')
  if (effort !== '' && !selection.efforts.includes(effort)) fail('effort')
  const instructions =
    readFileSync(join(dir, 'instructions.txt'), 'utf8').trim() + '\n\n' + request.instructions
  const schema = JSON.parse(readFileSync(join(dir, 'output.json'), 'utf8'))
  const response = await http(
    resource + '/responses',
    {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + account.session.access,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream',
      },
      body: JSON.stringify({
        model,
        ...(effort ? { reasoning: { effort } } : {}),
        store: false,
        stream: true,
        instructions,
        input: [
          {
            role: 'user',
            content: request.image
              ? [
                  { type: 'input_text', text: JSON.stringify(request.input) },
                  { type: 'input_image', image_url: request.image, detail: 'high' },
                ]
              : JSON.stringify(request.input),
          },
        ],
        text: { format: { type: 'json_schema', name: 'translation_result', strict: true, schema } },
      }),
    },
    100000,
  )
  if (!response.ok) denied(response.status, (await response.json().catch(() => ({})))?.error?.code)
  const ids = new Set(request.input.items.map((i) => i.id))
  const frame = translationStream(
    (partial) => {
      if (request.stream && ids.delete(partial.id)) send({ partial })
    },
    request.stream && request.drafts === true
      ? (draft) => {
          if (ids.has(draft.id)) send({ draft })
        }
      : undefined,
  )
  let completed,
    content = ''
  const parser = createParser({
    onEvent({ data }) {
      if (data === '[DONE]') return
      const event = JSON.parse(data)
      if (['response.failed', 'response.incomplete', 'error'].includes(event.type))
        denied(0, event.response?.error?.code || event.error?.code || event.code)
      if (event.type === 'response.output_text.delta') {
        if (completed || typeof event.delta !== 'string') fail('format')
        content += event.delta
        try {
          frame(event.delta)
        } catch {
          fail('format')
        }
      }
      if (event.type === 'response.completed') completed = event.response
    },
  })
  for await (const text of response.body.pipeThrough(new TextDecoderStream())) parser.feed(text)
  if (!completed || (completed.status && completed.status !== 'completed')) fail('response')
  if (completed.model && completed.model !== model) fail('modelUnavailable')
  if (!Array.isArray(JSON.parse(content).translations)) fail('format')
  const u = completed.usage ?? {}
  const usage = {
    input: u.input_tokens ?? 0,
    cached: u.input_tokens_details?.cached_tokens ?? 0,
    output: u.output_tokens ?? 0,
    reasoning: u.output_tokens_details?.reasoning_tokens ?? 0,
  }
  return { content, usage, tokens: u.total_tokens ?? usage.input + usage.output }
}

export async function chatgpt(request, send, signal, dir = import.meta.dirname, fetcher = fetch) {
  const file = join(dir, 'chatgpt.json')
  const http = (url, options = {}, timeout = 15000, cancel = signal) => {
    const deadline = AbortSignal.timeout(timeout)
    return fetcher(url, {
      ...options,
      redirect: 'error',
      signal: cancel ? AbortSignal.any([cancel, deadline]) : deadline,
    })
  }
  const form = (params) => {
    signal.throwIfAborted()
    // A refresh may consume the old token even if Chrome closes the port.
    // Finish just this bounded exchange and commit the replacement under lock.
    const rotating = params.grant_type === 'refresh_token'
    return http(
      issuer + '/api/accounts/oauth/token',
      {
        method: 'POST',
        body: new URLSearchParams({ ...params, resource }),
      },
      15000,
      rotating ? null : signal,
    )
  }
  const id = request.account
  try {
    if (request.op === 'accounts') return { catalogVersion: 1, accounts: accounts(read(file)) }
    if (request.op === 'signOut') {
      const revoked = await update(file, signal, async (db) => {
        const account = selected(db, id)
        const token = account.session?.refresh
        let ok = !token
        if (token) {
          for (let i = 0; i < 2; i++) {
            try {
              const doc = await (
                await http(issuer + '/.well-known/openid-configuration', {}, 4000)
              ).json()
              if (doc.issuer !== issuer || new URL(doc.revocation_endpoint).origin !== issuer) break
              const res = await http(
                doc.revocation_endpoint,
                {
                  method: 'POST',
                  body: new URLSearchParams({
                    token,
                    token_type_hint: 'refresh_token',
                    client_id: account.clientId,
                  }),
                },
                4000,
              )
              ok = res.status === 200
              if (res.status < 500) break
            } catch {}
            if (!i) await sleep(400)
          }
        }
        delete account.session
        delete account.available
        delete account.models
        return ok
      })
      return { accounts: accounts(read(file)), revoked }
    }
    let accountId = id
    if (request.op === 'signIn') {
      const host = await update(file, signal, (db) => (db.host ??= 'urn:uuid:' + randomUUID()))
      const saved = id ? selected(read(file), id) : undefined
      const { clientId, code, nonce, verifier, redirect } = await authorize(host, saved, signal, send)
      const res = await form({
        grant_type: 'authorization_code',
        code,
        client_id: clientId,
        code_verifier: verifier,
        redirect_uri: redirect,
      })
      if (!res.ok) fail('exchange')
      const data = await res.json()
      const jwks = await http(issuer + '/.well-known/jwks.json')
      if (!jwks.ok) fail('identity')
      let payload
      try {
        const keys = createLocalJWKSet(await jwks.json())
        const verified = await jwtVerify(data.id_token, keys, {
          issuer,
          audience: clientId,
          algorithms: ['RS256'],
          requiredClaims: ['exp', 'nonce', 'sub'],
          clockTolerance: 10,
        })
        payload = verified.payload
      } catch {
        fail('identity')
      }
      if (payload.nonce !== nonce || !payload.sub) fail('identity')
      const session = credentials(data)
      accountId = await update(file, signal, (db) => {
        let row = db.accounts.find((a) => a.clientId === clientId)
        if ((row && row.sub !== payload.sub) || (saved && row?.id !== saved.id)) fail('identity')
        if (!row) {
          row = { id: randomUUID(), clientId, sub: payload.sub }
          db.accounts.push(row)
        }
        row.email = typeof payload.email === 'string' ? payload.email : ''
        row.session = session
        delete row.available
        delete row.models
        return row.id
      })
      if (!session.scopes.includes(grant)) return { account: accountId, accounts: accounts(read(file)) }
    }
    let account = selected(read(file), accountId)
    if (!account.session) fail('signedOut')
    if (account.session.expires < Date.now() + 60000) {
      account = await update(file, signal, async (db) => {
        const row = selected(db, accountId)
        if (!row.session) fail('signedOut')
        if (row.session.expires >= Date.now() + 60000) return row
        if (!row.session.refresh) fail('signedOut')
        const res = await form({
          grant_type: 'refresh_token',
          client_id: row.clientId,
          refresh_token: row.session.refresh,
        })
        const data = await res.json()
        if (!res.ok) {
          const code = typeof data.error === 'string' ? data.error : data.error?.code
          if ([400, 401].includes(res.status) && expiredGrants.has(code)) {
            delete row.session
            delete row.models
            return row
          }
          fail('unavailable')
        }
        row.session = credentials(data, row.session)
        return row
      })
    }
    signal.throwIfAborted()
    if (!account.session) fail('signedOut')
    if (!account.session.scopes.includes(grant)) fail('noPlan')
    // A 0.4 account has no saved catalog. Upgrade it once, never probe on every batch.
    if (request.op === 'signIn' || request.op === 'checkAccount' || !account.models) {
      const response = await http(resource + '/models', {
        headers: { Authorization: 'Bearer ' + account.session.access },
      })
      if (!response.ok) denied(response.status)
      const data = await response.json()
      if (!Array.isArray(data.models)) fail('response')
      const models = visibleModels(data.models)
      account = await update(file, signal, (db) => {
        const current = selected(db, accountId)
        if (current.session?.access !== account.session.access) fail('signedOut')
        current.models = models
        delete current.available
        return current
      })
      if (request.op !== 'translateModel')
        return { account: accountId, accounts: accounts(read(file)), models }
    }
    if (request.op !== 'translateModel') fail('request')
    return await translate(account, request, send, http, dir)
  } catch (error) {
    return {
      error:
        error instanceof ConnectionError
          ? error.message
          : error.name === 'TimeoutError'
            ? 'timeout'
            : 'connection',
    }
  }
}
