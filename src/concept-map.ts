import { neighbors } from './term-edges.ts'
import type { DomainTerm, Occurrence } from './domain-terms.ts'
const { add, icon } = globalThis.versoUI
export const graphStyle = `
.graph{border-top:1px solid var(--line);padding:12px 2px 0}
.graph-head{display:flex;align-items:center;gap:4px;margin-bottom:3px}
.graph-head strong{font:600 19px/1.4 Georgia,serif;flex:1;min-width:0}
.graph-head button{font-size:12px;min-width:26px;padding:2px 6px}
.graph .gloss{display:block;font:13px/1.55 system-ui;white-space:normal;text-align:left;min-height:0;padding:2px 0;color:var(--accent);max-width:100%;overflow-wrap:anywhere}
.graph .gloss:hover{background:transparent;text-decoration:underline dotted;text-underline-offset:3px}
.concept-path{display:grid;grid-template-columns:minmax(0,1fr) 24px minmax(0,1.58fr);margin:14px 0 10px;align-items:center;row-gap:4px}
.concept-path .hub{grid-column:1;grid-row:1/-1;background:var(--tint);color:var(--accent);text-align:center;border-radius:10px;font:600 13px/1.48 system-ui;padding:8px 5px;overflow-wrap:anywhere}
.concept-path .branch{grid-column:2;height:100%;position:relative}
.branch:before,.branch:after{content:"";position:absolute;top:-2px;bottom:-2px;left:50%;border-left:1px solid var(--line)}
.branch:after{top:50%;right:0;border:0;border-top:1px solid var(--line)}
.hub{position:relative}
.hub:after{content:"";position:absolute;left:100%;width:12px;top:50%;border-top:1px solid var(--line)}
.branch:first-of-type:before{top:50%}
.branch:last-of-type:before{bottom:50%}
.concept-path .node{display:flex;align-items:center;padding:2px 3px 2px 2px;border-radius:9px}
.concept-path .node:has([aria-pressed=true]){background:var(--wash)}
.concept-path .node button:first-child{flex:1;white-space:normal;min-width:0;overflow-wrap:anywhere;text-align:left;justify-content:flex-start;padding:4px 7px;color:var(--ink);font:500 13px/1.42 system-ui}
.concept-path .node button[aria-pressed=true]{background:transparent;color:var(--accent)}
.concept-path .node .icon{width:24px;min-width:24px}
.concept-path .node .icon svg{width:14px;rotate:180deg}
.graph-example{padding:11px 12px;background:var(--wash);border-radius:11px}
.graph-example div{display:flex;align-items:center;gap:3px}
.graph-example small{margin-right:auto}
.graph-example button{padding:2px 5px;min-height:24px;font-size:12px;color:var(--accent)}
.graph-example p{font:14px/1.6 Georgia,serif;margin:6px 0 1px}
.graph-example mark{color:var(--accent);font-weight:600;background:transparent}
.graph .pages{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px}
.graph .pages button{font-size:12px}
.graph .pages button:disabled{opacity:.4}
@media(prefers-reduced-motion:no-preference){.graph,.graph-example p,.concept-path .node{animation:reveal .19s ease-out both}.node{transition:background .16s}}
`
export function conceptMap(
  root: HTMLElement,
  center: DomainTerm,
  items: DomainTerm[],
  blocks: string[],
  visit: (term: DomainTerm, p: Occurrence) => void,
  back: () => void,
) {
  const previous: DomainTerm[] = []
  function show(t: DomainTerm, page = 0, focus = false) {
    root.replaceChildren()
    const panel = add(root, 'div', '', 'graph')
    const head = add(panel, 'div', '', 'graph-head')
    const undo = add(head, 'button', '', 'icon')
    undo.ariaLabel = undo.title = previous.length ? '上个概念' : '返回术语'
    icon(undo, 'back')
    undo.onclick = () => (previous.length ? show(previous.pop()!, 0, true) : back())
    const title = add(head, 'strong', t.name)
    title.tabIndex = -1
    if (focus) title.focus({ preventScroll: true })
    const first = add(head, 'button', t.definition && !t.conflict ? '定位定义' : '首次出现')
    first.onclick = () => visit(t, (!t.conflict && t.definition) || t.places[0])
    if (t.meaning && !t.conflict) add(panel, 'button', t.meaning, 'gloss').onclick = first.onclick
    const edges = neighbors(t, items, blocks)
    if (!edges.length) {
      add(panel, 'small', '未找到同段出现的其他术语。')
      return
    }
    const list = edges.slice(page * 5, page * 5 + 5)
    const graph = add(panel, 'div', '', 'concept-path')
    graph.style.gridTemplateRows = 'repeat(' + list.length + ',auto)'
    add(graph, 'div', t.name, 'hub')
    const buttons = list.map(({ term }, i) => {
      add(graph, 'i', '', 'branch')
      const row = add(graph, 'div', '', 'node')
      row.style.animationDelay = i * 24 + 'ms'
      const choose = add(row, 'button', term.name)
      choose.onclick = () => example(i)
      const explore = add(row, 'button', '', 'icon')
      explore.ariaLabel = explore.title = '展开 ' + term.name + ' 的关系'
      icon(explore, 'back')
      explore.onclick = () => {
        previous.push(t)
        show(term, 0, true)
      }
      return choose
    })
    if (edges.length > 5) {
      const nav = add(panel, 'div', '', 'pages')
      const prev = add(nav, 'button', '上一组')
      prev.disabled = page === 0
      prev.onclick = () => show(t, page - 1, true)
      add(nav, 'small', page + 1 + ' / ' + Math.ceil(edges.length / 5))
      const next = add(nav, 'button', '下一组')
      next.disabled = (page + 1) * 5 >= edges.length
      next.onclick = () => show(t, page + 1, true)
    }
    const detail = add(panel, 'div', '', 'graph-example')
    detail.ariaLive = 'polite'
    function example(i: number, j = 0) {
      buttons.forEach((b, k) => (b.ariaPressed = String(k === i)))
      const { term, matches } = list[i]
      const { p, other, same } = matches[j]
      // Keep original offsets through matching. Collapse masked notation only at display time.
      const text = blocks[p.block]
      const display = (s: string) => s.replace(/\uFFFC+/g, '…')
      const pair = [
        { at: p.at, length: t.name.length },
        { at: other.at, length: term.name.length },
      ].sort((a, b) => a.at - b.at)
      detail.replaceChildren()
      const bar = add(detail, 'div')
      add(
        bar,
        'small',
        (same ? '同句' : '同段') + (matches.length > 1 ? ' · ' + (j + 1) + ' / ' + matches.length : ''),
      )
      if (matches.length > 1)
        add(bar, 'button', '下一例').onclick = () => {
          example(i, (j + 1) % matches.length)
          detail.querySelector('button')?.focus({ preventScroll: true })
        }
      add(bar, 'button', '定位原文').onclick = () => visit(term, other)
      const line = add(detail, 'p')
      let start = Math.max(0, pair[0].at - 78)
      const sentence = text.slice(start, pair[0].at)
      const boundaryStart = Math.max(
        sentence.lastIndexOf('. '),
        sentence.lastIndexOf('? '),
        sentence.lastIndexOf('。'),
      )
      if (boundaryStart >= 0) start += boundaryStart + 1
      else if (start) line.append('…')
      for (const { at, length } of pair) {
        const prefix = text.slice(start, at)
        line.append(display(!start ? prefix.replace(/^\uFFFC+\s*[:：]\s*/, '') : prefix))
        add(line, 'mark', text.slice(at, at + length))
        start = at + length
      }
      const tail = text.slice(start, start + 105)
      const boundary = tail.search(/[。！？]|[.!?](?=\s|$)/)
      line.append(
        display(
          boundary >= 0 ? tail.slice(0, boundary + 1) : tail + (text.length > start + 105 ? '…' : ''),
        ),
      )
    }
    example(0)
  }
  show(center)
}
