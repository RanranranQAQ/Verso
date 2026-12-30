import { acronym, definition } from './concepts.ts'
import { phrases } from './word-match.ts'
import { technicalTerms, keepEnglish, type Term } from './shared.ts'
import { termPattern } from './terms.ts'

export type Occurrence = { block: number; at: number }
export type DomainTerm = {
  name: string
  places: Occurrence[]
  meaning?: string
  definition?: Occurrence
  sentence?: string
  existing?: Term
  target: string
  conflict?: boolean
  weight: number
}
const protectedNames = new Set(
  [
    ...technicalTerms,
    ...keepEnglish,
    'LLM',
    'Transformer',
    'softmax',
    'ReLU',
    'BERT',
    'ChatGPT',
    'PyTorch',
    'GitHub',
    'DeepSeek',
    'Adam',
    'LayerNorm',
    'WordPiece',
    'ByteNet',
    'Word2Vec',
  ].map((v) => v.toLowerCase()),
)
const blocked =
  /^(?:th(?:e|is|at|ose|ese|ere|eir|en|ey|us|em|rough|an)|we|our|for|each|has|have|does|use[ds]?|using|show[ns]?|can|could|most|many|several|different|some|been|but|all|from|also|while|under|over|after|before|during|and|into|inside|when|where|here|since|which|with|without|was|were|are|not|more|both|two|three|zero|one|only|first|second|new|other|such|between|given|same|than|used|few|small|large|very|long|its|per|how|why|what|any|instead|than|following|allows?|perform(?:ed|s)?|propose[ds]?|provide[sd]?|based|including|consider|apply|learn|results?|figure|equation|section|tables?|references?|page|paper|see|well|previous|implementation|details|example|examples|http|https|www|com|org|arxiv|appendix|below|above|iii|vii)$/i
const head =
  /^(?:networks?|attention|models?|layers?|modules?|gradients?|embeddings?|mechanisms?|loss|distributions?|encod(?:ing|ers?)|decoders?|functions?|complexity|states?|learning|architecture|inference|representation[s]?|optimization|sampling|training|heads?|length|algorithms?|tasks?|bias|weights?|matrix|matrices|normalization|dropout|segmentation|alignment|cache|vectors?|transforms?|equations?|approximation|dynamics|entropy|regression|estimat(?:ion|ors?)|spectroscopy|spectr(?:um|a)|coefficients?|temperatures?|densit(?:y|ies)|potential|operators?|fields?|systems?|equilibrium|lattice|transition|energy|velocity|fusion|resolution|synthesis|variance|correlation|probabilit(?:y|ies)|constraint[s]?|scores?|rates?|translation|scheduling|propagation|factorization|parameter[s]?|path[s]?|kernel[s]?|compression|method[s]?|precision|accuracy)$/i
const keyOf = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ')
const token = /\b[A-Za-z][a-zA-Z0-9]*(?:[-‐‑][A-Za-z0-9]+)*\b/g
const domainWord =
  /^(?:tokenizers?|embeddings?|backpropagation|attention|inference|throughput|quantization|perplexity|convolution|tokenization|decoders?|encoders?|distillation|transformers?|autoregressive|diffusion|dropout|pretraining|regularization|normalization|parallelization|fine-tuning|logits?)$/i
