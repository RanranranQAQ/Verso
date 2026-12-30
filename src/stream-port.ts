import { errorText, rpc } from './shared.ts'

const channel = 'verso-stream'
type StreamReply<T> =
  | { text: string; id?: number; draft?: boolean; prior?: string }
  | { ok: true; data: T }
  | { ok: false; error: string }

export type StreamProgress = {
  signal: AbortSignal
  update: (text: string, id?: number, draft?: boolean, prior?: string) => void
}
type StreamRoute = (
  message: { action: string },
  sender: chrome.runtime.MessageSender,
  progress: StreamProgress,
) => Promise<unknown>

// A port belongs to precisely one request. In particular, two paragraphs
// in the same reading session can never receive one another's answer.
export function stream<T>(
  message: object,
  update: (text: string, id: number | undefined, draft: boolean, prior?: string) => void,
): Promise<T> {
  if (!chrome.runtime.connect) return rpc<T>(message)
  return new Promise((resolve, reject) => {
    const port = chrome.runtime.connect({ name: channel })
    let done = false
    port.onDisconnect.addListener(() => {
      void chrome.runtime.lastError
      if (!done) reject(Error('连接中断，请重试'))
      done = true
    })
    port.onMessage.addListener((msg: StreamReply<T>) => {
      if (done || !msg || typeof msg !== 'object') return
      if ('text' in msg) {
        if (typeof msg.text !== 'string') return
        try {
          update(msg.text, msg.id, msg.draft === true, msg.prior)
        } catch {
          /* The verified reply is authoritative. */
        }
        return
      }
      done = true
      port.disconnect()
      if (msg.ok) resolve(msg.data)
      else reject(Error(msg.error || '未能完成请求，请重试'))
    })
    try {
      port.postMessage(message)
    } catch (e) {
      port.disconnect()
      reject(e)
    }
  })
}

// Only reading operations may use this port. Settings and storage writes
// must stay on the worker's serialized message queue.
export function registerStreams(route: StreamRoute) {
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== channel || !port.sender?.tab?.id || port.sender.frameId !== 0) return
    const sender = port.sender
    const lifecycle = new AbortController()
    port.onDisconnect.addListener(() => lifecycle.abort())
    const send = (value: StreamReply<unknown>) => {
      if (lifecycle.signal.aborted) return
      try {
        port.postMessage(value)
      } catch {
        lifecycle.abort()
      }
    }
    const receive = (msg: { action: string }) => {
      port.onMessage.removeListener(receive)
      if (!['batch', 'explain', 'selection', 'sense', 'peek', 'figure', 'study'].includes(msg?.action))
        return port.disconnect()
      const progress: StreamProgress = {
        signal: lifecycle.signal,
        update: (text, id, draft, prior) => send({ text, id, draft, ...(prior && { prior }) }),
      }
      void route(msg, sender, progress).then(
        (data) => send({ ok: true, data }),
        (err) => send({ ok: false, error: errorText(err) }),
      )
    }
    port.onMessage.addListener(receive)
  })
}
