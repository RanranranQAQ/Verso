import { keepEnglish, type Term } from './shared.ts'

export function scopeFor(mode: string, url: string) {
  if (mode === 'global') return ''
  if (mode === 'article' && url.startsWith('pdf:')) return url
  const u = new URL(url)
  if (!/^https?:$/.test(u.protocol)) throw Error('不支持此范围')
  u.hash = ''
  u.username = ''
  u.password = ''
  if (mode === 'article') return 'article:' + u.href
  if (mode === 'site') return 'site:' + u.origin
  throw Error('无效的作用范围')
}
export function effectiveTerms(terms: Term[], url: string) {
  const matches = new Map<string, Term>()
  for (const scope of [
    '',
    url.startsWith('pdf:') ? '' : scopeFor('site', url),
    scopeFor('article', url),
  ]) {
    for (const term of terms)
      if ((term.scope || '') === scope) {
        const { source, target, bilingual } = term
        matches.set(source.toLowerCase(), { source, target, ...(bilingual && { bilingual: true }) })
      }
  }
  return [...matches.values()]
}
export function checkTerms(terms: Term[]) {
  if (!Array.isArray(terms) || terms.length > 500) throw Error('最多保存 500 条术语')
  const seen = new Set<string>()
  for (const t of terms) {
    if (
      !t ||
      typeof t.source !== 'string' ||
      typeof t.target !== 'string' ||
      !t.source.trim() ||
      t.source.length > 120 ||
      t.target.length > 120 ||
      /[⟦⟧\n\r]/.test(t.source + t.target) ||
      (t.bilingual && !t.target.trim())
    )
      throw Error('请填写有效的术语和译法')
    if (
      t.scope &&
      (typeof t.scope !== 'string' ||
        t.scope.length > 4096 ||
        !/^(?:(?:site|article):https?:\/\/|pdf:[a-f0-9]{64}$)/.test(t.scope))
    )
      throw Error('作用范围无效')
    const id = JSON.stringify([t.scope || '', t.source.toLowerCase()])
    if (seen.has(id)) throw Error('同一范围内已有该术语')
    seen.add(id)
  }
}
export function upsert(
  terms: Term[],
  source: string,
  target: string,
  mode: string,
  range: string,
  url: string,
) {
  const scope = scopeFor(range, url)
  const term: Term = {
    source: source.trim(),
    target: mode === 'keep' ? '' : target.trim(),
    ...(scope && { scope }),
    ...(mode === 'both' && { bilingual: true }),
  }
  if (!term.target && mode !== 'keep') throw Error('请填写中文译法')
  const result = terms.filter(
    (t) => t.source.toLowerCase() !== term.source.toLowerCase() || (t.scope || '') !== scope,
  )
  result.push(term)
  checkTerms(result)
  return result
}
export function termPattern(sources: string[]) {
  const pat = [...sources]
    .sort((a, b) => b.length - a.length)
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .join('|')
  return pat ? new RegExp('(?<![a-z0-9_])(?:' + pat + ')(?![a-z0-9_])', 'gi') : null
}
export function candidates(text: string) {
  const count = new Map<string, { word: string; n: number }>()
  for (const m of text
    .slice(0, 500000)
    .matchAll(
      /\b(?:[A-Z]{2,}[A-Za-z0-9-]*|[A-Za-z]{2,}(?:-[A-Za-z]{2,})+|[A-Za-z]{3,}(?:[A-Z][a-z]+)+|[a-zA-Z]{4,} (?:networks?|learning|layers?|models?|gradient|attention|embeddings?|optimization|architecture|function|inference|sampling|theory|equations?|methods?|algorithms?|complexity|training|encoding|distribution|mechanism)|transformers?|tokenizers?|embeddings?|backpropagation|attention|inference|softmax|throughput|quantization)\b/g,
    )) {
    if (/^(?:this|each|that|some|with|from|same|each|more|than|their|these|such) /i.test(m[0])) continue
    const key = m[0].toLowerCase()
    const item = count.get(key) || { word: m[0], n: 0 }
    item.n++
    count.set(key, item)
  }
  return [...count.values()]
    .filter((x) => x.n >= 2)
    .sort((a, b) => b.n - a.n)
    .slice(0, 12)
}

