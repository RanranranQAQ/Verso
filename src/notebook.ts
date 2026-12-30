import type { Photo } from './photo-note.ts'
import { removePhoto } from './photo-store.ts'
export type Note = {
  kind?: 'paragraph' | 'highlight' | 'word' | 'image'
  photo?: Photo
  fingerprint?: string
  theme?: string
  tags?: string[]
  review?: Review
  color?: Color
  anchor?: { prefix: string; suffix: string; place?: string; offset?: number }
  id: string
  word: string
  meaning: string
  example: string
  translation: string
  title: string
  url: string
  section: string
  time: number
  note: string
}
function escape(text: string) {
  return text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}
export function exportNotes(notes: Note[], format: 'md' | 'obsidian' | 'anki') {
  if (format === 'anki') {
    const field = (v: string) =>
      escape(v)
        .replace(/[\r\n]+/g, '<br>')
        .replaceAll('\t', ' ')
    return (
      '#separator:tab\n#html:true\n' +
      notes
        .map((n) => {
          const href = /^https?:/.test(n.url)
            ? '<a href="' + field(n.url).replaceAll('"', '&quot;') + '">' + field(n.title) + '</a>'
            : field(n.title)
          return [
            field(n.word) + '<br><small>' + field(n.example) + '</small>',
            [
              field(n.meaning),
              field(n.photo?.caption || ''),
              field([n.theme, ...(n.tags || [])].filter(Boolean).join(' · ')),
              field(n.translation),
              field(n.note),
              href,
              field(n.section),
              new Date(n.time).toISOString().slice(0, 10),
            ]
              .filter(Boolean)
              .join('<br>'),
          ].join('\t')
        })
        .join('\n') +
      '\n'
    )
  }
  const md = (s: string) => escape(s).replace(/([\\*`[\]_#|])/g, '\\$1')
  return (
    (format === 'obsidian' ? '---\ntags: [verso, reading]\n---\n\n' : '') +
    '# Verso 阅读笔记\n\n' +
    notes
      .map((n) => {
        const ref = /^https?:/.test(n.url) ? '[' + md(n.title) + '](<' + n.url + '>)' : md(n.title)
        return [
          '## ' + md(n.word),
          n.photo?.caption && md(n.photo.caption),
          md(n.meaning),
          n.example && '> ' + md(n.example),
          md(n.translation),
          md([n.theme, ...(n.tags || [])].filter(Boolean).join(' · ')),
          n.note && '笔记 · ' + md(n.note),
          [ref, md(n.section), new Date(n.time).toISOString().slice(0, 10)].filter(Boolean).join(' · '),
          format === 'obsidian' ? '^verso-' + n.id : '',
        ]
          .filter(Boolean)
          .join('\n\n')
      })
      .join('\n\n---\n\n') +
    '\n'
  )
}
export async function getNotes(): Promise<Note[]> {
  return ((await chrome.storage.local.get('notebook')).notebook as Note[]) || []
}
export async function changeNote(id: string, note?: string) {
  const notes = await getNotes()
  const item = notes.find((n) => n.id === id)
  if (!item) throw Error('此收藏已删除')
  if (note === undefined) notes.splice(notes.indexOf(item), 1)
  else item.note = note.slice(0, 8000)
  await chrome.storage.local.set({ notebook: notes })
  if (note === undefined && item.kind === 'image') await removePhoto(item.id)
}
export function sameHighlight(n: Note, data: Partial<Note>) {
  const a = n.anchor,
    b = data.anchor
  return (
    n.kind === 'highlight' &&
    n.word === data.word?.trim() &&
    n.example === data.example?.trim().slice(0, 16000) &&
    n.section === (data.section || '').trim().slice(0, 180) &&
    !!a &&
    !!b &&
    a.prefix === b.prefix.trim().slice(0, 150) &&
    a.suffix === b.suffix.trim().slice(0, 150) &&
    a.place === b.place &&
    a.offset === b.offset
  )
}
export async function bookmark(data: Partial<Note>, url: string) {
  if (data.kind === 'image') throw Error('请从图片卡片收藏。')
  const notes = await getNotes()
  const trim = (s?: string, length = 4000) => (s || '').trim().slice(0, length)
  const word = trim(data.word, 1500)
  const example = trim(data.example, 16000)
  if (!word || !data.meaning?.trim()) throw Error('请先获取释义')
  const old = notes.find(
    (n) =>
      n.word === word &&
      n.example === example &&
      (data.kind === 'highlight' ? n.url.split('#')[0] === url.split('#')[0] : n.url === url) &&
      (n.kind || 'word') === (data.kind || 'word') &&
      (data.kind !== 'highlight' || sameHighlight(n, data)),
  )
  if (data.kind === 'highlight' && data.id && old?.id !== data.id) throw Error('批注已变动，请重新选择')
  const item: Note = {
    kind: data.kind || 'word',
    word,
    example,
    url,
    meaning: trim(data.meaning, 32000),
    title: trim(data.title, 240) || url,
    section: trim(data.section, 180),
    translation: trim(data.translation, 16000),
    note:
      data.note === undefined || (data.kind === 'highlight' && !data.id && !data.note?.trim())
        ? old?.note || ''
        : trim(data.note, 8000),
    ...(data.color && colors.includes(data.color) && { color: data.color }),
    ...(data.anchor && {
      anchor: {
        prefix: trim(data.anchor.prefix, 150),
        suffix: trim(data.anchor.suffix, 150),
        ...(data.anchor.place && { place: trim(data.anchor.place, 16) }),
        ...(Number.isSafeInteger(data.anchor.offset) && { offset: data.anchor.offset }),
      },
    }),
    id: old?.id || crypto.randomUUID(),
    time: old?.time || Date.now(),
  }
  if (old) Object.assign(old, item)
  else notes.unshift(item)
  await chrome.storage.local.set({ notebook: notes })
  return item.id
}

export const colors = ['amber', 'rose', 'mint', 'blue'] as const
export type Color = (typeof colors)[number]
export type Review = { due: number; interval: number; repeats: number }
export function schedule(
  last: Review | undefined,
  grade: 'again' | 'good' | 'easy',
  now = Date.now(),
): Review {
  const interval =
    grade === 'again'
      ? 0
      : !last?.interval
        ? grade === 'easy'
          ? 4
          : 1
        : Math.min(365, Math.round(last.interval * (grade === 'easy' ? 3.2 : 2.1)))
  return {
    due: now + (interval ? interval * 86400000 : 600000),
    interval,
    repeats: (last?.repeats || 0) + 1,
  }
}
export async function reviseNote(
  id: string,
  change: { theme?: string; tags?: string[]; grade?: 'again' | 'good' | 'easy' },
) {
  const notes = await getNotes()
  const item = notes.find((n) => n.id === id)
  if (!item) throw Error('此收藏已移除。')
  if (change.grade && ['again', 'good', 'easy'].includes(change.grade))
    item.review = schedule(item.review, change.grade)
  if (typeof change.theme === 'string') item.theme = change.theme.trim().slice(0, 60)
  if (Array.isArray(change.tags))
    item.tags = [...new Set(change.tags.map((t) => t.trim().slice(0, 40)).filter(Boolean))].slice(0, 20)
  await chrome.storage.local.set({ notebook: notes })
  return item
}
export function articleMarkdown(notes: Note[], order: string[] = []) {
  const safe = (s: string) =>
    escape(s)
      .replace(/([\\`*_[\]#|])/g, '\\$1')
      .replace(/[\r\n]+/g, ' ')
  const groups = new Map<string, Note[]>()
  for (const n of [...notes].reverse()) {
    const name = n.section || '正文'
    if (!groups.has(name)) groups.set(name, [])
    groups.get(name)!.push(n)
  }
  const rank = (name: string) => (order.includes(name) ? order.indexOf(name) : 1e6)
  const first = notes[0]
  if (!first) return ''
  const lines = [
    '---',
    'tags: [verso, reading]',
    '---',
    '',
    '# ' + safe(first.title),
    '',
    /^https?:/.test(first.url) ? '[原文](<' + first.url + '>)' : '',
    '',
  ]
  for (const [name, rows] of [...groups].sort(([a], [b]) => rank(a) - rank(b))) {
    lines.push('## ' + safe(name), '')
    for (const n of rows) {
      if (n.kind !== 'paragraph') lines.push('### ' + safe(n.word), '')
      if (n.photo?.caption) lines.push(safe(n.photo.caption), '')
      if (n.example) lines.push('> ' + safe(n.example), '')
      if (n.translation) lines.push(safe(n.translation), '')
      if (n.kind !== 'highlight') lines.push(safe(n.meaning), '')
      if (n.note) lines.push('**批注** ' + safe(n.note), '')
      if (n.theme || n.tags?.length)
        lines.push(
          [n.theme, ...(n.tags || [])]
            .filter(Boolean)
            .map((t) => '#' + t!.replace(/[^\p{L}\d_-]/gu, '_'))
            .join(' '),
          '',
        )
      lines.push('^verso-' + n.id, '')
    }
  }
  return lines.join('\n')
}
