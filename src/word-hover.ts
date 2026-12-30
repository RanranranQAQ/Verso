import { wordRules, wordPairs, wordsToLookUp, type Meanings } from './word-match.ts'
import type { Term } from './shared.ts'
import { rpc } from './shared.ts'
export type Slice = StaticRangeInit & {
  text: string
  from: number
  span: (a: number, b: number) => StaticRangeInit | undefined
}
const key = 'verso-word'
export const wordStyle =
  '::highlight(verso-word){background-color:rgba(192,68,100,.36);text-decoration:underline solid rgba(161,44,73,.8) 1.5px}'
const empty: Term[] = []
function interval(part: Slice, i: number, j: number) {
  const ends = part.span(part.from + i, part.from + j)
  if (!ends) return
  const r = new Range()
  r.setStart(ends.startContainer, ends.startOffset)
  r.setEnd(ends.endContainer, ends.endOffset)
  return r
}
export class WordHover {
  private current?: Slice[]
  private pairs: Range[][] = []
  private dictionary: Meanings = new Map()
  private active?: Range[]
  private rules = wordRules(empty)
  private terms = empty
  private timer = 0
  private point = [0, 0, 0]
  private getTerms: () => Term[]
  private local: boolean
  constructor(getTerms: () => Term[] = () => empty, local = true) {
    this.getTerms = getTerms
    this.local = local
  }
  move(group: Slice[] | undefined, x: number, y: number, side: number) {
    if (!group) {
      this.clear()
      return
    }
    this.point = [x, y, side]
    if (this.current !== group || this.terms !== this.getTerms()) {
      this.clear()
      this.current = group
      if (this.terms !== this.getTerms()) this.rules = wordRules((this.terms = this.getTerms()))
      this.calculate(group)
      if (this.local && group[0].text.length <= 3200) {
        const words = wordsToLookUp(group[0].text).filter((w) => !this.dictionary.has(w))
        if (words.length)
          this.timer = window.setTimeout(async () => {
            try {
              const defs = await rpc<string[][]>({ action: 'wordPairs', words })
              for (const [i, w] of words.entries()) {
                if (this.dictionary.size >= 900)
                  this.dictionary.delete(this.dictionary.keys().next().value!)
                this.dictionary.set(w, defs[i] || [])
              }
              if (
                this.current !== group ||
                !group.every((s) => s.startContainer.isConnected && s.endContainer.isConnected)
              )
                return
              this.calculate(group)
              this.paint()
            } catch {
              /* Keep the local anchors if the extension was reloaded. */
            }
          }, 135)
      }
    }
    this.paint()
  }
  private calculate(group: Slice[]) {
    this.pairs = []
    for (const m of wordPairs(group[0].text, group[1].text, this.rules, this.dictionary)) {
      const left = interval(group[0], m.a, m.b),
        right = interval(group[1], m.c, m.d)
      if (left && right) this.pairs.push([left, right])
    }
  }
  private paint() {
    const [x, y, side] = this.point
    const next = this.pairs.find((pair) => {
      for (const r of pair[side].getClientRects())
        if (x >= r.left && x < r.right && y >= r.top && y < r.bottom) return true
      return false
    })
    if (next === this.active) return
    this.active = next
    if (next) {
      const h = new Highlight(...next)
      h.priority = 2
      CSS.highlights.set(key, h)
    } else CSS.highlights.delete(key)
  }
  clear() {
    clearTimeout(this.timer)
    this.current = this.active = undefined
    this.pairs = []
    CSS.highlights.delete(key)
  }
}
