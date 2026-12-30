export type ImageSource = HTMLImageElement | HTMLCanvasElement
export type Bounds = [number, number, number, number]
export type FigureCrop = { region: Bounds; screen: DOMRect; source: string }

export function dimensions(src: ImageSource) {
  return src instanceof HTMLImageElement
    ? [src.naturalWidth, src.naturalHeight]
    : [src.width, src.height]
}

export function sourceKey(src: ImageSource) {
  return src instanceof HTMLImageElement ? src.currentSrc : dimensions(src).join('x')
}

// The painted object can be smaller (contain) or larger (cover) than its CSS box.
export function geometry(src: ImageSource) {
  const [width, height] = dimensions(src)
  if (!width || !height || !src.offsetWidth || !src.offsetHeight) return
  const box = src.getBoundingClientRect()
  const style = getComputedStyle(src)
  const sx = box.width / src.offsetWidth,
    sy = box.height / src.offsetHeight
  const left = box.left + sx * (src.clientLeft + parseFloat(style.paddingLeft))
  const top = box.top + sy * (src.clientTop + parseFloat(style.paddingTop))
  const w = src.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
  const h = src.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom)
  if (w <= 0 || h <= 0 || !sx || !sy) return
  const content = new DOMRect(left, top, w * sx, h * sy)
  if (style.objectFit === 'fill') return { image: content, area: content }
  const contain = Math.min(w / width, h / height)
  const scale =
    style.objectFit === 'cover'
      ? Math.max(w / width, h / height)
      : style.objectFit === 'none'
        ? 1
        : style.objectFit === 'scale-down'
          ? Math.min(1, contain)
          : contain
  const [x, y] = style.objectPosition.split(' ')
  function offset(value: string, space: number) {
    if (value?.endsWith('%')) return (parseFloat(value) * space) / 100
    if (value?.endsWith('px')) return parseFloat(value)
    return space / 2
  }
  const image = new DOMRect(
    left + sx * offset(x, w - width * scale),
    top + sy * offset(y, h - height * scale),
    width * scale * sx,
    height * scale * sy,
  )
  const l = Math.max(content.left, image.left),
    t = Math.max(content.top, image.top)
  return {
    image,
    area: new DOMRect(
      l,
      t,
      Math.min(content.right, image.right) - l,
      Math.min(content.bottom, image.bottom) - t,
    ),
  }
}

export function cropScreen(src: ImageSource, region: Bounds) {
  const image = geometry(src)?.image
  if (!image) return new DOMRect()
  const [x, y, w, h] = region
  return new DOMRect(
    image.x + x * image.width,
    image.y + y * image.height,
    w * image.width,
    h * image.height,
  )
}

function overlay(area: DOMRect) {
  const host = document.createElement('div')
  host.dataset.verseCrop = ''
  host.ariaHidden = 'true'
  host.style.cssText = `all:initial!important;position:fixed!important;left:${area.x}px!important;top:${area.y}px!important;width:${area.width}px!important;height:${area.height}px!important;pointer-events:none!important;overflow:hidden!important;z-index:2147483647!important`
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(`
    div{position:absolute;outline:1px solid #fffc;box-shadow:0 0 0 100vmax #160f194d,inset 0 0 0 1.5px #96304e;border-radius:3px}
    i{position:absolute;translate:-50% -50%;width:7px;height:7px;background:#96304e;border:1.5px solid white;border-radius:50%;box-shadow:0 1px 3px #0004}
    i:nth-child(even){left:100%}i:nth-child(n+3){top:100%}
    @media(prefers-reduced-motion:no-preference){div{animation:appear .1s ease-out}@keyframes appear{from{opacity:0}}}
  `)
  root.adoptedStyleSheets = [sheet]
  const frame = document.createElement('div')
  for (let i = 0; i < 4; i++) frame.append(document.createElement('i'))
  root.append(frame)
  document.documentElement.append(host)
  return { host, frame }
}

