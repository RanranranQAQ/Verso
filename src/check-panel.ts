import { inspect, applyCheck, type Doubt } from './checks.ts'
import type { Term } from './shared.ts'
import type { Work } from './content.ts'
const { add, icon } = globalThis.versoUI
const ignored = new WeakMap<Work, Set<string>>()
function id(v: Doubt) {
  return JSON.stringify([v.kind, v.source, v.found, v.expected, v.at])
}
function list(row: Work, text: string, terms: Term[]) {
  const skip = ignored.get(row)
  return inspect(row.input.text, text, terms).filter((v) => !skip?.has(id(v)))
}
export function decorate(
  dot: HTMLButtonElement,
  edit: HTMLButtonElement,
  row: Work,
  text: string,
  terms: Term[],
) {
  const count = list(row, text, terms).length
  for (const el of [dot, edit]) {
    el.toggleAttribute('data-doubt', !!count)
    el.ariaDescription = count ? count + ' 处译文待核对' : null
  }
  if (count) {
    const tip = edit.nextElementSibling
    const label = '核对译文 · ' + count + ' 处'
    if (tip instanceof HTMLElement && tip.hasAttribute('popover')) tip.textContent = label
    else edit.title = label
  }
}
export const hintStyle = `
button[data-doubt]:not(.dot){position:relative}
button[data-doubt]::after{content:"";position:absolute;right:3px;top:3px;width:5px;height:5px;background:#d3994e;border-radius:50%;box-shadow:0 0 0 1px var(--paper)}
`
export const checkStyle = `
.check-panel{margin:0;display:grid;grid-template-rows:1fr;opacity:1}
.check-panel[inert]{grid-template-rows:0fr;opacity:0}
.check-panel>div,.check-detail>div{min-height:0;overflow:hidden}
.check-head,.check-controls{display:flex;align-items:center;gap:4px}
.check-head{margin:9px 0 0}
.check-head button:first-child{font:550 12px system-ui;color:var(--ink);margin-left:-4px;gap:6px}
.check-head button:first-child:before{content:"";width:6px;height:6px;background:#d3994e;border-radius:50%}
.check-head button svg{width:13px;height:13px}
.check-head button[aria-expanded=true] svg{rotate:180deg}
.check-head small{margin-left:auto;font-variant-numeric:tabular-nums}
.check-head .icon{min-width:23px;min-height:23px;padding:3px}
.check-head .next svg{rotate:180deg}
.check-detail{display:grid;grid-template-rows:1fr;opacity:1}
.check-detail[inert]{grid-template-rows:0fr;opacity:0}
.comparison{margin-top:4px;background:var(--wash);padding:10px 12px 9px;border-radius:11px;display:grid;grid-template-columns:auto minmax(0,1fr);align-items:baseline;gap:4px 14px;text-align:left;overflow-wrap:anywhere}
.comparison span{font:14px/1.5 system-ui;white-space:pre-wrap}
.comparison small{display:block}
.check-controls{grid-column:1/-1;margin-top:4px}
.check-controls button{min-height:26px;font:500 12px system-ui}
.check-controls button:first-child{margin-left:-5px;margin-right:auto}
@media(prefers-reduced-motion:no-preference){
 .check-head svg{transition:rotate .2s}
 .check-panel,.check-detail{transition:grid-template-rows var(--expand),opacity var(--fade)}
 .comparison{animation:reveal .19s ease-out}
}
`
export function checkPanel(
  parent: HTMLElement,
  row: Work,
  field: HTMLTextAreaElement,
  terms: () => Term[],
  update: () => void,
) {
  const panel = add(parent, 'div', '', 'check-panel')
  const inner = add(panel, 'div')
  const head = add(inner, 'div', '', 'check-head')
  const toggle = add(head, 'button')
  const pos = add(head, 'small')
  const arrows = ['上一处', '下一处'].map((label, i) => {
    const b = add(head, 'button', '', 'icon' + (i ? ' next' : ''))
    icon(b, 'back')
    b.title = b.ariaLabel = label
    b.onclick = () => {
      current = (current + (i ? 1 : -1) + items.length) % items.length
      open = true
      paint()
    }
    return b
  })
  const detail = add(inner, 'div', '', 'check-detail')
  const wrap = add(detail, 'div')
  detail.id = 'checks'
  toggle.setAttribute('aria-controls', detail.id)
  let open = true,
    current = 0,
    items: Doubt[] = [],
    last = '',
    busy = false,
    first = true
  toggle.onclick = () => {
    open = !open
    paint()
  }
  function paint() {
    panel.inert = !items.length
    const item = items[current]
    if (!item) return
    const { kind, source, found, expected, at } = item
    toggle.textContent = kind + '待核对'
    toggle.ariaExpanded = String(open)
    icon(toggle, 'down')
    pos.textContent = items.length > 1 ? current + 1 + ' / ' + items.length : ''
    arrows.forEach((b) => (b.hidden = items.length < 2))
    detail.inert = !open
    if (!open) return
    wrap.replaceChildren()
    const grid = add(wrap, 'div', '', 'comparison')
    grid.ariaLive = 'polite'
    const pair = (name: string, text: string) => {
      add(grid, 'small', name)
      add(grid, 'span', text)
    }
    pair('原文', source)
    pair('译文', found)
    if (expected && expected !== source) pair('约定', expected)
    const actions = add(grid, 'div', '', 'check-controls')
    const edit = add(actions, 'button', at === undefined ? '手动修改' : '定位译文')
    edit.onclick = () => {
      field.focus()
      if (at !== undefined && last === field.value) field.setSelectionRange(at, at + found.length)
    }
    add(actions, 'button', '忽略').onclick = () => {
      if (busy || last !== field.value) return
      const skip = ignored.get(row) || new Set<string>()
      skip.add(id(item))
      ignored.set(row, skip)
      first = true
      update()
      if (items.length) toggle.focus({ preventScroll: true })
      else field.focus({ preventScroll: true })
    }
    const result = applyCheck(row.input.text, last, item)
    if (result !== undefined)
      add(actions, 'button', kind === '术语' ? '采用约定' : '采用原文', 'primary').onclick = () => {
        if (busy || field.value !== last) return
        field.value = result
        update()
        field.focus({ preventScroll: true })
        const offset = result.indexOf(expected!, at!)
        field.setSelectionRange(offset, offset + expected!.length)
      }
  }
  return (locked: boolean) => {
    busy = locked
    inner.inert = locked
    if (!first && field.value === last) return
    first = false
    last = field.value
    items = list(row, last, terms())
    current = Math.max(0, Math.min(current, items.length - 1))
    paint()
  }
}
