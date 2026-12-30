import { formula } from './inline.ts'

function math(node: Element, md: boolean) {
  const tex =
    node.querySelector('annotation[encoding*="tex" i]')?.textContent ||
    node.getAttribute('data-tex') ||
    node.getAttribute('alttext') ||
    node.getAttribute('data-math')
  if (tex) return md ? '$' + tex + '$' : tex
  const root = node.querySelector('math') || node
  if (md && root.localName === 'math') {
    // Losslessly preserve native MathML in Markdown, without copying attributes.
    function serialize(el: Element): string {
      const name = el.localName
      if (!/^m[a-z]+$/.test(name)) return ''
      const contents = [...el.childNodes]
        .map((n) =>
          n instanceof Element
            ? serialize(n)
            : (n.textContent || '')
                .replaceAll('&', '&amp;')
                .replaceAll('<', '&lt;')
                .replaceAll('>', '&gt;'),
        )
        .join('')
      return '<' + name + '>' + contents + '</' + name + '>'
    }
    return serialize(root)
  }
  return root.getAttribute('aria-label') || root.textContent || ''
}
function inline(node: Node, md: boolean, range?: Range): string {
  if (range && !range.intersectsNode(node)) return ''
  if (node instanceof Text) {
    const text = node.data.slice(
      range?.startContainer === node ? range.startOffset : 0,
      range?.endContainer === node ? range.endOffset : undefined,
    )
    return md ? text.replace(/([\\*`[\]])/g, '\\$1') : text
  }
  if (
    !(node instanceof Element) ||
    node.matches(
      'button,script,style,template,input,textarea,select,[hidden],[aria-hidden=true],[data-verse-tools],[data-verse-dictionary]',
    )
  )
    return ''
  if (node.localName === 'br') return md ? '  \n' : '\n'
  if (node.matches(formula)) return math(node, md)
  if (node.matches('code,kbd,samp')) {
    const text = node.textContent || ''
    const fence = '`'.repeat(Math.max(0, ...(text.match(/`+/g) || []).map((x) => x.length)) + 1)
    return md ? fence + text + fence : text
  }
  const content = [...node.childNodes].map((n) => inline(n, md, range)).join('')
  if (!content || !md) return content
  if (node instanceof HTMLAnchorElement && /^(?:https?:|mailto:)$/.test(node.protocol))
    return '[' + content + '](' + node.href.replaceAll('(', '%28').replaceAll(')', '%29') + ')'
  if (node.matches('strong,b') || (node instanceof HTMLElement && Number(node.style.fontWeight) >= 600))
    return '**' + content + '**'
  if (node.matches('em,i')) return '*' + content + '*'
  if (node.matches('del,s')) return '~~' + content + '~~'
  if (node.matches('sup,sub,mark'))
    return '<' + node.localName + '>' + content + '</' + node.localName + '>'
  return content
}
export type Pair = [HTMLElement, HTMLElement]
export function copyText(
  pairs: Pair[],
  side: 'source' | 'translated' | 'both',
  md: boolean,
  range?: Range,
) {
  return pairs
    .flatMap(([el, view]) => {
      const lines: string[] = []
      if (side !== 'translated') {
        const children = [...el.childNodes].filter(
          (n) => n !== view && !(n instanceof Element && n.matches('ul,ol,[data-chengyi-result]')),
        )
        const scope = children.some((n) => range?.intersectsNode(n)) ? range : undefined
        const source = children
          .map((n) => inline(n, md, scope))
          .join('')
          .trim()
        if (source) lines.push(source)
      }
      if (side !== 'source') {
        const scope = range?.intersectsNode(view) ? range : undefined
        const text = [...view.childNodes]
          .map((n) => inline(n, md, scope))
          .join('')
          .trim()
        if (text) lines.push(text)
      }
      return lines
    })
    .join('\n\n')
}
