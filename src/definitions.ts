import type { Entry } from './lexicon.ts'

// The first row stands alone. A subject label or a different part of speech
// shouldn't make the same gloss appear twice (e.g. "变压器" and "[化] 变压器").
export function definitions(entry: Entry, preferred?: string) {
  const rows: { pos: string; text: string }[] = []
  const seen = new Set<string>()
  function add(pos: string, text: string) {
    const meanings = text
      .split(/[,，;；、]/)
      .map((x) => x.trim())
      .filter((x) => {
        const key = x
          .replace(/^(?:\[[^\]]+\]|【[^】]+】)\s*/, '')
          .replace(/[。.]$/, '')
          .trim()
        if (!key || seen.has(key)) return false
        seen.add(key)
        return true
      })
    if (!meanings.length) return
    const chunks =
      !rows.length && meanings.length > 3 ? [meanings.slice(0, 3), meanings.slice(3)] : [meanings]
    for (const parts of chunks) rows.push({ pos, text: parts.join('、') })
  }
  if (preferred) {
    rows.push({ pos: '', text: preferred })
    seen.add(preferred.replace(/[。.]$/, ''))
    for (const x of preferred.split(/[,，;；、]/)) seen.add(x.trim())
  }
  for (const raw of entry.definition.split('\n')) {
    const match = /^([a-z.]{1,8}\.)\s*(.+)$/i.exec(raw)
    add(match?.[1] || '', match?.[2] || raw)
  }
  if (entry.technical && !seen.has(entry.technical)) rows.push({ pos: '', text: entry.technical })
  return rows
}
