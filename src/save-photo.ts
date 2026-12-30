import { getNotes } from './notebook.ts'
import { photoNote, type PhotoInput } from './photo-note.ts'
import { removePhoto, writePhoto } from './photo-store.ts'
import { digest } from './cache.ts'

export async function savePhoto(entry: PhotoInput, jpeg: string, url: string) {
  if (typeof jpeg !== 'string' || jpeg.length > 1800000 || !jpeg.startsWith('data:image/jpeg;base64,'))
    throw Error('未能保存图片，请缩小选区。')
  const notes = await getNotes()
  const fingerprint = await digest(
    JSON.stringify([url.split('#')[0], entry.photo.place?.identity, entry.photo.region, jpeg]),
  )
  const old = notes.find((n) => n.kind === 'image' && n.fingerprint === fingerprint)
  const item = photoNote(entry, url, old)
  item.fingerprint = fingerprint
  await writePhoto(item.id, jpeg)
  try {
    await chrome.storage.local.set({ notebook: [item, ...notes.filter((n) => n.id !== item.id)] })
  } catch (e) {
    if (!old) await removePhoto(item.id)
    throw e
  }
  return item.id
}