// A cancelled Shift gesture can lose its capture before the physical mouse-up.
// Shield that release too, then discard the guard before the next press.
function guardRelease(src: ImageSource, start: PointerEvent, released: boolean) {
  const link = src.closest('a') || src
  const stop = new AbortController()
  const opts = { capture: true, signal: stop.signal }
  window.addEventListener(
    'click',
    (e) => {
      if (e.isTrusted && e.detail && e.target instanceof Node && link.contains(e.target)) {
        e.preventDefault()
        e.stopImmediatePropagation()
        stop.abort()
      }
    },
    opts,
  )
  window.addEventListener('pointerdown', () => stop.abort(), opts)
  // Esc or scroll may cancel while the mouse is still down.
  if (released) setTimeout(() => stop.abort(), 350)
  else
    window.addEventListener(
      'pointerup',
      (e) => {
        if (!e.isTrusted || e.pointerId !== start.pointerId) return
        if (start.shiftKey) {
          e.preventDefault()
          e.stopImmediatePropagation()
        }
        setTimeout(() => stop.abort(), 350)
      },
      opts,
    )
  window.addEventListener('blur', () => stop.abort(), { signal: stop.signal })
}

// While Shift is held, hit-test against an extension surface rather than
// sending the initial down/up events to an image viewer underneath it.
export function installFigureDrag(
  eligible: (src: ImageSource) => boolean,
  hide: () => void,
  read: (src: ImageSource, crop: FigureCrop) => void,
) {
  let shield: { src: ImageSource; host: HTMLElement } | undefined
  let drag: AbortController | undefined
  const shiftMode = () => globalThis.versoResearch.session.figureGesture === 'shift'
  function disarm() {
    shield?.host.remove()
    shield = undefined
  }
  function reset() {
    drag?.abort()
    disarm()
  }
  function arm(el: EventTarget | null) {
    if (
      !chrome.runtime.id ||
      !shiftMode() ||
      drag ||
      shield ||
      !(el instanceof HTMLImageElement || el instanceof HTMLCanvasElement) ||
      !eligible(el)
    )
      return
    const rect = geometry(el)?.area
    if (!rect || rect.width <= 0 || rect.height <= 0) return
    const host = document.createElement('div')
    host.dataset.verseGesture = ''
    host.ariaHidden = 'true'
    host.translate = false
    host.style.cssText = `all:initial!important;position:fixed!important;left:${rect.left}px!important;top:${rect.top}px!important;width:${rect.width}px!important;height:${rect.height}px!important;cursor:crosshair!important;user-select:none!important;pointer-events:auto!important;z-index:2147483647!important`
    host.onpointerleave = () => {
      if (!drag && shield?.host === host) disarm()
    }
    host.onpointerdown = (e) => e.stopPropagation()
    host.onclick = (e) => e.stopPropagation()
    shield = { src: el, host }
    document.documentElement.append(host)
  }
  window.addEventListener(
    'keydown',
    (e) => {
      if (!e.isTrusted || e.repeat || drag) return
      if (e.key === 'Shift' && !e.altKey && !e.metaKey && !e.ctrlKey)
        arm(document.querySelector('img:hover,canvas:hover'))
      else disarm()
    },
    true,
  )
  window.addEventListener(
    'keyup',
    (e) => {
      if (!drag && !e.shiftKey) disarm()
    },
    true,
  )
  window.addEventListener(
    'pointerover',
    (e) => {
      if (
        e.isTrusted &&
        e.pointerType === 'mouse' &&
        !e.buttons &&
        e.shiftKey &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey
      )
        arm(e.target)
    },
    true,
  )
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (
        !chrome.runtime.id ||
        !e.isTrusted ||
        !e.isPrimary ||
        e.button !== 0 ||
        e.buttons !== 1 ||
        e.pointerType !== 'mouse' ||
        e.altKey ||
        e.metaKey ||
        e.ctrlKey ||
        e.shiftKey !== shiftMode()
      )
        return
      const target = shield && e.target === shield.host ? shield.host : undefined
      const src = target ? shield?.src : e.target
      if (!(src instanceof HTMLImageElement || src instanceof HTMLCanvasElement) || !eligible(src))
        return
      if (
        !e.shiftKey &&
        (src.closest('[role=application],[role=slider],[role=button],[draggable=true]') ||
          /^(grab|grabbing|move|crosshair|.*-resize)$/.test(getComputedStyle(src).cursor))
      )
        return
      drag = figureDrag(src, e, hide, (crop) => read(src, crop), target)
      if (!drag) return disarm()
      if (e.shiftKey) {
        e.preventDefault()
        // Cover a fast press before the cursor layer has been painted.
        if (!target) e.stopImmediatePropagation()
      }
      drag.signal.addEventListener(
        'abort',
        () => {
          drag = undefined
          disarm()
        },
        { once: true },
      )
    },
    true,
  )
  for (const event of ['scroll', 'resize', 'pagehide'])
    window.addEventListener(event, reset, { capture: true, passive: true })
  window.addEventListener('blur', reset)
  return reset
}

