export type Direction = 'high' | 'low' | 'unknown'
export type Score = { value: number; unit: string }

export function score(raw: string): Score | undefined {
  let text = raw
    .trim()
    .replace(/[−–]/g, '-')
    .replace(/％/g, '%')
    .replace(/\s*[*†‡]+$/u, '')
  text = text
    .replace(/\\(?:times|cdot)\s*/g, '×')
    .replace(/[⋅·]/g, '×')
    .replace(/\s*×\s*10\s*\^\s*\{?([+\-]?\d+)\}?/g, 'e$1')
  const match =
    /^([+\-]?(?:\d{1,3}(?:,\d{3})+|\d+|\d*\.\d+)(?:\.\d+)?(?:e[+\-]?\d+)?)\s*(%|[kKmMgGtT]?[bB]|[kKMG]|[muμn]?s|Hz|[kMG]?FLOPs?|×|fps|tokens?\/s|[WJ])?(?:\s*(?:±|\+\/-|\\pm)\s*\d*\.?\d+\s*(%)?)?$/i.exec(
      text,
    )
  if (!match) return
  const value = Number(match[1].replaceAll(',', ''))
  if (!Number.isFinite(value)) return
  return { value, unit: match[2] || match[3] || '' }
}
// Only prettify recognized numeric values. Exports retain source notation.
export function metricText(raw: string) {
  if (!score(raw)) return raw
  return raw
    .replace(/\\pm/g, '±')
    .replace(
      /\s*(?:\\(?:times|cdot)|[×⋅·])\s*10\s*\^\s*\{?([+\-−]?\d+)\}?/g,
      (_, exp: string) =>
        ' × 10' + exp.replace(/./g, (c) => '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻'['0123456789+-−'.indexOf(c)]),
    )
}
export function direction(header: string): Direction {
  const up = /[↑⇧▲]|越大越好/.test(header),
    down = /[↓⇩▼]|越小越好/.test(header)
  if (up || down) return up === down ? 'unknown' : up ? 'high' : 'low'
  const high =
    /\b(?:acc(?:uracy)?|auc|auroc|bleu|f-?1|recall|precision|mAP|iou|miou|rouge(?:-?[l12])?|pass@\d+|win rate|throughput|success rate|psnr|ssim|ndcg|mrr|exact match)\b|准确率|精度|召回率|吞吐量|胜率/i.test(
      header,
    )
  const low =
    /\b(?:loss|error(?: rate)?|ppl|perplexity|wer|cer|latency|rmse|mse|mae|fid|cost|runtime|training time|inference time|memory usage|flops?)\b|损失|困惑度|误差|错误率|延迟|耗时|开销/i.test(
      header,
    )
  return high === low ? 'unknown' : high ? 'high' : 'low'
}
export function ranks(col: (Score | undefined)[], dir: Direction) {
  const valid = col.filter((v) => v !== undefined)
  const values = [...new Set(valid.map((v) => v.value))].sort((a, b) => (dir === 'high' ? b - a : a - b))
  const comparable =
    dir !== 'unknown' && valid.length >= 2 && new Set(valid.map((v) => v.unit)).size === 1
  return col.map((v) =>
    !v || !comparable ? 0 : v.value === values[0] ? 1 : v.value === values[1] ? 2 : 0,
  )
}
export function difference(a: Score | undefined, b: Score | undefined, dir: Direction, header = '') {
  if (!a || !b || a.unit !== b.unit) return
  const change = b.value - a.value
  if (!Number.isFinite(change)) return
  const percent = a.unit === '%' || (!a.unit && /[%％]/.test(header))
  const label =
    (change > 0 ? '+' : '') +
    Number(change.toPrecision(10)) +
    (percent ? ' 个百分点' : a.unit ? ' ' + a.unit : '')
  const trend = !change
    ? '相同'
    : dir === 'unknown'
      ? ''
      : change > 0 === (dir === 'high')
        ? '提升'
        : '下降'
  return { label, trend }
}

type Span<T> = { value: T; rows: number; cols: number }
// Keep the same cell identity across spans, so the reader can highlight
// the printed header even when its logical columns have been flattened.
export function expandRows<T>(rows: Span<T>[][], limit = 100000) {
  const grid = rows.map(() => [] as (T | undefined)[])
  let size = 0
  rows.forEach((row, r) => {
    let col = 0
    for (const cell of row) {
      while (grid[r][col] !== undefined) col++
      const end = Math.min(rows.length, cell.rows === 0 ? rows.length : r + cell.rows)
      size += (end - r) * cell.cols
      if (size > limit || col + cell.cols > 512) throw Error('表格过大，暂时无法分析。')
      for (let y = r; y < end; y++) for (let x = col; x < col + cell.cols; x++) grid[y][x] = cell.value
      col += cell.cols
    }
  })
  return grid
}

export function exportGrid(data: string[][], kind: 'csv' | 'md') {
  if (kind === 'csv')
    return (
      '\ufeff' +
      data
        .map((row) =>
          row
            .map((raw) => {
              const field = /^[\s\u200b\ufeff]*[=+@\-]/.test(raw) && !score(raw) ? "'" + raw : raw
              return '"' + field.replaceAll('"', '""') + '"'
            })
            .join(','),
        )
        .join('\r\n')
    )
  const line = (row: string[]) =>
    '| ' +
    row
      .map((s) =>
        s
          .replaceAll('\\', '\\\\')
          .replaceAll('|', '\\|')
          .replaceAll('<', '&lt;')
          .replaceAll('>', '&gt;')
          .replace(/[\r\n]+/g, ' '),
      )
      .join(' | ') +
    ' |'
  return [line(data[0]), line(data[0].map(() => '---')), ...data.slice(1).map(line)].join('\n')
}
