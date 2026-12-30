// Metadata is optional. Older models can still return an ordinary explanation.
// TeX fields are never passed through the prose glossary or inserted as HTML.
export function texBody(text: string) {
  return text
    .trim()
    .replace(/^(?:\$\$?|\\[([])|(?:\$\$?|\\[)\]])$/g, '')
    .trim()
}
export type Variable = { tex: string; meaning: string; shape: string }
export type Derivation = { source: string; tex: string; note: string }
export function formulaData(text: string) {
  const variables: Variable[] = [],
    steps: Derivation[] = [],
    lines: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const row = line.trim()
    if (!/^@(符号|步骤)/.test(row)) {
      lines.push(line)
      continue
    }
    const parts = row.split('|').map((v) => v.trim())
    if (parts.length !== 4) continue
    const [tag, first, second, last] = parts
    const source = texBody(first)
    if (!source || !second || last.length > 300) continue
    if (
      tag === '@符号' &&
      variables.length < 16 &&
      source.length <= 64 &&
      second.length <= 200 &&
      !variables.some((v) => v.tex === source)
    ) {
      variables.push({
        tex: source,
        meaning: second,
        shape: /^(?:-|无|未知|原文未说明|未给出)$/.test(last) ? '' : last,
      })
    } else if (
      tag === '@步骤' &&
      steps.length < 10 &&
      source.length <= 360 &&
      second.length <= 600 &&
      last
    ) {
      steps.push({ source: source === '-' ? '' : source, tex: texBody(second), note: last })
    }
  }
  const summary = lines.join('\n').trim()
  return { summary, variables, steps }
}

export function formulaDescription(text: string) {
  const { summary, variables, steps } = formulaData(text)
  return [
    summary
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('@'))
      .join('\n'),
    ...variables.map((v) => '\\(' + v.tex + '\\) · ' + v.meaning + (v.shape ? ' · ' + v.shape : '')),
    ...steps.map((t) => '\\(' + t.tex + '\\) · ' + t.note),
  ]
    .filter(Boolean)
    .join('\n')
}
// Use case-sensitive boundaries. Do not interpret a free-standing occurrence,
// a mention of X_i, or the English article "a" as a definition of X or A.
export function plainMath(text: string) {
  return text
    .normalize('NFKC')
    .replace(
      /\\(?:mathrm|mathit|mathbf|boldsymbol|mathcal|mathbb|text|operatorname|displaystyle|left|right)\b/g,
      '',
    )
    .replace(/\\(?:,|;|!|quad\b)/g, ' ')
    .replace(/[{}$]/g, '')
    .replace(/\s*([_^])\s*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}
export function definitionOf(tex: string, text: string) {
  const key = plainMath(tex)
  if (!key || key.length > 64 || /^[\d\s]+$/.test(key)) return ''
  const normalized = plainMath(text)
  for (let i = normalized.indexOf(key); i >= 0; i = normalized.indexOf(key, i + key.length)) {
    const before = normalized.slice(Math.max(0, i - 96), i)
    const after = normalized.slice(i + key.length, i + key.length + 96)
    if (
      /[\p{Script=Latin}\p{Script=Greek}0-9_\\]$/u.test(before) ||
      /^[\p{Script=Latin}\p{Script=Greek}0-9_^]/u.test(after)
    )
      continue
    if (!(
      /^\s*(?:\\in\b|∈|表示|为|代表|定义为|指代|是|记为)/u.test(after) ||
      /^\s+(?:is (?:the|an?|defined|our)|denotes?|stands? for|represents?|corresponds? to|refers? to|measures?|specifies?|are (?:the|defined))\b/i.test(
        after,
      ) ||
      /(?:记作|记为|定义|令|设)\s*$/.test(before) ||
      /\b(?:of dimension|dimensionality|with dimension|dimension of|into (?:a )?(?:matrix|matrices|vector|tensor)|matrices [A-Z] and)\s*$/i.test(
        before,
      ) ||
      (/\b(?:where|let)\s*$/i.test(before) && /^\s+(?:be |is )/i.test(after)) ||
      /\b(?:let|define|denote|denoted by|represented by|written as|defined as|referred to as)\s*$/i.test(
        before,
      ) ||
      (/\b(?:where|let|with|denote|define)\s+$/i.test(before) && /^\s*[,，=]/.test(after)) ||
      /\b(?:denote|represent|write)\b.{1,50}\bby\s*$/i.test(before) ||
      (/\(\s*$/.test(before) && /^\s*\)/.test(after) && /[a-zA-Z]{3,}\s*\(\s*$/.test(before))
    ))
      continue
    const prev = normalized.slice(0, i)
    const l = 1 + Math.max(...['。', '.', '!', '?'].map((mark) => prev.lastIndexOf(mark)))
    const r = normalized.slice(i).search(/[。!?]|\.(?:\s|$)/)
    const a = Math.max(l, i - 95),
      b = Math.min(normalized.length, i + (r < 0 ? 180 : Math.min(180, r + 1)))
    return (
      (a > l ? '…' : '') + normalized.slice(a, b).trim() + (b < normalized.length && r > 180 ? '…' : '')
    )
  }
  return ''
}

// Native MathML sometimes has no TeX annotation. Preserve the structures we
// can reconstruct and refuse ambiguous elements instead of flattening fractions.
export function mathSource(root: Element): string {
  const raw =
    root.getAttribute('alttext') ||
    root.getAttribute('data-tex') ||
    root.getAttribute('data-math') ||
    root.querySelector('annotation[encoding*="tex" i]')?.textContent
  if (raw?.trim()) return raw.trim()
  const math = root.matches('math') ? root : root.querySelector('math')
  if (!math || math.querySelectorAll('*').length > 800) return ''
  function visit(n: Element, depth: number): string {
    if (depth > 45) throw Error()
    const name = n.localName
    if (['mi', 'mo', 'mn', 'mtext'].includes(name)) {
      const v = n.textContent?.trim().normalize('NFKC') || ''
      if (/[\\{}$%#&]/.test(v)) throw Error()
      if (name === 'mtext') return '\\text{' + v + '}'
      return v
        .replaceAll('−', '-')
        .replaceAll('×', '\\times ')
        .replaceAll('∞', '\\infty ')
        .replaceAll('∑', '\\sum ')
        .replace(/[\u2061-\u2064]/g, '')
    }
    const c = Array.from(n.children)
      .filter((child) => !child.localName.startsWith('annotation'))
      .map((child) => visit(child, depth + 1))
    const [a, b, d] = c
    switch (name) {
      case 'math':
      case 'mrow':
      case 'mstyle':
      case 'semantics':
      case 'mpadded':
        return c.join('')
      case 'mspace':
        return ' '
      case 'msqrt':
        return '\\sqrt{' + c.join('') + '}'
      case 'mroot':
        return '\\sqrt[' + b + ']{' + a + '}'
      case 'mfrac':
        return '\\frac{' + a + '}{' + b + '}'
      case 'msup':
      case 'mover':
        return '{' + a + '}^{' + b + '}'
      case 'msub':
      case 'munder':
        return '{' + a + '}_{' + b + '}'
      case 'msubsup':
      case 'munderover':
        return '{' + a + '}_{' + b + '}^{' + d + '}'
      default:
        throw Error()
    }
  }
  try {
    return visit(math, 0).trim()
  } catch {
    return ''
  }
}