function figureDrag(
  src: ImageSource,
  start: PointerEvent,
  hide: () => void,
  read: (crop: FigureCrop) => void,
  shield?: HTMLElement,
) {
  const capture = shield ?? src
  const layout = geometry(src)
  if (!layout) return
  const { area, image } = layout
  const x = start.clientX,
    y = start.clientY
  if (x < area.left || x > area.right || y < area.top || y > area.bottom) return
  const source = sourceKey(src)
  const controller = new AbortController()
  const opts = { capture: true, signal: controller.signal }
  let preview: ReturnType<typeof overlay> | undefined
  function cancel(event?: Event) {
    if (controller.signal.aborted) return
    controller.abort(event)
  }
  controller.signal.addEventListener(
    'abort',
    () => {
      preview?.host.remove()
      if (preview || start.shiftKey)
        guardRelease(src, start, controller.signal.reason?.type === 'pointerup')
      if (capture.hasPointerCapture(start.pointerId)) capture.releasePointerCapture(start.pointerId)
    },
    { once: true },
  )
  if (start.shiftKey) capture.setPointerCapture(start.pointerId)
  function draw(e: PointerEvent) {
    const a = Math.max(area.left, Math.min(area.right, e.clientX))
    const b = Math.max(area.top, Math.min(area.bottom, e.clientY))
    const rect = new DOMRect(Math.min(a, x), Math.min(b, y), Math.abs(a - x), Math.abs(b - y))
    if (!preview) {
      if (Math.hypot(e.clientX - x, e.clientY - y) < 6) return
      hide()
      preview = overlay(area)
      if (!start.shiftKey && e.type === 'pointermove' && src.isConnected)
        src.setPointerCapture(start.pointerId)
    }
    preview.frame.style.cssText = `left:${rect.left - area.left}px;top:${rect.top - area.top}px;width:${rect.width}px;height:${rect.height}px`
    return rect
  }
  for (const event of ['dragstart', 'selectstart']) {
    window.addEventListener(
      event,
      (e) => {
        if (e.target === src || (e.target instanceof HTMLAnchorElement && e.target.contains(src)))
          e.preventDefault()
      },
      opts,
    )
  }
  window.addEventListener(
    'pointermove',
    (e) => {
      if (!e.isTrusted || e.pointerId !== start.pointerId) return
      if (e.buttons !== 1 || !src.isConnected) return cancel()
      if (start.shiftKey) e.stopImmediatePropagation()
      draw(e)
    },
    opts,
  )
  window.addEventListener(
    'pointerup',
    (e) => {
      if (!e.isTrusted || e.pointerId !== start.pointerId) return
      if (start.shiftKey) {
        e.preventDefault()
        e.stopImmediatePropagation()
      }
      const rect = draw(e)
      cancel(e)
      if (
        !rect ||
        rect.width < 10 ||
        rect.height < 10 ||
        !src.isConnected ||
        sourceKey(src) !== source ||
        !chrome.runtime.id
      )
        return
      const region: Bounds = [
        (rect.x - image.x) / image.width,
        (rect.y - image.y) / image.height,
        rect.width / image.width,
        rect.height / image.height,
      ]
      const now = cropScreen(src, region)
      if (
        Math.abs(now.x - rect.x) +
          Math.abs(now.y - rect.y) +
          Math.abs(now.width - rect.width) +
          Math.abs(now.height - rect.height) >
        2
      )
        return
      read({ region, screen: rect, source })
    },
    opts,
  )
  for (const event of ['pointercancel', 'pointerdown', 'contextmenu', 'wheel'])
    window.addEventListener(event, cancel, opts)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.key !== 'Shift' || !start.shiftKey) cancel(e)
    },
    opts,
  )
  return controller
}
