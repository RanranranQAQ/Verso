// Only offer contiguous phrases that actually occur around the selection.
const terms = [
  'multi-head latent attention',
  'multi-head attention',
  'deepseek sparse attention',
  'mixture of experts',
  'large language model',
  'chain of thought',
  'reinforcement learning',
  'machine learning',
  'deep learning',
  'neural network',
  'policy gradient',
  'gradient descent',
  'self-attention',
  'key value cache',
  'attention mechanism',
  'generative pre-trained transformer',
  'looped transformer',
]
export function expandTerm(word: string, before: string, after: string) {
  const source = before + word + after
  const fragments = [...source.matchAll(/[A-Za-z][\w-]*/g)]
  const start = fragments.findIndex((m) => m.index === before.length)
  if (start < 0 || fragments[start][0] !== word) return
  for (let n = 6; n >= 2; n--) {
    for (let i = Math.max(0, start - n + 1); i <= start && i + n <= fragments.length; i++) {
      const list = fragments.slice(i, i + n).map((m) => m[0])
      const phrase = list.join(' ')
      if (phrase.length > 80 || !source.startsWith(phrase, fragments[i].index)) continue
      const abbr = source.slice(fragments[i].index + phrase.length).match(/^\s*\(([A-Z][\w-]+)\)/)?.[1]
      if (
        terms.includes(phrase.toLowerCase()) ||
        (abbr && initials(phrase, abbr)) ||
        (list.every((v) => /^[A-Z][\w-]+$/.test(v) || /^(of|for|and)$/.test(v)) &&
          !/^(?:This|The|An|Our|These|We|In|As|For|With|From|On|Using|How|What|of|and|for) /.test(
            phrase,
          ) &&
          !/ (of|and|for)$/.test(phrase))
      ) {
        const index = fragments[i].index
        return {
          word: phrase,
          before: source.slice(0, index),
          after: source.slice(index + phrase.length),
        }
      }
    }
  }
}
function initials(phrase: string, abbr: string) {
  const target = abbr.replace(/-/g, '').toLowerCase()
  for (const sep of [/ +/, /[ -]+/]) {
    const words = phrase.toLowerCase().split(sep)
    for (const parts of [words, words.filter((w) => !['of', 'the', 'and', 'for', 'in'].includes(w))]) {
      if (parts.map((w) => w[0]).join('') === target && parts[0] === words[0]) return true
    }
  }
  return false
}
export const acronym = (s: string) => /^(?=.*[A-Z].*[A-Z])[A-Z][\w-]{1,12}$/.test(s)
export function definition(text: string, word: string, occurrence?: number) {
  if (!acronym(word)) return
  const pat = new RegExp(
    '\\b([a-zA-Z][a-zA-Z0-9 -]{1,110}?)\\s*[(（]' +
      word +
      '[)）]|\\b' +
      word +
      '\\s*[(（]([a-zA-Z][a-zA-Z0-9 -]{1,90})[)）]',
    'g',
  )
  for (const match of text.matchAll(pat)) {
    if (occurrence !== undefined) {
      const where = match[1] ? match.index + match[0].length - word.length - 1 : match.index
      if (where !== occurrence) continue
    }
    const parts = (match[1] || match[2]).trim().split(/ +/)
    for (let n = 2; n <= Math.min(10, parts.length); n++) {
      const term = parts.slice(-n).join(' ')
      if (!initials(term, word)) continue
      const at = match.index + match[0].lastIndexOf(term)
      const lead =
        text
          .slice(0, at)
          .split(/(?<=[.!?。？！])\s*/)
          .at(-1) || ''
      return { term, sentence: lead + text.slice(at).split(/(?<=[.!?。？！])(?:\s|$)/)[0] }
    }
  }
}
const relations: Record<string, string[]> = {
  moe: ['Router', 'Expert', 'Top-K', 'Load Balancing'],
  router: ['Expert', 'Top-K', 'MoE'],
  expert: ['Router', 'MoE'],
  'top-k': ['Router', 'Expert'],
  mla: ['KV Cache', 'Attention', 'Embedding'],
  dsa: ['Attention', 'Top-K'],
  attention: ['Transformer', 'Embedding', 'Softmax'],
  transformer: ['Attention', 'Embedding', 'Token'],
  llm: ['Token', 'Transformer', 'Inference'],
}
export function related(word: string, text: string) {
  const values = relations[word.toLowerCase()] || []
  return [
    ...new Set([
      ...values,
      ...(text.match(/\b(?:KV [Cc]ache|[A-Z][a-zA-Z]{2,}(?:-[A-Za-z0-9]+)*|[A-Z]{2,})(?![\w-])/g) || []),
    ]),
  ]
    .filter((w) => w.toLowerCase() !== word.toLowerCase())
    .slice(0, 6)
}
