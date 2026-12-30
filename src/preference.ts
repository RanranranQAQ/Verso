import type { Typography } from './shared.ts'
export function typography(t: Typography) {
  const family =
    t.font === 'serif'
      ? '"Songti SC","Noto Serif SC",serif'
      : t.font === 'sans-serif'
        ? '"PingFang SC","Microsoft Yahei",sans-serif'
        : 'inherit'
  return `font-family:${family}!important;opacity:${t.opacity / 100}!important;line-height:${t.line / 100}!important;margin-top:${t.gap / 100}em!important;font-size:${t.size}%!important`
}
export function validType(t: Typography) {
  return (
    t &&
    ['inherit', 'serif', 'sans-serif'].includes(t.font) &&
    [
      [t.size, 80, 150],
      [t.gap, 0, 160],
      [t.line, 120, 240],
      [t.opacity, 50, 100],
    ].every(([n, min, max]) => Number.isInteger(n) && n >= min && n <= max)
  )
}
