import { phrases } from './word-match.ts'
import { exactQuote, summaryPoint } from './evidence-data.ts'
import type { Term } from './shared.ts'

export type Passage = { text: string; heading: string; id: number }
const stop = new Set(
  'a an is was were it the to are not what why how when where which who this that on did does has had do from have been be can could would between we their of if or for into and than by as at about paper article study authors work proposed propose used uses use in these they our its here there explain please i me give many much via main any using'.split(
    ' ',
  ),
)
const synonyms: Record<string, string[]> = {
  optimizer: ['优化器', '优化算法'],
  ablation: ['消融'],
  warmup: ['预热', '热身'],
  heads: ['几个头', '多少头', '多少个头', '头数'],
  layers: ['多少层', '几层', '层数'],
  dataset: ['数据集', '语料'],
  limitations: ['局限', '不足', '限制', '缺点'],
  performance: ['表现', '性能'],
  conclusion: ['结论'],
  experiment: ['实验'],
  baseline: ['基线', '基准'],
  evaluation: ['评估', '测评', '评测'],
  benchmark: ['基准'],
  result: ['结果', '得分'],
  improve: ['提升', '改善', '改进'],
  score: ['得分', '分数'],
  time: ['耗时', '时间'],
  hours: ['小时', '多久', '耗时'],
  days: ['天数', '几天', '多久', '耗时'],
  hardware: ['硬件', '设备'],
  parallel: ['并行'],
  embedding: ['嵌入'],
  representation: ['表示'],
  translation: ['翻译'],
  english: ['英语', '英文', '英译'],
  german: ['德语', '德文', '英德'],
  french: ['法语', '法文', '英法'],
  cost: ['开销', '成本'],
  complexity: ['复杂度'],
  loss: ['损失'],
  problem: ['问题'],
  approach: ['方法', '方案'],
  reproducibility: ['复现'],
  dimension: ['维度', '几维'],
  sparse: ['稀疏'],
  key: ['键向量'],
  value: ['值向量'],
  dropout: ['丢弃率'],
  decoding: ['解码'],
  speed: ['速度'],
  compression: ['压缩'],
  cache: ['缓存'],
  compare: ['对比', '比较'],
  recurrent: ['循环'],
  gradient: ['梯度'],
  mechanism: ['机制'],
  formula: ['公式'],
  batch: ['批次'],
  step: ['步数', '多少步'],
  setting: ['设置', '配置'],
  scaling: ['缩放'],
  motivation: ['动机'],
}
const root = (w: string) =>
  /^(gpu|tpu|cpu)s$/.test(w)
    ? w.slice(0, -1)
    : w.length > 4
      ? w.replace(/ies$/, 'y').replace(/(?<!s)s$/, '')
      : w
const tokenize = (s: string) => {
  const tokens = new Set<string>()
  for (const [word] of s.toLowerCase().matchAll(/[a-z]+[\d]*|\d+(?:\.\d+)?|[\p{Script=Han}]+/gu)) {
    if (/\p{Script=Han}/u.test(word)) {
      for (let i = 1; i < word.length; i++) tokens.add(word.slice(i - 1, i + 1))
    } else if (!stop.has(word)) tokens.add(root(word))
  }
  return tokens
}
export function keywords(question: string, terms: Term[] = []) {
  const q = question.toLowerCase()
  const weights = new Map<string, number>()
  const include = (s: string, w: number) => {
    for (const t of tokenize(s)) weights.set(t, Math.max(weights.get(t) || 0, w))
  }
  include(q, 1)
  for (const [name, words] of [...Object.entries(phrases), ...Object.entries(synonyms)]) {
    if (words.some((w) => q.includes(w))) include(name, 1)
  }
  for (const t of terms) if (t.target && q.includes(t.target.toLowerCase())) include(t.source, 1.3)
  return weights
}
const intent = [
  [
    /贡献|做了什么|概括|核心思想|研究什么|解决什么|summary|contribut|main idea|overview/i,
    /abstract|introduction|conclusion|摘要|引言|结论/i,
  ],
  [
    /训练|复现|配置|参数|实验设置|train|hyperparam|replicat/i,
    /train|setup|setting|optimizer|implementation|实验设置|训练|复现/i,
  ],
  [
    /结果|性能|提升|表现|得分|准确|消融|比较|results?|achieve|performance|ablation|accuracy/i,
    /evalua|result|ablation|experimen|性能|结果|评估/i,
  ],
  [
    /方法|架构|设计|原理|模型结构|architecture|method|design/i,
    /method|architecture|approach|design|方法|架构|原理/i,
  ],
  [/不足|局限|限制|limitation|future work/i, /limitation|discussion|future|conclusion|局限|讨论|结论/i],
] as const

