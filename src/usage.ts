import type { PageState } from './shared.ts'

// Length heuristic for successful replies that omit usage. This does not include
// hidden reasoning, images or tokenization overhead specific to a provider.
export function estimateText(text: string) {
  let ascii = 0,
    other = 0
  for (const c of text)
    if (c.codePointAt(0)! < 128) ascii++
    else other++
  return Math.ceil(ascii / 4 + other)
}
export function duration(ms: number) {
  if (!(ms > 0)) return '—'
  if (ms < 1000) return Math.max(1, Math.round(ms)) + ' ms'
  if (ms < 60000) return (ms / 1000).toFixed(ms < 10000 ? 2 : 1) + ' s'
  return Math.floor(ms / 60000) + ' 分 ' + Math.floor((ms % 60000) / 1000) + ' 秒'
}
export function hitRate(s: Pick<PageState, 'lookups' | 'cacheHits'>) {
  return s.lookups
    ? (((s.cacheHits || 0) / s.lookups) * 100).toLocaleString('zh-CN', { maximumFractionDigits: 1 }) +
        '%'
    : '—'
}
export function tokenLabel(s: PageState) {
  if (s.tokens) return s.tokens.toLocaleString() + ' tokens' + (s.estimated ? ' + 估算' : '')
  if (s.estimated) return '约 ' + s.estimated.toLocaleString() + ' tokens'
  if (s.cacheHits) return '缓存命中 ' + s.cacheHits.toLocaleString() + ' 段'
  return ''
}
