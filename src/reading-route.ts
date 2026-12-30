import { localKey } from './local-key.ts'
import { cleanProgress, recommend, routes, type Progress } from './route-data.ts'
import { rpc } from './shared.ts'
const { add, icon, loading } = globalThis.versoUI
export const routeStyle = `
.road{border-bottom:1px solid var(--line);padding:2px 0 5px}
.road-head{width:100%;color:var(--ink);padding:3px 6px}
.road-head span{margin-right:auto}
.road-head small{font:12px system-ui;color:var(--dim);font-variant-numeric:tabular-nums}
.road-head svg{width:15px;color:var(--dim)}
.road-head[aria-expanded=true] svg{rotate:180deg}
.route-body{display:grid;grid-template-rows:1fr;opacity:1}
.route-body[inert]{grid-template-rows:0fr;opacity:0}
.route-body>div{overflow:hidden;min-height:0}
.road-mode{display:flex;gap:4px;padding:5px 2px}
.road-mode button{flex:1;padding:5px 2px;font-size:12px}
.road-mode button[aria-pressed=true]{color:var(--accent);background:var(--tint)}
.road-track{height:3px;background:var(--wash);margin:4px 6px 10px;border-radius:3px}
.road-track div{height:100%;border-radius:inherit;transform-origin:left;background:var(--accent)}
.stop{display:flex;align-items:center;position:relative}
.stop:not(:last-child):before{content:"";position:absolute;left:15px;top:50%;height:100%;width:1px;background:var(--line)}
.stop button:first-child{flex:1;justify-content:flex-start;text-align:left;white-space:normal;min-width:0;padding:5px 4px;gap:10px;font:13px/1.45 system-ui;color:var(--ink)}
.stop button:first-child:before{content:attr(data-number);position:relative;flex:none;text-align:center;background:var(--paper);box-shadow:inset 0 0 0 1px var(--line);color:var(--dim);font:500 11px/22px system-ui;width:22px;border-radius:50%}
.stop button[aria-current=step]:before{background:var(--accent);color:var(--paper);box-shadow:none}
.stop button[aria-current=step]{color:var(--accent);font-weight:600}
.stop:has([aria-checked=true]) button:first-child{color:var(--dim)}
.stop button[role=checkbox]:before{content:"";position:absolute;width:16px;height:16px;border:1px solid color-mix(in srgb,var(--dim) 54%,transparent);border-radius:5px}
.stop button[aria-checked=true]:before{background:var(--accent);border-color:transparent}
.stop .icon svg{width:12px;position:relative;stroke:var(--paper);stroke-width:2.5;opacity:0}
.stop button[aria-checked=true] svg{opacity:1}
.route-body small{display:block;color:var(--dim);font-size:12px;padding:5px}
.route-body small:empty{display:none}
@media(prefers-reduced-motion:no-preference){
.route-body{transition:grid-template-rows var(--expand),opacity var(--fade)}
.road-head svg{transition:rotate .21s}
.road-track div{transition:transform .25s ease-out}
.stop button:before,.stop button,.stop svg{transition:color .2s,background-color .18s,opacity .17s}
.road-steps{animation:reveal .21s ease-out}
}
`
export function readingRoute(
  panel: HTMLElement,
  titles: HTMLElement[],
  level: (el: HTMLElement) => number,
  jump: (el: HTMLElement) => void,
  signal: AbortSignal,
) {
  if (titles.length < 2) return
  const root = add(panel, 'div', '', 'road')
  const toggle = add(root, 'button', '', 'road-head')
  add(toggle, 'span', '阅读路线')
  const summary = add(toggle, 'small')
  icon(toggle, 'down')
  const drawer = add(root, 'div', '', 'route-body')
  const inner = add(drawer, 'div')
  drawer.inert = true
  toggle.ariaExpanded = 'false'
  const url = location.href.split('#')[0]
  toggle.onclick = () => {
    drawer.inert = !drawer.inert
    toggle.ariaExpanded = String(!drawer.inert)
    if (!drawer.inert && !inner.childElementCount) void open()
  }
  async function open() {
    loading(inner, 1)
    const chapters = titles.map((el) => ({
      depth: level(el),
      title: globalThis.versoResearch.original(el, 180),
    }))
    const seen = new Map<string, number>()
    const keys = chapters.map(({ depth, title }) => {
      const id = localKey(depth + ' ' + title)
      const n = seen.get(id) || 0
      seen.set(id, n + 1)
      return id + n.toString(16).padStart(4, '0')
    })
    const load = await rpc<{ value: Progress; remember: boolean }>({ action: 'readRoute' }).catch(
      () => null,
    )
    if (signal.aborted) return
    const state = cleanProgress(load?.value)
    inner.replaceChildren()
    inner.ariaBusy = 'false'
    const modes = add(inner, 'div', '', 'road-mode')
    const buttons = routes.map((label, i) => {
      const b = add(modes, 'button', label)
      b.onclick = () => {
        if (i === state.mode) return
        state.mode = i
        render()
        save()
      }
      return b
    })
    const track = add(inner, 'div', '', 'road-track')
    const bar = add(track, 'div')
    const explanation = add(inner, 'small')
    const list = add(inner, 'div')
    const status = add(inner, 'small')
    status.ariaLive = 'polite'
    const warning = '进度暂时无法保存'
    const tip = load ? (load.remember ? '' : '进度仅保留在本标签页') : warning
    status.textContent = tip
    let revision = 0
    async function save() {
      const rev = ++revision
      if (!load) return
      if (url !== location.href.split('#')[0]) {
        status.textContent = '文章已切换，请重新打开研读面板。'
        return
      }
      try {
        const result = await rpc<{ remember: boolean }>({ action: 'readRoute', value: state })
        if (rev === revision) status.textContent = result.remember ? '' : '进度仅保留在本标签页'
      } catch {
        if (rev === revision) status.textContent = warning
      }
    }
    function render() {
      const { mode } = state
      buttons.forEach((b, i) => (b.ariaPressed = String(i === mode)))
      const { steps, fallback } = recommend(chapters, mode)
      explanation.textContent = !steps.length
        ? '没有可用章节。'
        : fallback
          ? '章节主题不明确，按原文顺序阅读。'
          : ''
      const done = new Set(state.done[mode].filter((id) => steps.some((i) => keys[i] === id)))
      list.replaceChildren()
      const wrap = add(list, 'div', '', 'road-steps')
      const rows = steps.map((i, number) => {
        const line = add(wrap, 'div', '', 'stop')
        const link = add(line, 'button', chapters[i].title)
        link.dataset.number = String(number + 1)
        link.onclick = () => {
          if (titles[i].isConnected) jump(titles[i])
          else status.textContent = '章节已变化，请重新打开研读面板。'
        }
        const box = add(line, 'button', '', 'icon')
        box.role = 'checkbox'
        box.ariaLabel = '已读 · ' + chapters[i].title
        icon(box, 'check')
        box.onclick = () => {
          if (done.has(keys[i])) done.delete(keys[i])
          else done.add(keys[i])
          state.done[mode] = [...done]
          refresh()
          save()
        }
        return { link, box, id: keys[i] }
      })
      function refresh() {
        const next = rows.find((r) => !done.has(r.id))
        for (const r of rows) {
          r.box.ariaChecked = String(done.has(r.id))
          r.link.ariaCurrent = r === next ? 'step' : 'false'
        }
        summary.textContent = routes[mode] + ' · ' + done.size + ' / ' + steps.length
        bar.style.transform = 'scaleX(' + done.size / Math.max(1, steps.length) + ')'
      }
      refresh()
    }
    render()
  }
}
