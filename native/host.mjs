// One Native Messaging port per operation. Only an interactive sign-in opens
// a temporary HTTP listener, bound exclusively to the loopback interface.
import http from 'node:http'
import { networkEnvironment } from './network.mjs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const { origin } = JSON.parse(readFileSync(join(import.meta.dirname, 'config.json'), 'utf8'))
if (process.argv[2] !== origin) process.exit(1)
const maxBytes = 2 * 1024 * 1024
let done = false
const controller = new AbortController()
let started = false
const timer = setTimeout(() => finish({ error: 'timeout' }), 100000)

function finish(message) {
  if (done) return
  done = true
  clearTimeout(timer)
  controller.abort()
  process.stdin.destroy()
  if (message) post(message)
  process.stdout.end()
}
function post(message) {
  if (process.stdout.writableEnded) return
  const payload = Buffer.from(JSON.stringify(message))
  const header = Buffer.alloc(4)
  header.writeUInt32LE(payload.length)
  process.stdout.write(Buffer.concat([header, payload]))
}
process.stdin.on('end', () => finish())
process.stdin.on('error', () => finish())
process.stdout.on('error', () => finish())
process.on('SIGTERM', () => finish())
process.on('SIGINT', () => finish())

async function direct(request) {
  try {
    if (request.op === 'signIn') {
      clearTimeout(timer)
      const timeout = setTimeout(() => finish({ error: 'timeout' }), 600000)
      controller.signal.addEventListener('abort', () => clearTimeout(timeout), { once: true })
    }
    if (request.op !== 'accounts') http.setGlobalProxyFromEnv?.(networkEnvironment())
    const { chatgpt } = await import('./chatgpt.mjs')
    if (!done) finish(await chatgpt(request, post, controller.signal))
  } catch {
    finish({ error: 'connection' })
  }
}
function translate(request) {
  if (['accounts', 'signIn', 'signOut', 'checkAccount'].includes(request?.op))
    return void direct(request)
  if (
    request?.op !== 'translateModel' ||
    (request.image !== undefined &&
      (typeof request.image !== 'string' ||
        request.image.length > 1800000 ||
        !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(request.image))) ||
    typeof request.instructions !== 'string' ||
    request.instructions.length > 16000 ||
    !Array.isArray(request.input?.items) ||
    !request.input.items.length ||
    request.input.items.length > 10 ||
    request.input.items.some((item) => !Number.isSafeInteger(item?.id) || typeof item.text !== 'string')
  )
    return finish({ error: 'request' })

  return void direct(request)
}

let buffer = Buffer.alloc(0)
process.stdin.on('data', (chunk) => {
  if (done || started || buffer.length + chunk.length > maxBytes + 4) return finish({ error: 'request' })
  buffer = Buffer.concat([buffer, chunk])
  if (buffer.length < 4) return
  const size = buffer.readUInt32LE()
  if (size > maxBytes || buffer.length > size + 4) return finish({ error: 'request' })
  if (buffer.length < size + 4) return
  try {
    started = true
    translate(JSON.parse(buffer.toString('utf8', 4)))
  } catch {
    finish({ error: 'request' })
  }
})
