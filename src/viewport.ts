// Track vertical reading direction, and defer new work during large jumps.
export class Viewport {
  private y = scrollY
  private time = performance.now()
  private direction = 1
  private speed = 0
  private latency = 0
  private settle = 0
  private timer = 0
  private resume: () => void
  fast = false
  constructor(resume: () => void) {
    this.resume = resume
    window.addEventListener('scroll', this.scroll, { passive: true })
  }
  // One successful uncached model round trip. Cap long-tail latency so a single
  // slow response never causes a full chapter to be requested.
  sample(ms: number) {
    if (!(ms > 0) || !Number.isFinite(ms)) return
    const delay = Math.min(1800, Math.max(120, ms))
    this.latency = this.latency ? this.latency * 0.75 + delay * 0.25 : delay
  }
  private scroll = () => {
    const delta = scrollY - this.y
    if (Math.abs(delta) < 1) return
    const now = performance.now()
    const rate = Math.abs(delta) / Math.max(12, Math.min(140, now - this.time))
    const turn = Math.sign(delta) !== this.direction
    if (rate > 2.2 || Math.abs(delta) > innerHeight * 0.55) this.settle = now + 125
    this.fast = now < this.settle
    this.speed = this.fast ? 0 : turn || !this.speed ? rate : this.speed * 0.6 + rate * 0.4
    this.time = now
    this.y = scrollY
    this.direction = Math.sign(delta)
    window.clearTimeout(this.timer)
    this.timer = window.setTimeout(() => {
      this.speed = 0
      this.fast = false
      this.resume()
    }, 130)
    if (!this.fast) this.resume()
  }
  priority(top: number, bottom: number) {
    const distance = Math.max(-bottom, top - innerHeight, 0)
    if (!distance) return 0
    const ahead = (top >= innerHeight ? 1 : -1) === this.direction
    // Predict travel during the next request, still within the observer margin.
    const reach = ahead ? Math.min(720, innerHeight, 280 + this.speed * (this.latency || 400)) : 150
    return distance <= reach ? (ahead ? 1 : 2) : Infinity
  }
  // Use a real reading block rather than a pixel offset in the document.
  // Measure only around synchronous DOM writes and correct the residual shift
  // after the browser's own scroll anchoring. Never fight a user scroll.
  anchor() {
    if (scrollY < 1 || document.hidden) return
    const x = innerWidth / 2
    const middle = innerHeight * 0.42
    const sample = (y: number) => document.elementFromPoint(x, y)
    let block: Element | null = null
    for (const fraction of [1, 0.8, 1.2, 0.6, 1.4]) {
      const hit = sample(middle * fraction)
      const source = hit?.closest('[data-chengyi-result]')?.parentElement || hit
      block = source?.closest('p,h1,h2,h3,h4,h5,h6,li,td,blockquote,figcaption,[role=heading]') || null
      if (block) break
    }
    if (!block) return
    const top = block.getBoundingClientRect().top
    return () => {
      if (!block?.isConnected) return
      const delta = block.getBoundingClientRect().top - top
      if (Math.abs(delta) > 0.5) window.scrollBy({ top: delta, behavior: 'instant' })
      this.y = scrollY
    }
  }
  stop() {
    clearTimeout(this.timer)
    window.removeEventListener('scroll', this.scroll)
  }
}

// Animate only the original rendering. No text wrappers, layout reads, or
// changes to the page's styles. A quick cache hit never reaches the first frame.
export function shimmer(el: HTMLElement) {
  if (matchMedia('(forced-colors: active)').matches) return
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const band = 'linear-gradient(103deg, #000b 36%, #0008 42%, #000 50%, #0008 58%, #000b 64%)'
  const frame = (position: string) => ({
    maskImage: band,
    maskSize: '260% 100%',
    maskRepeat: 'no-repeat',
    maskPosition: position + ' 0%',
  })
  return el.animate(reduced ? [{ opacity: 0.72 }, { opacity: 0.72 }] : [frame('100%'), frame('0%')], {
    id: 'verso-shimmer',
    delay: 95,
    duration: 1650,
    iterations: Infinity,
    easing: 'linear',
  })
}

// Animate layout only for one isolated paragraph, never for a full page of rows.
export function reveal(view: HTMLElement, out = false, single = false) {
  if (document.hidden || !view.isConnected || matchMedia('(prefers-reduced-motion: reduce)').matches)
    return
  const fold = single && view.dataset.chengyiResult !== 'only'
  const open = fold ? { height: view.offsetHeight + 'px', overflow: 'clip' } : {}
  const closed = {
    opacity: 0,
    transform: 'translateY(-5px)',
    ...(fold ? { height: '0px', overflow: 'clip' } : {}),
  }
  return view
    .animate([closed, open], {
      id: out ? 'verso-hide' : 'verso-show',
      direction: out ? 'reverse' : 'normal',
      duration: out ? 135 : 230,
      easing: 'cubic-bezier(.22,.7,.2,1)',
      fill: out ? 'forwards' : 'none',
    })
    .finished.catch(() => {})
}
