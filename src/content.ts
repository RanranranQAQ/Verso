import type { Extracted } from './dom.ts'
import type { PairedHover } from './hover.ts'
import {
  BATCH_SIZE,
  STREAM_BATCH_SIZE,
  type Block,
  errorText,
  rpc,
  siteFor,
  type Display,
  type PageState,
} from './shared.ts'
const {
  candidate,
  childList,
  extract,
  HEADING,
  measure,
  OWN,
  readingRoots,
  render,
  SKIP,
  updateDisplay,
} = globalThis.versoDOM

function initial(): PageState {
  return {
    active: false,
    error: '',
    translated: 0,
    repaired: 0,
    retried: 0,
    hits: 0,
    requests: 0,
    tokens: 0,
    pending: 0,
    failed: 0,
    scanned: 0,
    scanMs: 0,
    maxScanMs: 0,
    firstMs: 0,
    renderMs: 0,
    peakPending: 0,
    prepareMs: 0,
    cacheMs: 0,
    modelMs: 0,
  }
}
export type Work = {
  el: HTMLElement
  id: number
  input: Extracted
  section?: string
  revision?: string
  legacy?: string
  shimmer?: Animation
  streamed?: boolean
}

const { Viewport, reveal } = globalThis.versoViewport
export class Reader {
  jobs = new globalThis.versoResearch.ReaderJobs(this)
  tools = new globalThis.versoTools(this)
  run = crypto.getRandomValues(new Uint32Array(4)).join('-')
  began = performance.now()
  focus: HTMLElement[] = []
  single = true
  blocked = false
  viewport = new Viewport(() => this.schedule())
  state = { ...initial(), active: true }
  display: Display
  hover?: PairedHover
  removeStyle = globalThis.versoResearch.installStyle()
  near = new Set<HTMLElement>()
  pendingRows = new Map<number, Work>()
  previews = new Map<number, string>()
  streaming: boolean
  connectionVersion: number
  inFlight = new Map<HTMLElement, number>()
  rendered = new Map<HTMLElement, HTMLElement>()
  failed = new Set<HTMLElement>()
  marked = new WeakSet<HTMLElement>()
  sections = new WeakMap<HTMLElement, HTMLElement>()
  firstBatch = STREAM_BATCH_SIZE
  id = 0
  roots = new Set<HTMLElement>()
  iterator?: Generator<void>
  scanTimer = 0
  pumpTimer = 0
  observer = new IntersectionObserver(
    (entries) => {
      if (!this.state.active) return
      for (const entry of entries) {
        const el = entry.target as HTMLElement
        if (
          !entry.isIntersecting ||
          !el.isConnected ||
          this.rendered.has(el) ||
          this.inFlight.has(el) ||
          this.failed.has(el)
        )
          this.near.delete(el)
        else this.near.add(el)
      }
      this.schedule()
    },
    { rootMargin: '730px 0px' },
  )
  mutations = new MutationObserver((records) => {
    const added = new Set<HTMLElement>()
    let checkRemoved = false
    if (this.single) {
      // A changing paragraph must not trigger a new model call.
      for (const rec of records) {
        if (
          rec.type === 'childList' &&
          [...rec.addedNodes, ...rec.removedNodes].every((n) => n instanceof Element && n.matches(OWN))
        )
          continue
        let el = rec.target instanceof HTMLElement ? rec.target : rec.target.parentElement
        if (el?.closest(OWN)) continue
        while (el && !this.marked.has(el)) el = el.parentElement
        if (el) this.release(el)
      }
      return
    }
    if (this.focus.some((root) => !root.isConnected)) {
      this.focus = readingRoots()
      for (const root of this.focus) if (root) added.add(root)
      checkRemoved = true
    }
    for (const rec of records) {
      const parent = rec.target instanceof HTMLElement ? rec.target : rec.target.parentElement
      if (!parent || parent.closest(OWN)) continue
      if (!this.focus.some((root) => root?.contains(parent))) continue
      if (rec.type === 'childList') {
        const nodes = [...rec.addedNodes, ...rec.removedNodes]
        if (nodes.every((n) => n instanceof Element && n.matches(OWN))) continue
        if (rec.removedNodes.length) checkRemoved = true
      }
      let target: HTMLElement | null = parent
      while (target && !this.marked.has(target)) target = target.parentElement
      if (target) {
        this.release(target)
        added.add(target)
      } else if (rec.type === 'characterData' || [...rec.addedNodes].some((n) => n.nodeType === 3)) {
        added.add(parent)
      } else {
        for (const node of rec.addedNodes) if (node instanceof HTMLElement) added.add(node)
      }
    }
    if (checkRemoved) {
      for (const set of [this.rendered, this.near, this.inFlight, this.failed]) {
        for (const el of set.keys()) if (!el.isConnected) this.release(el)
      }
    }
    for (const el of added) if (el.isConnected && !el.closest(SKIP)) this.enqueue(el)
  })
  constructor(display: Display, streaming: boolean, connectionVersion: number) {
    this.connectionVersion = connectionVersion
    this.streaming = streaming
    this.display = display
    this.syncHover()
    document.addEventListener('visibilitychange', this.schedule)
    window.addEventListener('pagehide', this.onPageHide)
  }
  expand(firstBatch: number) {
    if (!this.single) return
    // Keep the run, pending requests, hover index and actual DOM nodes intact.
    this.single = false
    this.firstBatch = firstBatch || STREAM_BATCH_SIZE
    this.blocked = false
    this.state.error = ''
    this.focus = readingRoots()
    this.mutations.observe(document.body, { childList: true, subtree: true, characterData: true })
    for (const root of this.focus) this.enqueue(root)
  }
  async paragraph(el: HTMLElement, input: Extracted) {
    const pending = this.inFlight.get(el)
    if (pending !== undefined) {
      this.jobs.promote(pending)
      return ''
    }
    if (this.rendered.has(el)) {
      const view = this.rendered.get(el)!
      if (view.hidden) {
        const restore = this.viewport.anchor()
        view.hidden = false
        updateDisplay(el, view, this.display, measure(el, this.display))
        restore?.()
        void reveal(view)
      } else {
        await reveal(view, true, this.single && scrollY === 0)
        if (this.rendered.get(el) !== view || !this.state.active) return ''
        const restore = this.viewport.anchor()
        if (this.single) this.release(el)
        else {
          this.hover?.release(view)
          view.hidden = true
          el.removeAttribute('data-chengyi-only')
          for (const a of view.getAnimations()) if (a.id === 'verso-hide') a.cancel()
        }
        restore?.()
      }
      return ''
    }
    this.blocked = false
    this.state.error = ''
    this.failed.delete(el)
    this.marked.add(el)
    if (this.single) this.mutations.observe(el, { childList: true, subtree: true, characterData: true })
    this.near.delete(el)
    this.observer.unobserve(el)
    const id = ++this.id
    this.inFlight.set(el, id)
    await this.jobs.submit([{ el, input, id }], undefined, true)
    if (!this.state.active || !el.isConnected || this.rendered.has(el)) return ''
    return this.state.error || '此段未能翻译，请重新长按'
  }
  retryOne(el: HTMLElement) {
    if (!this.state.active || !el.isConnected || !this.failed.has(el)) return
    const input = extract(el)
    if (input) void this.paragraph(el, input)
  }
  syncHover() {
    if (this.display.hover && this.display.mode === 'dual')
      this.hover ??= new globalThis.versoPaired(
        this.rendered,
        new globalThis.versoResearch.WordHover(() => this.tools.paper.glossary),
      )
    else {
      this.hover?.stop()
      this.hover = undefined
    }
  }
  removeView(el: HTMLElement) {
    const view = this.rendered.get(el)
    this.hover?.release(view)
    view?.remove()
    this.rendered.delete(el)
    this.tools.release(el)
    el.removeAttribute('data-chengyi-only')
  }
  release(el: HTMLElement) {
    if (this.single && this.rendered.has(el) && !this.inFlight.has(el)) this.state.translated--
    this.removeView(el)
    const id = this.inFlight.get(el)
    if (id !== undefined) {
      this.jobs.clear(id)
      if (this.previews.delete(id)) this.state.translated--
      this.pendingRows.get(id)?.shimmer?.cancel()
      this.pendingRows.delete(id)
    }
    this.inFlight.delete(el)
    this.near.delete(el)
    this.failed.delete(el)
    this.marked.delete(el)
    this.observer.unobserve(el)
  }
  *walk(root: HTMLElement): Generator<void> {
    const stack = [root]
    let heading: HTMLElement | undefined
    while (stack.length) {
      const el = stack.pop()!
      this.state.scanned++
      if (el.isConnected && !this.marked.has(el) && !el.matches(SKIP) && !this.tools.paper.skip(el)) {
        if (candidate(el)) {
          if (el.matches(HEADING)) heading = el
          else if (heading) this.sections.set(el, heading)
          this.marked.add(el)
          this.observer.observe(el)
          const list = childList(el)
          if (list) stack.push(list)
        } else {
          for (let child = el.lastElementChild; child; child = child.previousElementSibling) {
            if (child instanceof HTMLElement) stack.push(child)
          }
        }
      }
      yield
    }
  }
  enqueue(root: HTMLElement) {
    this.roots.add(root)
    if (!this.scanTimer) this.scanTimer = window.setTimeout(this.scan, 0)
  }
  scan = () => {
    this.scanTimer = 0
    const start = performance.now()
    do {
      if (!this.iterator) {
        const root = this.roots.values().next().value
        if (!root) break
        this.roots.delete(root)
        this.iterator = this.walk(root)
      }
      if (this.iterator.next().done) this.iterator = undefined
    } while (performance.now() - start < 4)
    const ms = performance.now() - start
    this.state.scanMs += ms
    this.state.maxScanMs = Math.max(this.state.maxScanMs, ms)
    if (this.iterator || this.roots.size) this.scanTimer = window.setTimeout(this.scan, 0)
  }
  schedule = () => {
    if (
      !this.state.active ||
      this.blocked ||
      this.viewport.fast ||
      document.hidden ||
      this.pumpTimer ||
      this.state.pending >= 3 ||
      !this.near.size
    )
      return
    // Fill the next free model slot without a fixed delay between batches.
    this.pumpTimer = window.setTimeout(this.pump, 0)
  }
  pump = () => {
    this.pumpTimer = 0
    if (!this.state.active || this.blocked || this.viewport.fast || document.hidden) return
    const began = performance.now()
    const work: Work[] = []
    const headings = new Map<HTMLElement, string>()
    let length = 0
    const ordered = [...this.near.keys()]
      .map((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        const distance = this.viewport.priority(top, bottom)
        return { el, top, distance }
      })
      .filter((item) => Number.isFinite(item.distance))
      .sort((a, b) => {
        if (a.distance !== b.distance) return a.distance - b.distance
        if (!this.streaming) return a.top - b.top
        return a.el === b.el
          ? 0
          : a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING
            ? -1
            : 1
      })
    for (const { el, distance } of ordered) {
      // Keep capacity available for visible text as the reader scrolls.
      if (distance && !work.length && this.state.pending) break
      if (
        work.length >= (this.streaming ? this.firstBatch : BATCH_SIZE) ||
        (work.length && performance.now() - began > 4)
      )
        break
      if (!this.streaming && work.length && distance && !this.state.translated && !this.state.pending)
        break
      if (
        !el.isConnected ||
        !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) ||
        el.closest(SKIP)
      ) {
        this.near.delete(el)
        continue
      }
      const input = extract(el)
      if (work.length && input && length + input.text.length > (this.streaming ? 6000 : 2600)) break
      this.near.delete(el)
      this.observer.unobserve(el)
      if (!input) continue
      const heading = this.sections.get(el)
      if (
        heading?.isConnected &&
        !headings.has(heading) &&
        !heading.closest(SKIP) &&
        heading.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })
      ) {
        const context = extract(heading)
          ?.text.replace(/⟦[^⟧]+⟧/g, '')
          .trim()
          .slice(0, 100)
        if (context && context !== document.title) headings.set(heading, context)
      }
      this.inFlight.set(el, ++this.id)
      work.push({ el, id: this.id, input, section: heading && headings.get(heading) })
      length += input.text.length
    }
    this.state.prepareMs += performance.now() - began
    if (work.length) {
      this.firstBatch = STREAM_BATCH_SIZE
      void this.submit(work)
      this.schedule()
    }
  }
  // Keep previews tied to the original document, session and extracted nodes.
  // Only the final, fully validated response can populate the persistent cache.
  preview(run: string, rows: Block[]) {
    if (run !== this.run || !this.state.active) return
    const began = performance.now()
    const restore = this.viewport.anchor()
    for (const { id, text, prior } of rows) {
      const row = this.pendingRows.get(id)
      if (!row || this.previews.has(id) || !row.el.isConnected || this.inFlight.get(row.el) !== id)
        continue
      row.shimmer?.cancel()
      if (prior) globalThis.versoResearch.revisions.saved(row, text, prior)
      this.show(row, text)
      this.previews.set(id, text)
    }
    restore?.()
    this.state.renderMs += performance.now() - began
  }
  show(row: Work, text: string, size = measure(row.el, this.display)) {
    const view = render(row.el, row.input, text, this.display, size)
    this.rendered.set(row.el, view)
    this.tools.sources.set(row.el, row)
    globalThis.versoResearch.revisions.record(this, row, view, text)
    globalThis.versoResearch.session.shown(row.el, view)
    if (!row.streamed) void reveal(view, false, this.single && scrollY === 0)
    row.streamed = false
    if (!this.state.translated++ && !this.state.firstMs)
      this.state.firstMs = performance.now() - this.began
  }
  complete(work: Work[], translations: Block[]) {
    const began = performance.now()
    const restore = this.viewport.anchor()
    const updates: { row: Work; text: string }[] = []
    for (const row of work) {
      const { id, el } = row
      this.pendingRows.delete(id)
      const prior = this.previews.get(id)
      this.previews.delete(id)
      if (this.inFlight.get(el) !== id) continue
      this.inFlight.delete(el)
      const value = translations.find((b) => b.id === id)
      const text = value?.text
      if (value?.legacy) row.legacy = value.legacy
      if (value?.prior) globalThis.versoResearch.revisions.saved(row, value.text, value.prior)
      if (prior) {
        if (prior === text && el.isConnected) continue
        this.removeView(el)
        this.state.translated--
      }
      if (!el.isConnected) continue
      if (!text) this.failed.add(el)
      else updates.push({ row, text })
    }
    const sizes = updates.map(({ row }) => measure(row.el, this.display))
    updates.forEach(({ row, text }, i) => this.show(row, text, sizes[i]))
    restore?.()
    this.state.renderMs += performance.now() - began
  }
  submit(work: Work[], refresh?: 'retry' | 'refine' | 'terms') {
    return this.jobs.submit(work, refresh)
  }
  retry() {
    this.blocked = false
    this.state.error = ''
    if (this.single) {
      for (const el of [...this.failed]) {
        if (!el.isConnected || el.closest(SKIP)) {
          this.release(el)
          continue
        }
        const input = extract(el)
        if (input) void this.paragraph(el, input)
      }
      return
    }
    for (const el of this.failed) this.observer.observe(el)
    this.failed.clear()
    this.schedule()
  }
  setDisplay(display: Partial<Display>) {
    const prev = this.display
    this.display = { ...prev, ...display }
    globalThis.versoResearch.session.changed()
    this.syncHover()
    if (prev.mode === this.display.mode && prev.appearance === this.display.appearance) return
    // Read all font metrics before writing styles, so mode changes need one layout pass.
    const restore = this.viewport.anchor()
    const changes = Array.from(
      [...this.rendered].filter(([, view]) => !view.hidden),
      ([el, view]) => ({
        el,
        view,
        size: measure(el, this.display),
      }),
    )
    this.jobs.display()
    for (const { el, view, size } of changes) updateDisplay(el, view, this.display, size)
    restore?.()
  }
  onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) this.stop()
  }
  async stop(animate = false) {
    this.state.active = false
    this.hover?.stop()
    globalThis.versoResearch.session.stop(this, animate)
    this.tools.stop()
    this.mutations.disconnect()
    this.observer.disconnect()
    this.viewport.stop()
    this.jobs.stop()
    document.removeEventListener('visibilitychange', this.schedule)
    window.removeEventListener('pagehide', this.onPageHide)
    clearTimeout(this.scanTimer)
    clearTimeout(this.pumpTimer)
    this.roots.clear()
    for (const row of this.pendingRows.values()) row.shimmer?.cancel()
    this.pendingRows.clear()
    this.previews.clear()
    this.iterator = undefined
    if (this.state.pending || this.tools.busy.size)
      void rpc({ action: 'cancel', run: this.run }).catch(() => {})
    if (animate && !document.hidden) {
      const visible = [...this.rendered.values()].filter((view) => {
        const { top, bottom } = view.getBoundingClientRect()
        return top < innerHeight && bottom > 0
      })
      await Promise.race([
        Promise.all(visible.map((view) => reveal(view, true))),
        new Promise((resolve) => setTimeout(resolve, 220)),
      ])
    }
    const restore = this.viewport.anchor()
    for (const [el, view] of this.rendered) {
      view.remove()
      el.removeAttribute('data-chengyi-only')
    }
    this.removeStyle()
    restore?.()
  }
}

