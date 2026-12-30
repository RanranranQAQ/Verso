export type Chapter = { title: string; depth: number }
export type Progress = { mode: number; done: string[][] }
export const routes = ['快速了解', '深入理解', '复现实验']

const classes = {
  skip: /^(?:references|bibliography|acknowledg(?:e)?ments?|authors?|contents|table of contents|funding|参考文献|致谢|目录|作者|版权|索引)(?:$|\s|[:：])/i,
  summary: /abstract|overview|summary|摘要|概述|概览/i,
  intro: /introduction|motivation|intuition|引言|介绍|动机|导言|绪论/i,
  end: /conclusion|limitations?|discussion|future work|结论|局限|讨论|展望|总结/i,
  validation: /ablation|variation|analysis|case stud|消融|分析|案例/i,
  data: /data(?:sets?| sets?)?|corpus|corpora|preprocessing|数据|语料|预处理/i,
  setup:
    /setup|settings?|implementation|hardware|hyper.?param|optimiz|regulariz|training tips|learning rate|复现|细节|超参数|硬件|优化器|配置|正则化/i,
  train: /training|pre.?train|fine.?tun|训练|微调/i,
  results: /results?|performance|experiment|evalua|benchmark|accuracy|实验|评估|结果|性能|测评/i,
  method: /method|approach|architecture|framework|techniqu|model|network|算法|架构|机制|方法|模型|结构/i,
  base: /related|background|preliminar|理论|背景|相关工作|预备知识|其他\s*工作/i,
}
type Kind = keyof typeof classes
const plans: Kind[][] = [
  ['summary', 'intro', 'method', 'results', 'end'],
  ['summary', 'intro', 'base', 'method', 'data', 'train', 'setup', 'results', 'validation', 'end'],
  ['data', 'method', 'train', 'setup', 'results', 'validation', 'end'],
]
export function recommend(headings: Chapter[], mode: number) {
  const matches = headings.map(({ title, depth }, index) => {
    const label = title.trim().replace(/^(?:[\d.]+|[A-Z][.)])\s*/, '')
    const kind = (Object.keys(classes) as Kind[]).find((k) => classes[k].test(label))
    return { index, kind, depth, title }
  })
  const eligible = matches.filter(
    (m) =>
      m.kind !== 'skip' &&
      m.title &&
      !(
        m.depth === 1 &&
        !m.index &&
        headings.some((h) => h.depth > 1) &&
        headings.filter((h) => h.depth === 1).length === 1
      ),
  )
  const path: number[] = []
  const push = (i: number) => {
    if (!path.includes(i)) path.push(i)
  }
  const deep = mode === 1
  for (const tag of plans[mode] || plans[0]) {
    const group = eligible.filter((m) => m.kind === tag)
    if (mode === 0 && tag === 'intro' && path.length) continue
    for (const m of group.slice(0, mode === 0 ? 1 : deep ? 4 : tag === 'setup' ? 5 : 2)) {
      push(m.index)
      if (deep && tag === 'method') {
        for (const child of eligible) {
          if (child.index <= m.index) continue
          if (child.depth <= m.depth) break
          if (!child.kind && child.depth === m.depth + 1) push(child.index)
        }
      }
    }
  }
  const limit = [4, 18, 14][mode]
  const fallback = path.length < 2
  if (fallback) {
    path.length = 0
    for (const m of eligible) push(m.index)
    if (path.length > limit)
      return {
        fallback,
        steps: Array.from(
          { length: limit },
          (_, i) => path[Math.round((i * (path.length - 1)) / (limit - 1))],
        ),
      }
  }
  return { fallback, steps: path.length > limit ? [...path.slice(0, limit - 1), path.at(-1)!] : path }
}
export function cleanProgress(value?: Partial<Progress>): Progress {
  const candidate = value?.mode ?? 0
  const mode = Number.isInteger(candidate) && routes[candidate] ? candidate : 0
  const done = routes.map((_, i) => {
    const ids = value?.done?.[i]
    return Array.isArray(ids)
      ? [...new Set(ids.filter((id) => typeof id === 'string' && /^[a-f0-9]{20}$/.test(id)))].slice(
          0,
          18,
        )
      : []
  })
  return { mode, done }
}
