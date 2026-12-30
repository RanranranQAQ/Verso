import type { Reader, Work } from './content.ts'
import { errorText, rpc, type BatchReply, type PageState } from './shared.ts'
import { stream } from './stream-port.ts'
import { appendInk, fade } from './flow.ts'
import { marker } from './markers.ts'
import { localKey, paragraphPlace } from './local-key.ts'
import { literal } from './inline.ts'

type Job = { work: Work[]; priority: number; job: number }
type Mode = 'retry' | 'refine' | 'terms'

export class ReaderJobs {
  private reader: Reader
  private drafts = new Map<
    number,
    { view: HTMLElement; text: string; stack: Node[]; old?: HTMLElement }
  >()
  clear(id: number) {
    const draft = this.drafts.get(id)
    if (!draft) return
    if (!draft.old) draft.view.parentElement?.removeAttribute('data-chengyi-only')
    draft.view.remove()
    if (draft.old) {
      draft.old.hidden = false
      draft.old.dataset.chengyiResult = draft.view.dataset.chengyiResult
      draft.old.style.cssText = draft.view.style.cssText
    }
    this.drafts.delete(id)
  }
  private write(row: Work, text: string, refresh?: Mode) {
    const { id, el, input } = row
    const reader = this.reader
    const old = reader.rendered.get(el)
    if (
      !el.isConnected ||
      !reader.state.active ||
      reader.previews.has(id) ||
      (refresh ? !old || reader.tools.sources.get(el) !== row : reader.inFlight.get(el) !== id)
    )
      return
    let draft = this.drafts.get(id)
    if (text === draft?.text || (!draft && old?.hidden)) return
    const restore = reader.viewport.anchor()
    if (!draft) {
      const view = document.createElement('span')
      view.dataset.chengyiResult = old?.dataset.chengyiResult || reader.display.appearance
      view.lang = 'zh-CN'
      view.dir = 'ltr'
      view.translate = false
      view.ariaBusy = 'true'
      view.inert = true
      if (old) {
        view.style.cssText = old.style.cssText
        old.hidden = true
      }
      el.insertBefore(view, globalThis.versoDOM.childList(el))
      globalThis.versoDOM.updateDisplay(
        el,
        view,
        reader.display,
        globalThis.versoDOM.measure(el, reader.display),
      )
      row.shimmer?.cancel()
      row.streamed = true
      draft = { view, text: '', stack: [view], old }
      this.drafts.set(id, draft)
    }
    const { view, stack } = draft
    if (!text.startsWith(draft.text)) {
      view.replaceChildren()
      draft.text = ''
      stack.splice(1)
    }
    const delta = text.slice(draft.text.length)
    let at = 0
    for (const match of delta.matchAll(marker)) {
      const [token, key] = match
      const parent = stack.at(-1)!
      appendInk(parent, delta.slice(at, match.index))
      at = match.index + token.length
      if (key.startsWith('/')) stack.pop()
      else {
        const part = input.parts[Number(key.replace(/^C/, '')) - 1]
        const node = globalThis.versoDOM.localPart(part)
        parent.appendChild(node)
        if (part.kind === 'format') stack.push(node)
        else if (node instanceof Element) fade(node)
      }
    }
    appendInk(stack.at(-1)!, delta.slice(at))
    draft.text = text
    restore?.()
  }
  display() {
    const { display } = this.reader
    for (const { view } of this.drafts.values()) {
      const el = view.parentElement
      if (el)
        globalThis.versoDOM.updateDisplay(el, view, display, globalThis.versoDOM.measure(el, display))
    }
  }
  private next = 0
  private active = new Set<Job>()
  private timer = 0
  private since = 0
  constructor(reader: Reader) {
    this.reader = reader
    window.addEventListener('scroll', this.move, { passive: true, capture: true })
    window.addEventListener('resize', this.move)
  }
  stop() {
    clearTimeout(this.timer)
    window.removeEventListener('scroll', this.move, true)
    window.removeEventListener('resize', this.move)
    for (const id of this.drafts.keys()) this.clear(id)
    this.active.clear()
  }
  elapsed() {
    const s = this.reader.state
    return (s.busyMs || 0) + (s.pending ? performance.now() - this.since : 0)
  }
  private move = () => {
    if (!this.active.size || this.timer) return
    this.timer = window.setTimeout(() => {
      this.timer = 0
      for (const job of this.active) {
        if (job.priority === 0) continue
        const rank = this.rank(job.work)
        if (rank < 0) this.discard(job)
        else this.change(job, rank)
      }
    }, 145)
  }
  private change(job: Job, priority: number) {
    if (job.priority === priority) return
    job.priority = priority
    void rpc({ action: 'rank', run: this.reader.run, job: job.job, priority }).catch(() => {})
  }
  private rank(work: Work[]) {
    let rank = -1
    for (const { el, id } of work) {
      if (!el.isConnected || this.reader.inFlight.get(el) !== id) continue
      const { top, bottom } = el.getBoundingClientRect()
      if (top < innerHeight && bottom > 0) return 1
      if (top < innerHeight + 730 && bottom > -730) rank = 2
    }
    return rank
  }
  private discard(job: Job) {
    const r = this.reader
    this.active.delete(job)
    this.change(job, -1)
    for (const row of job.work) {
      const { el, id } = row
      if (r.inFlight.get(el) !== id) continue
      const text = r.previews.get(id)
      if (text && el.isConnected) {
        // Only fully framed and validated rows enter previews. Drafts still
        // go through release(), and the worker owns persistent caching.
        r.complete([row], [{ id, text }])
        continue
      }
      r.release(el)
      if (el.isConnected) {
        r.marked.add(el)
        r.observer.observe(el)
      }
    }
  }
  promote(id: number) {
    for (const job of this.active) if (job.work.some((row) => row.id === id)) this.change(job, 0)
  }
  async submit(work: Work[], refresh?: Mode, manual = false) {
    const r = this.reader,
      s = r.state
    const priority = manual || refresh ? 0 : Math.max(1, this.rank(work))
    const job = { work, priority, job: ++this.next }
    this.active.add(job)
    for (const row of work)
      if (!refresh) {
        r.pendingRows.set(row.id, row)
        row.shimmer = globalThis.versoViewport.shimmer(row.el)
      }
    if (!s.pending) this.since = performance.now()
    s.pending++
    s.peakPending = Math.max(s.pending, s.peakPending)
    try {
      const result = await stream<BatchReply>(
        {
          action: 'batch',
          job: job.job,
          priority,
          refresh,
          connectionVersion: r.connectionVersion,
          run: r.run,
          title: document.title.replace(literal, ' ').slice(0, 150),
          blocks: work.map((row) => {
            const { el, input } = row
            // Never put raw code or formula contents into a model request.
            row.revision ??= localKey(
              JSON.stringify([
                paragraphPlace(el),
                row.section || (manual ? globalThis.versoResearch.section(el).slice(0, 100) : ''),
                input.parts
                  .filter((p) => p.kind === 'fixed')
                  .map(({ node, script }) => [
                    node.nodeName,
                    node.textContent,
                    script,
                    node instanceof Element ? node.getAttribute('alttext') : null,
                  ]),
              ]),
            )

            return { ...r.tools.paper.block(row), revision: row.revision }
          }),
        },
        (text, id, draft, prior) => {
          if (id === undefined || !s.active || job.priority < 0) return
          const row = work.find((w) => w.id === id)
          if (!row) return
          if (draft || refresh) this.write(row, text, refresh)
          else {
            const restore = this.drafts.has(id) ? r.viewport.anchor() : undefined
            this.clear(id)
            r.preview(r.run, [{ id, text, prior }])
            restore?.()
          }
        },
      )
      for (const row of work) this.clear(row.id)
      if (!s.active) return
      countBatch(s, result)
      if (job.priority < 0 || result.cancelled) return
      if (!refresh && !r.single && !result.error && result.requests === 1)
        r.viewport.sample(result.modelMs)
      if (!refresh && result.error) {
        if (!r.blocked) s.error = result.error
        if (!result.recoverable) r.blocked = true
      }
      if (refresh) {
        const row = work[0]
        const text = result.translations.find((t) => t.id === row.id)?.text
        if (!text) throw Error(result.error || '格式校验未通过，已保留原译文')
        r.tools.replace(row, text)
        return
      }
      r.complete(work, result.translations)
    } catch (e) {
      for (const row of work) this.clear(row.id)
      if (!s.active || job.priority < 0) return
      if (refresh) throw e
      r.blocked = true
      s.error = errorText(e)
      r.complete(work, [])
    } finally {
      this.active.delete(job)
      for (const row of work) {
        row.shimmer?.cancel()
        row.streamed = false
      }
      if (s.pending === 1) s.busyMs = this.elapsed()
      s.pending--
      r.schedule()
    }
  }
}
export function countBatch(s: PageState, result: BatchReply) {
  s.hits += result.hits
  s.tokens += result.tokens
  s.requests += result.requests
  for (const event of result.diagnostics ?? []) {
    if (event.action === 'repaired') s.repaired++
    if (event.action === 'retry') s.retried++
  }
  for (const key of ['lookups', 'cacheHits', 'estimated', 'estimatedInput', 'shared'] as const)
    s[key] = (s[key] || 0) + (result[key] || 0)
  s.cacheMs += result.cacheMs
  s.modelMs += result.modelMs
  if (result.usage) {
    s.usage ??= { input: 0, cached: 0, output: 0, reasoning: 0 }
    for (const k of ['input', 'cached', 'output', 'reasoning'] as const) s.usage[k] += result.usage[k]
  }
}
