import { geometry, sourceKey, type Bounds, type FigureCrop, type ImageSource } from './figure-drag.ts'

// The frame is a fixed sibling of the dialog in its shadow tree. Only its
// interior and grips participate in hit testing. Both hide for screen capture.
export const regionStyle = `
.figure-region{position:fixed;cursor:move;touch-action:none;user-select:none;box-shadow:inset 0 0 0 1.5px #96304e,0 0 0 1px #ffffffe6,0 1px 4px #35122226;border-radius:3px}
.figure-region:hover,.figure-region.editing{background:#96304e09}
.figure-region.full{box-shadow:none;pointer-events:none;background:transparent;cursor:auto}
.figure-region .clip{position:absolute;inset:0;overflow:clip;pointer-events:none}
.figure-labels{position:absolute;--accent:#96304e;--paper:#fffefc;--ink:#242121;--line:transparent}
.figure-labels button{pointer-events:auto;font:550 14px/1.12 system-ui}
.figure-region.editing .clip{visibility:hidden}
.figure-region i{position:absolute;z-index:1;display:grid;place-items:center;translate:-50% -50%;width:15px;height:15px}
.figure-region i::after{content:"";width:8px;height:8px;border:1.5px solid white;box-shadow:0 1px 3px #0005;background:#96304e;border-radius:10px}
.figure-region .horizontal{width:calc(100% - 14px);height:10px}
.figure-region .vertical{height:calc(100% - 14px);width:10px}
.figure-region .horizontal::after{width:min(19px,100%);height:6px}
.figure-region .vertical::after{height:min(19px,100%);width:6px}
.figure-region i:hover::after{scale:1.2}
.figure-region.compact i{width:8px;height:8px}
.figure-region.compact :is(.horizontal,.vertical){display:none}
.figure-region.editing ~ section{opacity:.36;pointer-events:none}
@media(prefers-reduced-motion:no-preference){
.figure-region{transition:background-color .14s}
.figure-region i::after{transition:scale .14s}
}
`

function adjust(
  start: number,
  length: number,
  delta: number,
  low: number,
  high: number,
  edge: number,
  min: number,
) {
  const clamp = (v: number, l: number, h: number) => Math.max(l, Math.min(h, v))
  const end = start + length
  if (edge < 0) {
    const next = clamp(start + delta, low, end - min)
    return [next, end - next]
  }
  if (edge > 0) return [start, clamp(end + delta, start + min, high) - start]
  return [clamp(start + delta, low, high - length), length]
}

