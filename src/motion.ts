// All reading surfaces use the same timeline. Let the browser interpolate a
// reversal from its current frame, including when the user reduces motion.
export const motionStyle = `
section{
 --curve:cubic-bezier(.22,.76,.28,1);
 --open-time:220ms;
 --expand:var(--open-time) var(--curve);
 --return:180ms var(--curve);
 --fade:150ms ease-out;
 --exit:100ms ease-out
}
@media(prefers-reduced-motion:no-preference){
 section{transition:opacity var(--fade),transform var(--expand)}
 section.leaving{transition:opacity var(--exit),transform var(--return)}
}
`

// Wait for the actual local CSS transitions, never descendant animations
// (which may include an infinite progress indicator).
const waiting = new WeakMap<HTMLElement, () => void>()
export function settled(el: HTMLElement, finish: () => void) {
  const transitions = el.getAnimations().filter((a) => a instanceof CSSTransition)
  waiting.set(el, finish)
  const end = () => {
    if (waiting.get(el) !== finish) return
    waiting.delete(el)
    finish()
  }
  if (!transitions.length) end()
  else void Promise.allSettled(transitions.map((a) => a.finished)).then(end)
}

// A click inside a closed shadow root leaves the page selection intact.
// Its retargeted mouseup must not re-open the last lookup or range toolbar.
const surfaces = '[data-verse-dictionary],[data-verse-tools],[data-verse-layer]'
export function fromSurface(e: Event) {
  return (
    e.target instanceof Element &&
    e.target.matches(
      surfaces + ', [data-verse-table],[data-verse-figure],[data-verse-crop],[data-verse-gesture]',
    )
  )
}

// Multiple scripts listen in the capture phase. Resolve the owner once,
// before the first handler can dismiss its host and expose another one.
const owners = new WeakMap<KeyboardEvent, Element | undefined>()
export function ownsEscape(e: KeyboardEvent, host: HTMLElement) {
  if (e.key !== 'Escape' || e.isComposing || e.repeat || e.defaultPrevented) return false
  if (!owners.has(e)) {
    const cards = [...document.querySelectorAll<HTMLElement>(surfaces)].filter(
      (n) => !n.inert && n.offsetHeight,
    )
    const owner =
      cards.find((n) => n === e.target) ||
      cards.findLast((n) => !n.hasAttribute('data-docked')) ||
      cards.at(-1)
    owners.set(e, owner)
  }
  return owners.get(e) === host
}

const nativeGroup = 'focusGroup' in HTMLElement.prototype
export function navigation(nav: HTMLElement) {
  nav.role = 'toolbar'
  nav.setAttribute('focusgroup', 'toolbar wrap')
  const buttons = () => [...nav.querySelectorAll('button')]
  if (!nativeGroup)
    nav.addEventListener('focusin', (e) => {
      for (const b of buttons()) b.tabIndex = b === e.target ? 0 : -1
    })
  nav.onkeydown = (e) => {
    // Chrome 151 handles wrap but leaves Home/End to the surrounding page.
    if (nativeGroup && e.key !== 'Home' && e.key !== 'End') return
    const list = buttons()
    const i = list.indexOf(e.target as HTMLButtonElement)
    if (i < 0 || e.ctrlKey || e.metaKey || e.altKey) return
    const dest = (
      { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: list.length - 1 } as Record<string, number>
    )[e.key]
    if (dest === undefined) return
    e.preventDefault()
    list[(dest + list.length) % list.length].focus({ preventScroll: true })
  }
}
