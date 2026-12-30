import { invalidOutput } from './prefix.ts'
import { termRenderer } from './terms.ts'
import type { Term, Block } from './shared.ts'

// A provider may send complete JSON rows out of order. Expose only the
// contiguous prefix. A stable paragraph can keep its links and keyboard focus.
export function conceptRows(terms: Term[], update?: (text: string) => void) {
  const rows = new Map<number, string>()
  let shown = ''
  function format(list: Map<number, string>) {
    if (!list.has(1)) return ''
    const change = termRenderer(terms)
    const first = change(list.get(1)!)
    const example = list.get(2)
    if (!example || /^(?:-|无|未说明)$/.test(example)) return first
    const body = example.replace(/^(例子|例句|示例|语境)[：:]\s*/, '')
    if (!body || first.includes(body)) return first
    return first + '\n例子：' + change(body)
  }
  function value(item: Block) {
    if (!item || ![1, 2].includes(item.id) || typeof item.text !== 'string' || item.text.length > 1800)
      return
    const s = item.text.trim()
    if (!s || invalidOutput(s) || /[⟦⟧]/.test(s)) return
    return s
  }
  return {
    preview(item: Block, draft = false) {
      const s = value(item)
      if (!s || rows.has(item.id)) return
      if (!draft) rows.set(item.id, s)
      const next = format(draft ? new Map(rows).set(item.id, s) : rows)
      if (next && next !== shown) {
        update?.(next)
        shown = next
      }
    },
    complete(list: Block[]) {
      const final = new Map<number, string>()
      if (!Array.isArray(list) || list.length > 2) return ''
      for (const item of list) {
        const s = value(item)
        if (!s || final.has(item.id)) return ''
        final.set(item.id, s)
      }
      return format(final)
    },
  }
}
