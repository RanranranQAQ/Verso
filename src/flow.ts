import { rpc } from './shared.ts'

export function fade(el: Element) {
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)').matches)
    return
  el.animate([{ opacity: 0.22 }, { opacity: 1 }], {
    id: 'verso-ink',
    duration: 165,
    easing: 'cubic-bezier(.18,.7,.35,1)',
  })
}
export function appendInk(parent: Node, text: string) {
  if (!text) return
  const span = globalThis.versoUI.add(parent, 'span', text)
  span.style.cssText = 'all:unset;display:inline'
  fade(span)
}
export async function typeset(el: HTMLElement, tex: string, inline = false) {
  try {
    const html = await rpc<string>({ action: 'typeset', tex })
    if (!html) return
    const math = new DOMParser().parseFromString(html, 'text/html').querySelector('math')
    if (!math || math.querySelectorAll('*').length > 2500) return
    // Keep only inert presentation MathML, never insert page-supplied markup.
    for (const n of [math, ...math.querySelectorAll('*')]) {
      if (
        n.namespaceURI !== math.namespaceURI ||
        !/^m[a-z]+$|^semantics$|^annotation$/.test(n.localName)
      )
        return
      for (const a of [...n.attributes])
        if (
          !/^(display|mathvariant|stretchy|fence|separator|accent|accentunder|columnalign|rowspacing|columnspacing|displaystyle|scriptlevel|linethickness|movablelimits|largeop|encoding)$/.test(
            a.name,
          )
        )
          n.removeAttribute(a.name)
    }
    if (inline) {
      math.querySelectorAll('annotation').forEach((n) => n.remove())
      math.setAttribute('display', 'inline')
      math.style.cssText = 'display:inline math;margin:0;font-size:1.06em'
    }
    el.replaceChildren(document.importNode(math, true))
    el.title = tex
  } catch {
    /* retain raw TeX */
  }
}
const heading =
  /^(主干|修饰|逻辑|用法|语境|符号|变量|张量维度|维度|步骤|计算步骤|直观含义|直观理解|作用|例子|输入|流程|输出|坐标|趋势|依据)[：:]\s*(.+)$/
export function prose(el: HTMLElement, text: string) {
  ink(el, text, false, true)
}

// Only trusted, local element names are constructed. Inline math uses the
// same bounded KaTeX and inert MathML path as the formula inspector.
const inline =
  /(`{1,3})([^`]+?)\1|\*\*([^*\n]+)\*\*|==([^=\n]+)==|(?<!\\)(?:\$\$[^$]+?\$\$|\$(?![\s$])(?:\\\$|[^$\n])+?(?<![\s\\])\$(?!\d)|\\\(.+?\\\)|\\\[.+?\\\]|\\begin\{([a-zA-Z*]+)\}.+?\\end\{\5\})/g
function append(el: HTMLElement, value: string, draft: boolean) {
  const literal = (s: string) => {
    if (s) {
      if (draft) appendInk(el, s)
      else el.append(s)
    }
  }
  let i = 0
  for (const match of value.matchAll(inline)) {
    literal(value.slice(i, match.index))
    const [full, , code, bold, mark] = match
    const node = globalThis.versoUI.add(
      el,
      code ? 'code' : bold ? 'strong' : mark ? 'mark' : 'span',
      code || (bold || mark ? '' : full),
    )
    if (bold || mark) append(node, bold || mark, false)
    if (code && code.includes('\n')) node.style.whiteSpace = 'pre-wrap'
    if (draft && (code || bold || mark)) fade(node)
    if (!code && !bold && !mark) {
      node.dataset.formula = ''
      node.style.visibility = 'hidden'
      void typeset(node, full, true).finally(() => {
        node.style.visibility = ''
        if (draft && node.isConnected) fade(node)
      })
    }
    i = match.index + full.length
  }
  literal(value.slice(i))
}

const writing = new WeakMap<HTMLElement, { text: string; heading: string }[]>()
// Split only outside fenced code. A line break inside TeX is whitespace,
// while a line break inside code is part of the literal text.
function proseLines(text: string) {
  const lines = ['']
  for (const part of text.split(/(```[\s\S]*?```)/g)) {
    if (part.startsWith('```')) {
      lines[lines.length - 1] += part
      continue
    }
    const [first, ...rest] = part
      .replace(/\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\begin\{([a-zA-Z*]+)\}[\s\S]+?\\end\{\1\}/g, (eq) =>
        eq.replace(/\r?\n/g, ' '),
      )
      .split(/\n+/)
    lines[lines.length - 1] += first
    lines.push(...rest)
  }
  return lines.map((s) => s.trim()).filter(Boolean)
}
// Keep already visible lines intact. A glossary substitution can revise the
// current word, so reconcile changed tails instead of assuming append-only.
export function ink(el: HTMLElement, text: string, flat = false, final = false) {
  if (!text.trim() && !final) return
  const before =
    el.hasAttribute('data-verso-ink') && !el.querySelector(':scope>.skeleton') && el.childNodes.length
      ? writing.get(el)
      : undefined
  if (!before) el.replaceChildren()
  el.toggleAttribute('data-verso-ink', !final)
  if (!final) el.ariaBusy = 'true'
  const lines = flat ? [text] : proseLines(text)
  const next = lines.map((line, index) => {
    const match = flat ? null : heading.exec(line)
    const title = match?.[1] || '',
      value = match?.[2] || line
    const node = flat ? el : (el.children[index] as HTMLElement) || globalThis.versoUI.add(el, 'p')
    if (!flat && (before || !final)) node.style.animation = 'none'
    const prior = before?.[index]
    if (prior && prior.heading === title && value.startsWith(prior.text)) {
      if (final) {
        for (const piece of node.querySelectorAll(':scope>span:not([data-formula])'))
          piece.replaceWith(...piece.childNodes)
        node.normalize()
      }
      append(node, value.slice(prior.text.length), !final)
    } else {
      node.replaceChildren()
      if (title) globalThis.versoUI.add(node, 'b', title)
      append(node, value, !final && !prior)
    }
    return { text: value, heading: title }
  })
  if (!flat) while (el.children.length > next.length) el.lastElementChild!.remove()
  if (final) {
    writing.delete(el)
    el.ariaBusy = 'false'
  } else writing.set(el, next)
}

export function live(target: HTMLElement, active: () => boolean = () => true, fit?: () => void) {
  let previous = ''
  return (text: string) => {
    if (!target.isConnected || !active()) return
    const value = text
      .split('\n')
      .filter((l) => !/^\s*@/.test(l))
      .join('\n')
      .trim()
    if (!value || previous === value) return
    ink(target, value)
    previous = value
    fit?.()
  }
}