function install() {
  let reader: Reader | undefined
  let closing: Promise<void> | undefined
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.site && msg.site !== siteFor(location.href)) {
      reply({ error: '页面地址已改变，请重试' })
      return
    }
    if (closing && msg.action === 'status') {
      closing.then(() => reply(initial()))
      return true
    }
    if (msg.action === 'paragraph') {
      let el = globalThis.versoHold?.target
      if (!el?.isConnected || el.closest(SKIP) || el.isContentEditable) {
        reply('无法翻译此处内容')
        return
      }
      const title = el.closest<HTMLElement>(HEADING)
      if (title && candidate(title)) el = title
      else while (el && !candidate(el)) el = el.parentElement ?? undefined
      if (!el || !el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) {
        reply('请长按标题文字或正文段落')
        return
      }
      const input = extract(el)
      if (!input) {
        reply('此段无需翻译或不支持翻译')
        return
      }
      reader ??= new Reader(msg.display, msg.engine === 'chatgpt', msg.connectionVersion)
      if (!reader.state.translated) reader.tools.paper.init(msg.terms)
      void globalThis.versoResearch.session.start(reader, extract, false)
      reader.paragraph(el, input).then(
        (s) => {
          globalThis.versoResearch.session.changed()
          reply(s)
        },
        (e) => reply(errorText(e)),
      )
      return true
    }
    if (msg.action === 'start' || msg.action === 'resume') {
      if (document.contentType !== 'text/html' || !document.body) {
        reply({ error: '仅支持 HTML 网页' })
        return
      }
      reader ??= new Reader(msg.display, msg.engine === 'chatgpt', msg.connectionVersion)
      reader.tools.paper.init(msg.terms)
      void globalThis.versoResearch.session.start(reader, extract, msg.action === 'resume')
      if (msg.action === 'start' || msg.full) reader.expand(msg.firstBatch)
    }
    if (msg.action === 'partial') {
      reader?.preview(msg.run, msg.translations)
      reply()
      return
    }
    if (msg.action === 'display') reader?.setDisplay(msg.display)
    if (msg.action === 'glossary' && reader) void reader.tools.paper.change(reader).catch(() => {})
    if (msg.action === 'retry') reader?.retry()
    if (msg.action === 'stop' && reader) {
      const previous = reader
      reader = undefined
      closing = previous.stop(msg.animate).then(() => {
        closing = undefined
        reply(initial())
      })
      return true
    }
    reply(
      reader
        ? {
            ...reader.state,
            busyMs: reader.jobs.elapsed(),
            single: reader.single,
            failed: reader.failed.size,
            mode: reader.display.mode,
          }
        : initial(),
    )
  })
}
const scope = globalThis as typeof globalThis & { chengyiInstalled?: boolean }
if (!scope.chengyiInstalled) {
  scope.chengyiInstalled = true
  install()
}
