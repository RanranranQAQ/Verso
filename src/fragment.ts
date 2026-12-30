import { marker, validMarkers } from './markers.ts'
export type Fragment = { start: number; end: number; text: string }
export function selectedFragment(text: string, start: number, end: number): Fragment | undefined {
  if (
    !Number.isInteger(start) ||
    !Number.isInteger(end) ||
    start < 0 ||
    end > text.length ||
    start >= end
  )
    return
  const raw = text.slice(start, end)
  const part = raw.trim()
  if (!part || part.length > 1800 || !/[\p{L}]/u.test(part.replace(marker, ''))) return
  start += raw.length - raw.trimStart().length
  end = start + part.length
  if (/[\uDC00-\uDFFF]/.test(text[start]) || /[\uD800-\uDBFF]/.test(text[end - 1])) return
  if (!validMarkers(part, part)) return
  for (const m of text.matchAll(marker)) {
    const b = m.index + m[0].length
    if ((m.index < start && b > start) || (m.index < end && b > end)) return
  }
  return { start, end, text: part }
}
export function patchFragment(original: string, draft: string, selection: Fragment, answer: string) {
  const { start, end, text } = selection
  const candidate = answer.trim()
  if (
    !candidate ||
    candidate === text ||
    draft.slice(start, end) !== text ||
    candidate.length > Math.min(3600, 5 * text.length + 80) ||
    /[\n\r]/.test(candidate) ||
    !/[\p{L}]/u.test(candidate.replace(marker, ''))
  )
    return
  if (!validMarkers(text, candidate) || candidate.startsWith('译文：') || candidate.startsWith('翻译：'))
    return
  const before = draft.slice(0, start),
    after = draft.slice(end)
  if (
    before.trim().length >= 2 &&
    /\p{L}/u.test(before) &&
    candidate.startsWith(before.trim().slice(-24))
  )
    return
  if (after.trim().length >= 2 && /\p{L}/u.test(after) && candidate.endsWith(after.trim().slice(0, 24)))
    return
  const result = before + candidate + after
  if (result.length > 18000 || !validMarkers(original, result)) return
  return { result, end: start + candidate.length }
}
// Offset mapping is deterministic when only markup separates visible words.
// With embedded formulae, require a unique plain-text match instead.
export function fragmentAt(text: string, visible: string, from: number, to: number) {
  const value = visible.slice(from, to).trim()
  if (!/[\u3400-\u9fff]/.test(value)) return
  const printable = text.replace(marker, '')
  if (printable !== visible) {
    if (visible.indexOf(value) !== visible.lastIndexOf(value)) return
    const at = text.indexOf(value)
    return at >= 0 && at === text.lastIndexOf(value)
      ? selectedFragment(text, at, at + value.length)
      : undefined
  }
  const start = from + visible.slice(from, to).indexOf(value)
  const positions: number[] = []
  let at = 0
  for (const m of text.matchAll(marker)) {
    while (at < m.index) positions.push(at++)
    at += m[0].length
  }
  while (at < text.length) positions.push(at++)
  const left = positions[start],
    right = positions[start + value.length - 1] + 1
  const inner = selectedFragment(text, left, right)
  if (inner) return inner
  // Include immediately adjacent tags only if doing so balances the selection.
  const boundary = positions[start - 1] === undefined ? 0 : positions[start - 1] + 1
  const tail = positions[start + value.length] ?? text.length
  return (
    selectedFragment(text, boundary, right) ||
    selectedFragment(text, left, tail) ||
    selectedFragment(text, boundary, tail)
  )
}
