// Saved snapshots live in the extension's origin. They must never be evicted with
// disposable translations, copied to the content script or re-fetched from a site.
let opening: Promise<IDBDatabase> | undefined
function database() {
  return (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open('verso-photos', 1)
    req.onupgradeneeded = () => req.result.createObjectStore('photos')
    req.onerror = () => {
      opening = undefined
      reject(req.error)
    }
    req.onsuccess = () => {
      req.result.onversionchange = () => {
        req.result.close()
        opening = undefined
      }
      resolve(req.result)
    }
  }))
}
async function transact<T>(mode: IDBTransactionMode, op: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await database()
  return new Promise<T>((resolve, reject) => {
    const tx = db.transaction('photos', mode)
    const req = op(tx.objectStore('photos'))
    tx.oncomplete = () => resolve(req.result)
    tx.onabort = () => reject(tx.error || Error('无法读写图片笔记。'))
  })
}
export const readPhoto = (id: string) => transact<Blob | undefined>('readonly', (s) => s.get(id))
export const removePhoto = (id: string) => transact('readwrite', (s) => s.delete(id))
export async function writePhoto(id: string, jpeg: string) {
  const bytes = Uint8Array.from(atob(jpeg.slice(jpeg.indexOf(',') + 1)), (ch) => ch.charCodeAt(0))
  if (bytes[0] !== 255 || bytes[1] !== 216 || bytes.at(-2) !== 255 || bytes.at(-1) !== 217)
    throw Error('图片数据不完整。')
  return transact('readwrite', (s) => s.put(new Blob([bytes], { type: 'image/jpeg' }), id))
}
