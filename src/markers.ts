export const marker = /⟦(\/?\d+|[CT]\d+)⟧/g

function kind(token: string) {
  return token.startsWith('⟦T') ? 'term' : token.startsWith('⟦C') ? 'code' : 'tag'
}

// Tags may move together, but each marker must stay in its original parent.
export function markerIssue(source: string, result: string) {
  if (/[⟦⟧]/.test(result.replace(marker, ''))) return 'malformed-marker'
  if (!source.includes('⟦')) return result.includes('⟦') ? 'unexpected-marker' : undefined
  for (const [, id] of result.matchAll(/⟦(\d+)⟧\s*⟦\/\1⟧/g)) {
    if (!source.includes('⟦' + id + '⟧⟦/' + id + '⟧')) return 'empty-tag'
  }
  const parents = new Map<string, string | undefined>()
  const stack: string[] = []
  for (const [full, id] of source.matchAll(marker)) {
    parents.set(full, stack.at(-1))
    if (id.startsWith('/')) stack.pop()
    else if (/^\d/.test(id)) stack.push(id)
  }
  if (stack.length) return 'unbalanced-source'
  for (const [full, id] of result.matchAll(marker)) {
    if (!parents.has(full)) return (source.includes(full) ? 'duplicate-' : 'unknown-') + kind(full)
    if (parents.get(full) !== stack.at(-1)) {
      if (result.indexOf(full) !== result.lastIndexOf(full)) return 'duplicate-' + kind(full)
      return 'misplaced-' + kind(full)
    }
    parents.delete(full)
    if (id.startsWith('/')) {
      if (stack.pop() !== id.slice(1)) return 'misnested-tag'
    } else if (/^\d/.test(id)) stack.push(id)
  }
  for (const missing of parents.keys()) return 'missing-' + kind(missing)
}

export function validMarkers(source: string, result: string) {
  return !markerIssue(source, result)
}

// On the error path only, find literal text in a specific formatting scope.
// Offsets refer to the original string, so we never have to rewrite any tags.
function spans(text: string) {
  const stack: string[] = []
  const parts = []
  let start = 0
  for (const m of text.matchAll(marker)) {
    const [, id] = m
    if (start < m.index) parts.push({ start, parent: stack.at(-1), text: text.slice(start, m.index) })
    if (id.startsWith('/')) stack.pop()
    else if (/^\d/.test(id)) stack.push(id)
    else if (id.startsWith('T')) parts.push({ start: m.index, parent: stack.at(-1), text: m[0] })
    start = m.index + m[0].length
  }
  if (start < text.length) parts.push({ start, parent: stack.at(-1), text: text.slice(start) })
  return parts
}

type TermInput = { text: string; values: string[]; hints: string[]; wrappers: Map<string, string> }

export function inlineTerm(value: string, text: string, at: number, token: string, spacing: boolean) {
  if (!spacing || !/^[a-z]+(?:[- ][a-z]+)*$/i.test(value)) return value
  const before = /\p{Script=Han}/u.test(text.charAt(at - 1)) ? ' ' : ''
  const after = /\p{Script=Han}/u.test(text.charAt(at + token.length)) ? ' ' : ''
  return before + value + after
}

// Recover exactly one unambiguous keep-original term. Never infer a translation,
// duplicate a link, move a marker, or alter code. Revalidate the entire result.
export function repairTerm(input: TermInput, result: string, spacing: boolean) {
  const output = spans(result)
  const counts = new Map<string, number>()
  for (const { text } of output) {
    if (text.startsWith('⟦T')) counts.set(text, (counts.get(text) ?? 0) + 1)
  }
  const source = spans(input.text)
  const faults = source.filter(({ text }) => text.startsWith('⟦T') && counts.get(text) !== 1)
  if (faults.length !== 1) return
  const [{ text: token, parent }] = faults
  const index = Number(token.slice(2, -1))
  const value = input.values[index]
  if (
    !value ||
    input.hints[index] !== token + '=' + value ||
    !/^[A-Za-z]+(?:[ -][A-Za-z]+)*$/.test(value)
  )
    return
  const occurrences = output.filter((part) => part.text === token)
  let candidate: string
  if (!occurrences.length) {
    // Match whole words and avoid common identifier and URL delimiters.
    const pattern = new RegExp(
      '(?<![a-zA-Z0-9_./@#?&=%-])' + value + '(?![a-zA-Z0-9_/@#?&=%-]|\\.[a-zA-Z0-9])',
      'g',
    )
    let at: number | undefined
    for (const part of output) {
      if (part.parent !== parent) continue
      for (const m of part.text.matchAll(pattern)) {
        if (at !== undefined) return
        at = part.start + m.index
      }
    }
    if (at === undefined) return
    candidate = result.slice(0, at) + token + result.slice(at + value.length)
  } else {
    // A linked gerund can also occur as an unprotected verb in the prose.
    // Require independent evidence there before expanding the extra marker.
    if (
      occurrences.length !== 2 ||
      !parent ||
      input.wrappers.has(token) ||
      !/\b[a-z]{3,}ing$/i.test(value)
    )
      return
    const extra = occurrences.find((part) => !part.parent)
    if (!extra || !occurrences.some((part) => part.parent === parent)) return
    const verb = new RegExp('\\b' + value.slice(0, -3) + '(?:s|ed)?\\b', 'i')
    if (!source.some((part) => !part.parent && verb.test(part.text))) return
    if (output.some((part) => !part.parent && part.text.toLowerCase().includes(value.toLowerCase())))
      return
    const literal = inlineTerm(value, result, extra.start, token, spacing)
    candidate = result.slice(0, extra.start) + literal + result.slice(extra.start + token.length)
  }
  if (candidate.length <= input.text.length * 4 + 100 && validMarkers(input.text, candidate))
    return candidate
}
