import {
  parseStructure,
  refers,
  resolvePair,
  verifyReference,
  roles,
  type Antecedent,
} from './language-data.ts'
import { errorText, rpc } from './shared.ts'
const { add, icon, loading } = globalThis.versoUI
const { visible, original, evidence } = globalThis.versoResearch

export const languageStyle = `
.reference .answer{font:600 19px/1.4 Georgia,serif;overflow-wrap:anywhere}
.reference .answer small{display:block;font:12px/1.5 system-ui;margin-bottom:4px}
.reference .reason{margin:6px 0;font:14px/1.65 system-ui}
.reference mark,.syntax mark{background:var(--tint);color:var(--accent);border-radius:3px}
.reference .quote{margin:12px 0 0;font-size:15px}
.reference .trace{margin:9px 0 0}
.reference button.retry{color:var(--accent);margin-top:10px}
@media(prefers-reduced-motion:no-preference){.reference:not([aria-busy=true])>div{animation:reveal .18s ease-out}}
`
const ignore =
  '[data-chengyi-result],.translated,form,nav,aside,footer,header,[contenteditable=true],.ltx_bibliography'
const heading = 'h1,h2,h3,h4,h5,h6,[role=heading]'
function previous(block: Element, before: string) {
  const items: { node: Element; text: string }[] = []
  const scope = block.closest('section,article,main,[role=main]') || document.body
  const nodes = scope.querySelectorAll('p,li,blockquote,figcaption,' + heading)
  for (let i = nodes.length - 1; i >= 0 && items.length < 2; i--) {
    const n = nodes[i]
    if (
      n.contains(block) ||
      block.contains(n) ||
      !(n.compareDocumentPosition(block) & Node.DOCUMENT_POSITION_FOLLOWING) ||
      n.closest(ignore) ||
      !visible(n)
    )
      continue
    if (n.matches(heading)) break
    if (n.querySelector('p,li,blockquote,figcaption')) continue
    const text = original(n).slice(-620).trim()
    if (text) items.unshift({ text, node: n })
  }
  if (before.trim()) items.push({ text: before.trim().slice(-620), node: block })
  return items
}

type Navigation = {
  push: (title: string) => { sheet: HTMLElement; view: HTMLElement; signal: AbortSignal }
  hold: (on: boolean) => void
  fit: () => void
  begin: () => string
  finish: (run: string) => void
}
export function reference(
  path: HTMLElement,
  word: string,
  block: Element | undefined,
  passage: { before: string; after: string },
  nav: Navigation,
) {
  if (
    !refers(word) ||
    !block ||
    block.closest(ignore) ||
    !visible(block) ||
    !block.matches('p,li,blockquote,figcaption,div,td')
  )
    return
  const button = add(path, 'button', '指代追踪')
  icon(button, 'back')
  button.title = '结合本段和同节前两段查找指代对象'
  const origin = block
  const snapshot = original(origin)
  let cached: { key: string; result?: Antecedent } | undefined
  button.onclick = () => {
    const { sheet, signal } = nav.push(word + ' · 指代追踪')
    const panel = add(sheet, 'div', '', 'reference')
    panel.ariaLive = 'polite'
    async function read() {
      panel.replaceChildren()
      const items = previous(origin, passage.before)
      const sources = items.map((o) => o.text)
      const key = JSON.stringify({ selected: word, sources, after: passage.after.slice(0, 350) })
      const fresh = () =>
        origin.isConnected &&
        visible(origin) &&
        original(origin) === snapshot &&
        items.every(
          ({ node, text }) => node.isConnected && visible(node) && original(node).includes(text),
        )
      if (!fresh() || !sources.length || key.length > 3000) {
        panel.textContent = '可用的前文不足，无法判断指代。'
        return
      }
      let result = resolvePair(word, sources)
      if (!result && cached?.key === key) result = cached.result
      else if (!result) {
        loading(panel, 2)
        const run = nav.begin()
        const cancel = () => void rpc({ action: 'cancel', run }).catch(() => {})
        signal.addEventListener('abort', cancel, { once: true })
        try {
          const reply = await globalThis.versoResearch.stream<{ text: string }>(
            {
              action: 'selection',
              kind: 'antecedent',
              text: key,
              run,
            },
            (s) => {
              if (signal.aborted || !fresh()) return
              const checked = verifyReference(s, sources)
              if (checked) globalThis.versoResearch.ink(panel, checked.target + '\n' + checked.why)
            },
          )
          if (signal.aborted) return
          result = verifyReference(reply.text, sources)
          cached = { key, result }
        } catch (e) {
          if (signal.aborted) return
          panel.textContent = errorText(e)
          add(panel, 'button', '重试', 'retry').onclick = read
          return
        } finally {
          nav.finish(run)
          signal.removeEventListener('abort', cancel)
          panel.ariaBusy = 'false'
        }
      }
      panel.replaceChildren()
      if (!fresh()) {
        panel.textContent = '原文已变化，请重新划词。'
        return
      }
      if (!result) {
        panel.textContent = '未找到能核对的前文依据，暂时无法确定指代。'
        return
      }
      const { target, quote, why, index, local } = result
      const answer = add(panel, 'div', '', 'answer')
      add(answer, 'small', local ? '按前句顺序判断' : '可能指的是')
      answer.append(target)
      add(panel, 'div', why, 'reason')
      const citation = add(panel, 'blockquote', '', 'quote')
      const at = quote.indexOf(target)
      citation.append(quote.slice(0, at))
      add(citation, 'mark', target)
      citation.append(quote.slice(at + target.length))
      evidence(
        panel,
        items[index].node,
        { kind: local ? '原文' : '推断', quote },
        {
          excerpts: [sources[index]],
          hold: (on) => {
            if (!signal.aborted) nav.hold(on)
          },
          fit: nav.fit,
        },
      )
    }
    void read()
  }
}

