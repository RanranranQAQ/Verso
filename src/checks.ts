import { marker, validMarkers } from './markers.ts'
import type { Term } from './shared.ts'
import { termForms, termPattern } from './terms.ts'
import { maskLiterals } from './inline.ts'

export type Doubt = {
  kind: '数字' | '单位' | '否定' | '术语'
  source: string
  found: string
  expected?: string
  at?: number
}
const unitMap = new Map<string, string>()
for (const group of [
  ['%', '％', 'percent'],
  ['ms', '毫秒', 'milliseconds', 'millisecond'],
  ['s', '秒', '秒钟', 'seconds', 'second', 'sec'],
  ['min', '分钟', 'minutes', 'minute'],
  ['h', '小时', 'hours', 'hour'],
  ['kg', '千克', '公斤'],
  ['g', '克'],
  ['km', '千米', '公里'],
  ['m', '米'],
  ['cm', '厘米'],
  ['mm', '毫米'],
  ['μs', 'µs', '微秒'],
  ['Hz', '赫兹'],
  ['kHz', '千赫兹'],
  ['MHz', '兆赫兹'],
  ['GHz', '吉赫兹'],
  ['MB', '兆字节'],
  ['GB', '吉字节'],
  ['°C', '℃', '摄氏度'],
  ['×', '倍', 'times'],
])
  for (const u of group) unitMap.set(u, group[0])
const units = new RegExp(
  '^\\s*(' +
    [
      ...unitMap.keys(),
      'ns',
      'GiB',
      'MiB',
      'KiB',
      'TB',
      'KB',
      'kb',
      'Gb',
      'Mb',
      'W',
      'kW',
      'mV',
      'V',
      'dB',
      'fps',
      'FLOPs',
      'Mbps',
      'Gbps',
      'nm',
      'μm',
    ]
      .sort((a, b) => b.length - a.length)
      .join('|') +
    ')(?![a-zA-Z0-9])',
)
const numeric =
  /(?<![a-zA-Z0-9_.])(?:[+−-]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?(?:[eE][+-]?\d+)?|[+−-]?\.\d+)/g
