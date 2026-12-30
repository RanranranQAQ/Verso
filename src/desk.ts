import { paperCompare, pairStyle } from './compare-papers.ts'
import { readingRoute, routeStyle } from './reading-route.ts'
import { questionStyle, questions } from './ask-paper.ts'
import { chapterSummary, compareBlocks, studyStyle, pathIcon } from './desk-study.ts'
import { inspect } from './media.ts'
import { annotate } from './annotations.ts'
import { layer } from './layer.ts'
import { termIndex, indexStyle } from './term-index.ts'
import { errorText, rpc } from './shared.ts'

const { add, icon } = globalThis.versoUI
const { original, visible } = globalThis.versoResearch
const style = `
.tabs{position:relative;isolation:isolate;display:grid;grid-template-columns:repeat(5,minmax(0,1fr));flex:none;padding:3px;border-radius:12px;background:var(--wash);container-type:inline-size}
.tabs::before{content:'';position:absolute;z-index:-1;inset:3px auto 3px 3px;width:calc((100% - 6px)/5);translate:calc(var(--tab,0)*100%) 0;border-radius:9px;background:var(--paper);box-shadow:0 2px 5px #24171b0a}
.tabs button{padding:5px 0;min-width:0;font-size:12.5px;background:none}
@container(max-width:300px){.tabs button{font-size:11.5px}}
.tabs button[aria-pressed=true],.tabs button:hover{color:var(--accent);background:none}
.tree{display:flex;align-items:flex-start;gap:4px}
.tree button:last-child{flex:1;min-width:0;white-space:normal;text-align:left;justify-content:flex-start;line-height:1.5;padding:6px 7px}
.tree button:last-child{font-size:13.5px}
.tree [aria-current=true]{background:var(--tint);color:var(--accent)}
.tree .icon{min-width:22px;padding:0}
.tree .icon svg{width:13px}
.tree .icon[aria-expanded=false] svg{transform:rotate(-90deg)}
.panel{display:flex;flex-direction:column;gap:7px;padding-bottom:1px}
.panel .prose{font-size:13.5px}
.summary-point+.summary-point{padding-top:12px;margin-top:12px;border-top:1px solid var(--line)}
.panel button.jump{display:inline;min-width:0;min-height:0;padding:0 5px;color:var(--accent);font-weight:500}
.panel .entry{padding:7px 0;border-top:1px solid var(--line)}
header .utilities{display:flex;gap:2px;padding-right:7px;margin-right:3px;position:relative}
.utilities:after{content:'';position:absolute;right:0;top:7px;bottom:7px;border-right:1px solid var(--line)}
.utilities button:hover{color:var(--accent);background:var(--tint)}
.feedback{font:12px/1.5 system-ui;color:var(--accent);margin-top:-6px}
.feedback:empty{display:none}
.content>*+*{margin:0}
.content:has(>.panel:not([hidden])>.pair-choices){--fade-top:0px;scroll-padding-top:135px}
@media(max-width:336px){header{gap:1px}header .utilities{gap:0;margin:0;padding-right:3px}header strong{font-size:13px}}
@media(prefers-reduced-motion:no-preference){.tabs::before{transition:translate var(--expand)}@keyframes desk-fade{from{opacity:0}}.panel{animation:desk-fade var(--return)}.tree svg{transition:transform .18s}}
`
const headings = 'h1,h2,h3,h4,h5,h6,[role=heading]'
function open() {
  if (document.querySelector('[data-verse-layer="文章研读"]')) return
  const scope = document.querySelector('article,main,[role=main]') || document.body
  const ui = layer(
    '文章研读',
    scope,
    style + indexStyle + questionStyle + routeStyle + pairStyle + studyStyle,
    undefined,
    398,
  )
  ui.dock?.activate(true)
  const { body, signal } = ui
  globalThis.versoResearch.session.readingDesk(signal)
  const tabs = add(ui.wrap, 'div', '', 'tabs')
  ui.header.after(tabs)
  tabs.role = 'group'
  tabs.ariaLabel = '研读工具'
  const pages = ['目录', '术语', '章节摘要', '方法对比', '问答']
  const buttons = pages.map((name, i) => {
    const b = add(tabs, 'button', name)
    b.onclick = () => show(i)
    return b
  })
  const views = pages.map(() => add(body, 'div', '', 'panel'))
  const readNodes = () =>
    [
      ...scope.querySelectorAll<HTMLElement>(
        headings + ',p,figcaption,li:not(:has(p,li)),blockquote:not(:has(p))',
      ),
    ].filter((n) => !n.closest('nav,aside,footer,[data-chengyi-result]') && visible(n))
  const nodes = readNodes()
  const titles = nodes.filter((n) => n.matches(headings))
  const level = (n: HTMLElement) => Number(n.getAttribute('aria-level') || n.tagName.slice(1)) || 2
  const entries = new Map<HTMLElement, HTMLElement>()
  function jump(el: HTMLElement) {
    if (!el.isConnected) return
    el.scrollIntoView({ block: 'start', behavior: 'instant' })
    window.scrollBy({ top: -60, behavior: 'instant' })
    if (matchMedia('(prefers-reduced-motion:reduce)').matches) return
    el.animate(
      [
        { outline: '2px solid #b3567090', outlineOffset: '4px' },
        { outline: '2px solid transparent', outlineOffset: '4px' },
      ],
      { duration: 1200 },
    )
  }
  function current() {
    for (let i = titles.length - 1; i >= 0; i--)
      if (titles[i].getBoundingClientRect().top < innerHeight * 0.28) return titles[i]
    return titles[0]
  }
  const folded = new Set<HTMLElement>()
  let frame = 0,
    active: HTMLElement | undefined
  let syncChapter = () => {}
  function track() {
    frame = 0
    const h = current()
    if (active === h) return
    if (active) entries.get(active)?.removeAttribute('aria-current')
    entries.get(h)?.setAttribute('aria-current', 'true')
    active = h
    syncChapter()
  }
  window.addEventListener(
    'scroll',
    () => {
      if (!frame) frame = requestAnimationFrame(track)
    },
    { signal, passive: true },
  )
  let wrap: HTMLElement
  function outline() {
    wrap.replaceChildren()
    const min = Math.min(...titles.map(level))
    if (!titles.length) add(wrap, 'small', '本文没有可识别的章节标题。')
    let skip = 10
    for (const [i, el] of titles.entries()) {
      const depth = level(el)
      if (depth > skip) continue
      skip = folded.has(el) ? depth : 10
      const line = add(wrap, 'div', '', 'tree')
      line.style.paddingLeft = Math.min(5, depth - min) * 14 + 'px'
      if (titles[i + 1] && level(titles[i + 1]) > depth) {
        const b = add(line, 'button', '', 'icon')
        icon(b, 'down')
        b.ariaLabel = '展开或收起子章节'
        b.ariaExpanded = String(!folded.has(el))
        b.onclick = () => {
          if (folded.has(el)) folded.delete(el)
          else folded.add(el)
          outline()
          entries.get(el)?.parentElement?.querySelector('button')?.focus({ preventScroll: true })
        }
      } else add(line, 'span').style.width = '22px'
      const b = add(line, 'button', original(el, 180) || '未命名章节')
      b.onclick = () => jump(el)
      entries.set(el, b)
    }
    active = undefined
    track()
  }
  const texts = new Map<HTMLElement, string>()
  function source(el: HTMLElement) {
    if (!texts.has(el)) texts.set(el, original(el, 4000))
    return texts.get(el)!
  }
  const range = (title?: HTMLElement) => {
    const start = title ? nodes.indexOf(title) : -1
    const end = nodes.findIndex(
      (n, i) => i > start && n.matches(headings) && (!title || level(n) <= level(title)),
    )
    return nodes
      .slice(start + 1, end < 0 ? undefined : end)
      .filter((n) => !n.matches(headings) && source(n))
  }
  const offsets = new Map<number, number>()
  let escapeCompare = () => false
  const termBehavior = { onEscape: () => false }
  ui.behavior.onEscape = () => (shown === 3 ? escapeCompare() : shown === 1 && termBehavior.onEscape())
  let shown = -1
  function show(i: number) {
    if (shown === i) return
    if (shown >= 0) offsets.set(shown, body.scrollTop)
    shown = i
    tabs.style.setProperty('--tab', String(i))
    for (const [j, v] of views.entries()) {
      v.hidden = i !== j
      buttons[j].ariaPressed = String(i === j)
    }
    body.scrollTop = offsets.get(i) ?? 0
    if (views[i].childElementCount) return
    if (!i) {
      readingRoute(views[0], titles, level, jump, signal)
      wrap = add(views[0], 'div')
      outline()
    } else if (i === 1) void termIndex(views[1], readNodes, jump, signal, termBehavior)
    else if (i === 4) questions(views[i], scope, signal)
    else if (i === 3)
      paperCompare(views[i], scope, signal, (panel) => {
        escapeCompare = compareBlocks(panel, body, signal, nodes, headings, source)
      })
    else syncChapter = chapterSummary(views[i], body, signal, titles, current, range, source)
  }
  show(0)
  const list = add(ui.header, 'div', '', 'utilities')
  ui.title.after(list)
  const feedback = add(ui.wrap, 'div', '', 'feedback')
  ui.header.after(feedback)
  feedback.role = 'status'
  let timeout = 0
  function notify(message: string) {
    clearTimeout(timeout)
    feedback.textContent = message
    timeout = window.setTimeout(() => feedback.replaceChildren(), 4000)
  }
  function tool(name: string) {
    const button = add(list, 'button', '', 'icon')
    button.title = button.ariaLabel = name
    return button
  }
  const file = add(list, 'input')
  file.type = 'file'
  file.accept = 'image/jpeg,image/png,image/webp'
  file.hidden = true
  const screen = tool('翻译截图')
  pathIcon(
    screen,
    'M8 3H5a2 2 0 0 0-2 2v3m13-5h3a2 2 0 0 1 2 2v3M3 16v3a2 2 0 0 0 2 2h3m13-5v3a2 2 0 0 1-2 2h-3M8 9h8m-4 0v7',
  )
  screen.onclick = () => file.click()
  file.onchange = async () => {
    const item = file.files?.[0]
    if (!item) return
    const image = new Image(),
      url = URL.createObjectURL(item)
    try {
      image.src = url
      await image.decode()
      ui.close()
      await inspect(image)
    } catch {
      notify('图片无法读取')
    } finally {
      URL.revokeObjectURL(url)
      file.value = ''
    }
  }
  const mark = tool('批注选区')
  icon(mark, 'marker')
  let selection: Range | undefined
  function checkSelection() {
    const sel = getSelection()
    if (
      sel?.rangeCount &&
      !sel.isCollapsed &&
      sel.toString().trim() &&
      sel.toString().length <= 1500 &&
      sel.anchorNode &&
      scope.contains(sel.anchorNode)
    )
      selection = sel.getRangeAt(0).cloneRange()
    mark.hidden = !selection
  }
  checkSelection()
  document.addEventListener('selectionchange', checkSelection, { signal })
  mark.onclick = () => {
    if (selection) annotate(selection)
  }
  const save = tool('导出本文笔记')
  pathIcon(save, 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4')
  globalThis.versoResearch.session.shortcuts.register(
    (name) => {
      if (name === 'export') {
        save.click()
        return
      }
      const index =
        name === 'desk' ? shown : { outline: 0, terms: 1, summary: 2, compare: 3, ask: 4 }[name]
      show(index)
      const target = name === 'ask' ? views[index].querySelector('textarea') : buttons[index]
      target?.focus({ preventScroll: true })
    },
    signal,
    ui.box.getRootNode() as ShadowRoot,
  )
  save.onclick = async () => {
    try {
      const { text, count } = await rpc<{ text: string; count: number }>({
        action: 'articleNotes',
        order: titles.map((t) => original(t, 180)),
      })
      if (!count) {
        notify('本文暂无收藏')
        return
      }
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
      const link = add(body, 'a')
      link.href = url
      link.download = document.title.replace(/[\\/:*?"<>|]/g, '-').slice(0, 75) + '.md'
      link.click()
      link.remove()
      globalThis.versoResearch.done(save, '已导出')
      setTimeout(() => URL.revokeObjectURL(url), 3000)
    } catch (e) {
      notify(errorText(e))
    }
  }
}
open()