export function figureRegion(
  src: ImageSource,
  crop: Pick<FigureCrop, 'region' | 'source'>,
  box: HTMLElement,
  signal: AbortSignal,
  update?: (next: FigureCrop) => void,
) {
  const frame = document.createElement('div')
  frame.className = 'figure-region'
  const clip = document.createElement('div')
  clip.className = 'clip'
  const labels = document.createElement('div')
  labels.className = 'figure-labels'
  clip.append(labels)
  frame.append(clip)
  frame.classList.toggle('full', !update)
  if (update)
    for (const edge of ['n', 's', 'e', 'w', 'nw', 'ne', 'se', 'sw']) {
      const grip = document.createElement('i')
      grip.dataset.edge = edge
      const x = edge.includes('w') ? 0 : edge.includes('e') ? 100 : 50
      const y = edge.includes('n') ? 0 : edge.includes('s') ? 100 : 50
      grip.className = x === 50 ? 'horizontal' : y === 50 ? 'vertical' : ''
      grip.style.cssText = `left:${x}%;top:${y}%;cursor:${edge}-resize`
      frame.append(grip)
    }
  box.before(frame)
  let current = crop.region
  let drag:
    | {
        id: number
        x: number
        y: number
        edge: string
        pin?: HTMLButtonElement
        rect: DOMRect
        draft: Bounds
      }
    | undefined
  const layout = () => (src.isConnected && sourceKey(src) === crop.source ? geometry(src) : undefined)
  function reset() {
    const id = drag?.id
    drag = undefined
    frame.classList.remove('editing')
    frame.style.removeProperty('cursor')
    if (id !== undefined && frame.hasPointerCapture(id)) frame.releasePointerCapture(id)
  }
  let previous = ''
  function place() {
    const g = layout()
    if (!g) {
      if (drag) reset()
      if (!frame.hidden) frame.hidden = true
      return
    }
    const { image, area } = g
    if (
      drag &&
      (drag.rect.x !== image.x ||
        drag.rect.y !== image.y ||
        drag.rect.width !== image.width ||
        drag.rect.height !== image.height)
    )
      reset()
    const [x, y, w, h] = drag?.draft ?? current
    const left = Math.max(area.left, image.x + x * image.width),
      top = Math.max(area.top, image.y + y * image.height)
    const width = Math.min(area.right, image.x + (x + w) * image.width) - left,
      height = Math.min(area.bottom, image.y + (y + h) * image.height) - top
    const hidden = width <= 0 || height <= 0
    if (frame.hidden !== hidden) frame.hidden = hidden
    // Keep OCR boxes relative to the actual pixels even when object-fit:cover
    // clips part of the source (or a selected area after a layout change).
    const offsetX = image.x + x * image.width - left,
      offsetY = image.y + y * image.height - top
    const key = [left, top, width, height, offsetX, offsetY, image.width, image.height].join()
    if (key === previous) return
    previous = key
    Object.assign(labels.style, {
      left: offsetX + 'px',
      top: offsetY + 'px',
      width: w * image.width + 'px',
      height: h * image.height + 'px',
    })
    frame.classList.toggle('compact', width < 28 || height < 28)
    Object.assign(frame.style, {
      left: left + 'px',
      top: top + 'px',
      width: width + 'px',
      height: height + 'px',
    })
  }
  let raf = 0
  let last: DOMRect | undefined
  // An article can reflow above the image without a scroll or resize event.
  function track() {
    if (!frame.isConnected || !chrome.runtime.id) {
      frame.remove()
      return
    }
    const r = src.getBoundingClientRect()
    if (
      !last ||
      last.x !== r.x ||
      last.y !== r.y ||
      last.width !== r.width ||
      last.height !== r.height ||
      frame.hidden !== (!src.isConnected || sourceKey(src) !== crop.source)
    ) {
      last = r
      place()
    }
    raf = requestAnimationFrame(track)
  }
  // Whole-image translations can stay on an article after the card is
  // dismissed. Suspend their per-frame layout reads outside the viewport.
  const visibility = !update
    ? new IntersectionObserver(
        ([entry]) => {
          cancelAnimationFrame(raf)
          if (entry.isIntersecting) {
            place()
            track()
          } else frame.hidden = true
        },
        { rootMargin: '100px' },
      )
    : undefined
  if (visibility) visibility.observe(src)
  track()
  const changes = new MutationObserver(place)
  changes.observe(src, {
    attributes: true,
    attributeFilter: ['src', 'style', 'class', 'width', 'height', 'srcset'],
  })
  src.addEventListener('load', place, { signal })
  window.addEventListener('resize', place, { signal })
  signal.addEventListener(
    'abort',
    () => {
      cancelAnimationFrame(raf)
      visibility?.disconnect()
      changes.disconnect()
      reset()
      frame.remove()
    },
    { once: true },
  )
  frame.onclick = (e) => e.stopPropagation()
  if (!update) return labels
  frame.onpointerdown = (e) => {
    if (!e.isTrusted || e.button !== 0 || !e.isPrimary || drag) return
    const g = layout()
    if (!g) return
    e.preventDefault()
    e.stopPropagation()
    const edge = (e.target as HTMLElement).dataset.edge || ''
    const pin = e.target instanceof HTMLButtonElement ? e.target : undefined
    drag = { id: e.pointerId, x: e.clientX, y: e.clientY, edge, pin, rect: g.image, draft: current }
    frame.setPointerCapture(e.pointerId)
    if (edge) frame.style.cursor = edge + '-resize'
  }
  function draw(e: PointerEvent) {
    if (!drag || drag.id !== e.pointerId) return
    e.stopPropagation()
    const g = layout()
    if (!g) return reset()
    const { image: r, area: a } = g
    const { edge } = drag
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (Math.hypot(dx, dy) < 2 && drag.draft === current) return
    frame.classList.add('editing')
    const [x, y, w, h] = current
    const [l, width] = adjust(
      x,
      w,
      dx / r.width,
      (a.left - r.x) / r.width,
      (a.right - r.x) / r.width,
      edge.includes('w') ? -1 : edge.includes('e') ? 1 : 0,
      Math.min(w, 10 / r.width),
    )
    const [t, height] = adjust(
      y,
      h,
      dy / r.height,
      (a.top - r.y) / r.height,
      (a.bottom - r.y) / r.height,
      edge.includes('n') ? -1 : edge.includes('s') ? 1 : 0,
      Math.min(h, 10 / r.height),
    )
    const horizontal = !edge || /[we]/.test(edge),
      vertical = !edge || /[ns]/.test(edge)
    drag.draft = [horizontal ? l : x, vertical ? t : y, horizontal ? width : w, vertical ? height : h]
    place()
  }
  frame.onpointermove = draw
  frame.onpointerup = (e) => {
    draw(e)
    if (!drag || drag.id !== e.pointerId) return
    const { draft, rect, pin } = drag
    reset()
    if (draft === current && pin?.isConnected) pin.click()
    if (draft.some((v, i) => Math.abs(v - current[i]) * (i % 2 ? rect.height : rect.width) >= 1)) {
      current = draft
      const [x, y, w, h] = current
      update({
        source: crop.source,
        region: current,
        screen: new DOMRect(
          rect.x + x * rect.width,
          rect.y + y * rect.height,
          w * rect.width,
          h * rect.height,
        ),
      })
    }
    place()
  }
  function rollback() {
    if (!drag) return
    reset()
    place()
  }
  frame.onpointercancel = frame.onlostpointercapture = rollback
  window.addEventListener('blur', rollback, { signal })
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape' && drag) {
        e.stopImmediatePropagation()
        rollback()
      }
    },
    { signal, capture: true },
  )
  return labels
}
