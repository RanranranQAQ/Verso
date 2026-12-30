import { fixed, literal, note } from './inline.ts'
import { MAX_CHARS, type Display } from './shared.ts'
import { marker } from './markers.ts'

export const OWN = '[data-chengyi-result]'
const excluded = [
  OWN,
  'pre',
  fixed,
  'script',
  'style',
  'template',
  'noscript',
  'iframe',
  'canvas',
  'svg',
  'video',
  'audio',
  'textarea',
  'input',
  'select',
  'button',
  'form',
  'nav',
  'footer',
  'dialog',
  '[aria-hidden=true]',
  '[hidden]',
  '[translate=no]',
  '.notranslate',
  '[role=navigation]',
  '[role=menu]',
  '[role=textbox]',
  '[contenteditable]:not([contenteditable=false])',
  '.ltx_equation',
  '.ltx_equationgroup',
  '.ltx_authors,.authors,.author-info,.author-list,.byline,[itemprop=author],[rel=author],.affiliations,.ltx_affiliation',
  '.references,.bibliography,.ltx_biblist,.ltx_bibitem,[role=doc-bibliography],[role=doc-biblioentry],section#references,ol#references,ul#references',
  '.ltx_bibliography',
  '.ltx_ERROR',
  '.ltx_page_navbar',
  'div.highlight:has(pre),table.highlight,div.highlight:has(.line),.highlight-source',
  '.MathJax_Preview',
  '.katex-mathml',
  '.monaco-editor',
  '.cm-editor',
  '.blob-code',
  '.react-code-text',
  '[data-testid=placementTracking] [data-promoted]',
  '.advertisement',
  'ins.adsbygoogle',
].join(',')
export const SKIP = excluded + ',[role=button]'
const inlineSkip = excluded + ',[role=button]:not(a[href])'

// These document containers are unambiguous even when surrounding site
// controls also use paragraphs, headings and tables.
export function readingRoots(): HTMLElement[] {
  const article = document.querySelector<HTMLElement>(
    'article.ltx_document,article.markdown-body.entry-content',
  )
  if (article) return [article]
  const abstract = document.querySelector<HTMLElement>('blockquote.abstract.mathjax')
  const title = document.querySelector<HTMLElement>('h1.title.mathjax')
  if (abstract && title) return [title, abstract]
  return [document.body]
}
export const HEADING = 'h1,h2,h3,h4,h5,h6,[role=heading],.post-title,.entry-title'
const semantic = 'p,h1,h2,h3,h4,h5,h6,li,dt,dd,td,th,figcaption,caption,blockquote,summary,abstract'
const generic = 'div,section,article,main,[role=heading],[data-testid=tweetText],span[lang]'
const nested =
  /^(?:P|H[1-6]|UL|OL|TABLE|PRE|FIGURE|LI|DIV|SECTION|ARTICLE|MAIN|ASIDE|BLOCKQUOTE|DL|FORM|NAV|HEADER|FOOTER|DETAILS|HR)$/
export function childList(el: Element) {
  return el.tagName === 'LI' && el.lastElementChild?.matches('ul,ol')
    ? (el.lastElementChild as HTMLElement)
    : null
}
export function candidate(el: Element) {
  // Headings frequently include block-level wrappers for permalinks or menus.
  if (el.matches(HEADING) && !el.querySelector('h1,h2,h3,h4,h5,h6,p,ul,ol,table')) return true
  const regular = el.matches(semantic)
  if (!regular && !el.matches(generic)) return false
  if (el.childElementCount > 100) return false
  let inline = regular || el.matches('[role=heading],[data-testid=tweetText],span[lang]')
  for (let child = el.firstElementChild; child; child = child.nextElementSibling) {
    if (child.hasAttribute('data-chengyi-result')) continue
    if (nested.test(child.tagName)) {
      if (child !== childList(el)) return false
      // Translate a list item's lead separately, only when the list ends the item.
      for (let node = child.nextSibling; node; node = node.nextSibling)
        if (node.nodeType === Node.TEXT_NODE && node.textContent?.trim()) return false
    }
    if (child.tagName === 'SPAN') inline = true
  }
  if (inline) return true
  for (const child of el.childNodes) {
    if (child.nodeType === 3 && /\S/.test(child.textContent || '')) return true
  }
  return false
}