function suggestion(name: string) {
  const key = keyOf(name)
  if (acronym(name) || protectedNames.has(key)) return ''
  for (const form of [key, key.replace(/s$/, ''), key.replaceAll('-', ' ')]) {
    if (Object.hasOwn(phrases, form)) return phrases[form][0]
  }
  return ''
}
export function findTerm(blocks: string[], query: string) {
  const re = termPattern([query])
  const places: Occurrence[] = []
  if (re)
    blocks.forEach((s, block) => {
      for (const m of s.matchAll(re)) places.push({ block, at: m.index })
    })
  return places
}
// Build a local occurrence index, keeping the spelling used by the author.
// No generated definitions: an expansion or definition always links to a source sentence.
export function discover(blocks: string[], terms: Term[]) {
  const saved = new Map(terms.map((t) => [keyOf(t.source), t]))
  const hits = new Map<string, DomainTerm>()
  const aliases = new Map<string, Set<string>>()
  const custom = termPattern(
    terms
      .map((t) => t.source)
      .filter(
        (name) =>
          !/^([a-zA-Z][a-zA-Z0-9-]*)( [a-zA-Z][a-zA-Z0-9-]*){0,4}$/.test(name) ||
          name.length > 95 ||
          name.split(' ').some((w) => w.length < 2),
      ),
  )
  function offer(name: string, block: number, at: number, weight: number) {
    if (!name || name.length > 110) return
    const key = keyOf(name)
    let value = hits.get(key)
    if (!value) {
      value = { name, places: [], existing: saved.get(key), target: suggestion(name), weight }
      hits.set(key, value)
    }
    const last = value.places.at(-1)
    if (last?.block !== block || last.at !== at) value.places.push({ block, at })
    value.weight = Math.max(value.weight, weight)
    return value
  }
  for (const [block, text] of blocks.entries()) {
    const list = [...text.matchAll(token)]
    for (let i = 0; i < list.length; i++) {
      const m = list[i],
        word = m[0],
        key = keyOf(word)
      if (
        word.length < 2 ||
        word.length > 80 ||
        (/^(?:arxiv|latexml|https?|www|com|org|html|github|appendix|figure|table|appendices)$/i.test(
          word,
        ) &&
          !saved.has(key))
      )
        continue
      const short =
        acronym(word) && !/^(?:[IVX]+|ET|AL|VS|FIG|TABLE|SECTION|HTTPS?|WWW|COM)$/i.test(word)
      const technical = protectedNames.has(key) || domainWord.test(word)
      const named = !word.includes('-') && /[a-z][A-Z][a-z]|[A-Z]{2,}\d/.test(word)
      const compound =
        /[-‐‑]/.test(word) && !/^(?:non|well|so|re|state-of-the|e-mail|in-|as-|pre-|post-)/i.test(word)
      const next = text.slice(m.index + word.length, m.index + word.length + 340)
      const hasDef =
        !blocked.test(word) &&
        /^\s+(?:denotes?|refers? to|is defined as|is called|means|stands for)\b/i.test(next)
      const bilingual = /^\s*[(（]([\p{Script=Han}]{2,24})[)）]/u.exec(next)
      if (short || technical || named || compound || hasDef || bilingual || saved.has(key)) {
        const entry = offer(word, block, m.index, short ? 5 : technical || named ? 4 : compound ? 2 : 1)!
        const s = text.slice(Math.max(0, m.index - 186), m.index + word.length + 220)
        const parenthesized = /[(（]\s*$/.test(text.slice(Math.max(0, m.index - 3), m.index))
        const expanded =
          short && (parenthesized || /^\s*[(（]/.test(next))
            ? definition(s, word, Math.min(186, m.index))
            : undefined
        const meaning =
          expanded?.term || bilingual?.[1] || (hasDef ? next.trim().split(/[.;!?。]/)[0] : '')
        if (meaning) {
          const choices = aliases.get(key) ?? new Set()
          if (bilingual || expanded) choices.add(keyOf(meaning))
          aliases.set(key, choices)
          if (choices.size > 1) {
            entry.conflict = true
            entry.target = ''
          }
          if (!entry.meaning) {
            entry.name = word
            entry.meaning = meaning
            entry.sentence = expanded?.sentence || word + next.split(/[.;!?。]/)[0]
            entry.definition = { block, at: m.index }
            entry.weight = 8
            if (bilingual) entry.target = meaning
          }
        }
      }
      for (let n = 2; n <= 5 && i + n <= list.length; n++) {
        const last = list[i + n - 1],
          end = last.index + last[0].length
        if (!/^ +$/.test(text.slice(list[i + n - 2].index + list[i + n - 2][0].length, last.index)))
          break
        const phrase = text.slice(m.index, end)
        if (phrase.length > 95) break
        const name = keyOf(phrase)
        const known =
          Object.hasOwn(phrases, name) ||
          Object.hasOwn(phrases, name.replace(/s$/, '')) ||
          protectedNames.has(name)
        const explicit = /^\s*[(（][A-Z][\w-]{1,12}[)）]/.test(text.slice(end, end + 18))
        const phraseDef =
          /^\s+(?:is defined as|denotes|refers to|stands for)\b/i.test(text.slice(end, end + 32)) &&
          !phrase.split(' ').some((w) => blocked.test(w))
        if (known || saved.has(name) || explicit || phraseDef) {
          const abbr = explicit ? text.slice(end, end + 18).match(/[(（]([\w-]+)[)）]/)?.[1] : undefined
          const defined = abbr && definition(phrase + ' (' + abbr + ')', abbr)?.term === phrase
          if (known || saved.has(name) || defined || phraseDef) {
            const entry = offer(phrase, block, m.index, defined ? 6 : known ? 5 : 4)!
            if (phraseDef && !entry.meaning) {
              const sentence = text.slice(m.index, m.index + 360).split(/[.;!?。]/)[0]
              entry.definition = { block, at: m.index }
              entry.meaning = sentence.slice(phrase.length).trim()
              entry.sentence = sentence
            }
          }
          continue
        }
        if (
          n > 3 ||
          !head.test(last[0]) ||
          word.length < 3 ||
          /^(?:state-of-the-art|previously|identical|single|big|standard|common|previous|main|additional|similar|better|various|total)$/i.test(
            word,
          )
        )
          continue
        const parts = phrase.split(' ')
        if (
          parts.some((w) => blocked.test(w) || w.length < 3) ||
          (/ed$/.test(word) &&
            !/^masked|scaled|shared|learned|supervised|weighted|normalized/i.test(word))
        )
          continue
        offer(phrase, block, m.index, 2)
      }
    }
    if (custom)
      for (const m of text.matchAll(custom)) {
        const value = hits.get(keyOf(m[0]))
        if (value?.places.some((p) => p.block === block && p.at === m.index)) continue
        offer(m[0], block, m.index, 3)
      }
  }
  const dominated = new Set<DomainTerm>()
  for (const v of hits.values()) {
    if (v.places.length < 2) continue
    const parts = keyOf(v.name).split(' ')
    for (let i = 1; i < parts.length; i++) {
      // Drop fragments such as “Multi-head” only if all hits belong to the same longer phrase.
      for (const [name, offset] of [
        [parts.slice(0, i).join(' '), 0],
        [parts.slice(i).join(' '), parts.slice(0, i).join(' ').length + 1],
      ] as const) {
        const t = hits.get(name)
        if (
          t &&
          t.weight < 4 &&
          t.places.length === v.places.length &&
          v.places.every((p, j) => p.block === t.places[j].block && p.at + offset === t.places[j].at)
        )
          dominated.add(t)
      }
    }
  }
  const results: DomainTerm[] = []
  for (const t of hits.values()) {
    if (!t.existing && !t.definition && t.weight < 4 && (t.places.length < 2 || dominated.has(t)))
      continue
    results.push(t)
  }
  const rank = (t: DomainTerm) =>
    t.weight + Math.min(5, Math.log2(t.places.length)) + (t.name.includes(' ') && t.target ? 1.35 : 0)
  return results.sort((a, b) => rank(b) - rank(a) || b.places.length - a.places.length)
}
