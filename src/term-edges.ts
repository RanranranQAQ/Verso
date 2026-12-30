import type { DomainTerm, Occurrence } from './domain-terms.ts'

export function neighbors(center: DomainTerm, items: DomainTerm[], blocks: string[]) {
  const map = new Map<number, Occurrence[]>()
  for (const p of center.places) {
    if (!map.has(p.block)) map.set(p.block, [])
    map.get(p.block)!.push(p)
  }
  type Match = { p: Occurrence; other: Occurrence; same: boolean; distance: number }
  const result: { term: DomainTerm; matches: Match[]; score: number }[] = []
  for (const term of items) {
    if (
      term === center ||
      term.name === center.name ||
      term.name.toLowerCase() === center.meaning?.toLowerCase() ||
      term.meaning?.toLowerCase() === center.name.toLowerCase()
    )
      continue
    const examples = new Map<number, Match>()
    for (const other of term.places) {
      const linked = map.get(other.block)
      if (!linked) continue
      for (const p of linked) {
        const a = Math.min(p.at, other.at)
        const end = p.at < other.at ? p.at + center.name.length : other.at + term.name.length
        const b = Math.max(p.at, other.at)
        if (b < end || b - a > 550) continue
        const same = !/[.!?](?:\s|$)|[。！？\n]/.test(blocks[p.block].slice(end, b))
        const prev = examples.get(p.block)
        if (!prev || +same > +prev.same || (same === prev.same && b - a < prev.distance))
          examples.set(p.block, { p, other, same, distance: b - a })
      }
    }
    if (!examples.size) continue
    const matches = [...examples.values()].sort((a, b) => +b.same - +a.same || a.distance - b.distance)
    const score =
      Math.log2(matches.length + 1) +
      Math.min(term.weight, 6) * 0.17 +
      (matches[0].same ? 2 : 0) +
      (/^[A-Z][A-Z\d-]+$/.test(term.name) ? 0.85 : 0)
    result.push({ term, matches, score })
  }
  result.sort((a, b) => b.score - a.score)
  result.splice(100)
  const aliases = new Set(result.map((r) => r.term.meaning?.toLowerCase()).filter(Boolean))
  return result.filter((row) => {
    if (aliases.has(row.term.name.toLowerCase())) return false
    return !result.some(
      (other) =>
        other.term.name.length > row.term.name.length &&
        other.term.name.includes(row.term.name) &&
        row.matches.every((m) =>
          other.matches.some(
            (x) =>
              x.other.block === m.other.block &&
              x.other.at <= m.other.at &&
              x.other.at + other.term.name.length >= m.other.at + row.term.name.length,
          ),
        ),
    )
  })
}
