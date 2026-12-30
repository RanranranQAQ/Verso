import { termForms } from './terms.ts'
import type { Term } from './shared.ts'

type Row = [phonetic: string, definition: string, base: string]
type Index = Record<string, Row>
export type Entry = {
  word: string
  phonetic: string
  definition: string
  base: string
  custom?: string
  technical?: string
}
const shards = new Map<number, Promise<Index>>()
// Keep the common technical sense alongside the general dictionary entry.
const jargon = new Map(
  Object.entries({
    llm: '大语言模型（Large Language Model），用大量文本训练的语言模型',
    cnn: '卷积神经网络（Convolutional Neural Network），用卷积提取局部特征',
    rnn: '循环神经网络（Recurrent Neural Network），用状态传递序列信息',
    rag: '检索增强生成（Retrieval-Augmented Generation），先检索资料再据此生成回答',
    mlp: '多层感知机（Multilayer Perceptron），由多层全连接神经元构成',
    rl: '强化学习（Reinforcement Learning），通过交互和奖励学习策略',
    'large language model': '大语言模型，用大量文本训练的语言模型',
    transformer: '基于注意力机制的神经网络架构',
    'looped transformer': '循环式 Transformer，重复使用部分网络层的模型架构',
    token: '模型读入或生成文本的基本单位',
    tokenizer: '将文本拆分并编码为 token 的工具',
    inference: '推理，使用训练好的模型生成预测或输出',
    attention: '注意力机制',
    'multi-head latent attention': '多头潜在注意力，通过压缩键和值来减少缓存开销',
    'mixture of experts': '混合专家模型',
    'deepseek sparse attention': 'DeepSeek 稀疏注意力',
    router: '路由器，决定将输入分配给哪些专家',
    expert: '专家网络，处理路由器分配的输入',
    'top-k': '选取得分最高的 K 项',
    'load balancing': '负载均衡，让各个专家分担计算任务',
    moe: '混合专家模型，由路由器选择专家处理输入',
    mla: '多头潜在注意力',
    dsa: 'DeepSeek 稀疏注意力',
    'self-attention': '自注意力机制',
    alignment: '对齐，使模型的行为符合预期目标或偏好',
    embedding: '嵌入，将输入表示为向量',
    prompt: '提示词，提供给模型的输入或指令',
    'reinforcement learning': '强化学习',
    'deep learning': '深度学习',
    'machine learning': '机器学习',
    'chain of thought': '思维链',
    'policy gradient': '策略梯度',
    'kv cache': '键值缓存，保存已计算的注意力键和值以便后续复用',
    'fine-tuning': '微调，在已有模型上继续训练以适应特定任务',
    throughput: '吞吐量，单位时间内处理的数据或请求量',
    latency: '延迟，从发出请求到获得响应的时间',
  }),
)
async function read(index: number): Promise<Index> {
  const response = await fetch(chrome.runtime.getURL('dictionary/' + index + '.bin'))
  if (!response.ok || !response.body) throw Error('词典加载失败')
  return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json()
}
async function find(word: string) {
  let index = 0
  for (const c of word) index = (index * 31 + c.charCodeAt(0)) % 512
  let task = shards.get(index)
  if (!task) {
    if (shards.size >= 12) shards.delete(shards.keys().next().value!)
    task = read(index).catch((e) => {
      shards.delete(index)
      throw e
    })
    shards.set(index, task)
  }
  const data = await task
  return Object.hasOwn(data, word) ? data[word] : undefined
}
export async function lookupWord(input: string, terms: Term[]): Promise<Entry | null> {
  const word = input.toLowerCase().replace(/’/g, "'").trim().replace(/\s+/g, ' ')
  if (!/^[a-z][a-z0-9. '\-]{0,79}$/.test(word) || word.split(' ').length > 6) return null
  const exact = termForms(terms).find((t) => t.source.trim().toLowerCase() === word)
  const custom = exact?.bilingual ? exact.target + '（' + input + '）' : exact?.target
  const row = await find(word)
  const base = row?.[2]?.toLowerCase() || ''
  const lemma = base && base !== word ? await find(base) : undefined
  const technical =
    jargon.get(word) ||
    jargon.get(base) ||
    (word.endsWith('s') ? jargon.get(word.slice(0, -1)) : undefined)
  const definition = row?.[1] || ''
  const extra = lemma && !definition.includes(lemma[1]) ? '\n' + lemma[1] : ''
  return {
    word: input,
    phonetic: row?.[0] || '',
    definition: (definition + extra).slice(0, 1200),
    base: base === word ? '' : base,
    technical,
    custom,
  }
}

// A deliberately conservative subset of the installed dictionary. Each gloss
// still has to occur unambiguously in the visible Chinese sentence.
export function shortGlosses(text: string) {
  const out = new Set<string>()
  for (const row of text.split('\n')) {
    const clean = row.replace(/^(?:[a-z]+\.\s*|\[[^\]]+\]\s*)/, '')
    for (const phrase of clean.split(/[，、,;；]/)) {
      const word = phrase.split(/[（(]/)[0].trim()
      if (/^[\p{Script=Han}]{2,10}$/u.test(word)) out.add(word)
      if (out.size === 16) return [...out]
    }
  }
  return [...out]
}
export async function wordGlosses(words: string[]) {
  if (
    !Array.isArray(words) ||
    words.length > 36 ||
    words.some((w) => typeof w !== 'string' || !/^[a-z-]{3,48}$/.test(w))
  )
    return []
  const result: string[][] = []
  for (let i = 0; i < words.length; i += 6) {
    result.push(
      ...(await Promise.all(
        words.slice(i, i + 6).map(async (word) => {
          const row = await find(word)
          const base = row?.[2]?.toLowerCase()
          const lemma = base && base !== word ? await find(base) : null
          return shortGlosses([row?.[1], lemma?.[1]].filter(Boolean).join('\n'))
        }),
      )),
    )
  }
  return result
}
