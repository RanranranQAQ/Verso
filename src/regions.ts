const budget = 65536
const encoder = new TextEncoder()
export function regions(raw: string) {
  let bytes = 0,
    count = 0
  return raw.split(/\r?\n/).flatMap((line) => {
    if (!line || count >= 120 || line.length > 2048) return []
    const size = encoder.encode(line).length + 1
    if (bytes + size > budget) return []
    const fields = line.split('|').map((v) => v.trim())
    if (fields.length !== 6 || fields.some((field) => !field)) return []
    const [left, top, width, height, source, translation] = fields
    const [x, y, w, h] = [left, top, width, height].map(Number)
    if (
      ![x, y, w, h].every(Number.isFinite) ||
      x < 0 ||
      y < 0 ||
      w <= 0 ||
      h <= 0 ||
      x >= 1000 ||
      y >= 1000
    )
      return []
    bytes += size
    count++
    return [{ x, y, w: Math.min(1000 - x, w), h: Math.min(1000 - y, h), source, translation }]
  })
}

export type Line = ReturnType<typeof regions>[number]
// A user correction belongs to the exact printed line, not its position in a
// model's list. A different diagram, account, page or OCR box must not inherit it.
export function lineId({ x, y, w, h, source }: Line) {
  return JSON.stringify([x, y, w, h, source])
}
