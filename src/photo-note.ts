import type { Bounds } from './figure-drag.ts'
import { mappedReading, type Exchange } from './figure-map.ts'
import type { Line } from './regions.ts'
import type { Note } from './notebook.ts'
export type PhotoPlace = {
  kind: 'img' | 'canvas'
  slot: number
  identity: string
  sample: string
  fragment: string
}
export type Photo = { region: Bounds; caption: string; place?: PhotoPlace }
export type PhotoInput = {
  title: string
  section: string
  photo: Photo
  reading?: string
  exchanges?: Exchange[]
  recognition?: Line[]
}
export function cropped(r: Bounds) {
  return r[0] !== 0 || r[1] !== 0 || r[2] !== 1 || r[3] !== 1
}
export function photoNote(data: PhotoInput, url: string, old?: Note): Note {
  const text = (s: string | undefined, max: number) =>
    typeof s === 'string' ? s.trim().slice(0, max) : ''
  const { place, region } = data.photo
  if (
    !Array.isArray(region) ||
    region.length !== 4 ||
    !region.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ||
    !region[2] ||
    !region[3] ||
    region[0] + region[2] > 1.00001 ||
    region[1] + region[3] > 1.00001
  )
    throw Error('无效图片选区。')
  if (
    place &&
    (!['img', 'canvas'].includes(place.kind) ||
      !Number.isInteger(place.slot) ||
      place.slot < 0 ||
      !/^\w{16}$/.test(place.identity) ||
      !/^(?:\w{16})?$/.test(place.sample) ||
      typeof place.fragment !== 'string' ||
      place.fragment.length > 180)
  )
    throw Error('无效图片位置。')
  const photo: Photo = {
    region,
    caption: text(data.photo.caption, 720),
    ...(place && {
      place: {
        kind: place.kind,
        slot: place.slot,
        identity: place.identity,
        sample: place.sample,
        fragment: place.fragment,
      },
    }),
  }
  const description = mappedReading(text(data.reading, 32000))
  const turns = (data.exchanges || [])
    .filter((t) => t.answer)
    .map((t) => text(t.question, 480) + '\n' + text(t.answer, 5000))
    .join('\n\n')
  const modules = description.modules.map((m) => m.label + ' · ' + m.detail).join('\n')
  const lines = (data.recognition || []).slice(0, 120)
  const column = (field: 'source' | 'translation') =>
    lines.map((row) => text(row[field], 2048).replace(/[\r\n]+/g, ' ')).join('\n')
  const latest = [description.summary, modules, turns].filter(Boolean).join('\n\n')
  const section = text(data.section, 180)
  const title = text(data.title, 240) || url
  const name = cropped(region) ? '选区' : place ? '图表' : '截图'
  const label = photo.caption || section || title
  const item: Note = {
    ...old,
    kind: 'image',
    photo,
    word: name + (label ? ' · ' + label.slice(0, 58) + (label.length > 58 ? '…' : '') : ''),
    title,
    section,
    url,
    meaning: latest || old?.meaning || '',
    example: column('source') || old?.example || '',
    translation: column('translation') || old?.translation || '',
    note: old?.note || '',
    id: old?.id || crypto.randomUUID(),
    time: old?.time || Date.now(),
  }
  if (JSON.stringify(item).length > 128000) throw Error('文字过长，请缩小选区后再收藏。')
  return item
}
