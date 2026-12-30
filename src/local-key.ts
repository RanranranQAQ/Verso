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
