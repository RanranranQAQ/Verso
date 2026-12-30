import { exactQuote, type Evidence } from './evidence-data.ts'
import { formula } from './inline.ts'
import { mathSource } from './formula-data.ts'
const { add, icon } = globalThis.versoUI

export const evidenceStyle = `
.trace{font:12px/1.55 system-ui;text-align:left;margin:6px 0 0;min-width:0;white-space:normal;overflow-wrap:anywhere;color:var(--dim)}
.trace .trace-links{display:flex;flex-wrap:wrap;align-items:center;gap:3px 6px}
.trace .trace-links button.jump{font:550 12px/1.4 system-ui;display:inline-flex;align-items:center;min-height:23px;min-width:0;max-width:100%;gap:4px;color:var(--accent);padding:2px 6px;border-radius:6px;background:none;white-space:normal}
.trace .trace-links button.jump:is(:hover,:focus-visible,[aria-expanded=true]){background:var(--tint);color:var(--accent)}
.trace .trace-links button.jump svg{width:13px;height:13px;flex:none}
.trace .peek-source{display:grid;grid-template-rows:0fr;opacity:0}
.trace .peek-source>div{min-height:0;overflow:hidden}
.trace .peek-source:not([inert]){grid-template-rows:1fr;opacity:1}
.trace .source-fragment{padding:9px 11px;margin:5px 0 2px;border-radius:9px;background:var(--wash);overflow:auto;max-height:min(24vh,167px);user-select:text}
.trace .source-fragment .source-heading{display:block;color:var(--dim);font:500 11.5px/1.5 system-ui;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-bottom:4px}
.trace .source-fragment .source-note{display:block;font:13.5px/1.6 Georgia,system-ui;color:var(--ink)}
@media(prefers-reduced-motion:no-preference){
.trace .peek-source{transition:grid-template-rows var(--expand),opacity var(--fade)}
.trace .source-fragment{animation:reveal .16s ease-out}
}
`
type Source = { node: Element; label: string; text: string; valid: () => boolean }
type Options = {
  section?: string
  label?: string
  index?: number
  // Exact excerpts previously sent to the model, never additional page text.
  excerpts?: string[]
  object?: '原图' | '原式' | '原表'
  caption?: string
  valid?: () => boolean
  hold?: (on: boolean) => void
  fit?: () => void
}
function shown(node: Element) {
  return (
    node.isConnected &&
    !node.closest(
      '[hidden],[inert],[aria-hidden=true],[data-chengyi-result],form,[contenteditable=true],nav,aside,footer',
    ) &&
    node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
  )
}
function objectSource(node: Element, label: string, hint = ''): Source {
  const caption = node.querySelector('figcaption,caption,.ltx_caption')
  const math = node.matches(formula)
    ? node
    : label.startsWith('公式')
      ? node.querySelector(formula)
      : null
  const image = node.matches('img') ? node : node.querySelector('img')
  const read = () =>
    caption && shown(caption)
      ? globalThis.versoResearch.notation(caption, 600)
      : math && shown(math)
        ? mathSource(math)
        : image?.getAttribute('alt') || ''
  const text = read().slice(0, 600)
  const url = image instanceof HTMLImageElement ? image.currentSrc : ''
  return {
    node,
    label,
    text: text || hint || label,
    valid: () =>
      shown(node) &&
      read().slice(0, 600) === text &&
      (!(image instanceof HTMLImageElement) || url === image.currentSrc),
  }
}
function references(node: Element) {
  const result: Source[] = []
  for (const a of node.querySelectorAll('a[href^="#"]')) {
    if (result.length >= 2) break
    if (!shown(a)) continue
    const target = document.getElementById(a.getAttribute('href')!.slice(1))
    if (!target || !shown(target)) continue
    const dest =
      target.closest('.ltx_equation,.ltx_eqn_table,figure,.ltx_figure,.ltx_table,table') ||
      (target.matches(formula) ? target : null)
    if (!dest || result.some((t) => t.node === dest) || !shown(dest)) continue
    const label = dest.matches('.ltx_equation,.ltx_eqn_table,' + formula)
      ? '公式'
      : dest.matches('table,.ltx_table') || dest.querySelector('table')
        ? '表'
        : '图'
    const id = a.textContent?.match(/\d+(?:\.\d+)*[a-z]?/i)?.[0] || ''
    const ref = objectSource(dest, label + ' ' + id.slice(0, 12))
    const check = ref.valid
    ref.valid = () =>
      shown(a) && a.getAttribute('href') === '#' + target.id && dest.contains(target) && check()
    result.push(ref)
  }
  return result
}
// A quoted sentence must occur in both the submitted input and a visible
// paragraph. Do not search arbitrary pages or use web URLs returned by a model.
function locate(node: Element, q: string, nearby: boolean) {
  const { original, notation, visible } = globalThis.versoResearch
  const matches = (el: Element) =>
    shown(el) &&
    visible(el) &&
    !!(exactQuote(q, original(el, 100000)) || exactQuote(q, notation(el, 8000))) &&
    !!exactQuote(q, el.textContent || '')
  if (matches(node)) return node
  if (!nearby) return
  const scope = node.closest('article,main,[role=main]') || document.body
  const blocks = Array.from(scope.querySelectorAll('p,blockquote,li,figcaption,caption,.ltx_caption'))
  const index = blocks.findIndex(
    (p) =>
      p.contains(node) ||
      node.contains(p) ||
      !!(node.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
  const mid = index < 0 ? blocks.length : index
  const found = blocks.slice(Math.max(0, mid - 8), mid + 9).filter(matches)
  if (found.length === 1) return found[0]
}
function visit(target: Element) {
  const parents: [Element, number, number][] = []
  for (let el = target.parentElement; el; el = el.parentElement)
    if (el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth)
      parents.push([el, el.scrollLeft, el.scrollTop])
  const x = scrollX,
    y = scrollY
  target.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' })
  const reduced = matchMedia('(prefers-reduced-motion:reduce)').matches
  const marker = target.animate(
    [
      { outline: '2px solid #b5597099', outlineOffset: '4px' },
      { outline: '2px solid ' + (reduced ? '#b5597099' : '#b5597000'), outlineOffset: '4px' },
    ],
    { duration: reduced ? 850 : 1700 },
  )
  return () => {
    marker.cancel()
    for (const [el, left, top] of parents)
      if (el.isConnected) el.scrollTo({ left, top, behavior: 'instant' })
    scrollTo({ left: x, top: y, behavior: 'instant' })
  }
}
const visits = new WeakMap<Node, () => void>()
export function evidence(
  parent: HTMLElement,
  anchor: Element,
  proof: Evidence | undefined,
  opts: Options = {},
) {
  const { original, section } = globalThis.versoResearch
  const sources: Source[] = []
  const inputs = opts.excerpts || []
  const q = inputs.map((s) => exactQuote(proof?.quote, s)).find(Boolean)
  const hit = q && locate(anchor, q, !!opts.object || inputs.length > 1)
  if (hit && q) sources.push({ node: hit, label: '原句', text: q, valid: () => !!locate(hit, q, false) })
  if (opts.object) {
    if (anchor.isConnected) {
      const ref = objectSource(anchor, opts.object, opts.caption)
      const check = ref.valid
      ref.valid = () => check() && (opts.valid?.() ?? true)
      sources.push(ref)
    }
  } else {
    if (!hit) {
      const text = original(anchor, 4000)
      const excerpt = inputs[0]
      const current = !opts.index || !excerpt || text === excerpt
      if (text && current)
        sources.push({
          node: anchor,
          label: opts.label || '原段',
          text,
          valid: () => shown(anchor) && original(anchor, 4000) === text,
        })
    }
    sources.push(...references(anchor))
  }
  const root = add(parent, 'div', '', 'trace')
  const bar = add(root, 'div', '', 'trace-links')
  const status =
    proof?.kind === '未说明'
      ? '原文未说明'
      : proof?.kind === '推断'
        ? hit
          ? '模型推断'
          : '模型推断 · 无匹配原句'
        : hit
          ? ''
          : proof
            ? '未匹配原句'
            : opts.index
              ? sources.length
                ? '仅定位到段落'
                : '原段已变化'
              : opts.object
                ? '模型解读'
                : ''
  if (status || !sources.length) add(bar, 'span', status || '暂无原文依据')
  if (!sources.length) return
  const drawer = add(root, 'div', '', 'peek-source')
  drawer.inert = true
  const inner = add(drawer, 'div')
  let active = -1,
    timer = 0,
    restore: (() => void) | undefined
  const cancel = () => clearTimeout(timer)
  function show(i: number) {
    cancel()
    const ref = sources[i]
    const fresh = ref.valid()
    if (i !== active || !fresh || drawer.inert || inner.dataset.stale !== String(!fresh)) {
      inner.dataset.stale = String(!fresh)
      active = i
      inner.replaceChildren()
      const card = add(inner, 'div', '', 'source-fragment')
      const heading = fresh ? opts.section || section(ref.node) : ''
      if (heading) add(card, 'span', heading, 'source-heading')
      add(card, 'span', fresh ? ref.text : '原文已变化，无法定位。', 'source-note')
      drawer.inert = false
      buttons.forEach((b, j) => (b.ariaExpanded = String(i === j)))
      opts.fit?.()
    }
    return fresh
  }
  function hide() {
    if (restore) return
    cancel()
    drawer.inert = true
    buttons.forEach((b) => (b.ariaExpanded = 'false'))
    opts.fit?.()
  }
  function leave() {
    cancel()
    if (!restore) timer = window.setTimeout(hide, 145)
  }
  root.onpointerenter = cancel
  root.onpointerleave = leave
  root.addEventListener('focusout', (e) => {
    if (!root.contains(e.relatedTarget as Node | null)) leave()
  })
  const buttons = sources.map((ref, i) => {
    const b = add(bar, 'button', '', 'jump')
    const title = (opts.index && !i ? '[' + opts.index + '] ' : '') + ref.label
    function label(back: boolean) {
      b.textContent = back ? '返回原处' : title
      b.ariaLabel = back ? '返回原处' : '定位' + title
      if (back) b.prepend(icon(b, 'back'))
    }
    label(false)
    b.ariaExpanded = 'false'
    b.onpointerenter = b.onfocus = () => {
      if (!restore) show(i)
    }
    b.onclick = () => {
      const boundary = root.getRootNode()
      if (restore && active === i) {
        visits.get(boundary)?.()
        return
      }
      if (!ref.valid()) {
        if (!restore) show(i)
        return
      }
      visits.get(boundary)?.()
      if (!show(i)) return
      opts.hold?.(true)
      root.dataset.visiting = ''
      restore = visit(ref.node)
      label(true)
      visits.set(boundary, () => {
        visits.delete(boundary)
        if (root.isConnected) restore?.()
        restore = undefined
        label(false)
        hide()
        setTimeout(() => {
          if (restore) return
          delete root.dataset.visiting
          if (!visits.has(boundary)) opts.hold?.(false)
        }, 100)
      })
    }
    return b
  })
  if (opts.fit)
    new ResizeObserver(() => {
      if (root.isConnected) opts.fit?.()
    }).observe(drawer)
}
