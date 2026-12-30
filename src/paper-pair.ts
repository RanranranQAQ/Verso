import { answerPoints, retrieve, type Passage } from './retrieval.ts'
export const topics = ['模型架构', '训练方法', '评测条件', '实验结果', '局限性']
const queries = [
  'architecture method approach mechanism encoder decoder 模型架构 方法',
  'training optimizer hardware learning rate 训练 步数',
  'evaluation datasets benchmark setting test set 评测 数据集',
  'results performance accuracy scores improvement 实验结果 性能',
  'limitations failure shortcomings drawbacks future work 局限 不足',
]
// Round-robin across topics so a long introduction cannot use up the context.
export function samplePaper<T extends Passage>(blocks: T[]) {
  const groups = queries.map((q) => retrieve(blocks, q, [], 8))
  const sample = new Set<T>()
  let budget = 10500
  function take(b: T | undefined) {
    if (!b || sample.has(b) || sample.size >= 20 || budget < b.text.length) return
    sample.add(b)
    budget -= b.text.length
  }
  take(blocks.find((b) => /abstract|摘要/i.test(b.heading)) || blocks[0])
  for (let i = 0; i < 8; i++) for (const group of groups) take(group[i])
  if (sample.size < 6)
    for (let i = 1; i <= 6; i++) take(blocks[Math.round(((blocks.length - 1) * i) / 6)])
  return [...sample].sort((a, b) => a.id - b.id)
}
export const payload = (blocks: Passage[]) =>
  blocks.map(({ id, heading, text }) => ({ id, heading, text }))
export type SavedPaper = { title: string; id: string; url: string; blocks: Passage[] }
export type Shelf = { current: string; papers: Pick<SavedPaper, 'title' | 'id'>[] }
export function validatePaper(source: string, id: string, title: string, blocks: Passage[]): SavedPaper {
  if (
    !Array.isArray(blocks) ||
    !blocks.length ||
    blocks.length > 20 ||
    typeof title !== 'string' ||
    !title.trim() ||
    title.length > 180 ||
    JSON.stringify(blocks).length > 24000 ||
    blocks.some(
      (b) =>
        !b ||
        !Number.isSafeInteger(b.id) ||
        b.id <= 0 ||
        typeof b.text !== 'string' ||
        b.text.length > 1300 ||
        typeof b.heading !== 'string' ||
        b.heading.length > 150,
    ) ||
    new Set(blocks.map((b) => b.id)).size !== blocks.length
  )
    throw Error('论文节选无效。')
  const url = new URL(source)
  if (
    !['http:', 'https:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.href.length > 4096
  )
    throw Error('只能加入有网页链接的论文。')
  url.hash = ''
  return { id, title, url: url.href, blocks: payload(blocks) }
}
export function comparison<T extends Passage>(raw: string, a: T[], b: Passage[]) {
  // Never accept another paper's quote even if its paragraph number is identical.
  function side<P extends Passage>(label: string, blocks: P[]) {
    return topics.map((topic) => {
      const prefix = label + '|' + topic + '|'
      const rows = raw
        .split('\n')
        .map((s) => s.trim())
        .filter((s) => s.startsWith(prefix))
        .map((s) => s.slice(prefix.length))
        .join('\n')
      return answerPoints(rows, blocks).find((point) => point.proof.kind === '原文')
    })
  }
  return { a: side('A', a), b: side('B', b) }
}
