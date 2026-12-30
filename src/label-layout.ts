import type { Line } from './regions.ts'

type Box = { x: number; y: number; w: number; h: number }
export type Label = Box & {
  font: number
  vertical: boolean
  badge: boolean
  wrap: boolean
  unchanged: boolean
  text: string
}
export type Penalty = (box: Box, width: number, height: number) => number

// Integral edge map. Long strokes (axes, outlines, connectors and arrowheads)
// stay expensive even if both sides are the same shade. Flat colored fills
// are just as safe as white margins. Build once from the cropped thumbnail.
export function edges(data: Uint8ClampedArray, w: number, h: number): Penalty {
  const stride = w + 1
  const sum = new Uint32Array(stride * (h + 1))
  for (let y = 0; y < h; y++) {
    let count = 0
    for (let x = 0; x < w; x++) {
      const p = (y * w + x) * 4
      for (let c = p; c < p + 3; c++) {
        if (
          (x && Math.abs(data[c] - data[c - 4]) > 38) ||
          (y && Math.abs(data[c] - data[c - 4 * w]) > 38)
        ) {
          count++
          break
        }
      }
      sum[(y + 1) * stride + x + 1] = sum[y * stride + x + 1] + count
    }
  }
  return (r, width, height) => {
    const l = Math.max(0, Math.floor((r.x * w) / width)),
      t = Math.max(0, Math.floor((r.y * h) / height))
    const b = Math.min(h, Math.ceil(((r.y + r.h) * h) / height)),
      right = Math.min(w, Math.ceil(((r.x + r.w) * w) / width))
    if (right <= l || b <= t) return 0
    return sum[b * stride + right] - sum[t * stride + right] - sum[b * stride + l] + sum[t * stride + l]
  }
}
function overlap(a: Box, b: Box, gap = 0) {
  return (
    Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap) *
    Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap)
  )
}

export function arrange(
  rows: Line[],
  width: number,
  height: number,
  measure: (s: string) => number,
  cost: Penalty,
  web = true,
): Label[] {
  const boxes = rows.map((r) => ({
    x: (r.x * width) / 1000,
    y: (r.y * height) / 1000,
    w: (r.w * width) / 1000,
    h: (r.h * height) / 1000,
  }))
  const taken: Box[] = []
  const labels = rows.map((row, i) => {
    const r = boxes[i]
    const text = row.translation
    const unchanged = web && text === row.source
    const vertical = r.h > r.w * 1.85 && row.source.length > 1
    const across = vertical ? r.w : r.h
    const along = vertical ? r.h : r.w
    // Canvas measures one em. Preserve the entire bilingual label, even if it
    // needs an index instead of a tiny or truncated rendering.
    const em = vertical ? Array.from(text).length : measure(text)
    const min = web ? 9 : 10
    let font = Math.min(web ? 20 : 15, Math.floor(across * 0.81))
    const label: Label = { ...r, font, vertical, unchanged, text, badge: false, wrap: false }
    if (unchanged) return label
    if (!vertical && font * em + 2 > along) {
      const pad = Math.min(9, Math.ceil(r.w * 0.18))
      for (const side of [-1, 1]) {
        for (let k = 1; k <= pad; k++) {
          const strip = { x: side < 0 ? r.x - k : r.x + r.w + k - 1, y: r.y, w: 1, h: r.h }
          if (
            strip.x < 0 ||
            strip.x + 1 > width ||
            boxes.some((b) => b !== r && overlap(b, strip, 1)) ||
            taken.some((b) => overlap(b, strip, 1)) ||
            cost(strip, width, height)
          )
            break
          if (side < 0) label.x--
          label.w++
          if (label.w >= em * font + 2) break
        }
      }
    }
    const length = vertical ? along : label.w
    font = Math.min(font, Math.floor((length - 2) / Math.max(0.1, em)))
    if (font < min && !vertical && r.h >= min * 2.4 && /\p{Script=Han}/u.test(text)) {
      const block = Math.min(Math.floor(r.h / 2.4), Math.floor(((length - 3) * 2) / (em + 1)), 16)
      if (block >= min && (text.match(/[\w.-]+/g) || []).every((w) => measure(w) * block < length - 3)) {
        label.wrap = true
        font = block
      }
    }
    label.font = font
    label.badge = font < min || boxes.some((b) => b !== r && overlap(b, label) > 0.5)
    if (!label.badge) taken.push(label)
    return label
  })
  // Anchor indices in nearby free space. Never let a later one consume a
  // previous index's hit area, even if the OCR boxes coincide.
  for (const [i, label] of labels.entries()) {
    if (!label.badge) continue
    const r = boxes[i]
    const d = Math.min(width, height, i >= 99 ? 23 : 18)
    const mx = r.x + (r.w - d) / 2,
      my = r.y + (r.h - d) / 2
    let best = Infinity
    for (let radius = 3; radius <= 3 + 4 * d; radius += d + 2) {
      const left = r.x - d - radius,
        right = r.x + r.w + radius,
        top = r.y - d - radius,
        bottom = r.y + r.h + radius
      for (const [x, y] of [
        [right, my],
        [left, my],
        [mx, top],
        [mx, bottom],
        [right, top],
        [left, bottom],
        [right, bottom],
        [left, top],
      ]) {
        const b = {
          x: Math.max(0, Math.min(width - d, x)),
          y: Math.max(0, Math.min(height - d, y)),
          w: d,
          h: d,
        }
        const score =
          radius +
          cost(b, width, height) * 8 +
          taken.reduce((v, a) => v + overlap(b, a, 2) * 100, 0) +
          boxes.reduce((v, a) => v + overlap(b, a, 1) * 5, 0)
        if (score < best) {
          best = score
          Object.assign(label, b, { font: 10, wrap: false, vertical: false, text: String(i + 1) })
        }
      }
      if (best <= radius + 1 || !d) break
    }
    taken.push(label)
  }
  return labels
}
