import type { Note } from './notebook.ts'
export type Visit = {
  key: string
  url: string
  title: string
  time: number
  percent: number
  section: string
  quote: string
  documentId: string
}
export type Trail = Pick<Visit, 'title' | 'percent' | 'section' | 'quote'>
export type ReadingRow = Omit<Visit, 'documentId'> & { saved: number }
export function pagePercent(top: number, bottom: number, height: number) {
  const distance = bottom - top - height
  if (distance <= 0) return bottom <= height + 2 ? 100 : 0
  return bottom <= height + 3 ? 100 : Math.min(99, Math.max(0, Math.round((-top / distance) * 100)))
}
export function recordVisit(
  rows: Visit[],
  key: string,
  source: string,
  documentId: string,
  data: Trail,
) {
  const page = new URL(source)
  if (
    !['https:', 'http:'].includes(page.protocol) ||
    page.username ||
    page.password ||
    page.href.length > 4096 ||
    !Number.isFinite(data?.percent)
  )
    return rows
  page.hash = ''
  const clean = (s: string, n: number) =>
    typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, n) : ''
  const percent = Math.round(Math.min(100, Math.max(0, data.percent)))
  return [
    {
      key,
      url: page.href,
      documentId,
      time: Date.now(),
      percent,
      title: clean(data.title, 220) || page.hostname,
      section: clean(data.section, 120),
      quote: clean(data.quote, 140),
    },
    ...rows.filter((v) => v.key !== key),
  ].slice(0, 250)
}
export function withCounts(visits: Visit[], notes: Note[]): ReadingRow[] {
  const counts = new Map<string, number>()
  for (const note of notes) {
    const url = note.url.split('#')[0]
    counts.set(url, (counts.get(url) || 0) + 1)
  }
  return visits.map(({ documentId, ...item }) => ({ ...item, saved: counts.get(item.url) || 0 }))
}
export function filterHistory(rows: ReadingRow[], filter: number, search: string) {
  const q = search.toLowerCase().trim()
  return rows.filter(
    (r) =>
      (filter === 0 || (filter === 1 && r.percent < 100) || (filter === 2 && r.saved > 0)) &&
      [r.title, r.section, r.url, r.quote].join(' ').toLowerCase().includes(q),
  )
}
