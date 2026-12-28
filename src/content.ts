import { PairedHover } from './hover.ts'
import {
  BATCH_SIZE,
  STREAM_BATCH_SIZE,
  type Block,
  errorText,
  rpc,
  siteFor,
  type BatchReply,
  type Display,
  type PageState,
} from './shared.ts'
import {
  candidate,
  childList,
  extract,
  installStyle,
  measure,
  OWN,
  readingRoots,
  render,
  SKIP,
  updateDisplay,
  type Extracted,
} from './dom.ts'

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
type Work = { el: HTMLElement; id: number; input: Extracted; section?: string }

class Reader {
  run = crypto.getRandomValues(new Uint32Array(4)).join('-')
  began = performance.now()
  focus = readingRoots()
  state = { ...initial(), active: true }
  display: Display
  hover?: PairedHover
  removeStyle = installStyle()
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
        if (!entry.isIntersecting || !el.isConnected) this.near.delete(el)
        else this.near.add(el)
      }
      this.schedule()
    },
    { rootMargin: '600px 0px' },
  )
  mutations = new MutationObserver((records) => {
    const added = new Set<HTMLElement>()
    let checkRemoved = false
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
    this.mutations.observe(document.body, { childList: true, subtree: true, characterData: true })
    document.addEventListener('visibilitychange', this.schedule)
    window.addEventListener('pagehide', this.onPageHide)
    for (const root of this.focus) this.enqueue(root)
  }
  syncHover() {
    if (this.display.hover && this.display.mode === 'dual') this.hover ??= new PairedHover(this.rendered)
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
    el.removeAttribute('data-chengyi-only')
  }
  release(el: HTMLElement) {
    this.removeView(el)
    const id = this.inFlight.get(el)
    if (id !== undefined) {
      if (this.previews.delete(id)) this.state.translated--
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
      if (el.isConnected && !this.marked.has(el) && !el.matches(SKIP)) {
        if (candidate(el)) {
          if (el instanceof HTMLHeadingElement) heading = el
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
      this.state.error ||
      document.hidden ||
      this.pumpTimer ||
      this.state.pending >= 2 ||
      !this.near.size
    )
      return
    this.pumpTimer = window.setTimeout(this.pump, 32)
  }
  pump = () => {
    this.pumpTimer = 0
    if (!this.state.active || this.state.error || document.hidden) return
    const began = performance.now()
    const work: Work[] = []
    const headings = new Map<HTMLElement, string>()
    let length = 0
    const ordered = [...this.near.keys()]
      .map((el) => {
        const { top, bottom } = el.getBoundingClientRect()
        const distance = Math.max(-bottom, top - innerHeight, 0)
        return { el, top, distance }
      })
      .sort((a, b) => {
        if (!this.streaming) return a.distance - b.distance || a.top - b.top
        // Read multi-column articles in document order within the viewport.
        // Prefer the next lines below the fold to the preceding section.
        const region = (item: typeof a) => (!item.distance ? 0 : item.top >= innerHeight ? 1 : 2)
        const priority = region(a) - region(b)
        if (priority) return priority
        return a.el === b.el
          ? 0
          : a.el.compareDocumentPosition(b.el) & Node.DOCUMENT_POSITION_FOLLOWING
            ? -1
            : 1
      })
    for (const { el, distance } of ordered) {
      if (distance > 610) continue
      if (
        work.length >= (this.streaming ? STREAM_BATCH_SIZE : BATCH_SIZE) ||
        (work.length && performance.now() - began > 4)
      )
        break
      if (!this.streaming && work.length && distance && !this.state.translated) break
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
      void this.submit(work)
      this.schedule()
    }
  }
  // Keep previews tied to the original document, session and extracted nodes.
  // Only the final, fully validated response can populate the persistent cache.
  preview(run: string, rows: Block[]) {
    if (run !== this.run || !this.state.active) return
    const began = performance.now()
    for (const { id, text } of rows) {
      const row = this.pendingRows.get(id)
      if (!row || this.previews.has(id) || !row.el.isConnected || this.inFlight.get(row.el) !== id)
        continue
      this.show(row, text)
      this.previews.set(id, text)
    }
    this.state.renderMs += performance.now() - began
  }
  show(row: Work, text: string, size = measure(row.el, this.display)) {
    const view = render(row.el, row.input, text, this.display, size)
    this.rendered.set(row.el, view)
    if (!this.state.translated++ && !this.state.firstMs)
      this.state.firstMs = performance.now() - this.began
  }
  complete(work: Work[], translations: Block[]) {
    const began = performance.now()
    const updates: { row: Work; text: string }[] = []
    for (const row of work) {
      const { id, el } = row
      this.pendingRows.delete(id)
      const prior = this.previews.get(id)
      this.previews.delete(id)
      if (this.inFlight.get(el) !== id) continue
      this.inFlight.delete(el)
      const text = translations.find((b) => b.id === id)?.text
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
    this.state.renderMs += performance.now() - began
  }
  async submit(work: Work[]) {
    for (const row of work) this.pendingRows.set(row.id, row)
    const s = this.state
    s.pending++
    s.peakPending = Math.max(s.pending, s.peakPending)
    try {
      const result = await rpc<BatchReply>({
        action: 'batch',
        connectionVersion: this.connectionVersion,
        run: this.run,
        title: document.title.slice(0, 150),
        blocks: work.map(({ input, id, section }) => ({ text: input.text, id, section })),
      })
      if (!s.active) return
      s.hits += result.hits
      s.tokens += result.tokens
      s.requests += result.requests
      for (const event of result.diagnostics ?? []) {
        if (event.action === 'repaired') s.repaired++
        if (event.action === 'retry') s.retried++
      }
      s.cacheMs += result.cacheMs
      s.modelMs += result.modelMs
      if (result.error) s.error = result.error
      if (result.usage) {
        s.usage ??= { input: 0, cached: 0, output: 0, reasoning: 0 }
        for (const k of ['input', 'cached', 'output', 'reasoning'] as const)
          s.usage[k] += result.usage[k]
      }
      this.complete(work, result.translations)
    } catch (e) {
      if (!s.active) return
      s.error = errorText(e)
      this.complete(work, [])
    } finally {
      s.pending--
      this.schedule()
    }
  }
  retry() {
    this.state.error = ''
    for (const el of this.failed) this.observer.observe(el)
    this.failed.clear()
    this.schedule()
  }
  setDisplay(display: Display) {
    const prev = this.display
    this.display = { ...prev, ...display }
    this.syncHover()
    if (prev.mode === this.display.mode && prev.appearance === this.display.appearance) return
    // Read all font metrics before writing styles, so mode changes need one layout pass.
    const changes = Array.from(this.rendered, ([el, view]) => ({
      el,
      view,
      size: measure(el, this.display),
    }))
    for (const { el, view, size } of changes) updateDisplay(el, view, this.display, size)
  }
  onPageHide = (event: PageTransitionEvent) => {
    if (!event.persisted) this.stop()
  }
  stop() {
    this.state.active = false
    this.hover?.stop()
    this.mutations.disconnect()
    this.observer.disconnect()
    document.removeEventListener('visibilitychange', this.schedule)
    window.removeEventListener('pagehide', this.onPageHide)
    clearTimeout(this.scanTimer)
    clearTimeout(this.pumpTimer)
    this.roots.clear()
    this.pendingRows.clear()
    this.previews.clear()
    this.iterator = undefined
    for (const [el, view] of this.rendered) {
      view.remove()
      el.removeAttribute('data-chengyi-only')
    }
    this.removeStyle()
    if (this.state.pending) void rpc({ action: 'cancel', run: this.run }).catch(() => {})
  }
}

function install() {
  let reader: Reader | undefined
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    if (msg.site && msg.site !== siteFor(location.href)) {
      reply({ error: '页面地址已改变，请重试' })
      return
    }
    if (msg.action === 'start') {
      if (document.contentType !== 'text/html' || !document.body) {
        reply({ error: '仅支持 HTML 网页' })
        return
      }
      reader ??= new Reader(msg.display, msg.engine === 'chatgpt', msg.connectionVersion)
    }
    if (msg.action === 'partial') {
      reader?.preview(msg.run, msg.translations)
      reply()
      return
    }
    if (msg.action === 'display') reader?.setDisplay(msg.display)
    if (msg.action === 'retry') reader?.retry()
    if (msg.action === 'stop') {
      reader?.stop()
      reader = undefined
    }
    reply(
      reader
        ? {
            ...reader.state,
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
