// Incrementally frame complete JSON objects in the translations array. A chunk
// can end inside an escape, and braces and quotes may be part of the prose.
export function translationStream(emit, draft) {
  const seen = new Set()
  let arrayStart = -1,
    previousEnd = -1
  let depth = 0,
    quoted = false,
    escaped = false,
    start = -1,
    text = ''
  let last = -1,
    until = 0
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
        // Depth alone also matches metadata.example. Only an immediate
        // child of the single root translations array can ever be emitted.
        if (depth === 0 && (c !== '{' || text.slice(0, i).trim())) throw Error('invalid root')
        if (depth === 1) {
          if (c !== '[' || !/^\s*\{\s*"translations"\s*:\s*$/.test(text.slice(0, i)))
            throw Error('invalid response')
          arrayStart = i
        }
        if (depth === 2) {
          const gap = text.slice((previousEnd < 0 ? arrayStart : previousEnd) + 1, i).trim()
          if (c !== '{' || arrayStart < 0 || gap !== (previousEnd < 0 ? '' : ','))
            throw Error('invalid row')
          start = i
        }
        depth++
      } else if (c === '}' || c === ']') {
        depth--
        if (depth === 1) arrayStart = -1
        if (depth === 2 && c === '}' && start >= 0) {
          const row = JSON.parse(text.slice(start, i + 1))
          if (!Number.isSafeInteger(row.id) || seen.has(row.id) || typeof row.text !== 'string')
            throw Error('invalid or duplicate row')
          seen.add(row.id)
          previousEnd = i
          emit({ id: row.id, text: row.text })
          start = -1
        }
      }
    }
    // Only the schema's id + text field can produce drafts. A split escape,
    // surrogate, nested object, tool payload or another field cannot leak out.
    if (!draft || start < 0 || depth !== 3 || !quoted || escaped || text.length - start > 36000) return
    if (last === start && performance.now() < until) return
    const header = /^\{\s*"id"\s*:\s*(-?\d+)\s*,\s*"text"\s*:\s*"/.exec(text.slice(start, start + 256))
    if (!header || !Number.isSafeInteger(+header[1])) return
    if (seen.has(+header[1])) return
    const raw = text.slice(start + header[0].length)
    if (!raw || /\\u[\da-f]{0,3}$/i.test(raw)) return
    let value
    try {
      value = JSON.parse('"' + raw + '"')
    } catch {
      return
    }
    if (!value || /[\uD800-\uDFFF]/u.test(value)) return
    last = start
    until = performance.now() + 30
    draft({ id: +header[1], text: value })
  }
}
