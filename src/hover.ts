import { align, type Anchor } from './align.ts'

const key = 'verso-paired-reading'
export const hoverStyle = `::highlight(${key}) { background-color: rgba(187,78,105,.21); }`

// Index the actual text nodes, including both sides of inline formatting.
// Preserve UTF-16 offsets while shielding punctuation in code and formulae.
function collect(root: HTMLElement, translation?: HTMLElement) {
  let text = ''
  const nodes: { node: Text; start: number }[] = []
  const links: Anchor[] = []
  function read(parent: Element, fixed: boolean) {
    for (const node of parent.childNodes) {
      if (node instanceof Text) {
        if (!node.length) continue
        nodes.push({ node, start: text.length })
        text += fixed ? '\uFFFC'.repeat(node.length) : node.data.replace(/\s/g, ' ')
      } else if (node instanceof Element && node !== translation) {
        if (
          node.matches(
            'ul,ol,script,style,template,button,textarea,svg,[hidden],[aria-hidden=true],.katex-mathml',
          )
        )
          continue
        const style = getComputedStyle(node)
        if (style.display === 'none' || style.visibility === 'hidden') continue
        if (node instanceof HTMLAnchorElement && node.href) links.push([text.length, node.href])
        if (node.localName === 'br') text += '\n'
        else
          read(
            node,
            fixed || node.matches('code,kbd,samp,sup,sub,math,.katex,.MathJax,mjx-container,.ltx_Math'),
          )
      }
    }
  }
  read(root, false)
  function span(start: number, end: number) {
    while (start < end && /\s/.test(text[start])) start++
    while (end > start && /\s/.test(text[end - 1])) end--
    if (start === end) return
    const a = nodes.findLast((n) => n.start <= start)!
    const b = nodes.findLast((n) => n.start < end)!
    return {
      startContainer: a.node,
      startOffset: start - a.start,
      endContainer: b.node,
      endOffset: end - b.start,
    }
  }
  return { text, links, span }
}

type Pair = [StaticRangeInit, StaticRangeInit]
function groups(el: HTMLElement, view: HTMLElement) {
  const source = collect(el, view)
  const target = collect(view)
  const pairs: Pair[] = []
  let x = 0,
    y = 0
  for (const [i, j] of align(source.text, target.text, source.links, target.links)) {
    const a = source.span(x, i)
    const b = target.span(y, j)
    if (a && b) pairs.push([a, b])
    x = i
    y = j
  }
  return pairs
}

function range(span: StaticRangeInit) {
  const r = new Range()
  r.setStart(span.startContainer, span.startOffset)
  r.setEnd(span.endContainer, span.endOffset)
  return r
}

// Cache only plain boundaries by translation node. Streaming replacements
// and re-rendered paragraphs automatically get a fresh entry. Limit live DOM
// ranges to the paragraph under the pointer, even on infinite-scroll pages.
export class PairedHover {
  private cache = new WeakMap<HTMLElement, Pair[]>()
  private controller = new AbortController()
  private view?: HTMLElement
  private ranges: Range[][] = []
  private active?: Range[]
  private frame = 0
  private event?: PointerEvent
  private views: ReadonlyMap<HTMLElement, HTMLElement>

  constructor(views: ReadonlyMap<HTMLElement, HTMLElement>) {
    this.views = views
    const options = { capture: true, passive: true, signal: this.controller.signal }
    document.addEventListener('pointermove', this.move, options)
    document.addEventListener('pointerdown', this.clear, options)
    document.addEventListener('pointercancel', this.clear, options)
    document.addEventListener(
      'pointerout',
      (e) => {
        if (!e.relatedTarget) this.clear()
      },
      options,
    )
    document.addEventListener('scroll', this.clear, options)
    document.addEventListener('visibilitychange', this.clear, options)
    window.addEventListener('blur', this.clear, options)
    window.addEventListener('pagehide', this.clear, options)
  }
  private move = (e: PointerEvent) => {
    if (e.buttons || e.pointerType === 'touch') return
    this.event = e
    if (!this.frame) this.frame = requestAnimationFrame(this.update)
  }
  private update = () => {
    this.frame = 0
    const { target, clientX: x, clientY: y } = this.event!
    this.event = undefined
    let el = target instanceof Element ? target : null
    while (el && !(el instanceof HTMLElement && this.views.has(el))) el = el.parentElement
    const view = el instanceof HTMLElement && this.views.get(el)
    if (!view || !view.isConnected || !(target instanceof Node)) {
      if (this.view) this.clear()
      return
    }
    if (this.view !== view) {
      this.view = view
      let pairs = this.cache.get(view)
      if (!pairs) {
        pairs = groups(el as HTMLElement, view)
        this.cache.set(view, pairs)
      }
      this.ranges = pairs.map((pair) => pair.map(range))
    }
    const side = view.contains(target) ? 1 : 0
    const hit = (pair: Range[]) => {
      for (const rect of pair[side].getClientRects())
        if (x >= rect.left && x < rect.right && y >= rect.top && y < rect.bottom) return true
      return false
    }
    if (this.active && this.ranges.includes(this.active) && hit(this.active)) return
    const next = this.ranges.find(hit)
    if (next === this.active) return
    this.active = next
    if (this.active) CSS.highlights.set(key, new Highlight(...this.active))
    else CSS.highlights.delete(key)
  }
  private clear = () => {
    if (this.frame) cancelAnimationFrame(this.frame)
    this.frame = 0
    this.event = undefined
    if (this.active) CSS.highlights.delete(key)
    this.active = this.view = undefined
    this.ranges = []
  }
  release(view?: HTMLElement) {
    if (view && this.view === view) this.clear()
  }
  stop() {
    this.controller.abort()
    this.clear()
  }
}
