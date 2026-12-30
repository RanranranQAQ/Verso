import { createParser } from 'eventsource-parser'
import { translationStream } from '../native/stream.mjs'
import type { Block } from './shared.ts'
// A saved secret is scoped to the entire normalized base, including path and port.
export function normalizeBase(input: string) {
  const raw = input.trim()
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw Error('请填写完整的 API 地址，例如 https://api.openai.com/v1')
  }
  const local = ['localhost', '127.0.0.1'].includes(url.hostname)
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw Error('请使用 HTTPS 地址。本机 HTTP 请使用 localhost 或 127.0.0.1。')
  if (url.username || url.password || /[?#\\\s]/.test(raw) || !/^https?:\/\//i.test(raw))
    throw Error('地址不能包含凭据、空格、查询参数或片段。')
  const path = url.pathname
    .replace(/\/+$/, '')
    .replace(/\/(?:models|chat\/completions)$/, '')
    .replace(/\/+$/, '')
  return url.origin + path
}

export function apiPermission(base: string) {
  const url = new URL(base)
  return url.protocol + '//' + url.hostname + '/*'
}

export function checkKey(key: string) {
  if (!key || !/^[\x21-\x7e]+$/.test(key)) throw Error('请填写有效的 API Key')
  return key
}

export class RequestError extends Error {
  retryable: boolean
  invalidStream: boolean
  constructor(message: string, retryable = false, invalidStream = false) {
    super(message)
    this.invalidStream = invalidStream
    this.retryable = retryable
  }
}
type Preview = (row: Block, draft?: boolean) => void

// Only delta.content is eligible. Never forward reasoning or provider errors.
async function completionStream(response: Response, signal: AbortSignal, preview: Preview) {
  if (!response.body) throw new RequestError('没有收到模型输出', true)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  const frame = translationStream(preview, (row) => preview(row, true))
  let content = '',
    usage: unknown,
    done = false,
    finished = false
  const parser = createParser({
    maxBufferSize: 1024 * 1024,
    onError(e) {
      if (e.type === 'max-buffer-size-exceeded') throw e
    },
    onEvent({ data }) {
      signal.throwIfAborted()
      if (done) return
      if (data.trim() === '[DONE]') {
        done = true
        return
      }
      if (!data.trim()) return
      const event = JSON.parse(data)
      if (event.error) throw Error('stream')
      if (event.usage) usage = event.usage
      const choice = event.choices?.[0]
      const delta = choice?.delta?.content
      if (typeof delta === 'string') {
        content += delta
        try {
          frame(delta)
        } catch {
          throw new RequestError('流式响应格式错误，请重试', true, true)
        }
      }
      if (choice?.finish_reason === 'stop') finished = true
    },
  })
  try {
    while (!done) {
      signal.throwIfAborted()
      const part = await reader.read()
      if (part.done) break
      parser.feed(part.value)
    }
    if (!done && !finished) throw Error('truncated')
    signal.throwIfAborted()
    return { choices: [{ message: { content } }], usage }
  } catch (error) {
    signal.throwIfAborted()
    if (error instanceof RequestError) throw error
    throw new RequestError('流式响应中断，请重试', true)
  } finally {
    void reader.cancel().catch(() => {})
  }
}

async function request(
  url: string,
  key: string,
  signal: AbortSignal,
  body?: object,
  preview?: Preview,
  fallback?: () => void,
): Promise<ReturnType<typeof JSON.parse>> {
  const timeout = AbortSignal.timeout(body ? 90000 : 15000)
  const auth = 'Bearer ' + checkKey(key)
  let response: Response
  try {
    response = await fetch(url, {
      method: body ? 'POST' : 'GET',
      redirect: 'error',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      cache: 'no-store',
      headers: {
        Authorization: auth,
        ...(body && { 'Content-Type': 'application/json' }),
      },
      body: body && JSON.stringify(body),
      signal: AbortSignal.any([signal, timeout]),
    })
  } catch {
    signal.throwIfAborted()
    throw new RequestError(
      timeout.aborted ? 'API 响应超时，请重试' : '无法连接 API，请检查地址、网站权限和网络',
      true,
    )
  }
  if (!response.ok) {
    if (preview && [400, 422].includes(response.status)) {
      // A rejected streaming parameter is safe to resend without streaming.
      const detail = await response.json().catch(() => null)
      const error = detail?.error
      if (
        error?.param === 'stream' ||
        /\bstream(?:ing)?\b/i.test(String(error?.message || detail?.detail || ''))
      ) {
        signal.throwIfAborted()
        fallback?.()
        return request(url, key, signal, { ...body, stream: false })
      }
    }
    const errors: Record<number, string> = {
      400: 'API 请求无效，请确认所选模型支持聊天和 JSON 输出',
      401: 'API Key 无效，请前往设置更换',
      402: 'API 余额不足',
      403: 'API 访问被拒绝，请检查密钥权限',
      404: body
        ? '未找到模型或聊天接口，请检查 API 地址和模型'
        : '未找到 /models 接口，请检查地址是否需要包含 /v1',
      429: '请求过于频繁，请稍后重试',
    }
    const e = new RequestError(errors[response.status] || 'API 服务异常 (' + response.status + ')')
    e.retryable = response.status === 408 || response.status === 429 || response.status >= 500
    throw e
  }
  if (preview && /text\/event-stream/i.test(response.headers.get('content-type') || ''))
    return completionStream(response, signal, preview)
  try {
    return await response.json()
  } catch {
    throw new RequestError('API 没有返回有效的 JSON，请检查接口地址。', true)
  }
}

export async function discoverModels(base: string, key: string) {
  const url = normalizeBase(base) + '/models'
  const ids = new Set<string>()
  const cursors = new Set<string>()
  const signal = AbortSignal.timeout(22000)
  let cursor = ''
  for (;;) {
    const result = await request(
      url + (cursor ? '?after=' + encodeURIComponent(cursor) : ''),
      key,
      signal,
    )
    const rows = Array.isArray(result) ? result : (result?.data ?? result?.models)
    if (!Array.isArray(rows))
      throw Error('无法识别模型列表，请确认服务支持 OpenAI 兼容的 /models 接口。')
    for (const row of rows) {
      const id = typeof row === 'string' ? row : (row?.id ?? row?.slug)
      if (typeof id === 'string' && id.trim() && id.length <= 512 && !/[\u0000-\u001f]/.test(id))
        ids.add(id)
    }
    if (result.has_more !== true) break
    cursor = result.last_id
    if (!cursor || typeof cursor !== 'string' || cursors.has(cursor) || cursors.size >= 49)
      throw Error('模型列表分页异常，请检查 API 服务。')
    cursors.add(cursor)
  }
  if (!ids.size) throw Error('该 API Key 下没有可用模型，请检查密钥权限。')
  return [...ids]
}

export async function callApi(
  base: string,
  key: string,
  model: string,
  messages: object[],
  signal: AbortSignal,
  preview?: Preview,
  fallback?: () => void,
) {
  if (!model) throw Error('请在模型连接中选择 API 模型')
  const json = await request(
    normalizeBase(base) + '/chat/completions',
    key,
    signal,
    {
      model,
      messages,
      stream: !!preview,
      response_format: { type: 'json_object' },
    },
    preview,
    fallback,
  )
  const content = json?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || !content.trim())
    throw Error('未收到有效译文，请确认该模型支持文本聊天和 JSON 输出。')
  const u = json.usage
  return {
    content,
    tokens: Number(u?.total_tokens) || 0,
    usage:
      u?.prompt_tokens === undefined
        ? undefined
        : {
            input: Number(u.prompt_tokens) || 0,
            cached: Number(u.prompt_tokens_details?.cached_tokens ?? u.prompt_cache_hit_tokens) || 0,
            output: Number(u.completion_tokens) || 0,
            reasoning: Number(u.completion_tokens_details?.reasoning_tokens) || 0,
          },
  }
}