const colors = ['#db8199', '#67baa9', '#dcac54']
export const structureInk = colors
  .map(
    (c, i) =>
      '::highlight(verso-clause-' +
      i +
      '){background-color:' +
      c +
      '55;text-decoration:underline solid ' +
      c +
      '}',
  )
  .join('')
export const structureStyle = `
.syntax{display:flex;flex-direction:column;gap:4px}
.syntax .thought{color:var(--dim);margin-bottom:7px;font:13px/1.64 system-ui}
.syntax .piece{border-radius:11px}
.syntax .piece>button{display:flex;width:100%;white-space:normal;align-items:baseline;gap:8px;padding:8px;text-align:left;line-height:1.45}
.syntax .piece>button span{flex:1;min-width:0;overflow-wrap:anywhere;font:16px/1.46 Georgia,serif;color:var(--ink)}
.syntax .piece>button small{flex:none;color:var(--ink);font:500 11px/1.6 system-ui;border-radius:5px;background:color-mix(in srgb,var(--part) 25%,transparent);padding:1px 5px}
.syntax .piece>button svg{width:13px;height:13px;color:var(--dim);flex:none;align-self:center}
.syntax .piece>button[aria-expanded=true] svg{rotate:180deg}
.syntax .piece:has([aria-expanded=true]),.syntax .piece>button:hover{background:color-mix(in srgb,var(--part) 10%,transparent)}
.syntax .detail{display:grid;grid-template-rows:1fr;opacity:1}
.syntax .detail[inert]{grid-template-rows:0fr;visibility:visible;opacity:0;translate:none}
.syntax .detail>div{min-height:0;overflow:hidden}
.syntax .detail span{display:block;padding:0 12px 11px;font:14px/1.65 system-ui}
.syntax .stale{font:12px system-ui;color:var(--dim)}
.syntax .stale:empty{display:none}
.long strong mark{box-decoration-break:clone;background:color-mix(in srgb,var(--part) 28%,transparent);color:inherit;border-radius:4px}
@media(prefers-reduced-motion:no-preference){
.syntax .piece{transition:background .2s}
.syntax .piece>button svg{transition:rotate .23s ease}
.syntax .detail{transition:grid-template-rows var(--expand),opacity var(--fade)}
}
`
let watch: MutationObserver | undefined
export function clearStructure() {
  watch?.disconnect()
  watch = undefined
  for (let i = 0; i < roles.length; i++) CSS.highlights.delete('verso-clause-' + i)
}
// Map normalized UTF-16 offsets to the exact original selection, including inline emphasis.
function subrange(range: Range, source: string, at: number, size: number) {
  const root = range.commonAncestorContainer
  if (!root.isConnected) return
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const points: { node: Text; offset: number }[] = []
  let line = '',
    node = root instanceof Text ? root : (walker.nextNode() as Text | null)
  while (node) {
    if (range.intersectsNode(node)) {
      if (!node.parentElement || !visible(node.parentElement)) return
      const end = node === range.endContainer ? range.endOffset : node.length
      for (let offset = node === range.startContainer ? range.startOffset : 0; offset < end; offset++) {
        let ch = node.data[offset]
        if (/\s/.test(ch)) {
          if (!line || line.endsWith(' ')) continue
          ch = ' '
        }
        points.push({ node, offset })
        line += ch
        if (line.length > source.length + 1) return
      }
    }
    node = walker.nextNode() as Text | null
  }
  if (line.trim() !== source) return
  const first = points[at],
    last = points[at + size - 1]
  if (!first || !last) return
  const r = document.createRange()
  r.setStart(first.node, first.offset)
  r.setEnd(last.node, last.offset + 1)
  return r
}
export function structure(
  target: HTMLElement,
  heading: HTMLElement,
  source: string,
  range: Range | undefined,
  reply: string,
) {
  const { parts, logic } = parseStructure(reply, source)
  if (!parts.length) {
    globalThis.versoUI.prose(target, reply.includes('@') ? logic || '未能将分析对应到原句。' : reply)
    return
  }
  target.replaceChildren()
  const box = add(target, 'div', '', 'syntax')
  if (logic) add(box, 'div', logic, 'thought')
  const stale = add(box, 'div', '', 'stale')
  stale.role = 'status'
  const rows = parts.map(({ role, quote, why }, i) => {
    const row = add(box, 'div', '', 'piece')
    row.style.setProperty('--part', colors[roles.indexOf(role)])
    const button = add(row, 'button')
    add(button, 'small', role)
    add(button, 'span', quote)
    icon(button, 'down')
    const drawer = add(row, 'div', '', 'detail')
    drawer.id = 'syntax-' + i
    button.setAttribute('aria-controls', drawer.id)
    add(add(drawer, 'div'), 'span', why)
    button.onclick = () => {
      chosen = chosen === i ? -1 : i
      paint(!target.inert)
      const reveal = () => {
        if (chosen !== i || !row.isConnected || target.inert) return
        const viewport = target.closest<HTMLElement>('.body')
        if (!viewport) return
        const r = row.getBoundingClientRect(),
          v = viewport.getBoundingClientRect()
        const shift = Math.min(r.top - v.top - 5, Math.max(0, r.bottom - v.bottom + 8))
        if (Math.abs(shift) > 1)
          viewport.scrollBy({
            top: shift,
            behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
          })
      }
      globalThis.versoResearch.settled(drawer, reveal)
    }
    return { button, drawer }
  })
  let chosen = Math.max(
    parts.findIndex((p) => p.role === '主干'),
    0,
  )
  function paint(open: boolean) {
    clearStructure()
    heading.textContent = source
    stale.textContent = ''
    rows.forEach(({ button, drawer }, i) => {
      button.ariaExpanded = String(chosen === i)
      drawer.inert = chosen !== i
    })
    if (!open || chosen < 0) return
    const { at, quote, role } = parts[chosen]
    const index = roles.indexOf(role)
    heading.textContent = source.slice(0, at)
    const mark = add(heading, 'mark', quote)
    mark.style.setProperty('--part', colors[index])
    heading.append(source.slice(at + quote.length))
    const mapped = range && subrange(range, source, at, quote.length)
    if (!mapped) {
      stale.textContent = '无法定位到当前网页，仅在卡片中标示。'
      return
    }
    const h = new Highlight(mapped)
    h.priority = 5
    CSS.highlights.set('verso-clause-' + index, h)
    if (range) {
      const node = range.commonAncestorContainer
      watch = new MutationObserver(() => {
        if (target.isConnected) paint(!target.inert)
        else clearStructure()
      })
      watch.observe(node instanceof Text ? node.parentElement! : node, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
        attributeFilter: ['hidden', 'aria-hidden', 'inert'],
      })
    }
  }
  paint(!target.inert)
  return paint
}
