import type { Reader, Work } from './content.ts'
import { termPattern } from './terms.ts'
import { rpc, type Term } from './shared.ts'
import { fixed, maskLiterals } from './inline.ts'

const heading = 'h1,h2,h3,h4,h5,h6,[role=heading]'
export class Paper {
  private skipped = new WeakSet<Element>()
  private terms: Term[] = []
  private first = new Map<string, Element>()
  private queue = new Set<HTMLElement>()
  private updating = false
  constructor() {
    for (const h of document.querySelectorAll(heading)) {
      if (
        !/^(?:\d+\.?\s*)?(?:references|bibliography|works cited|literature cited|参考文献)\s*$/i.test(
          h.textContent?.trim() || '',
        )
      )
        continue
      for (let n: Element | null = h; n; n = n.nextElementSibling) {
        if (n !== h && n.matches(heading + ',section:has(h2,h3)')) break
        this.skipped.add(n)
      }
    }
  }
  skip(el: Element) {
    return this.skipped.has(el)
  }
  get glossary() {
    return this.terms
  }
  init(terms: Term[] = []) {
    this.terms = terms
    this.first.clear()
    const both = terms.filter((t) => t.bilingual)
    const pattern = termPattern(both.map((t) => t.source))
    if (!pattern) return
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    while (walker.nextNode() && this.first.size < both.length) {
      const n = walker.currentNode as Text
      const el = n.parentElement
      if (
        !el ||
        el.closest(
          fixed +
            ',nav,pre,script,style,footer,form,button,textarea,[hidden],[aria-hidden=true],[translate=no],[contenteditable],[data-chengyi-result],.ltx_authors,.ltx_bibliography,.authors,.references,[role=doc-bibliography]',
        )
      )
        continue
      for (const m of maskLiterals(n.data).matchAll(pattern)) {
        const key = m[0].toLowerCase()
        if (this.first.has(key)) continue
        let a: Element | null = el
        while (a && !this.skip(a)) a = a.parentElement
        if (!a && el.checkVisibility({ checkVisibilityCSS: true })) this.first.set(key, el)
      }
    }
  }
  block({ el, input, id, section }: Work) {
    const first = [...this.first].filter(([, e]) => el.contains(e)).map(([word]) => word)
    return { text: input.text, id, section, ...(first.length && { first }) }
  }
  async change(reader: Reader) {
    const next = await rpc<Term[]>({ action: 'glossary' })
    const all = new Map(this.terms.map((t) => [t.source.toLowerCase(), t]))
    const changed = new Set<string>()
    for (const t of next) {
      const k = t.source.toLowerCase()
      if (JSON.stringify(t) !== JSON.stringify(all.get(k))) changed.add(k)
      all.delete(k)
    }
    for (const k of all.keys()) changed.add(k)
    if (!changed.size) return
    this.init(next)
    const pattern = termPattern(
      [...changed].flatMap((s) => [
        s,
        s + 's',
        s + 'es',
        s.replaceAll(' ', '-'),
        s.replaceAll(' ', '-') + 's',
      ]),
    )
    const collect = (row?: Work) => {
      if (!row || !pattern) return
      pattern.lastIndex = 0
      if (pattern.test(row.input.text)) this.queue.add(row.el)
    }
    for (const el of reader.rendered.keys()) collect(reader.tools.sources.get(el))
    for (const row of reader.pendingRows.values()) collect(row)
    if (this.updating) return
    this.updating = true
    try {
      while (reader.state.active && this.queue.size) {
        const el = this.queue.values().next().value!
        if (reader.inFlight.has(el) || reader.tools.busy.has(el) || reader.state.pending >= 2) {
          await new Promise((r) => setTimeout(r, 90))
          continue
        }
        this.queue.delete(el)
        const row = reader.tools.sources.get(el)
        if (!el.isConnected || !row) continue
        reader.tools.busy.add(el)
        try {
          await reader.submit([row], 'terms')
        } catch {
          reader.state.error = '部分术语更新失败，已保留原译文'
        } finally {
          reader.tools.busy.delete(el)
        }
      }
    } finally {
      this.updating = false
    }
  }
}
