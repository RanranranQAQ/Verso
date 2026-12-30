import { recordVisit, type Trail, type Visit } from './history-data.ts'

const key = 'recentReadings'
export async function visits(): Promise<Visit[]> {
  return ((await chrome.storage.local.get(key))[key] as Visit[]) || []
}
// A page that is still open must not immediately recreate a removed entry.
export async function saveVisit(
  article: string,
  url: string,
  documentId: string,
  trail: Trail,
  position?: unknown,
) {
  const muted = (await chrome.storage.session.get('removedVisits')).removedVisits as string[] | undefined
  if (documentId && muted?.includes(article + ':' + documentId)) return
  const before = await visits()
  const next = recordVisit(before, article, url, documentId, trail)
  if (next === before) return
  const patch: Record<string, unknown> = { [key]: next }
  if (position) patch['progress:' + article] = position
  await chrome.storage.local.set(patch)
  const last = before.at(-1)
  if (last && before.length === next.length && !next.some((n) => n.key === last.key))
    await chrome.storage.local.remove('progress:' + last.key)
}
export async function removeVisit(article: string) {
  const all = await visits()
  const item = all.find((v) => v.key === article)
  if (!item) return
  if (item.documentId) {
    const muted = (await chrome.storage.session.get('removedVisits')).removedVisits as
      string[] | undefined
    await chrome.storage.session.set({
      removedVisits: [...(muted || []).slice(-249), article + ':' + item.documentId],
    })
  }
  await chrome.storage.local.remove('progress:' + article)
  await chrome.storage.local.set({ [key]: all.filter((v) => v !== item) })
}