type Part = {
  kind: 'format' | 'fixed'
  node: Node
  weight?: string
  background?: string
  gradient?: string
  color?: string
  script?: string
}
export type Extracted = { text: string; parts: Part[] }

const format = 'a,strong,b,em,i,del,s,mark,u'
const unsafe =
  'script,style,iframe,object,embed,video,audio,source,link,form,foreignObject,button,input,textarea,select,base,meta,animate,animateTransform,animateMotion,set,image,template,noscript'
export function extract(el: Element): Extracted | null {
  const parts: Part[] = []
  const list = childList(el)
  const heading = el.matches(HEADING)
  const skip = el.matches(semantic) ? inlineSkip : SKIP
  let text = ''
  // Group adjacent indices and chemical suffixes into one movable placeholder.
  let indices: { next: Node | null; group: HTMLElement; chemical: boolean } | undefined
  function addFixed(node: Node, script?: string) {
    text += '⟦C' + parts.push({ kind: 'fixed', node, script }) + '⟧'
  }
  function read(node: Node, parentStart = 0) {
    if (text.length > MAX_CHARS) return
    if (node instanceof Text) {
      if (node.length > MAX_CHARS) {
        text += node.data
        return
      }
      let source = node.data
      if (indices?.next === node && indices.chemical) {
        const suffix = source.match(/^(?:[A-Z][a-z]?){1,3}\b/)?.[0]
        if (suffix) {
          indices.group.append(suffix)
          source = source.slice(suffix.length)
          indices.next = source ? null : node.nextSibling
        }
      }
      let at = 0
      for (const match of source.matchAll(literal)) {
        text += source.slice(at, match.index)
        addFixed(document.createTextNode(match[0]))
        at = match.index + match[0].length
      }
      text += source.slice(at)
    } else if (node instanceof Element) {
      if (
        node === list ||
        node.matches(OWN + ',[hidden],[aria-hidden=true],.katex-mathml,.MathJax_Preview')
      )
        return
      if (node.matches('br')) return addFixed(node)
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') return
      const vertical = style.verticalAlign
      const script = vertical === 'super' || vertical === 'sub'
      const ref =
        node.matches(note) ||
        script ||
        (node instanceof HTMLAnchorElement &&
          /^#(?:fn|footnote)[_:.-]?\d/i.test(node.hash) &&
          /^\[?\d+\]?$/.test(node.textContent?.trim() || ''))
      if (ref || node.matches(fixed)) {
        if (node.matches(unsafe)) return
        // Keep short variable bases and chemical symbols with their indices.
        if (node.matches('sub,sup') && !node.querySelector('a') && !node.closest('a')) {
          if (indices?.next === node) {
            indices.group.append(node.cloneNode(true))
            indices.next = node.nextSibling
            return
          }
          const base = text.match(/(?:^|[^\p{L}\p{N}])([a-z]|[A-Z]{1,3}|\d+)$/u)?.[1]
          if (base) {
            text = text.slice(0, -base.length)
            const group = document.createElement('span')
            group.append(base, node.cloneNode(true))
            indices = {
              next: node.nextSibling,
              group,
              chemical: node.matches('sub') && /^[A-Z]/.test(base),
            }
            return addFixed(group)
          }
        }
        return addFixed(
          node,
          ref && !node.matches('sup,sub') && !node.querySelector('sup,sub')
            ? vertical === 'sub'
              ? 'sub'
              : 'sup'
            : undefined,
        )
      }
      if (
        node.matches('.ltx_cite,.ltx_tag,.citation,[role=doc-biblioref]') ||
        (node instanceof HTMLAnchorElement &&
          node.hash &&
          (/^#(?:bib|cite|ref[-:_]|fig|tab|eq|alg)/i.test(node.hash) ||
            /^(?:(?:Figure|Fig|Table|Algorithm|Eq|Equation)\.?\s*)?[(\[]?\d[\w. ,–-]*[)\]]?$/i.test(
              node.textContent?.trim() || '',
            )))
      )
        return addFixed(node)
      if (node.matches(skip)) return
      if (
        heading &&
        node.matches('a,[role=link]') &&
        !/\p{L}/u.test(node.textContent || '') &&
        !node.querySelector('sup,sub')
      )
        return
      if (node.shadowRoot) {
        // A note can project its entire body into a hover card. Retain just
        // the visible superscript, without copying the component or handlers.
        const sup = node.shadowRoot.querySelector('sup')
        const label = sup?.textContent?.trim()
        if (
          sup?.parentNode === node.shadowRoot &&
          label &&
          /^\[?\d{1,5}\]?$/.test(label) &&
          sup.checkVisibility()
        ) {
          const ref = document.createElement('sup')
          ref.textContent = label
          return addFixed(ref)
        }
        if (!node.shadowRoot.querySelector('slot')) return
      }
      const start = text.length
      const separate = /^(?:block|grid|flex|list-item)$/.test(style.display)
      if (separate && start > parentStart && /[^·|\s]\s*$/.test(text.slice(parentStart))) text += ' · '
      // A popover trigger contributes its label, never its click action.
      const inline = node.matches('span,a,mark,strong,b,em,i,u')
      const weight =
        inline &&
        Number(style.fontWeight) >= 600 &&
        (node.matches('b,strong') ||
          style.fontWeight !== getComputedStyle(node.parentElement!).fontWeight)
          ? style.fontWeight
          : undefined
      const background =
        inline && style.backgroundColor !== 'rgba(0, 0, 0, 0)' ? style.backgroundColor : undefined
      const gradient =
        inline &&
        /^(?:linear|radial)-gradient\(/.test(style.backgroundImage) &&
        !style.backgroundImage.includes('url(')
          ? style.backgroundImage
          : undefined
      const wrap =
        (node.matches(format) || weight || background || gradient) &&
        node.getAttribute('role') !== 'button'
      const id = wrap
        ? parts.push({
            kind: 'format',
            node,
            weight,
            background,
            gradient,
            color: background || gradient ? style.color : undefined,
          })
        : 0
      if (id) text += '⟦' + id + '⟧'
      const content = text.length
      for (const child of node.childNodes) read(child, content)
      if (text.length <= MAX_CHARS && !text.slice(content).trim()) {
        if (id) parts.pop()
        text = text.slice(0, start)
        return
      }
      if (id) text += '⟦/' + id + '⟧'
      if (
        separate &&
        node.nextSibling?.nodeType === Node.TEXT_NODE &&
        /^\s*[\p{L}\d]/u.test(node.nextSibling.textContent || '')
      )
        text += ' · '
    }
  }
  for (const child of el.childNodes) read(child)
  // Never accept partially scanned input after whitespace normalization.
  if (text.length > MAX_CHARS) return null
  text = text.replace(/\s+/g, ' ').trim()
  if (!text) return null
  const plain = text.replace(marker, '')
  const letters = plain.match(/\p{L}/gu)?.length || 0
  const han = plain.match(/\p{Script=Han}/gu)?.length || 0
  const japanese = /[ぁ-ヿ]/.test(plain)
  if (
    letters < (heading ? 2 : 3) ||
    (!japanese && han && han * 3 >= letters) ||
    /^(https?:\/\/|www\.)\S+$/.test(plain) ||
    (!heading && /^[A-Z\d_./+-]{1,12}$/.test(plain.trim()))
  )
    return null
  return { text, parts }
}

// Build solely from text and references to local nodes. Model output is never HTML.
export function localPart(part: Part): Node {
  const node = part.node
  if (!(node instanceof Element)) return node.cloneNode()
  if (part.kind === 'format') {
    const out = document.createElement(node.localName)
    if (node instanceof HTMLAnchorElement) link(out, node)
    if (part.weight) out.style.fontWeight = part.weight
    if (part.background) out.style.backgroundColor = part.background
    if (part.gradient) out.style.backgroundImage = part.gradient
    if (part.color) out.style.color = part.color
    return out
  }
  if (node instanceof HTMLImageElement) return document.createTextNode(node.alt)
  // Preserve syntax spans, MathML and the renderer's geometry. Never duplicate
  // page ids, live controls or handlers. SVG glyph references stay local.
  const copy = node.cloneNode(true) as Element
  for (const danger of copy.querySelectorAll(unsafe + ',img')) danger.remove()
  const ids = new Map<string, string>()
  for (const glyph of copy.querySelectorAll('svg [id]')) {
    ids.set(glyph.id, 'verso-' + crypto.getRandomValues(new Uint32Array(2)).join('-'))
  }
  for (const child of [copy, ...copy.querySelectorAll('*')]) {
    const id = ids.get(child.id)
    const href = child.getAttribute('href') || child.getAttribute('xlink:href')
    for (const name of child.getAttributeNames()) {
      if (
        /^(id|on.*|src.*|xlink:href|href|target|ping|download|tabindex|contenteditable|autofocus)$/i.test(
          name,
        )
      )
        child.removeAttribute(name)
    }
    if (id) child.id = id
    if (child.localName === 'use' && href?.startsWith('#')) {
      const key = href.slice(1)
      if (ids.has(key) || document.getElementById(key) instanceof SVGPathElement)
        child.setAttribute('href', '#' + (ids.get(key) || key))
    } else if (child instanceof HTMLAnchorElement && href) {
      child.setAttribute('href', href)
      link(child, child)
    }
  }
  if (part.script) {
    if (copy instanceof HTMLElement) {
      copy.style.verticalAlign = 'baseline'
      copy.style.fontSize = 'inherit'
    }
    const script = document.createElement(part.script)
    script.append(copy)
    return script
  }
  return copy
}
function link(out: HTMLElement, source: HTMLAnchorElement) {
  if (/^(https?:|mailto:)$/.test(source.protocol)) {
    out.setAttribute('href', source.href)
    out.setAttribute('rel', 'noreferrer')
  } else out.removeAttribute('href')
}
export function measure(el: HTMLElement, display: Display) {
  if (display.mode !== 'only' || el.hasAttribute('data-chengyi-only')) return
  const { fontSize, letterSpacing, lineHeight } = getComputedStyle(el)
  return { fontSize, letterSpacing, lineHeight }
}
type Metrics = ReturnType<typeof measure>
export function render(
  el: HTMLElement,
  source: Extracted,
  translated: string,
  display: Display,
  metrics: Metrics,
) {
  const result = document.createElement('span')
  result.dataset.chengyiResult = ''
  result.lang = 'zh-CN'
  result.dir = 'ltr'
  result.translate = false
  const stack: Node[] = [result]
  let from = 0
  for (const match of translated.matchAll(marker)) {
    const [full, id] = match
    const parent = stack.at(-1)!
    const preceding = document.createTextNode(translated.slice(from, match.index))
    parent.appendChild(preceding)
    from = match.index! + full.length
    if (id.startsWith('/')) stack.pop()
    else {
      const part = source.parts[Number(id.replace(/^C/, '')) - 1]
      if (part.script || (part.node instanceof Element && part.node.matches(note)))
        preceding.data = preceding.data.trimEnd()
      const child = localPart(part)
      parent.appendChild(child)
      if (part.kind === 'format') stack.push(child)
    }
  }
  result.append(document.createTextNode(translated.slice(from)))
  el.insertBefore(result, childList(el))
  updateDisplay(el, result, display, metrics)
  return result
}
export function updateDisplay(el: HTMLElement, result: HTMLElement, display: Display, metrics: Metrics) {
  if (display.mode === 'only') {
    if (metrics) {
      result.style.setProperty('--cy-font', metrics.fontSize)
      result.style.setProperty('--cy-spacing', metrics.letterSpacing)
      result.style.setProperty('--cy-line', metrics.lineHeight)
      el.setAttribute('data-chengyi-only', '')
    }
  } else el.removeAttribute('data-chengyi-only')
  result.dataset.chengyiResult = display.mode === 'only' ? 'only' : display.appearance
}
