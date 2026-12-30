import { cacheContext, digest, readCache, saveCache } from './cache.ts'
import { regions, type Line } from './regions.ts'
import type { Settings } from './shared.ts'

export type Changes = Record<string, Partial<Pick<Line, 'source' | 'translation'>>>

export async function editKey(url: string, s: Settings, fingerprint: string) {
  const account = s.engine === 'api' ? ['api', s.apiBase, s.apiKeyId] : ['chatgpt', s.chatgptAccount]
  return 'image-edit:' + (await digest(JSON.stringify([url.split('#')[0], account, fingerprint])))
}

export async function editLine(
  url: string,
  settings: Settings,
  edit: {
    fingerprint: string
    line: string
    field: string
    value: string | null
  },
) {
  const { fingerprint, line, field, value } = edit
  if (
    typeof fingerprint !== 'string' ||
    !/^[0-9a-f]{64}$/.test(fingerprint) ||
    typeof line !== 'string' ||
    !line.startsWith('[') ||
    line.length > 4096 ||
    (field !== 'translation' && field !== 'source') ||
    (value !== null && (typeof value !== 'string' || value.length > 2048))
  )
    throw Error('无效的图片修订')
  const id = await editKey(url, settings, fingerprint)
  const changes: Changes = ((await chrome.storage.local.get(id))[id] as Changes | undefined) ?? {}
  const patch = changes[line] ?? {}
  if (value === null) delete patch[field]
  else patch[field] = value
  if (Object.keys(patch).length) changes[line] = patch
  else delete changes[line]
  if (Object.keys(changes).length > 360) throw Error('这张图的修订记录已满')
  if (Object.keys(changes).length) await chrome.storage.local.set({ [id]: changes })
  else await chrome.storage.local.remove(id)
}

type ImagePin = { slot: number; fingerprint: string }

// This small index is part of the disposable cache. A DOM slot is a lookup
// hint only. To restore, require the exact pixels and an existing cache hit.
export async function imagePins(url: string, settings: Settings, change?: ImagePin & { keep: boolean }) {
  if (!settings.cache) return []
  const index = await editKey(url, settings, 'pins')
  const key = await digest('image-pins-v1:' + index)
  const [raw] = await readCache([key])
  const pins: ImagePin[] = raw ? JSON.parse(raw) : []
  if (!change) return pins
  const { slot, fingerprint, keep } = change
  if (
    !Number.isInteger(slot) ||
    slot < 0 ||
    typeof keep !== 'boolean' ||
    typeof fingerprint !== 'string' ||
    !/^[0-9a-f]{64}$/.test(fingerprint)
  )
    throw Error('无法识别此图片')
  const next = pins.filter((p) => p.slot !== slot)
  if (keep) next.push({ slot, fingerprint })
  if (next.length > 16) throw Error('每页最多保留 16 张图的译文')
  await saveCache([[key, JSON.stringify(next)]])
  return next
}

export async function recognizeImage(
  url: string,
  settings: Settings,
  image: string,
  signal: AbortSignal,
  fetchText: (() => Promise<string>) | undefined,
  current: () => boolean,
) {
  const fingerprint = await digest(image)
  const id = await editKey(url, settings, fingerprint)
  const cacheId = settings.cache ? await digest('image-v2:' + id + cacheContext(settings, '')) : ''
  const [hit] = cacheId ? await readCache([cacheId]).catch(() => []) : []
  signal.throwIfAborted()
  let text = hit
  if (!text) {
    if (!fetchText) return null
    text = await fetchText()
  }
  signal.throwIfAborted()
  const lines = regions(text)
  const complete = lines.length && lines.length === text.split(/\r?\n/).filter((s) => s.trim()).length
  if (!hit && cacheId && complete && current()) await saveCache([[cacheId, text]]).catch(() => {})
  const edits: Changes = ((await chrome.storage.local.get(id))[id] as Changes | undefined) ?? {}
  return { text, fingerprint, edits }
}
