// Loaded in the extension's isolated world. Keep the actual node here instead
// of resolving coordinates again after the service worker wakes up.
import { SKIP, HEADING } from './dom.ts'
import { rpc, errorText, siteFor } from './shared.ts'

declare global {
  var versoHold: { target?: HTMLElement; stop: () => void } | undefined
}
function listen() {
  const lifetime = new AbortController()
  const options = { capture: true, passive: true, signal: lifetime.signal }
  let gesture: AbortController | undefined
  let toast: HTMLElement | undefined
  let timeout = 0
  const cancel = () => gesture?.abort()
  const clear = () => {
    clearTimeout(timeout)
    toast?.remove()
    toast = undefined
  }
  function feedback(message: string) {
    clear()
    if (!message) return
    toast = document.createElement('div')
    toast.setAttribute('role', 'status')
    toast.setAttribute('translate', 'no')
    toast.style.cssText =
      'all:initial;position:fixed;bottom:32px;left:50%;transform:translateX(-50%);padding:9px 16px;background:#38272c;color:white;border-radius:10px;font:14px/1.5 system-ui;z-index:2147483647;pointer-events:none'
    toast.textContent = message
    document.documentElement.append(toast)
    timeout = window.setTimeout(clear, 3000)
  }
  const state: NonNullable<typeof globalThis.versoHold> = {
    stop() {
      cancel()
      clear()
      lifetime.abort()
      chrome.runtime.onMessage.removeListener(disable)
      globalThis.versoHold = undefined
    },
  }
  function disable(msg: { action: string; site?: string }) {
    const site = siteFor(location.href)
    if (msg.action === 'disableHold' && (!msg.site || msg.site === site)) state.stop()
  }
  chrome.runtime.onMessage.addListener(disable)
  document.addEventListener(
    'pointerdown',
    (e) => {
      cancel()
      const target = e.target
      if (
        !chrome.runtime.id ||
        !e.isTrusted ||
        !e.isPrimary ||
        e.pointerType !== 'mouse' ||
        e.buttons !== 1 ||
        e.button !== 0 ||
        e.altKey ||
        e.ctrlKey ||
        e.metaKey ||
        e.shiftKey ||
        !(target instanceof HTMLElement) ||
        target.isContentEditable ||
        target.closest(SKIP + ',label,summary,img,[draggable=true]') ||
        document.designMode === 'on' ||
        state.target
      )
        return
      const link = target.closest('a,[role=link]')
      if (link && (!target.closest(HEADING) || !/\p{L}/u.test(link.textContent || ''))) return
      gesture = new AbortController()
      const opt = { ...options, signal: gesture.signal }
      // A link press can preserve a previous selection elsewhere on the page.
      const selected = () => {
        const selection = getSelection()
        return selection && !selection.isCollapsed && selection.containsNode(target, true)
      }
      for (const event of [
        'pointerup',
        'pointercancel',
        'dragstart',
        'contextmenu',
        'scroll',
        'wheel',
        'keydown',
        'visibilitychange',
      ])
        document.addEventListener(event, cancel, opt)
      // A focused link or field can lose focus immediately after pointerdown.
      window.addEventListener('blur', cancel, { signal: gesture.signal })
      window.addEventListener('pagehide', cancel, opt)
      document.addEventListener(
        'selectionchange',
        () => {
          if (selected()) cancel()
        },
        opt,
      )
      document.addEventListener(
        'pointermove',
        (move) => {
          if (move.buttons !== 1 || Math.hypot(move.clientX - e.clientX, move.clientY - e.clientY) > 6)
            cancel()
        },
        opt,
      )
      const timer = window.setTimeout(async () => {
        cancel()
        if (
          selected() ||
          document.hidden ||
          !target.isConnected ||
          document.elementFromPoint(e.clientX, e.clientY) !== target
        )
          return
        // Only a completed hold consumes navigation. A regular click is untouched.
        if (link) {
          const guard = new AbortController()
          const capture = { capture: true, signal: guard.signal }
          window.addEventListener(
            'click',
            (click) => {
              guard.abort()
              if (click.isTrusted && click.target instanceof Node && link.contains(click.target)) {
                click.preventDefault()
                click.stopImmediatePropagation()
              }
            },
            capture,
          )
          window.addEventListener('pointerdown', () => guard.abort(), capture)
          window.addEventListener('pointercancel', () => guard.abort(), capture)
          window.addEventListener('pointerup', () => setTimeout(() => guard.abort(), 350), capture)
          window.addEventListener('blur', () => guard.abort(), { signal: guard.signal })
        }
        state.target = target
        clear()
        try {
          const result = await rpc<string>({ action: 'hold' })
          if (!lifetime.signal.aborted) feedback(result)
        } catch (error) {
          if (!lifetime.signal.aborted) feedback(errorText(error))
        } finally {
          state.target = undefined
        }
      }, 550)
      gesture.signal.addEventListener('abort', () => clearTimeout(timer), { once: true })
    },
    options,
  )
  return state
}
if (document.contentType === 'text/html') globalThis.versoHold ??= listen()
