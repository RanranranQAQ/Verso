import { effectiveEffort, type Settings } from './shared.ts'
import { PROMPT_VERSION, sortedTerms } from './translate.ts'

const LIMIT = 5000
let database: Promise<IDBDatabase> | undefined
function open() {
  return (database ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('chengyi', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('translations').createIndex('date', 'date')
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  }))
}
export function cacheContext(s: Settings, title: string) {
  return JSON.stringify([
    PROMPT_VERSION,
    s.engine === 'api'
      ? ['api', s.apiBase, s.apiKeyId, s.apiModel]
      : [s.chatgptModel + ':' + effectiveEffort(s), 'chatgpt', s.chatgptAccount],
    'zh-CN',
    s.style,
    sortedTerms(s.terms),
    title,
  ])
}
export async function digest(value: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('')
}
function complete(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}
export async function readCache(keys: string[]) {
  const tx = (await open()).transaction('translations')
  const reads = keys.map((key) => tx.objectStore('translations').get(key))
  await complete(tx)
  return reads.map((r) => r.result?.value as string | undefined)
}
export async function saveCache(records: [string, string][]) {
  if (!records.length) return
  const tx = (await open()).transaction('translations', 'readwrite')
  const store = tx.objectStore('translations')
  for (const [key, value] of records) store.put({ value, date: Date.now() }, key)
  const count = store.count()
  count.onsuccess = () => {
    if (count.result <= LIMIT) return
    let excess = count.result - LIMIT + 100
    const req = store.index('date').openCursor()
    req.onsuccess = () => {
      const cursor = req.result
      if (cursor && excess-- > 0) {
        cursor.delete()
        cursor.continue()
      }
    }
  }
  await complete(tx)
}
export async function clearCache() {
  const tx = (await open()).transaction('translations', 'readwrite')
  tx.objectStore('translations').clear()
  await complete(tx)
}
