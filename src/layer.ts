import { darkSurface } from './theme.ts'
const { surface, add, icon, dismiss } = globalThis.versoUI
const extra = `
section{position:relative;width:380px;overflow:clip}
.inside{display:flex;flex-direction:column;padding:13px 17px 16px;gap:12px;max-height:inherit}
header{gap:4px;margin-right:-6px;flex-shrink:0}
header strong{font:600 14px system-ui;color:var(--accent);margin-right:auto}
.content{overflow:auto;overscroll-behavior:contain;min-height:0}
.content>*+*{margin-top:12px}
small{font:12px/1.6 system-ui;color:var(--dim)}
.actions{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
.primary,button[aria-pressed=true]{color:var(--accent);background:var(--tint)}
.primary:hover{background:var(--accent);color:var(--paper)}
input,textarea{font:14px/1.6 system-ui;width:100%;background:var(--wash);color:var(--ink);border:1px solid var(--line);border-radius:10px;padding:7px 10px}
textarea{resize:vertical}
textarea:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
@media(prefers-reduced-motion:no-preference){
section{transition:height var(--expand),width var(--expand),opacity var(--fade),transform var(--expand)}
}
`
export function layer(
  name: string,
  trigger: Element,
  style = '',
  rect?: DOMRect,
  width = 380,
  pinnable = true,
  preferLeft = false,
) {
  const host = document.createElement('div')
  host.style.cssText =
    'all:initial!important;position:fixed!important;z-index:2147483646!important;display:block!important;inset:auto!important;'
  host.lang = 'zh-CN'
  host.translate = false
  host.dataset.verseLayer = name
  host.toggleAttribute('data-dark', darkSurface(trigger))
  const root = host.attachShadow({ mode: 'closed' })
  const sheet = new CSSStyleSheet()
  sheet.replaceSync(surface + globalThis.versoResearch.css + extra + style)
  root.adoptedStyleSheets = [sheet]
  const box = add(root, 'section')
  box.role = 'dialog'
  box.ariaLabel = name
  box.style.width = width + 'px'
  const wrap = add(box, 'div', '', 'inside')
  const header = add(wrap, 'header')
  const title = add(header, 'strong', name)
  const body = globalThis.versoResearch.scrollBody(wrap, 'content', name)
  const abort = new AbortController()
  const opts = { capture: true, signal: abort.signal }
  document.documentElement.append(host)
  const position = (k: string, v: string) => host.style.setProperty(k, v, 'important')
  let avoidRect = rect
  function place() {
    const up = rect && innerHeight - rect.bottom < 270 && rect.top > innerHeight - rect.bottom
    // A small width adjustment can fit the whole panel in the margin and
    // keep its header stationary when stepping through a diagram.
    const side =
      !rect && avoidRect ? Math.floor(Math.max(avoidRect.left, innerWidth - avoidRect.right) - 28) : 0
    const w = Math.min(innerWidth - 20, width, side >= 400 ? side : width)
    box.style.width = w + 'px'
    const available = rect ? (up ? rect.top : innerHeight - rect.bottom) - 20 : innerHeight - 32
    const height = Math.max(72, Math.min(innerHeight - 20, available))
    const h = Math.min(height, Math.max(rect ? 180 : 260, wrap.offsetHeight + 2))
    const preferred = {
      x: rect ? rect.left : preferLeft ? 18 : innerWidth - w - 18,
      y: rect ? (up ? rect.top - 9 - h : rect.bottom + 9) : 18,
    }
    const at = globalThis.versoResearch.placeCard(host, { width: w, height: h }, preferred, avoidRect)
    const right = !rect && at.x + w / 2 > innerWidth / 2
    const bottom = up || (!rect && at.y + h > innerHeight - 24 && at.y > 24)
    position('left', right ? 'auto' : at.x + 'px')
    position('right', right ? innerWidth - w - at.x + 'px' : 'auto')
    position('top', bottom ? 'auto' : at.y + 'px')
    position('bottom', bottom ? innerHeight - h - at.y + 'px' : 'auto')
    box.style.maxHeight =
      Math.max(72, Math.min(height, bottom ? at.y + h - 10 : innerHeight - at.y - 10)) + 'px'
  }
  place()
  function fit() {
    if (!host.isConnected) return
    const max = parseFloat(box.style.maxHeight)
    wrap.style.maxHeight = max - 2 + 'px'
    box.style.height = (d?.height ? max : Math.min(max, wrap.offsetHeight + 2)) + 'px'
  }
  const d = pinnable ? globalThis.versoResearch.dock(host, box, header, fit) : undefined
  const observer = new ResizeObserver(fit)
  observer.observe(wrap)
  const exit = add(header, 'button', '', 'icon')
  icon(exit, 'close')
  exit.ariaLabel = exit.title = '关闭'
  function close() {
    if (abort.signal.aborted) return
    abort.abort()
    observer.disconnect()
    dismiss(host, box)
  }
  const behavior = { onDismiss: close, onEscape: () => false }
  exit.onclick = () => behavior.onDismiss()
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !box.hidden &&
        globalThis.versoResearch.ownsEscape(e, host) &&
        !root.querySelector(':popover-open')
      ) {
        if (behavior.onEscape()) {
          e.preventDefault()
          return
        }
        behavior.onDismiss()
      }
    },
    opts,
  )
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!box.hidden && !d?.active && e.target !== host) behavior.onDismiss()
    },
    opts,
  )
  window.addEventListener(
    'resize',
    () => {
      if (d?.active) d.place()
      else {
        place()
        fit()
      }
    },
    opts,
  )
  chrome.runtime.onMessage.addListener(stop)
  function stop(m: { action: string }) {
    if (m.action === 'stop' || m.action === 'disableHold') close()
  }
  abort.signal.addEventListener('abort', () => chrome.runtime.onMessage.removeListener(stop))
  function avoid(region: DOMRect) {
    if (rect || d?.active) return
    avoidRect = region
    preferLeft = region.left > innerWidth - region.right
    place()
  }
  return {
    host,
    body,
    wrap,
    box,
    title,
    header,
    exit,
    behavior,
    dock: d,
    close,
    fit,
    avoid,
    signal: abort.signal,
  }
}
