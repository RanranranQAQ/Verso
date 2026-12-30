type Rect = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
type Size = { width: number; height: number }
type Point = { x: number; y: number }
export function positionCard(
  area: Size,
  size: Size,
  preferred: Point,
  target?: Rect,
  pinned: Rect[] = [],
  pointer?: Point,
) {
  const { width: w, height: h } = size
  const endX = Math.max(10, area.width - w - 10),
    endY = Math.max(10, area.height - h - 10)
  const xs = [preferred.x, 10, endX],
    ys = [preferred.y, 10, endY]
  const obstacles = target ? [target, ...pinned] : pinned
  for (const rect of obstacles) {
    xs.push(rect.left - w - 10, rect.right + 10)
    ys.push(rect.top - h - 10, rect.bottom + 10)
  }
  if (pointer) {
    xs.push(pointer.x - w - 10, pointer.x + 10)
    ys.push(pointer.y - h - 10, pointer.y + 10)
  }
  let best = Infinity,
    answer = preferred
  for (const a of xs)
    for (const b of ys) {
      const x = Math.max(10, Math.min(endX, a)),
        y = Math.max(10, Math.min(endY, b))
      const overlap = (r: Rect) =>
        Math.max(0, Math.min(r.right, x + w + 5) - Math.max(r.left, x - 5)) *
        Math.max(0, Math.min(r.bottom, y + h + 5) - Math.max(r.top, y - 5))
      // Keep the close control usable even when no placement can avoid all text.
      const under =
        pointer &&
        x - 6 < pointer.x &&
        x + w + 6 > pointer.x &&
        y - 6 < pointer.y &&
        y + h + 6 > pointer.y
      const score =
        Math.hypot(x - preferred.x, y - preferred.y) +
        (target ? overlap(target) * 3 : 0) +
        pinned.reduce((n, r) => n + overlap(r) * 6, 0) +
        (under ? 20000 : 0)
      if (score < best) {
        best = score
        answer = { x, y }
      }
      if (!score) return answer
    }
  return answer
}
let last: Point | undefined
export function trackPointer() {
  const remember = (e: PointerEvent) => {
    last = { x: e.clientX, y: e.clientY }
  }
  document.addEventListener('pointerup', remember, true)
  document.addEventListener('pointerover', remember, true)
}
export function placeCard(
  host: HTMLElement,
  size: Size,
  preferred: Point,
  target?: Rect,
  inline = false,
) {
  const pinned = Array.from(
    document.querySelectorAll<HTMLElement>(
      '[data-docked]:is([data-verse-dictionary],[data-verse-tools],[data-verse-layer])',
    ),
  )
    .filter((el) => el !== host && !el.inert)
    .map((el) => el.getBoundingClientRect())
    .filter((r) => r.width && r.height)
  const pointer = inline || host.matches(':hover') ? undefined : last
  return positionCard(
    { width: innerWidth, height: innerHeight },
    size,
    preferred,
    target,
    pinned,
    pointer,
  )
}
