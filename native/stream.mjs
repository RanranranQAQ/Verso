// Incrementally frame complete JSON objects in the translations array. A chunk
// can end inside an escape, and braces and quotes may be part of the prose.
export function translationStream(emit) {
  let depth = 0,
    quoted = false,
    escaped = false,
    start = -1,
    text = ''
  return (delta) => {
    const offset = text.length
    text += delta
    if (text.length > 100000) throw Error('oversize')
    for (let i = offset; i < text.length; i++) {
      const c = text[i]
      if (quoted) {
        if (escaped) escaped = false
        else if (c === '\\') escaped = true
        else if (c === '"') quoted = false
      } else if (c === '"') quoted = true
      else if (c === '[' || c === '{') {
        if (depth === 1 && c === '[' && !/^\s*\{\s*"translations"\s*:\s*$/.test(text.slice(0, i)))
          throw Error('invalid response')
        if (depth === 2 && c === '{') start = i
        depth++
      } else if (c === '}' || c === ']') {
        if (--depth === 2 && c === '}' && start >= 0) {
          const row = JSON.parse(text.slice(start, i + 1))
          if (Number.isSafeInteger(row.id) && typeof row.text === 'string')
            emit({ id: row.id, text: row.text })
          start = -1
        }
      }
    }
  }
}
