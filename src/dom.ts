import { hoverStyle } from './hover.ts'
import { MAX_CHARS, type Display } from './shared.ts'
import { marker } from './markers.ts'

export const OWN = '[data-chengyi-result]'
const excluded = [
  OWN,
  'pre',
  'code',
  'kbd',
  'samp',
  'script',
  'style',
  'template',
  'noscript',
  'iframe',
  'canvas',
  'svg',
  'math',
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
  '.katex',
  '.MathJax',
  'mjx-container',
  '.ltx_Math',
  '.ltx_equation',
  '.ltx_equationgroup',
  '.ltx_authors',
  '.ltx_bibliography',
  '.ltx_ERROR',
  '.ltx_page_navbar',
  '.highlight',
  '.hljs',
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

type Part = { kind: 'format' | 'fixed'; node: Node }
export type Extracted = { text: string; parts: Part[] }
const fixed = 'code,kbd,samp,math,.katex,.MathJax,mjx-container,.ltx_Math,br,sup,sub'
const format = 'a,strong,b,em,i,del,s,mark,u'
export function extract(el: Element): Extracted | null {
  const parts: Part[] = []
  const list = childList(el)
  const skip = el.matches(semantic) ? inlineSkip : SKIP
  let text = ''
  function addFixed(node: Node) {
    text += '⟦C' + parts.push({ kind: 'fixed', node }) + '⟧'
  }
  function read(node: Node, parentStart = 0) {
    if (text.length > MAX_CHARS) return
    if (node.nodeType === 3) {
      const source = node.textContent || ''
      const pieces = source.split(/([⟦⟧]|\$\$[^$\n]+\$\$|\$(?!\s)[^$\n]*?\S\$|\\\([^\n]*?\\\))/)
      for (const [index, piece] of pieces.entries()) {
        if (index % 2) addFixed(document.createTextNode(piece))
        else text += piece
      }
    } else if (node instanceof Element) {
      if (node === list || node.matches(OWN + ',[hidden],[aria-hidden=true],.katex-mathml')) return
      if (node.matches(fixed)) return addFixed(node)
      if (node.matches(skip)) return
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden') return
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
      const wrap = node.matches(format) && node.getAttribute('role') !== 'button'
      const id = wrap ? parts.push({ kind: 'format', node }) : 0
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
  text = text.replace(/\s+/g, ' ').trim()
  if (!text || text.length > MAX_CHARS) return null
  const plain = text.replace(marker, '')
  const letters = plain.match(/\p{L}/gu)?.length || 0
  const han = plain.match(/\p{Script=Han}/gu)?.length || 0
  const japanese = /[ぁ-ヿ]/.test(plain)
  if (
    letters < 3 ||
    (!japanese && han && han * 3 >= letters) ||
    /^(https?:\/\/|www\.)\S+$/.test(plain) ||
    /^[A-Z\d_./+-]{1,12}$/.test(plain.trim())
  )
    return null
  return { text, parts }
}

// Build solely from text and references to local nodes. Model output is never HTML.
function localPart(part: Part): Node {
  const node = part.node
  if (!(node instanceof Element)) return node.cloneNode()
  if (part.kind === 'format') {
    const out = document.createElement(node.localName)
    if (node instanceof HTMLAnchorElement && /^(https?:|mailto:)$/.test(node.protocol)) {
      out.setAttribute('href', node.href)
      out.setAttribute('rel', 'noreferrer')
    }
    return out
  }
  if (node.matches('code,kbd,samp,br')) {
    const out = document.createElement(node.localName)
    out.textContent = node.textContent
    return out
  }
  const copy = node.cloneNode(true) as Element
  for (const danger of copy.querySelectorAll(
    'script,style,iframe,object,embed,img,video,audio,source,link,form,foreignObject',
  ))
    danger.remove()
  for (const descendant of [copy, ...copy.querySelectorAll('*')]) {
    for (const name of descendant.getAttributeNames()) {
      if (/^(id|on.*|src.*|xlink:href|href)$/i.test(name)) descendant.removeAttribute(name)
    }
  }
  return copy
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
    parent.appendChild(document.createTextNode(translated.slice(from, match.index)))
    from = match.index! + full.length
    if (id.startsWith('/')) stack.pop()
    else {
      const part = source.parts[Number(id.replace(/^C/, '')) - 1]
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
export function installStyle() {
  const css = new CSSStyleSheet()
  css.replaceSync(`
    ${hoverStyle}
    [data-chengyi-result] {
      display:block!important; color:inherit; margin:.48em 0 .15em; font:inherit;
      line-height:1.65; letter-spacing:normal; text-align:start; overflow-wrap:anywhere;
      white-space:normal; text-transform:none; box-sizing:border-box;
    }
    [data-chengyi-result="line"] {
      border-inline-start:2.5px solid #bc7c86; padding-inline-start:.78em;
    }
    [data-chengyi-result="tint"] {
      border-radius:.4em; background:rgba(163,63,85,.09); padding:.45em .8em;
    }
    [data-chengyi-only] {
      font-size:0!important; letter-spacing:0!important; line-height:0!important;
    }
    [data-chengyi-only] > :not([data-chengyi-result],ul,ol) {display:none!important}
    li[data-chengyi-only] > :is(ul,ol) {font-size:1rem;line-height:normal;letter-spacing:normal}
    li[data-chengyi-only]::marker {font-size:1rem!important}
    [data-chengyi-result="only"] {
      margin:0!important; line-height:var(--cy-line)!important;
      font-size:var(--cy-font)!important; letter-spacing:var(--cy-spacing)!important;
    }
  `)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, css]
  return () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== css)
  }
}
