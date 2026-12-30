// Model labels are claims, never selectors, destinations or rendered markup.
export type Evidence = { kind: '原文' | '推断' | '未说明'; quote: string }
export type ReadingReply = { text: string; evidence?: Evidence }
export function evidenceRow(kind?: string, raw = ''): Evidence | undefined {
  if (kind !== '原文' && kind !== '推断' && kind !== '未说明') return
  const quote = raw.trim()
  return { kind, quote: kind === '未说明' || quote === '-' || quote.length > 420 ? '' : quote }
}
export function extractEvidence(raw: string): ReadingReply {
  let evidence: Evidence | undefined
  const text = raw
    .split(/\r?\n/)
    .filter((line) => {
      if (!/^\s*@依据/.test(line)) return true
      const [tag, kind, ...parts] = line.trim().split('|')
      if (tag.trim() === '@依据') evidence ??= evidenceRow(kind?.trim(), parts.join('|'))
      return false
    })
    .join('\n')
    .trim()
  return { text, evidence }
}
export function summaryPoint(line: string) {
  const [n, claim, kind, ...parts] = line.split('|').map((v) => v.trim())
  if (!/^[1-9]\d*$/.test(n) || !claim) return
  return { id: Number(n), claim, evidence: evidenceRow(kind, parts.join('|')) }
}
// Keep case, signs and decimal points. Only layout whitespace is interchangeable.
export function exactQuote(quote: string | undefined, source: string) {
  const q = quote?.replace(/\s+/g, ' ').trim()
  if (!q || q.length < 8 || q.length > 420 || q.includes('[略]')) return ''
  const clean = source.replace(/\s+/g, ' ').trim()
  const at = clean.indexOf(q)
  if (at < 0) return ''
  if (/^\d/.test(q) && /[+−–.,-]/.test(clean[at - 1] || '')) return ''
  if (/\d$/.test(q) && /^(?:[%％]|[.,]\d)/.test(clean.slice(at + q.length))) return ''
  if (/[\p{Script=Latin}\d]/u.test(q[0]) && /[\p{Script=Latin}\d]/u.test(clean[at - 1] || '')) return ''
  if (
    /[\p{Script=Latin}\d]/u.test(q.at(-1)!) &&
    /[\p{Script=Latin}\d]/u.test(clean[at + q.length] || '')
  )
    return ''
  return clean.slice(at, at + q.length)
}