// Exact inflections override any inferred variants.
export function termForms(terms: Term[]) {
  const lookup = new Map(terms.map((t) => [t.source.toLowerCase(), t.target]))
  // Only expand built-in entries left in keep-original mode. Respect explicit
  // plurals and longer phrases. No general stemming of identifiers or verbs.
  const forms: Term[] = []
  for (const base of keepEnglish) {
    if (lookup.get(base) !== '') continue
    const plural = base + (base.endsWith('ch') ? 'es' : 's')
    if (!lookup.has(plural)) forms.push({ source: plural, target: '' })
  }
  for (const [base, variants] of Object.entries({
    token: ['tokens'],
    tokenizer: ['tokenizers'],
    'reward hacking': ['reward-hacking'],
    logit: ['logits'],
    logprob: ['logprobs', 'log-prob', 'log-probs'],
    'kv cache': ['kv caches', 'kv-cache', 'kv-caches'],
  })) {
    const rule = terms.find((t) => t.source.toLowerCase() === base)
    if (!rule) continue
    for (const source of variants) if (!lookup.has(source)) forms.push({ ...rule, source })
  }
  return [...terms, ...forms]
}
// Prefer terms actually present in the output. A Chinese alias can only
// stand for one unambiguous English term. Never guess from substring order.
const aliases = new Map([
  ['词元', 'token'],
  ['键值缓存', 'kv cache'],
  ['键值对缓存', 'kv cache'],
])
const untouched =
  /(```[\s\S]*?```|`[^`\n]*`|⟦[^⟧]*⟧|\$\$[\s\S]*?\$\$|\$[^$\n]+\$|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\{[a-zA-Z*]+\}[\s\S]*?\\end\{[a-zA-Z*]+\}|https?:\/\/[^\s]+|\\[a-zA-Z]+(?:\{[^{}]*\})?)/g
export function termRenderer(terms: Term[]) {
  const rules = new Map(termForms(terms).map((t) => [t.source.trim().toLowerCase(), t]))
  const names = [...rules.keys()].filter((k) => /[a-z]/.test(k))
  const pattern = termPattern(names)
  const used = new Set<string>()
  return (text: string, original?: string) => {
    if (original) {
      used.clear()
      const exact = rules.get(original.toLowerCase())
      if (exact && !exact.target.includes('|'))
        return exact.bilingual ? exact.target + '（' + original + '）' : exact.target || original
      if (
        /^(?:[A-Za-z][\w-]*[ -])?([A-Za-z]+[- ]?\d[\w.-]*)(?:[ -](?:mini|small|large|pro|base|turbo|instruct|chat|\d+[bm]))*$/i.test(
          original,
        ) &&
        /^(?:GPT|Claude|Gemini|Llama|DeepSeek|Qwen|GLM|Inkling|Mistral|BERT|RoBERTa|ViT|ResNet|T5|o[1-9])/i.test(
          original,
        )
      )
        return original
    }
    return text
      .split(untouched)
      .map((piece, i) => {
        if (i % 2 || !piece) return piece
        // Resolve model-generated aliases before processing English tokens.
        let value = piece
        for (const [alias, base] of aliases) {
          const rule = rules.get(base)
          if (!rule || !value.includes(alias) || terms.some((t) => t.target.includes(alias))) continue
          const en = rule.source
          const pair = new RegExp(
            '(?:' + base + '[（(]' + alias + '[）)]|' + alias + '[（(]' + base + '[）)])',
            'gi',
          )
          value = value.replace(pair, en).replaceAll(alias, (_match, at: number, s: string) => {
            const space = /[\p{Script=Han}a-zA-Z0-9]/u
            return (
              (space.test(s[at - 1] || '') ? ' ' : '') +
              en +
              (space.test(s[at + alias.length] || '') ? ' ' : '')
            )
          })
        }
        if (!pattern) return value
        return value.replace(pattern, (word, at: number, whole: string) => {
          const key = word.toLowerCase()
          const rule = rules.get(key)
          if (!rule?.target || (original && rule.target.includes('|'))) return word
          const before = whole.slice(0, at),
            after = whole.slice(at + word.length)
          const first = !used.has(key)
          used.add(key)
          if (before.endsWith(rule.target + '（') || before.endsWith(rule.target + '(')) return word
          if (after.startsWith('（' + rule.target + '）') || after.startsWith('(' + rule.target + ')'))
            return word
          return rule.bilingual && first ? rule.target + '（' + word + '）' : rule.target
        })
      })
      .join('')
  }
}
export function retainTechnicalTerms(text: string, terms: Term[]) {
  return termRenderer(terms)(text)
}
