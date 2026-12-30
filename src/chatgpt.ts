import { RequestError } from './api.ts'
import type { Block, TokenUsage, Settings, Model } from './shared.ts'
type Response = { content: string; tokens: number; usage?: TokenUsage }
const directErrors: Record<string, string> = {
  signedOut: '请在模型连接中重新登录 ChatGPT。',
  noPlan: '尚未授权 Verso 使用 ChatGPT 套餐，请重新授权。',
  modelUnavailable: '此账号无法使用所选模型，请刷新模型列表后重新选择。',
  planLimit: '已达到 ChatGPT 套餐或 Verso 的用量上限，请查看用量。',
  policy: '当前账号或工作区无法使用此服务，请检查权限。',
  unavailable: 'ChatGPT 服务暂时不可用，请稍后再试。',
  connection: '无法连接 OpenAI，请检查网络后重试。',
  response: 'ChatGPT 未完成请求，请稍后再试。',
  identity: '账号校验失败，请确认使用原来的账号和工作区。',
  exchange: '授权已失效，请重新登录。',
  declined: '未完成授权，原有连接保持不变。',
  busy: '本机助手正在处理其他登录操作，请稍后重试。',
  storage: '无法访问本机助手的账号文件，请检查当前用户的读写权限。',
  timeout: '连接超时，请重新尝试。',
  format: '未收到有效译文，请重试。',
  effort: '所选推理强度不可用，请刷新模型列表后重新选择。',
  request: '请更新连接助手并检查翻译设置。',
}
const missing = '请先安装或更新 Verso 连接助手，再检查连接。'
export type Account = {
  id: string
  email: string
  state: 'ready' | 'noPlan' | 'unavailable' | 'signedOut' | 'unchecked'
}
type Accounts = { accounts: Account[]; models?: Model[]; account?: string; revoked?: boolean }

// Runs only on the settings page. The host keeps all credentials and PKCE
// state. Chrome gets a one-time local start link and display data.
export function accountRequest(
  op: 'accounts' | 'signIn' | 'signOut' | 'checkAccount',
  account?: string,
  signal?: AbortSignal,
) {
  return new Promise<Accounts>((resolve, reject) => {
    const port = chrome.runtime.connectNative('local.chengyi.astra')
    let done = false,
      opened = false
    const timer = setTimeout(
      () => finish(undefined, directErrors.timeout),
      op === 'signIn' ? 605000 : 45000,
    )
    const abort = () => finish(undefined, '已取消登录。')
    function finish(result?: Accounts, error?: string) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal?.removeEventListener('abort', abort)
      port.disconnect()
      if (error) reject(Error(error))
      else resolve(result!)
    }
    signal?.addEventListener('abort', abort, { once: true })
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      finish(undefined, missing)
    })
    port.onMessage.addListener((msg) => {
      if (msg?.loginUrl) {
        if (
          op !== 'signIn' ||
          opened ||
          !/^http:\/\/127\.0\.0\.1:\d{1,5}\/start\/[a-zA-Z0-9_-]{43}$/.test(msg.loginUrl)
        )
          return finish(undefined, directErrors.identity)
        opened = true
        void chrome.tabs
          .create({ url: msg.loginUrl })
          .catch(() => finish(undefined, '无法打开登录页，请重试。'))
        return
      }
      if (!Array.isArray(msg?.accounts)) return finish(undefined, directErrors[msg?.error] || missing)
      if (op === 'accounts' && msg.catalogVersion !== 1) return finish(undefined, missing)
      finish(msg)
    })
    port.postMessage({ op, account })
  })
}
export function callChatGPT(
  chat: { content: string }[],
  signal: AbortSignal,
  onPartial: ((row: Block, draft?: boolean) => void) | undefined,
  {
    chatgptAccount: account,
    chatgptModel: model,
    effort,
  }: Pick<Settings, 'chatgptAccount' | 'chatgptModel' | 'effort'>,
  image?: string,
) {
  if (!account) throw Error(directErrors.signedOut)
  signal.throwIfAborted()
  return new Promise<Response>((resolve, reject) => {
    const port = chrome.runtime.connectNative('local.chengyi.astra')
    const timer = setTimeout(() => finish(new RequestError(directErrors.timeout, true)), 105000)
    function abort() {
      finish(signal.reason)
    }
    let done = false
    function finish(error?: Error, result?: Response) {
      if (done) return
      done = true
      clearTimeout(timer)
      signal.removeEventListener('abort', abort)
      port.disconnect()
      if (error) reject(error)
      else resolve(result!)
    }
    signal.addEventListener('abort', abort, { once: true })
    port.onDisconnect.addListener(() => {
      const message = chrome.runtime.lastError?.message || ''
      finish(
        Error(
          /not found|forbidden|not registered/i.test(message) ? missing : '本机助手连接中断，请重试。',
        ),
      )
    })
    port.onMessage.addListener((msg) => {
      if (done) return
      if (msg?.partial || msg?.draft) {
        const { id, text } = msg.partial ?? msg.draft
        if (Number.isSafeInteger(id) && typeof text === 'string') onPartial?.({ id, text }, !!msg.draft)
        return
      }
      if (typeof msg?.content !== 'string' || !Number.isSafeInteger(msg.tokens) || msg.tokens < 0)
        return finish(
          new RequestError(
            directErrors[msg?.error] || missing,
            ['connection', 'response', 'unavailable', 'timeout', 'format'].includes(msg?.error),
            msg?.error === 'format',
          ),
        )
      if (
        msg.usage &&
        !['input', 'cached', 'output', 'reasoning'].every(
          (k) => Number.isSafeInteger(msg.usage[k]) && msg.usage[k] >= 0,
        )
      )
        return finish(Error(directErrors.format))
      finish(undefined, msg)
    })
    try {
      port.postMessage({
        op: 'translateModel',
        account,
        model,
        effort,
        stream: true,
        drafts: !!onPartial,
        ...(image ? { image } : {}),
        instructions: chat[0].content,
        input: JSON.parse(chat[1].content),
      })
    } catch {
      finish(Error(missing))
    }
  })
}
