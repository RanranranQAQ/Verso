import { exactQuote } from './evidence-data.ts'

export const refers = (word: string) =>
  /^(?:it|its|they|them|their|itself|themselves|(?:the )?(?:former|latter)|(?:this|that|these|those)(?: (?:approach(?:es)?|method|model|system|technique|finding|result|mechanism|procedure|design|propert(?:y|ies)|observation|process(?:es)?|strateg(?:y|ies)|effect|idea|problem|architecture|algorithm|hypothes(?:is|es)|assumption|difference|change|variant|limitation|pattern)s?)?)$/i.test(
    word,
  )

// Require one full occurrence, not e.g. "GPT" inside "ChatGPT".
function position(source: string, part: string) {
  const at = source.indexOf(part)
  if (!part || at < 0 || at !== source.lastIndexOf(part)) return -1
  const word = /[\p{L}\d_]/u
  if (word.test(part[0]) && word.test(source[at - 1] || '')) return -1
  if (word.test(part.at(-1)!) && word.test(source[at + part.length] || '')) return -1
  return at
}
export type Antecedent = { index: number; target: string; quote: string; why: string; local?: boolean }
export function resolvePair(word: string, sources: string[]): Antecedent | undefined {
  if (!/^(the )?(former|latter)$/i.test(word)) return
  const index = sources.findLastIndex((s) => !!s.trim())
  if (index < 0) return
  const quote = sources[index]
    .trim()
    .split(/(?<=[.?!])\s+/)
    .at(-1)!
  const m =
    /^(?:We|The authors) (?:compare|compared|evaluate|evaluated|test|tested) ([A-Za-z][\w-]*(?: [\w-]+){0,4}) (?:and|with|against|versus) ([A-Za-z][\w-]*(?: [\w-]+){0,4})\.$/i.exec(
      quote,
    )
  if (
    !m ||
    m
      .slice(1)
      .some((v) =>
        /\b(?:and|or|to|with|against|versus|in|for|on|at|using|from|by|as|that|which)\b/i.test(v),
      ) ||
    m[1].toLowerCase() === m[2].toLowerCase()
  )
    return
  const first = /former$/i.test(word)
  const target = m[first ? 1 : 2]
  if (position(quote, target) < 0) return
  return {
    index,
    target,
    quote,
    why: '前句依次列出两个对象，这里指' + (first ? '前者。' : '后者。'),
    local: true,
  }
}
export function verifyReference(text: string, sources: string[]): Antecedent | undefined {
  const parts = text
    .trim()
    .split('|')
    .map((v) => v.replace(/\s+/g, ' ').trim())
  const [id, target, quote, why] = parts
  if (
    parts.length !== 4 ||
    !/^[0-2]$/.test(id) ||
    !why ||
    why.length > 180 ||
    !target ||
    target.length > 130 ||
    refers(target)
  )
    return
  const index = Number(id),
    source = sources[index]
  if (
    !source ||
    !exactQuote(quote, source) ||
    position(quote, target) < 0 ||
    position(source, quote) < 0
  )
    return
  return { index, target, quote, why }
}

export const roles = ['主干', '从句', '修饰'] as const
export type Part = { role: (typeof roles)[number]; quote: string; why: string; at: number }
export function parseStructure(text: string, source: string) {
  const parts: Part[] = []
  let logic = ''
  for (const line of text.split(/\r?\n/)) {
    const [label, quote, why, ...extra] = line
      .trim()
      .split('|')
      .map((s) => s.replace(/\s+/g, ' ').trim())
    if (label === '@逻辑' && quote && !why) {
      logic = quote.slice(0, 200)
      continue
    }
    const role = roles.find((t) => '@' + t === label)
    if (
      !role ||
      !quote ||
      !why ||
      quote.length > 500 ||
      why.length > 200 ||
      extra.length ||
      parts.length >= 12
    )
      continue
    const at = position(source, quote)
    if (at < 0 || parts.some((p) => p.quote === quote)) continue
    parts.push({ role, quote, why, at })
  }
  return { parts, logic }
}
