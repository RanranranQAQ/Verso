export function invalidOutput(text: string) {
  return /\0|<\/?(?:think|analysis)\b/i.test(text)
}
// Withhold unfinished inline constructs. The next snapshot includes the whole
// prefix, so a delimiter split anywhere in a network chunk is recoverable.
export function stablePrefix(text: string) {
  if (invalidOutput(text)) return ''
  const start = /`{1,3}|\$\$?|\\(?:\(|\[|begin\{[^}]*\})|\*\*|==|⟦|<|\\$/g
  for (let m; (m = start.exec(text));) {
    const op = m[0],
      i = m.index
    if (op === '<' && /^<(?=[\s\d=])/.test(text.slice(i))) continue
    if (op === '<' || op === '\\') return text.slice(0, i)
    if (
      op === '$' &&
      (/\s/.test(text[i + 1] || '') ||
        /^\d+(?:[.,]\d+)?(?:[。，、；！？]|\s+(?=[a-zA-Z\u4e00-\u9fff$]))/.test(text.slice(i + 1)))
    )
      continue
    if (op.startsWith('$') && text[i - 1] === '\\') continue
    const end =
      op === '⟦' ? '⟧' : op === '\\(' ? '\\)' : op === '\\[' ? '\\]' : op.replace('\\begin', '\\end')
    let j = text.indexOf(end, start.lastIndex)
    while (j >= 0 && op.startsWith('$') && text[j - 1] === '\\') j = text.indexOf(end, j + 1)
    if (j < 0) return text.slice(0, i)
    start.lastIndex = j + end.length
  }
  return text.replace(/(?:(?<!\*)\*|(?<!=)=|\\(?:b|be|beg|begi|begin\{?[^}]*))$/, '')
}
