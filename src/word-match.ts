import { termForms } from './terms.ts'
import type { Term } from './shared.ts'

export type Hit = { a: number; b: number; c: number; d: number }
export type Meanings = Map<string, string[]>
export const phrases: Record<string, string[]> = {
  'large language model': ['大语言模型', '大型语言模型'],
  'language model': ['语言模型'],
  'convolutional neural network': ['卷积神经网络'],
  'recurrent neural network': ['循环神经网络'],
  'scaled dot-product attention': ['缩放点积注意力'],
  'dot-product attention': ['点积注意力'],
  'feed-forward network': ['前馈网络', '前馈神经网络'],
  'positional encoding': ['位置编码'],
  'layer normalization': ['层归一化'],
  'machine translation': ['机器翻译'],
  'computational complexity': ['计算复杂度'],
  'sequence length': ['序列长度'],
  'cross entropy': ['交叉熵'],
  'activation function': ['激活函数'],
  'learning algorithm': ['学习算法'],
  'training objective': ['训练目标'],
  perplexity: ['困惑度'],
  regularization: ['正则化'],
  convolution: ['卷积'],
  quantization: ['量化'],
  encoder: ['编码器'],
  decoder: ['解码器'],
  'neural network': ['神经网络'],
  'deep learning': ['深度学习'],
  'machine learning': ['机器学习'],
  'reinforcement learning': ['强化学习'],
  'multi-head latent attention': ['多头潜在注意力', '多头潜注意力'],
  'multi-head attention': ['多头注意力'],
  'self-attention': ['自注意力机制', '自注意力'],
  'attention mechanism': ['注意力机制'],
  'key value cache': ['键值缓存'],
  'gradient descent': ['梯度下降'],
  'policy gradient': ['策略梯度'],
  'learning rate': ['学习率'],
  'mixture of experts': ['混合专家模型', '混合专家'],
  'chain of thought': ['思维链'],
  'fine-tuning': ['微调'],
  'batch size': ['批次大小', '批量大小'],
  'training data': ['训练数据'],
  'training set': ['训练集'],
  'test set': ['测试集'],
  'loss function': ['损失函数'],
  'training cost': ['训练成本'],
  'inference time': ['推理时间'],
  'context window': ['上下文窗口'],
  'attention head': ['注意力头'],
  'standard deviation': ['标准差'],
  'ground truth': ['真实标签', '参考答案'],
  'key dimension': ['键向量维度', '键的维度'],
  'dot product': ['点积'],
  'square root': ['平方根'],
  'ablation study': ['消融实验'],
  'hidden state': ['隐藏状态', '隐状态'],
  'data set': ['数据集'],
  parameter: ['参数'],
  token: ['token'],
  embedding: ['嵌入'],
  dataset: ['数据集'],
  output: ['输出'],
  input: ['输入'],
  query: ['查询'],
  attention: ['注意力机制', '注意力'],
  network: ['网络'],
  memory: ['内存', '记忆'],
  architecture: ['架构'],
  model: ['模型'],
  latency: ['延迟', '时延'],
  throughput: ['吞吐量'],
  method: ['方法'],
  theory: ['理论'],
  training: ['训练'],
  inference: ['推理'],
  accuracy: ['准确率', '精度', '准确度'],
  cost: ['成本', '开销'],
  experiment: ['实验'],
  variance: ['方差'],
  session: ['会话'],
  real: ['真实'],
  replay: ['回放'],
  response: ['回答', '回复', '响应'],
  conversation: ['对话'],
  performance: ['性能', '表现'],
  quality: ['质量'],
  distribution: ['分布'],
  probability: ['概率'],
  efficiency: ['效率'],
  result: ['结果'],
  error: ['误差', '错误'],
  layer: ['层级'],
  algorithm: ['算法'],
  matrix: ['矩阵'],
  transformer: ['Transformer'],
  loss: ['损失'],
  reduce: ['减少', '降低'],
  improve: ['改进', '提高', '提升'],
  increase: ['增加', '提高'],
  propose: ['提出'],
  score: ['打分', '评分', '分数'],
  compare: ['比较', '对比'],
}
const stop =
  /^(?:and|the|are|this|will|did|was|were|one|all|first|that|when|whether|where|which|then|for|from|not|can|could|should|may|would|into|its|has|have|had|they|their|two|any|more|use|used|also|with|our|these|than|other|them|such|each|between|about|using|both|under|over|after|before|does|out|you|your|how|there|some|new|most|only|but|what|through)$/
const tokens = /(?<![\w-])[a-zA-Z][a-zA-Z0-9]*(?:[‐‑-][a-zA-Z0-9]+)*(?![\w-])/g
export function wordsToLookUp(text: string) {
  const words = new Set<string>()
  for (const m of text.matchAll(tokens)) {
    const key = m[0].toLowerCase()
    if (
      key.length >= 3 &&
      key.length <= 48 &&
      !stop.test(key) &&
      !Object.hasOwn(phrases, key) &&
      /^[a-z-]+$/.test(key)
    )
      words.add(key)
    if (words.size >= 36) break
  }
  return [...words]
}
const fold = (s: string) =>
  s
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(/(?<=[a-z])[‐‑-](?=[a-z])/g, ' ')
    .replace(/−/g, '-')
    .replace(/％/g, '%')
