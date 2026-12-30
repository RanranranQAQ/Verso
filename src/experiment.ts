import type { ReadingReply } from './evidence-data.ts'
import { layer } from './layer.ts'
import {
  direction,
  metricText,
  difference,
  score,
  expandRows,
  ranks,
  exportGrid,
  type Direction,
} from './experiment-data.ts'
import { rpc, errorText } from './shared.ts'
import { darkSurface } from './theme.ts'
const { add, icon, loading, prose, surface, dismiss } = globalThis.versoUI
const { visible, notation } = globalThis.versoResearch
type Cell = HTMLTableCellElement
const tableStyle = `
.inside{padding:13px 15px 15px}
.content>.caption{font:13px/1.6 system-ui;color:var(--dim);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.actions.export{gap:1px}
.actions.export button{font-size:12px;min-width:0;padding:0 7px}
.metrics{overflow:auto;overscroll-behavior-x:contain;border:1px solid var(--line);border-radius:11px;max-height:min(46vh,400px);scroll-padding:56px 0 0 165px}
.metrics table{min-width:100%;border-collapse:separate;border-spacing:0;font:13px/1.45 system-ui;font-variant-numeric:tabular-nums}
.metrics :is(td,th){text-align:right;white-space:nowrap;padding:7px 10px;max-width:215px;overflow:hidden;text-overflow:ellipsis;background:var(--paper)}
.metrics th{position:sticky;top:0;background:var(--wash);padding:0;z-index:2;font-weight:550}
.metrics thead th:first-child{padding:8px 10px;z-index:3}
.metrics tr>*:first-child{position:sticky;left:0;text-align:left;max-width:min(166px,34vw);z-index:1;box-shadow:1px 0 var(--line)}
.metrics button{justify-content:space-between;padding:5px 8px;width:100%;font:inherit;border-radius:0;color:inherit}
.metrics button:focus-visible{outline-offset:-2px}
.metrics th button{max-width:176px;white-space:nowrap;overflow-wrap:normal;word-break:normal;text-align:left;line-height:1.35;min-height:40px;gap:4px}
.metrics th button span{max-width:135px;overflow:hidden;text-overflow:ellipsis}
.metrics th button small{display:block;font:500 11px/1.4 system-ui;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:133px}
.metrics th button svg{flex:none;width:13px;height:13px;color:var(--accent)}
.metrics th button.low svg{rotate:180deg}
.metrics th button.unknown svg{opacity:.55}
.metrics td:first-child{padding:0}
.metrics td button{justify-content:flex-start;gap:8px}
.metrics td button span{overflow:hidden;text-overflow:ellipsis;min-width:0}
.metrics td button i{display:grid;place-items:center;width:16px;height:16px;border-radius:50%;background:var(--wash);color:var(--dim);font:600 10px system-ui;flex:none}
.metrics tr[data-selected] i{background:var(--accent);color:var(--paper)}
.metrics tr[data-selected]>td,.metrics .cross{background:var(--wash)}
.metrics .active,.metrics tr[data-selected]>td:first-child{background:var(--tint);color:var(--accent)}
.metrics [data-rank="1"]{color:var(--accent);font-weight:700}
.metrics [data-rank="2"]{text-decoration:underline dotted;text-underline-offset:4px}
.legend{display:flex;gap:11px;color:var(--dim);align-items:center;font:12px system-ui;flex-wrap:wrap}
.legend span:first-child{color:var(--accent);font-weight:650}
.legend span+span{text-decoration:underline dotted;text-underline-offset:4px}
.legend button{margin-left:auto;font-size:12px;padding:0 5px;min-height:24px}
.inside .content>.legend{margin-top:6px}
.compare-grid{display:grid;grid-template-rows:1fr;opacity:1}
.compare-grid[inert]{grid-template-rows:0fr;opacity:0;margin-top:0}
.comparison{min-height:0;overflow:clip;display:flex;flex-direction:column;gap:6px}
.comparison>div{display:flex;align-items:baseline;gap:10px;color:var(--dim);font-size:13px}
.comparison strong{color:var(--ink);font-weight:600;font-variant-numeric:tabular-nums;white-space:nowrap;margin-left:auto}
.comparison .good{color:light-dark(#186848,#87d6b9)}
.comparison .bad{color:var(--accent)}
.comparison .pair{font-weight:550;color:var(--ink)}
.experiment-footer{border-top:1px solid var(--line);padding-top:9px;display:flex;gap:9px;align-items:center;justify-content:space-between}
.experiment-footer button{background:var(--tint);color:var(--accent)}
.table-lights{position:fixed;inset:0;overflow:clip;pointer-events:none}
.table-lights i{position:absolute;pointer-events:none;background:#96304e12;border-radius:3px}
.table-lights i.cell{box-shadow:inset 0 0 0 1.3px #a33554}
@media(prefers-reduced-motion:no-preference){
 .metrics td,.metrics th,.metrics button,.metrics i{transition:background-color .14s,color .14s}
 .metrics th svg{transition:rotate .18s ease}
 .compare-grid{transition:grid-template-rows var(--expand),opacity var(--fade),margin-top .2s}
 .comparison>div{animation:reveal .19s ease-out}
 .table-lights i{transition:opacity .13s}
}
`
function read(table: HTMLTableElement) {
  const rows = Array.from(table.rows).filter((r) => r.parentElement?.tagName !== 'TFOOT' && visible(r))
  if (rows.length < 2 || rows.length > 2000) return
  const value = new Map<Cell, string>()
  const grid = expandRows(
    rows.map((r, i) =>
      Array.from(r.cells)
        .filter(visible)
        .map((cell) => {
          value.set(cell, notation(cell, 1500))
          let count = cell.rowSpan
          if (!count) {
            count = 1
            while (rows[i + count]?.parentElement === r.parentElement) count++
          }
          return { value: cell, rows: count, cols: cell.colSpan }
        }),
    ),
  )
  const get = (cell?: Cell) => (cell ? value.get(cell) || '' : '')
  const text = grid.map((row) => row.map(get))
  const size = Math.max(...grid.map((r) => r.length))
  const explicit = rows.filter((r) => r.parentElement === table.tHead).length
  const start = explicit || text.findIndex((r) => r.slice(1).some((v) => score(v)))
  if (size < 2 || start < 0 || start >= rows.length - 1) return
  const columns = Array.from({ length: size }, (_, i) => i).filter((i) => text.some((r) => r[i]))
  const headers = columns.map(
    (c) =>
      [
        ...new Set(
          text
            .slice(0, start)
            .map((r) => r[c])
            .filter(Boolean),
        ),
      ].join(' · ') || (c === 0 ? '项目' : '列 ' + (c + 1)),
  )
  const data = text.slice(start).map((r) => columns.map((c) => r[c] || ''))
  const metrics = headers.map((name, i) => {
    const values = data.map((r) => score(r[i]))
    return { name, values, dir: direction(name), numeric: i > 0 && values.filter(Boolean).length >= 2 }
  })
  if (!metrics.some((m) => m.numeric)) return
  const caption =
    table.caption || table.closest('figure,.ltx_table')?.querySelector('figcaption,.ltx_caption')
  return {
    caption: caption && visible(caption) ? notation(caption, 700) : '',
    data,
    headers,
    metrics,
    columns,
    value,
    grid,
    start,
    rows,
  }
}
type Grid = NonNullable<ReturnType<typeof read>>
const arrows: Record<Direction, string> = { high: '越高越好', low: '越低越好', unknown: '未指定方向' }
const order: Direction[] = ['unknown', 'high', 'low']
function exportTable(grid: Grid, kind: 'csv' | 'md') {
  const raw = exportGrid([grid.headers, ...grid.data], kind)
  const url = URL.createObjectURL(
    new Blob([raw], { type: kind === 'csv' ? 'text/csv;charset=utf-8' : 'text/markdown;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download =
    (grid.caption || document.title || '实验表格').replace(/[\\/:*?"<>|]/g, '-').slice(0, 74) +
    '.' +
    kind
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

function analyze(table: HTMLTableElement, g: Grid) {
  const ui = layer('实验表格', table, tableStyle, undefined, Math.min(620, 198 + g.headers.length * 74))
  const { signal, body, header, box } = ui
  const downloads = add(header, 'div', '', 'actions export')
  ui.title.after(downloads)
  for (const kind of ['csv', 'md'] as const) {
    const button = add(downloads, 'button', kind === 'csv' ? 'CSV' : 'Markdown')
    button.title = '导出' + button.textContent
    button.onclick = () => {
      exportTable(g, kind)
      globalThis.versoResearch.done(button, '已导出')
    }
  }
  if (g.caption) {
    const caption = add(body, 'div', g.caption, 'caption')
    caption.title = g.caption
  }
  const viewport = add(body, 'div', '', 'metrics')
  viewport.tabIndex = 0
  viewport.ariaLabel = '选择两行比较，点击列名调整指标方向'
  const grid = add(viewport, 'table')
  grid.ariaLabel = g.caption || '实验数据'
  const head = add(add(grid, 'thead'), 'tr')
  const tbody = add(grid, 'tbody')
  const legend = add(body, 'div', '', 'legend')
  add(legend, 'span', '最佳')
  add(legend, 'span', '次优')
  const clear = add(legend, 'button', '清除选择')
  clear.hidden = true
  const compare = add(body, 'div', '', 'compare-grid')
  compare.inert = true
  const diff = add(compare, 'div', '', 'comparison')
  diff.ariaLive = 'polite'
  const answer = add(body, 'div', '', 'prose')
  answer.hidden = true
  const footer = add(ui.wrap, 'div', '', 'experiment-footer')
  add(footer, 'small', '选两行比较 · 点列名调整方向')
  const explain = add(footer, 'button', '解读实验')
  explain.prepend(icon(explain, 'sparkle'))
  const names = g.metrics.map((m) =>
    m.numeric ? m.name.replace(/[↑⇧▲↓⇩▼]/g, '').trim() || m.name : m.name,
  )
  const chosen: number[] = []
  let run = ''
  const markers = add(box.parentNode!, 'div', '', 'table-lights')
  box.before(markers)
  const lights = [add(markers, 'i'), add(markers, 'i'), add(markers, 'i', '', 'cell')]
  const cells: HTMLTableCellElement[][] = []
  let highlighted: Element[] = []
  let r = -1,
    c = -1
  function reset() {
    for (const el of highlighted) el.classList.remove('cross', 'active')
    highlighted = []
    markers.hidden = true
    r = c = -1
  }
  function place() {
    if (r < 0 || c < 0 || !table.isConnected) {
      markers.hidden = true
      return
    }
    const tr = g.rows[r + g.start]
    const cell = g.grid[r + g.start][g.columns[c]]
    if (!cell || !cell.isConnected) {
      markers.hidden = true
      return
    }
    const row = tr.getBoundingClientRect(),
      col = cell.getBoundingClientRect(),
      area = table.getBoundingClientRect()
    let l = area.left,
      t = area.top,
      b = area.bottom,
      end = area.right
    for (
      let parent = table.parentElement;
      parent && parent !== document.body;
      parent = parent.parentElement
    ) {
      const style = getComputedStyle(parent)
      if (style.overflow === 'visible') continue
      const clip = parent.getBoundingClientRect()
      if (style.overflowX !== 'visible') {
        l = Math.max(l, clip.left)
        end = Math.min(end, clip.right)
      }
      if (style.overflowY !== 'visible') {
        t = Math.max(t, clip.top)
        b = Math.min(b, clip.bottom)
      }
    }
    markers.hidden = false
    for (const [i, el] of lights.entries()) {
      const x = i === 0 ? l : Math.max(l, col.left),
        y = i === 1 ? t : Math.max(t, row.top)
      const w = (i === 0 ? end : Math.min(end, col.right)) - x,
        h = (i === 1 ? b : Math.min(b, row.bottom)) - y
      el.hidden = w <= 0 || h <= 0
      el.style.cssText =
        'left:' + x + 'px;top:' + y + 'px;width:' + Math.max(0, w) + 'px;height:' + Math.max(0, h) + 'px'
    }
  }
  function focus(y: number, x: number) {
    if (y === r && x === c) return
    reset()
    if (y < 0 || x < 0 || !cells[y]?.[x]) return
    r = y
    c = x
    highlighted = [...cells[y], head.cells[x], ...cells.map((row) => row[x])]
    for (const item of highlighted) item.classList.add('cross')
    cells[y][x].classList.add('active')
    place()
  }
  markers.hidden = true
  const opts = { signal, passive: true }
  window.addEventListener('resize', place, opts)
  window.addEventListener('scroll', place, { ...opts, capture: true })
  table.addEventListener(
    'pointerover',
    (e) => {
      const cell = e.target instanceof Element ? (e.target.closest('td,th') as Cell) : null
      if (!cell) return
      const y = g.rows.indexOf(cell.parentElement as HTMLTableRowElement)
      focus(y - g.start, g.columns.indexOf(g.grid[y]?.indexOf(cell)))
    },
    opts,
  )
  for (const node of [table, viewport]) node.addEventListener('pointerleave', reset, opts)
  function invalidate() {
    if (run) void rpc({ action: 'cancel', run }).catch(() => {})
    run = ''
    if (signal.aborted) return
    answer.hidden = true
    answer.replaceChildren()
    explain.disabled = false
    explain.classList.remove('progress')
  }
  signal.addEventListener('abort', invalidate, { once: true })
  function reveal(el: HTMLElement) {
    requestAnimationFrame(() => {
      if (signal.aborted || el.hidden || el.inert) return
      const offset = el.getBoundingClientRect().top - body.getBoundingClientRect().top
      body.scrollBy({
        top: Math.min(offset, Math.max(0, offset + el.scrollHeight - body.clientHeight)),
        behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
      })
    })
  }
  function refresh() {
    invalidate()
    for (const [y, row] of cells.entries()) {
      const n = chosen.indexOf(y)
      row[0].parentElement!.toggleAttribute('data-selected', n >= 0)
      const b = row[0].querySelector('button')!
      b.ariaPressed = String(n >= 0)
      b.querySelector('i')!.textContent = n < 0 ? String(y + 1) : n === 0 ? 'A' : 'B'
    }
    clear.hidden = !chosen.length
    compare.inert = chosen.length !== 2
    explain.textContent = chosen.length === 2 ? '解读差异' : '解读实验'
    explain.prepend(icon(explain, 'sparkle'))
    if (compare.inert) return
    diff.replaceChildren()
    const [a, b] = chosen
    add(
      diff,
      'div',
      'B − A　' +
        (g.data[b][0] || '第 ' + (b + 1) + ' 行') +
        '  对比  ' +
        (g.data[a][0] || '第 ' + (a + 1) + ' 行'),
      'pair',
    )
    for (const [i, m] of g.metrics.entries()) {
      if (!m.numeric) continue
      const delta = difference(m.values[a], m.values[b], m.dir, m.name)
      if (!delta) continue
      const line = add(diff, 'div', names[i])
      const good = delta.trend === '提升',
        bad = delta.trend === '下降'
      add(
        line,
        'strong',
        delta.label + (delta.trend ? ' · ' + delta.trend : ''),
        good ? 'good' : bad ? 'bad' : '',
      )
    }
    if (diff.childElementCount === 1) add(diff, 'small', '两行没有单位一致的可比数值。')
    reveal(compare)
  }
  clear.onclick = () => {
    chosen.length = 0
    refresh()
  }
  for (const [y, row] of g.data.entries()) {
    const tr = add(tbody, 'tr')
    cells.push(
      row.map((value, x) => {
        const cell = add(tr, 'td')
        if (x === 0) {
          const button = add(cell, 'button')
          button.ariaLabel = '比较第 ' + (y + 1) + ' 行 ' + value
          button.ariaPressed = 'false'
          add(button, 'i', String(y + 1))
          add(button, 'span', value || '第 ' + (y + 1) + ' 行')
          button.onclick = () => {
            const i = chosen.indexOf(y)
            if (i >= 0) chosen.splice(i, 1)
            else {
              if (chosen.length === 2) chosen.shift()
              chosen.push(y)
            }
            refresh()
          }
          button.onfocus = () => focus(y, 0)
          button.onblur = reset
        } else cell.textContent = metricText(value) || '—'
        cell.title = value
        cell.onpointerenter = () => focus(y, x)
        return cell
      }),
    )
  }
  for (const [x, m] of g.metrics.entries()) {
    const th = add(head, 'th')
    if (!m.numeric) {
      th.textContent = m.name
      continue
    }
    const b = add(th, 'button')
    function redraw() {
      const labels = m.name
        .replace(/[↑⇧▲↓⇩▼]/g, '')
        .trim()
        .split(' · ')
      b.replaceChildren()
      const label = add(b, 'span')
      if (labels.length > 1) add(label, 'small', labels.slice(0, -1).join(' · '))
      label.append(labels.at(-1) || m.name)
      b.className = m.dir
      b.title = b.ariaLabel = names[x] + ' · ' + arrows[m.dir] + '，点击切换'
      const arrow = icon(b, 'send')
      if (m.dir === 'unknown')
        arrow.querySelector('path')!.setAttribute('d', 'M8 20V4L4 8M16 4V20L20 16')
      const rank = ranks(m.values, m.dir)
      cells.forEach((row, y) => (row[x].dataset.rank = String(rank[y])))
    }
    b.onclick = () => {
      m.dir = order[(order.indexOf(m.dir) + 1) % order.length]
      redraw()
      refresh()
    }
    redraw()
  }
  explain.onclick = async () => {
    if (run) return
    const selected = chosen.length === 2 ? chosen : []
    const report = JSON.stringify({
      caption: g.caption,
      headers: names,
      directions: g.metrics.map((m) => (m.numeric ? arrows[m.dir] : '')),
      rows: selected.length ? selected.map((y) => g.data[y]) : g.data,
      comparison: selected.length ? diff.innerText : undefined,
    })
    answer.hidden = false
    if (report.length > 50000) {
      prose(answer, '表格过长，请选取两行再解读。')
      reveal(answer)
      return
    }
    const id = (run = crypto.getRandomValues(new Uint32Array(4)).join('-'))
    loading(answer)
    explain.classList.add('progress')
    explain.disabled = true
    reveal(answer)
    try {
      const out = await globalThis.versoResearch.stream<ReadingReply>(
        {
          action: 'study',
          kind: 'experiment',
          run: id,
          text: report,
        },
        globalThis.versoResearch.live(answer, () => id === run && !signal.aborted),
      )
      if (id !== run || signal.aborted) return
      prose(answer, out.text)
      const rows = selected.length ? selected.map((y) => g.rows[g.start + y]) : g.rows.slice(g.start)
      globalThis.versoResearch.evidence(answer, table, out.evidence, {
        object: '原表',
        caption: g.caption || g.headers.join(' · '),
        excerpts: [g.caption],
        valid: () =>
          rows.every(
            (row) =>
              row.isConnected &&
              Array.from(row.cells)
                .filter(visible)
                .every((cell) => g.value.get(cell) === notation(cell, 1500)),
          ),
      })
      reveal(answer)
    } catch (e) {
      if (id === run && !signal.aborted) {
        prose(answer, errorText(e))
        reveal(answer)
      }
    } finally {
      if (id === run) {
        run = ''
        explain.classList.remove('progress')
        explain.disabled = false
      }
    }
  }
  ui.avoid(table.getBoundingClientRect())
  ui.fit()
  return ui
}

// The table remains the website's own. Insert a single trigger on intentional
// hover and build the expanded grid only when the reader asks for it.
export function tables() {
  let target: HTMLTableElement | undefined,
    badge: HTMLElement | undefined,
    timer = 0
  let active: HTMLTableElement | undefined
  function remove() {
    clearTimeout(timer)
    if (badge) {
      const item = badge
      dismiss(item, (item as HTMLElement & { box: HTMLElement }).box)
    }
    badge = target = undefined
  }
  function show(table: HTMLTableElement) {
    if (!table.isConnected || !chrome.runtime.id || table === active || !visible(table)) return
    const rows = table.rows
    if (
      rows.length < 2 ||
      rows.length > 2000 ||
      table.querySelector('table,input,textarea,[contenteditable=true]')
    )
      return
    let numeric = 0
    for (let i = 0; i < Math.min(rows.length, 24) && numeric < 2; i++) {
      if (
        Array.from(rows[i].cells)
          .slice(1)
          .some(
            (cell) =>
              score(cell.textContent || '') ||
              (cell.querySelector('math,.katex') && score(notation(cell, 160))),
          )
      )
        numeric++
    }
    if (numeric < 2) return
    const r = table.getBoundingClientRect()
    if (r.width < 125 || r.height < 42) return
    const host = (badge = document.createElement('div'))
    host.dataset.verseTable = ''
    host.translate = false
    host.toggleAttribute('data-dark', darkSurface(table))
    let edge = Math.min(innerWidth, r.right)
    for (let p = table.parentElement; p && p !== document.body; p = p.parentElement)
      if (getComputedStyle(p).overflowX !== 'visible')
        edge = Math.min(edge, p.getBoundingClientRect().right)
    const right = edge + 40 < innerWidth
    const top = Math.max(
      8,
      Math.min(innerHeight - 40, right ? r.top : r.top > 44 ? r.top - 36 : r.top + 4),
    )
    const left = Math.max(8, Math.min(innerWidth - 40, edge + (right ? 5 : -34)))
    host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483646!important;left:' +
      left +
      'px!important;top:' +
      top +
      'px!important'
    const root = host.attachShadow({ mode: 'closed' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(
      surface +
        `
   section{border-radius:50%;padding:1px;box-shadow:0 3px 15px #2f232719}
   button{padding:0;color:var(--accent);border-radius:50%;min-height:30px}
   button:hover{color:var(--accent);background:var(--tint)}
   `,
    )
    root.adoptedStyleSheets = [sheet]
    const box = add(root, 'section')
    Object.assign(host, { box })
    const open = add(box, 'button')
    open.title = open.ariaLabel = '分析实验表格'
    icon(open, 'layers')
      .querySelector('path')!
      .setAttribute('d', 'M3 5q0-2 2-2h14q2 0 2 2v14q0 2-2 2H5q-2 0-2-2ZM3 9h18M3 15h18M10 9v12')
    open.onclick = () => {
      remove()
      let error = '没有找到至少两行可比较的数据。'
      try {
        const grid = read(table)
        if (grid) {
          const ui = analyze(table, grid)
          active = table
          ui.signal.addEventListener(
            'abort',
            () => {
              if (active === table) active = undefined
            },
            { once: true },
          )
          return
        }
      } catch (e) {
        error = errorText(e)
      }
      const ui = layer('实验表格', table)
      prose(ui.body, error)
      ui.fit()
    }
    document.documentElement.append(host)
  }
  document.addEventListener(
    'pointerover',
    (e) => {
      if (!e.isTrusted || e.buttons || e.pointerType !== 'mouse' || !(e.target instanceof Element))
        return
      if (e.target === badge) {
        clearTimeout(timer)
        return
      }
      const table = e.target.closest('table')
      if (
        !table ||
        table === active ||
        table.closest(
          '[role=presentation],.ltx_equation,.ltx_eqn_table,nav,form,pre,footer,[contenteditable=true]',
        )
      ) {
        clearTimeout(timer)
        if (badge) timer = window.setTimeout(remove, 205)
        else remove()
        return
      }
      if (target === table && badge) {
        clearTimeout(timer)
        return
      }
      if (target === table) return
      remove()
      target = table
      timer = window.setTimeout(() => {
        if (table === target && table.matches('table:hover')) show(table)
      }, 260)
    },
    true,
  )
  document.addEventListener('scroll', remove, { passive: true, capture: true })
  window.addEventListener('resize', remove)
  window.addEventListener('blur', remove)
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'stop' || msg.action === 'disableHold') remove()
  })
}