function numbers(s: string) {
  const values = []
  for (const m of s.matchAll(numeric)) {
    const raw = m[0]
    const next = s.slice(m.index + raw.length, m.index + raw.length + 28)
    const unit = units.exec(next)?.[1] || ''
    if (!unit && /^[a-zA-Z_]|^\.\d/.test(next)) continue
    const full = raw + (unit ? next.slice(0, next.indexOf(unit) + unit.length) : '')
    const key = raw
      .replaceAll(',', '')
      .replace('−', '-')
      .replace(/^\+/, '')
      .replace(/^(-?)\./, '$10.')
      .replace(/(\.\d*?)0+(?=e|$)/i, '$1')
      .replace(/\.(?=e|$)/i, '')
      .toLowerCase()
    values.push({ full, key, unit: unitMap.get(unit) || unit, at: m.index })
    if (values.length > 80) break
  }
  return values
}
const remove = (text: string) =>
  maskLiterals(text)
    .replace(marker, (m) => '\uFFFC'.repeat(m.length))
    .replace(/(?:https?:\/\/|www\.)\S+|`[^`\n]*`/g, (m) => ' '.repeat(m.length))
function countChecks(a: string, b: string, issues: Doubt[]) {
  const left = numbers(a),
    right = numbers(b)
  if (left.length > 80 || right.length > 80) return
  // Match equivalent quantities before considering a replacement. Translated lists can change order.
  const unmatched = left.filter((x) => {
    const i = right.findIndex((y) => x.key === y.key && x.unit === y.unit)
    if (i < 0) return true
    right.splice(i, 1)
    return false
  })
  for (const x of [...unmatched]) {
    const i = right.findIndex((y) => x.key === y.key)
    if (
      i < 0 ||
      right.some((y, j) => j !== i && x.key === y.key) ||
      unmatched.some((y) => y !== x && x.key === y.key)
    )
      continue
    const y = right.splice(i, 1)[0]
    unmatched.splice(unmatched.indexOf(x), 1)
    issues.push({ kind: '单位', source: x.full, found: y.full, at: y.at, expected: x.full })
  }
  if (!unmatched.length && !right.length) return
  const summarize = (xs: typeof left) =>
    xs
      .slice(0, 4)
      .map((x) => x.full)
      .join('、') + (xs.length > 4 ? '…' : '')
  const single = unmatched.length === 1 && right.length === 1
  issues.push({
    kind: '数字',
    source: summarize(unmatched) || '未找到对应数字',
    found: summarize(right) || '未找到对应数字',
    ...(single && { at: right[0].at, expected: unmatched[0].full }),
  })
}
const termsCache = new WeakMap<Term[], { rules: Map<string, Term>; pattern: RegExp | null }>()
function termChecks(a: string, b: string, terms: Term[], issues: Doubt[]) {
  if (!terms.length) return
  let list = termsCache.get(terms)
  if (!list) {
    const rules = new Map(termForms(terms).map((t) => [t.source.toLowerCase(), t]))
    list = { rules, pattern: termPattern([...rules.keys()]) }
    termsCache.set(terms, list)
  }
  if (!list.pattern) return
  const seen = new Set<string>()
  for (const m of a.matchAll(list.pattern)) {
    const key = m[0].toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    const term = list.rules.get(key)!
    const expected = term.target || m[0]
    if (/[a-z]/i.test(expected) ? termPattern([expected])!.test(b) : b.includes(expected)) continue
    const alias = term.target
      ? m[0]
      : /^tokens?$/i.test(key)
        ? '词元'
        : /^kv[- ]caches?$/i.test(key)
          ? '键值缓存'
          : ''
    const hits = alias ? [...b.matchAll(termPattern([alias])!)] : []
    const unique = hits.length === 1 ? hits[0] : undefined
    issues.push({
      kind: '术语',
      source: m[0],
      found: unique?.[0] || '未找到约定译法',
      at: unique?.index,
      expected,
    })
    if (issues.length >= 8) break
  }
}
export function inspect(source: string, target: string, terms: Term[]) {
  const issues: Doubt[] = []
  const a = remove(source),
    b = remove(target)
  if (!/[a-z]/i.test(a) || !/[\u3400-\u9fff]/.test(b)) return issues
  countChecks(a, b, issues)
  const no = a
    .replace(/\bnot (?:only|necessarily just|just|merely|less than|more than)\b/gi, '')
    .match(/\b(?:not|no|never|without|neither|cannot|none|nothing)\b|\b\w+n['’]t\b/i)
  const neg = b
    .replace(/不仅|不只|不但|不止|不超过|不少于|不低于|不高于|不断|不同|不等/g, '')
    .match(/不|否|非|无|未|缺乏|没有|没能|难以|免去|无需|禁止|避免|从未|并未|拒绝|而非|省去|零次/)
  if (no && !neg && !/\bno[. ]+\d/i.test(a))
    issues.push({ kind: '否定', source: no[0], found: '请核对否定关系' })
  else if (
    !no &&
    /并非|并未|不会|不能|无法|没有|从未/.test(b) &&
    !/\b(?:fail\w*|unable|impossible|lack\w*|avoid\w*|prevent\w*|unlikely|absen\w*|hardly|rarely|exclude\w*|independent|free)\b/i.test(
      a,
    )
  )
    issues.push({
      kind: '否定',
      source: '未见明确否定',
      found: b.match(/并非|并未|不会|不能|无法|没有|从未/)![0],
    })
  termChecks(a, b, terms, issues)
  return issues.slice(0, 8)
}
export function applyCheck(source: string, target: string, item: Doubt) {
  const { at, found, expected } = item
  if (at === undefined || !expected || target.slice(at, at + found.length) !== found) return
  const before = target.slice(0, at),
    after = target.slice(at + found.length)
  const left = /[\u3400-\u9fff]$/.test(before) && /^[a-z]/i.test(expected) ? ' ' : ''
  const right = /^[\u3400-\u9fff]/.test(after) && /[a-z]$/i.test(expected) ? ' ' : ''
  const next = before + left + expected + right + after
  return next.length <= 18000 && validMarkers(source, next) ? next : undefined
}