// Rank the entire loaded article. Only a small group of matching passages leaves the page.
export function retrieve<T extends Passage>(
  blocks: T[],
  question: string,
  terms: Term[] = [],
  limit = 12,
  budget = 11000,
) {
  const weights = keywords(question, terms)
  const headings = intent.filter(([q]) => q.test(question)).map(([, h]) => h)
  const freq = new Map<string, number>()
  const candidates = blocks.map((block, i) => {
    const body = tokenize(block.text)
    const head = tokenize(block.heading)
    const found: string[] = []
    for (const t of weights.keys())
      if (body.has(t) || head.has(t)) {
        found.push(t)
        freq.set(t, (freq.get(t) || 0) + 1)
      }
    return { i, block, found, body, head, score: 0 }
  })
  const overview = intent[0][0].test(question)
  const english = [...weights.keys()].filter((k) => /[a-z]/.test(k))
  const quoted = [...question.matchAll(/["“「]([^"”」]{2,80})["”」]/g)].map((m) => m[1].toLowerCase())
  for (const c of candidates) {
    const { block, found, body, head } = c
    const direct = found.filter((t) => body.has(t))
    for (const t of found) {
      const rarity = Math.log(1 + (blocks.length + 1) / ((freq.get(t) || 0) + 1))
      c.score += weights.get(t)! * rarity * ((body.has(t) ? 1 : 0) + (head.has(t) ? 0.48 : 0))
    }
    if (quoted.some((q) => block.text.toLowerCase().includes(q))) c.score += 10
    if (direct.length >= 2) c.score *= 1 + Math.min(direct.length - 1, 4) * 0.22
    if (overview && c.i < 2) c.score += 1
    if (headings.some((re) => re.test(block.heading)) && (c.score > 0 || overview || !english.length))
      c.score += overview ? 4 : 1.4
    if (
      c.score &&
      /\d/.test(block.text) &&
      /多少|几[层次步个天]|how (?:many|much)|score|得分|准确率/.test(question)
    )
      c.score += 1.5
  }
  const ranked = candidates.filter((c) => c.score > 0).sort((a, b) => b.score - a.score || a.i - b.i)
  const chosen = new Set<T>()
  function take(c: (typeof candidates)[number] | undefined) {
    if (!c || chosen.has(c.block) || chosen.size >= limit || budget < c.block.text.length) return
    chosen.add(c.block)
    budget -= c.block.text.length
  }
  const seen = new Set<string>()
  for (const c of ranked) {
    if (chosen.size >= Math.min(4, limit) || c.score < ranked[0].score * 0.48) break
    if (!seen.has(c.block.heading)) {
      take(c)
      seen.add(c.block.heading)
    }
  }
  for (const c of ranked) {
    if (chosen.size >= Math.max(1, limit - 3)) break
    take(c)
  }
  for (const c of ranked.slice(0, 3)) {
    for (const d of [1, -1]) {
      const sibling = candidates[c.i + d]
      if (sibling?.block.heading === c.block.heading) take(sibling)
    }
  }
  for (const c of ranked) {
    take(c)
    if (chosen.size === limit) break
  }
  return [...chosen]
}

export function answerPoints<T extends Passage>(raw: string, blocks: T[]) {
  const seen = new Set<string>()
  return raw
    .split(/\r?\n/)
    .flatMap((line) => {
      const p = summaryPoint(line)
      if (!p?.evidence || p.evidence.kind === '未说明' || seen.has(p.claim) || p.claim.length > 450)
        return []
      const block = blocks.find((b) => b.id === p.id)
      if (!block) return []
      const quote = exactQuote(p.evidence.quote, block.text)
      if (!quote) return []
      const nums = (s: string) =>
        s
          .replace(/(?<=\d),(?=\d{3}\b)/g, '')
          .replaceAll('％', '%')
          .replaceAll('−', '-')
          .replace(/(\d)\s+%/g, '$1%')
          .match(/[+-]?\d+(?:\.\d+)?%?/g) || []
      const values = new Set(nums(quote))
      if (nums(p.claim).some((n) => !values.has(n))) return []
      seen.add(p.claim)
      return [{ claim: p.claim, block, proof: { kind: p.evidence.kind, quote } }]
    })
    .slice(0, 6)
}
