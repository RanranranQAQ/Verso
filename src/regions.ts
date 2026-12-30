export function regions(raw: string) {
  return raw
    .split(/\r?\n/)
    .slice(0, 120)
    .flatMap((line) => {
      const [left, top, width, height, source, translation] = line.split('|').map((v) => v.trim())
      const [x, y, w, h] = [left, top, width, height].map(Number)
      if (
        !source ||
        !translation ||
        ![x, y, w, h].every(Number.isFinite) ||
        x < 0 ||
        y < 0 ||
        w <= 0 ||
        h <= 0 ||
        x >= 1000 ||
        y >= 1000
      )
        return []
      return [{ x, y, w: Math.min(1000 - x, w), h: Math.min(1000 - y, h), source, translation }]
    })
}

export type Line = ReturnType<typeof regions>[number]
// A user correction belongs to the exact printed line, not its position in a
// model's list. A different diagram, account, page or OCR box must not inherit it.
export function lineId({ x, y, w, h, source }: Line) {
  return JSON.stringify([x, y, w, h, source])
}