function normalized(text: string) {
  const offsets: number[] = []
  const value = fold(text).replace(/\s+|\S/g, (piece, i) => {
    offsets.push(i)
    return /\s/.test(piece) ? ' ' : piece
  })
  offsets.push(text.length)
  return { value, offsets }
}
function unique(text: string, needle: string) {
  let hit = -1
  if (!needle) return -1
  for (let at = text.indexOf(needle); at !== -1; at = text.indexOf(needle, at + 1)) {
    const end = at + needle.length
    if (
      (/\w/.test(needle[0]) && /\w/.test(text[at - 1] || '')) ||
      (/\w/.test(needle.at(-1)!) && /\w/.test(text[end] || ''))
    )
      continue
    if (/^\d/.test(needle) && /[\d.+-]/.test(text[at - 1] || '')) continue
    if (/\d$/.test(needle) && /^(?:\.\d|%)/.test(text.slice(end))) continue
    if (hit !== -1) return -1
    hit = at
  }
  return hit
}
export function wordRules(terms: Term[]) {
  const rules = new Map<string, { choices: string[]; custom: boolean }>()
  for (const [name, list] of Object.entries(phrases)) {
    const key = fold(name)
    rules.set(key, { choices: list, custom: false })
    if (!name.endsWith('s')) rules.set(key + 's', { choices: list, custom: false })
    if (name.endsWith('e')) rules.set(key + 'd', { choices: list, custom: false })
  }
  for (const term of termForms(terms)) {
    const key = fold(term.source.trim())
    const t = term.target.trim()
    const choices = t
      ? term.bilingual
        ? [t + '（' + term.source + '）', t + ' (' + term.source + ')', t]
        : [t]
      : key === 'tokens'
        ? ['tokens', 'token']
        : [term.source]
    rules.set(key, { choices, custom: true })
  }
  return rules
}
export function wordPairs(
  original: string,
  translation: string,
  rules: ReturnType<typeof wordRules>,
  dict?: Meanings,
): Hit[] {
  if (original.length > 3200 || translation.length > 3200) return []
  const { value: src, offsets: left } = normalized(original),
    { value: dst, offsets: right } = normalized(translation)
  const proposals: (Hit & { priority: number })[] = []
  const offer = (key: string, choices: string[], priority: number) => {
    const a = unique(src, key)
    if (a === -1) return
    let target: Hit | undefined
    for (const choice of choices) {
      const name = fold(choice)
      const c = unique(dst, name)
      if (c === -1) continue
      const d = c + name.length
      if (target) {
        if (c >= target.c && d <= target.d) continue
        if (c > target.c || d < target.d) return
      }
      target = { a, b: a + key.length, c, d }
    }
    if (target) proposals.push({ ...target, priority })
  }
  const blocked: [number, number][] = []
  for (const [key, { choices, custom }] of rules)
    if (src.includes(key)) {
      if (custom) {
        const at = unique(src, key)
        if (at >= 0) blocked.push([at, at + key.length])
      }
      offer(key, choices, custom ? 5 : 3)
    }
  for (const m of src.matchAll(tokens)) {
    const key = fold(m[0])
    if (key.length < 2 || stop.test(key) || rules.get(key)?.custom) continue
    if (dst.includes(key)) offer(key, [key], 4)
    const words = dict?.get(m[0].toLowerCase())
    if (words?.length && !rules.has(key)) offer(key, words, 1)
  }
  for (const n of src.matchAll(/(?<![\w.+-])[+-]?\d+(?:\.\d+)?%?(?!\w)/g)) offer(n[0], [n[0]], 4)
  // A longer term owns its component words. When different sources could
  // explain the same target, leave the sentence highlighted instead of guessing.
  const result: Hit[] = []
  const collisions = (x: Hit, y: Hit) => (x.a < y.b && y.a < x.b) || (x.c < y.d && y.c < x.d)
  for (const p of proposals.sort((x, y) => y.priority - x.priority || y.b - y.a - (x.b - x.a))) {
    if (p.priority < 5 && blocked.some(([a, b]) => p.a < b && p.b > a)) continue
    if (result.some((q) => collisions(q, p))) continue
    if (
      proposals.some(
        (q) =>
          q !== p &&
          q.priority === p.priority &&
          collisions(q, p) &&
          !(q.a >= p.a && q.b <= p.b) &&
          !(p.a >= q.a && p.b <= q.b),
      )
    )
      continue
    result.push(p)
    if (result.length >= 80) break
  }
  return result
    .sort((x, y) => x.a - y.a)
    .map(({ a, b, c, d }) => ({ a: left[a], b: left[b], c: right[c], d: right[d] }))
}
