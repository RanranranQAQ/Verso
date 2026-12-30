// Coordinates in unscaled PDF viewport points, top left origin.
export type Box = { x: number; y: number; w: number; h: number }
export type Run = Box & { text: string }
export type Region = Run & { kind: 'prose' | 'math' | 'figure' | 'table'; runs: Run[]; column: number }
const right = (b: Box) => b.x + b.w
const bottom = (b: Box) => b.y + b.h
function union(a: Box, b: Box) {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y)
  return { x, y, w: Math.max(right(a), right(b)) - x, h: Math.max(bottom(a), bottom(b)) - y }
}
const math = /[=∑∫∏√≈≠∝≤≥∞∂∇±⊗∈∥]|[a-zA-Z]\s*[+×^÷]\s*[a-zA-Z0-9]/
const sortY = (a: Box, b: Box) => a.y - b.y || a.x - b.x
function type(text: string): Region['kind'] {
  if (
    math.test(text) &&
    text
      .replace(/[A-Za-z]{1,2}\b/g, '')
      .split(/\s+/)
      .filter((w) => /[A-Za-z]{3,}/.test(w)).length < 4
  )
    return 'math'
  if (/^(?:\d+[.,]?\d*\s+){2,}/.test(text)) return 'table'
  return 'prose'
}
export function layout(runs: Run[], width: number, figures: Box[] = [], mode = 'auto'): Region[] {
  const rows: Run[][] = []
  for (const r of [...runs].sort((a, b) => bottom(a) - bottom(b) || a.x - b.x)) {
    const prev = rows.at(-1)
    if (prev && Math.abs(bottom(r) - bottom(prev[0])) < Math.max(2.5, Math.min(r.h, prev[0].h) * 0.38))
      prev.push(r)
    else rows.push([r])
  }
  const mid = width / 2
  const bounds = width * 0.018
  // A gutter is evidence of columns only when both sides carry multiple lines of prose.
  const inText = runs.filter((r) => /[a-z]{3,}/i.test(r.text))
  const left = inText.filter((r) => right(r) <= mid && r.x < width * 0.3).length
  const rightCount = inText.filter((r) => r.x >= mid && r.x < width * 0.7).length
  const cross = inText.filter((r) => r.x < mid - bounds && right(r) > mid + bounds).length
  const aligned = rows.filter(
    (row) =>
      row.some((r) => r.x < width * 0.3 && right(r) < mid - 4 && r.text.length > 10) &&
      row.some((r) => r.x > mid + 4 && r.x < width * 0.65 && r.text.length > 10) &&
      !row.some((r) => r.x < mid && right(r) > mid),
  ).length
  const dual =
    mode === 'two' ||
    (mode === 'auto' &&
      Math.min(left, rightCount) >= 2 &&
      (aligned >= 2 || Math.min(left, rightCount) > cross * 1.25))
  const lines: Region[] = []
  for (const row of rows) {
    row.sort((a, b) => a.x - b.x)
    const crossing = row.some((r) => r.x < mid - 1 && right(r) > mid + 1)
    const isTable = row.length >= 3 && row.filter((r) => /^[+−-]?\d/.test(r.text)).length >= 2
    for (const column of dual && !crossing && !isTable ? [1, 2] : [0]) {
      const cells = row.filter((r) => !column || (r.x < mid ? 1 : 2) === column)
      if (!cells.length) continue
      const text = cells
        .map((r, i) => (i && r.x - right(cells[i - 1]) > r.h * 0.14 ? ' ' : '') + r.text)
        .join('')
        .trim()
      const box = cells.reduce<Box>(union, cells[0])
      const kind = isTable ? 'table' : type(text)
      if (text) lines.push({ ...box, text, kind, runs: cells, column })
    }
  }
  for (const f of figures) {
    const column = dual ? (right(f) < mid ? 1 : f.x > mid ? 2 : 0) : 0
    const inner = lines.filter(
      (l) => l.y + l.h * 0.5 > f.y && l.y + l.h * 0.5 < bottom(f) && l.x < right(f) && right(l) > f.x,
    )
    for (const l of inner) lines.splice(lines.indexOf(l), 1)
    lines.push({
      ...inner.reduce<Box>(union, f),
      kind: inner.length > 2 || inner.some((l) => l.kind === 'table') ? 'table' : 'figure',
      text: inner.map((l) => l.text).join(' '),
      column,
      runs: inner.flatMap((l) => l.runs),
    })
  }
  // Treat spanning captions, figures and tables as barriers between column groups.
  lines.sort(sortY)
  const ordered: Region[] = []
  let pending: Region[] = []
  function flush() {
    ordered.push(...pending.sort((a, b) => a.column - b.column || sortY(a, b)))
    pending = []
  }
  for (const line of lines) {
    if (!line.column) {
      flush()
      ordered.push(line)
    } else pending.push(line)
  }
  flush()
  const result: Region[] = []
  for (const line of ordered) {
    const last = result.at(-1)
    const prev = last?.runs.at(-1)
    if (
      last &&
      prev &&
      last.kind === line.kind &&
      last.column === line.column &&
      line.kind !== 'math' &&
      line.kind !== 'figure' &&
      line.y >= bottom(last) - line.h * 0.45 &&
      line.y - bottom(last) < line.h * 0.72 &&
      Math.abs(prev.h - line.h) < line.h * 0.3 &&
      last.text.length + line.text.length < 2500 &&
      (line.kind === 'table' ||
        (!/[.!?。]$/.test(last.text) &&
          !/^(Figure|Table|Algorithm|Abstract|References)\b/.test(line.text)))
    ) {
      Object.assign(last, union(last, line))
      last.runs.push(...line.runs)
      last.text =
        last.text.endsWith('-') && /^[a-z]/.test(line.text)
          ? last.text.slice(0, -1) + line.text
          : last.text + ' ' + line.text
    } else result.push(line)
  }
  return result
}

