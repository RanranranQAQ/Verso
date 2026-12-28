// UTF-16 end offsets, matching DOM Range offsets. A group can contain several
// sentences on either side. No text or URLs leave the document.
export type Cut = [number, number]
export type Anchor = [number, string]
const limit = 48
const segmenters = new Map<string, Intl.Segmenter>()

function boundaries(text: string, locale: string) {
  if (!segmenters.has(locale))
    segmenters.set(locale, new Intl.Segmenter(locale, { granularity: 'sentence' }))
  const ends = [0]
  // Protect common abbreviations and keep a leading bracket with the next sentence.
  const safe = text
    .replace(
      /\b(?:Mr|Mrs|Ms|Dr|Prof|Fig|Eq|Sec|Ref|No|e\.g|i\.e|et al)\.(?=\s+\S)/gi,
      (abbr) => abbr.slice(0, -1) + '·',
    )
    // A parenthesized lowercase label after a period starts a fresh sentence.
    // Only adjust the segmenter's input, preserving the original offsets.
    .replace(/[.!?]\s+\([a-z](?=[a-z-]*\)\s)/g, (label) => label.toUpperCase())
  for (const { index, segment } of segmenters.get(locale)!.segment(safe)) {
    const end = index + segment.replace(/[（(「『“‘]+$/u, '').length
    if (end > ends.at(-1)! && /[\p{L}\p{N}\uFFFC]/u.test(segment)) ends.push(end)
    if (ends.length > limit + 1) return [0, text.length]
  }
  if (ends.length === 1) ends.push(text.length)
  ends[ends.length - 1] = text.length
  return ends
}

// Only a unique occurrence on both sides can constrain an alignment.
function landmarks(text: string, links: Anchor[]) {
  const positions = new Map<string, number>()
  const add = (key: string, at: number) => positions.set(key, positions.has(key) ? -1 : at)
  for (const [at, href] of links) add('link:' + href, at)
  for (const m of text.matchAll(/\d+(?:\.\d+)*|[a-zA-Z][a-zA-Z_-]{2,}|[A-Z]{2}/g))
    add(m[0].toLowerCase(), m.index)
  return positions
}

type Path = { score: number; cuts: Cut[] }
export function align(
  source: string,
  target: string,
  sourceLinks: Anchor[] = [],
  targetLinks: Anchor[] = [],
): Cut[] {
  const whole: Cut[] = [[source.length, target.length]]
  const a = boundaries(source, 'en')
  const b = boundaries(target, 'zh')
  if (a.length <= 2 || b.length <= 2) return whole

  // A cut must leave each shared landmark on the same side in both languages.
  // Crossing anchors (e.g. reordered clauses) force a wider group.
  const left = landmarks(source, sourceLinks)
  const right = landmarks(target, targetLinks)
  const low = a.map(() => 0)
  const high = a.map(() => target.length)
  for (const [key, x] of left) {
    const y = right.get(key)
    if (x < 0 || y === undefined || y < 0) continue
    for (let i = 1; i < a.length - 1; i++) {
      if (x < a[i]) low[i] = Math.max(low[i], y + 1)
      else high[i] = Math.min(high[i], y)
    }
  }

  // Minimize local deviation from this paragraph's length ratio, with a
  // preference for 1:1 sentences. Discard disputed cuts on near-tied paths.
  const paths = a.map(() => new Array<Path | undefined>(b.length))
  paths[0][0] = { score: 0, cuts: [] }
  // HTML indentation must not bias length comparisons. Keep the raw offsets
  // for rendering but compare sentence lengths with collapsed whitespace.
  function weights(s: string, ends: number[]) {
    const sizes = [0]
    for (let i = 1; i < ends.length; i++)
      sizes.push(
        sizes[i - 1] +
          s
            .slice(ends[i - 1], ends[i])
            .trim()
            .replace(/\s+/g, ' ').length,
      )
    return sizes
  }
  const aw = weights(source, a)
  const bw = weights(target, b)
  const ratio = bw.at(-1)! / aw.at(-1)!
  for (let i = 1; i < a.length; i++) {
    for (let j = 1; j < b.length; j++) {
      if (b[j] < low[i] || b[j] > high[i]) continue
      let best: Path | undefined
      for (let x = i - 1; x >= Math.max(0, i - 3); x--) {
        for (let y = j - 1; y >= Math.max(0, j - 3); y--) {
          const prior = paths[x][y]
          if (!prior) continue
          const skew = Math.log(((aw[i] - aw[x]) * ratio + 3) / (bw[j] - bw[y] + 3))
          const score = prior.score + skew * skew + 0.45 * (i - x + j - y - 2)
          if (!best || score < best.score - 0.09) best = { score, cuts: prior.cuts }
          else if (score <= best.score + 0.09) {
            best.score = Math.min(score, best.score)
            best.cuts = best.cuts.filter((c) => prior.cuts.includes(c))
          }
        }
      }
      if (best) paths[i][j] = { score: best.score, cuts: [...best.cuts, [a[i], b[j]]] }
    }
  }
  return paths.at(-1)!.at(-1)?.cuts ?? whole
}
