// Prefer explicit anchors. Keep sibling indexes local and amortize lookups
// on articles with thousands of paragraphs under the same parent.
const slots = new WeakMap<Element, number>()
export function paragraphPlace(el: Element) {
  const path: string[] = []
  for (let node: Element | null = el; node && node !== document.body; node = node.parentElement) {
    if (node.id) {
      path.push('#' + node.id)
      break
    }
    const siblings: HTMLCollection | undefined = node.parentElement?.children
    if (!siblings) break
    let index = slots.get(node)
    if (index === undefined || siblings[index] !== node) {
      for (let i = 0; i < siblings.length; i++) slots.set(siblings[i], i)
      index = slots.get(node)
    }
    path.push(node.tagName + ':' + index)
  }
  return localKey(JSON.stringify(path))
}

// Short stable keys keep headings and article text out of storage, including on HTTP pages.
export function localKey(text: string) {
  let a = 0x811c9dc5,
    b = 0xdeadbeef
  for (const ch of text) {
    const code = ch.codePointAt(0)!
    a = Math.imul(a ^ code, 16777619)
    b = Math.imul(b ^ code, 0x5bd1e995)
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('')
}