// Locate non-text bands, including raster images and vector plots.
export function graphics(pixels: Uint8ClampedArray, w: number, h: number, runs: Run[]): Box[] {
  const mask = new Uint8Array(w * h)
  for (const r of runs)
    for (let y = Math.max(0, Math.floor(r.y) - 2); y < Math.min(h, bottom(r) + 3); y++)
      mask.fill(
        1,
        w * y + Math.max(0, Math.floor(r.x) - 1),
        w * y + Math.min(w, Math.ceil(right(r)) + 1),
      )
  const boxes: Box[] = []
  let current: Box | undefined
  function finish() {
    if (current && current.h >= 19 && current.w >= 28) boxes.push(current)
    current = undefined
  }
  for (let y = 0; y < h; y++) {
    let x0 = w,
      x1 = -1
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!mask[i] && Math.min(pixels[4 * i], pixels[4 * i + 1], pixels[4 * i + 2]) < 236) {
        x0 = Math.min(x0, x)
        x1 = x
      }
    }
    if (current && y - bottom(current) > 8) finish()
    if (x1 >= x0) {
      const row = { x: x0, y, w: x1 - x0 + 1, h: 1 }
      current = current ? union(current, row) : row
    }
  }
  finish()
  return boxes
}

export function protectedLine(text: string) {
  const parts: string[] = []
  const body = text.replace(
    /\$[^$\n]+\$|(?:[a-zA-Zα-ω][\w()α-ω]*\s*(?:=|≠|≈|≤|≥)\s*[a-zA-Zα-ω0-9()²³^_+\-*/]+(?:\s*[+*/-]\s*[\w()]+)*)|\b(?:Figure|Table|Algorithm|Equation)\s*\(?\d+\)?|\[\d+(?:[ ,–-]+\d+)*\]/g,
    (s) => '⟦C' + parts.push(s) + '⟧',
  )
  return { body, parts }
}
