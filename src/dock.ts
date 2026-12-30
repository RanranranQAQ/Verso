const { add, icon } = globalThis.versoUI
export const dockStyle = `
header:has(.pin){cursor:move;touch-action:none}
.pin[aria-pressed=true]{color:var(--accent);background:var(--tint)}
.resize{position:absolute;bottom:1px;right:1px;min-height:15px;min-width:15px;padding:0;cursor:nwse-resize;touch-action:none;opacity:.55}
.resize::after{content:'';width:8px;height:8px;background:repeating-linear-gradient(-45deg,transparent 0 2px,currentColor 2px 3px);clip-path:polygon(100% 0,100% 100%,0 100%)}
.resize:focus-visible{outline-offset:-3px}
@media(prefers-reduced-motion:no-preference){
:host([data-moving]) section,:host([data-moving]) .stage{transition:none!important}
:host([data-docked]) section{transition:opacity var(--fade),width var(--expand),height var(--expand),transform var(--expand)}
}
`
export function dock(host: HTMLElement, box: HTMLElement, header: HTMLElement, fit: () => void) {
  const pin = add(header, 'button', '', 'icon pin')
  icon(pin, 'pin')
  const grip = add(box, 'button', '', 'resize')
  grip.ariaLabel = grip.title = '调整大小 · 方向键微调，双击复位'
  const home = {
    left: host.style.left,
    right: host.style.right,
    top: host.style.top,
    bottom: host.style.bottom,
    width: box.style.width,
    maxHeight: box.style.maxHeight,
  }
  const set = (k: string, v: string) => host.style.setProperty(k, v, 'important')
  let x = 0,
    y = 0,
    w = 0,
    h = 0,
    active = false
  function sync() {
    pin.ariaPressed = String(active)
    pin.ariaLabel = active ? '取消固定' : '固定卡片'
    pin.title = pin.ariaLabel + ' · 方向键移动，双击标题复位'
    host.toggleAttribute('data-docked', active)
    grip.hidden = !active
  }
  function place() {
    if (!active) return
    x = Math.max(8, Math.min(innerWidth - Math.min(w, innerWidth - 20) - 10, x))
    y = Math.max(8, Math.min(innerHeight - Math.min(h || box.offsetHeight, innerHeight - 20) - 10, y))
    // The compact toolbar shares the expanded panel's nearest edge.
    const anchorRight = box.classList.contains('proof') && x + w / 2 > innerWidth / 2
    set('right', anchorRight ? Math.max(10, innerWidth - x - w) + 'px' : 'auto')
    set('left', anchorRight ? 'auto' : x + 'px')
    set('top', y + 'px')
    set('bottom', 'auto')
    box.style.width = Math.min(w, innerWidth - 20) + 'px'
    box.style.maxHeight = Math.min(h || innerHeight, innerHeight - y - 10) + 'px'
    box.style.setProperty('--dock-height', h ? box.style.maxHeight : 'auto')
    fit()
  }
  function activate(side = false) {
    if (active) return
    const rect = box.getBoundingClientRect()
    active = true
    w = box.hasAttribute('data-folded') ? parseFloat(box.style.width) : rect.width
    h = 0
    x = side
      ? innerWidth - w - 18
      : rect.left + (rect.left + rect.width / 2 > innerWidth / 2 ? rect.width - w : 0)
    y = side ? 24 : rect.top
    sync()
    place()
  }
  function reset() {
    active = false
    h = 0
    sync()
    for (const k of ['left', 'right', 'top', 'bottom'] as const) set(k, home[k] || 'auto')
    box.style.width = home.width
    box.style.maxHeight = home.maxHeight
    box.style.removeProperty('--dock-height')
    if (parseFloat(home.left) + box.offsetWidth > innerWidth)
      set('left', Math.max(10, innerWidth - box.offsetWidth - 10) + 'px')
    if (parseFloat(home.top) > innerHeight - 75) set('top', '10px')
    if (parseFloat(home.bottom) > innerHeight - 75) set('bottom', '10px')
    if (parseFloat(home.maxHeight) > innerHeight - 20)
      box.style.maxHeight = Math.max(70, innerHeight - 20) + 'px'
    fit()
  }
  function adjust(resize: boolean, dx: number, dy: number) {
    activate()
    if (resize) {
      w = Math.max(290, Math.min(innerWidth - x - 10, w + dx))
      h = Math.max(175, Math.min(innerHeight - y - 10, (h || box.offsetHeight) + dy))
    } else {
      x += dx
      y += dy
    }
    place()
  }
  pin.onclick = () => (active ? reset() : activate(true))
  function bind(el: HTMLElement, keyboard: HTMLElement, resize: boolean) {
    el.ondblclick = (e) => {
      if (resize || !(e.target as Element).closest('button')) reset()
    }
    el.onpointerdown = (e) => {
      if (e.button || (!resize && (e.target as Element).closest('button'))) return
      let a = e.clientX,
        b = e.clientY
      el.setPointerCapture(e.pointerId)
      el.onpointermove = (ev) => {
        if (ev.pointerId !== e.pointerId || !ev.buttons) return
        if (Math.hypot(ev.clientX - a, ev.clientY - b) < 2) return
        host.dataset.moving = ''
        adjust(resize, ev.clientX - a, ev.clientY - b)
        a = ev.clientX
        b = ev.clientY
      }
      el.onlostpointercapture = () => {
        el.onpointermove = null
        delete host.dataset.moving
      }
    }
    keyboard.onkeydown = (e) => {
      if (e.key === 'Home') {
        e.preventDefault()
        reset()
        return
      }
      if (!e.key.startsWith('Arrow')) return
      e.preventDefault()
      e.stopPropagation()
      adjust(
        resize,
        e.key === 'ArrowLeft' ? -16 : e.key === 'ArrowRight' ? 16 : 0,
        e.key === 'ArrowUp' ? -16 : e.key === 'ArrowDown' ? 16 : 0,
      )
    }
  }
  bind(header, pin, false)
  bind(grip, grip, true)
  sync()
  return {
    place,
    reset,
    activate,
    pin,
    grip,
    get active() {
      return active
    },
    get height() {
      return h
    },
  }
}
