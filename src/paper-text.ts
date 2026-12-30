import { exactQuote } from './evidence-data.ts'
import type { Passage } from './retrieval.ts'
const { visible, original } = globalThis.versoResearch
export const headingSelector = 'h1,h2,h3,h4,h5,h6,[role=heading]'
export const forbidden =
  'nav,aside,footer,[data-chengyi-result],.translated,form,.ltx_bibliography,.ltx_authors,.references,[role=doc-bibliography],pre,code,[hidden],[inert],[aria-hidden=true],[contenteditable]:not([contenteditable=false])'
export const bibliography = /^(?:[\d.]+\s*)?(?:references|bibliography|works cited|参考文献)$/i
export type ArticlePart = Passage & { node: HTMLElement }
export function live(part: ArticlePart, quote: string) {
  const el = part.node
  return (
    el.isConnected &&
    visible(el) &&
    !el.closest(forbidden) &&
    !!exactQuote(quote, original(el, 100000)) &&
    !!exactQuote(quote, el.textContent || '')
  )
}
export async function articleParts(scope: Element, signal: AbortSignal) {
  const nodes = scope.querySelectorAll<HTMLElement>(
    headingSelector +
      ',p,li:not(:has(p,li)),blockquote:not(:has(p)),figcaption:not(:has(p)),caption:not(:has(p)),.ltx_caption:not(:has(p)),div:not(:has(div,p,li,table,figure,h1,h2,h3,h4,h5,h6,blockquote,form))',
  )
  const blocks: ArticlePart[] = []
  let heading = '',
    skip = false,
    i = 0
  for (const node of nodes) {
    if (++i % 120 === 0) await new Promise((r) => setTimeout(r, 0))
    signal.throwIfAborted()
    if (!node.isConnected || node.closest(forbidden) || !visible(node)) continue
    if (node.matches(headingSelector)) {
      heading = original(node, 150)
      skip = bibliography.test(heading)
      continue
    }
    if (
      skip ||
      (node.matches('div') &&
        node.parentElement?.closest('figcaption,caption,blockquote,li,p,header,table'))
    )
      continue
    const raw = original(node, 100000)
    if (raw.length < 8) continue
    for (let start = 0; start < raw.length;) {
      const tail = raw.slice(start, start + 1300)
      let end = tail.length
      if (start + end < raw.length) {
        const at = Math.max(tail.lastIndexOf('. '), tail.lastIndexOf('。'), tail.lastIndexOf('? '))
        end = at > 580 ? at + 1 : Math.max(1100, tail.lastIndexOf(' '))
      }
      const text = tail.slice(0, end).trim()
      if (text.length >= 8) blocks.push({ heading, node, text, id: blocks.length + 1 })
      start += end
    }
  }
  return blocks
}
