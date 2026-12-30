import { conceptMap, graphStyle } from './concept-map.ts'
import { discover, findTerm, type DomainTerm, type Occurrence } from './domain-terms.ts'
import { rpc, errorText, type Term } from './shared.ts'
import { maskLiterals } from './inline.ts'
const { visible } = globalThis.versoResearch
const { add, icon, loading } = globalThis.versoUI
export const indexStyle =
  graphStyle +
  `
.index-top,.index-filter,.term-title,.term-decisions,.term-save,.term-edit{display:flex;align-items:center;gap:5px}
.index-top input{min-width:0}
.index-top button svg,.term-title button svg{width:15px;height:15px}
.index-filter{gap:4px;margin-left:-2px}
.index-filter button{font-size:12px;min-height:26px;padding:3px 8px}
.index-filter button[aria-pressed=true]{background:var(--tint);box-shadow:none}
.index-filter small{margin-left:auto;font-variant-numeric:tabular-nums}
.term-list .entry{padding:10px 0;border-top:1px solid var(--line)}
.term-title{gap:1px}
.term-title button{font:12px system-ui;padding:0 5px;min-width:26px;min-height:26px;font-variant-numeric:tabular-nums}
.term-title button:first-child{flex:1;color:var(--ink);font:600 15px/1.45 system-ui;justify-content:flex-start;text-align:left;white-space:normal;overflow-wrap:anywhere;min-width:0;padding:2px 5px;margin-left:-5px}
.term-title button:first-child:hover{color:var(--accent)}
.term-title .icon[aria-expanded=true]{background:var(--tint);color:var(--accent)}
.term-list .found{display:block;white-space:normal;text-align:left;font:13px/1.5 system-ui;padding:1px 0 3px;min-height:0;max-width:100%;overflow-wrap:anywhere}
.term-list button.found:hover{color:var(--accent);text-decoration:underline dotted;text-underline-offset:3px;background:none}
.term-decisions{margin:2px 0 0 -5px}
.term-decisions button{font:500 12px/1.5 system-ui;color:var(--accent);min-height:22px;padding:1px 5px;border-radius:6px;background:transparent;white-space:normal;text-align:left;max-width:100%;overflow-wrap:anywhere}
.term-decisions button.saved{color:var(--dim)}
.term-decisions button:is(:hover,[aria-expanded=true]){background:var(--tint)}
.term-drawer{display:grid;grid-template-rows:1fr;opacity:1}
.term-drawer[inert]{grid-template-rows:0fr;opacity:0}
.term-drawer>div{min-height:0;overflow:hidden}
.term-edit{align-items:stretch;flex-direction:column;padding:9px 2px 2px}
.term-save input{min-width:0;font-size:13px;background:var(--paper)}
.term-edit .primary{background:var(--accent);color:var(--paper);font:550 12px system-ui;min-height:35px}
.term-edit small:empty{display:none}
.term-edit small{color:var(--accent)}
.term-edit label{font:12px/1.6 system-ui;color:var(--dim);display:flex;align-items:center;gap:5px}
.term-edit input[type=checkbox]{width:14px;height:14px;margin:3px;accent-color:var(--accent)}
.term-list .more-terms{width:100%}
@media(prefers-reduced-motion:no-preference){
 .term-drawer{transition:grid-template-rows var(--expand),opacity var(--fade)}
 .term-list .entry{animation:reveal .2s ease both}
}
`

// Keep a DOM position for each visible character only when navigating.
// An inline element can split a phrase or even split a word.
function indexedText(root: HTMLElement, track = false) {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const points: { node: Text; offset: number }[] = []
  let text = ''
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!visible(node.parentElement!)) continue
    const data = maskLiterals(node.data)
    if (!track) {
      text += data
      continue
    }
    for (let i = 0; i < data.length; i++) {
      let ch = data[i]
      if (/\s/.test(ch)) {
        if (!text || text.endsWith(' ')) continue
        ch = ' '
      }
      points.push({ node, offset: i })
      text += ch
    }
  }
  return { text: text.replace(/\s+/g, ' ').trim(), points }
}
export async function termIndex(
  box: HTMLElement,
  readNodes: () => HTMLElement[],
  jump: (el: HTMLElement) => void,
  signal: AbortSignal,
  behavior: { onEscape: () => boolean },
) {
  let nodes: HTMLElement[] = []
  const top = add(box, 'div', '', 'index-top')
  const search = add(top, 'input')
  search.placeholder = search.ariaLabel = '搜索术语或原文'
  search.maxLength = 120
  const refresh = add(top, 'button', '', 'icon')
  refresh.title = refresh.ariaLabel = '重新分析本文'
  icon(refresh, 'redo')
  const row = add(box, 'div', '', 'index-filter')
  let filter = 0,
    limit = 24
  const filters = ['全部', '待确认', '已设置'].map((label, i) => {
    const b = add(row, 'button', label)
    b.onclick = () => {
      map = false
      filter = i
      limit = 24
      render()
    }
    return b
  })
  const count = add(row, 'small')
  const results = add(box, 'div', '', 'term-list')
  let blocks: string[] = [],
    items: DomainTerm[] = [],
    run = 0
  let open: (() => void) | undefined
  let opener: HTMLButtonElement | undefined
  const anchor = location.href.split('#')[0]
  let saved: Term[] = []
  function visit(t: DomainTerm, p: Occurrence) {
    const el = nodes[p.block]
    if (!el.isConnected || !visible(el) || location.href.split('#')[0] !== anchor) {
      count.textContent = '原文已变化，请重新分析'
      return false
    }
    const { text, points } = indexedText(el, true)
    const a = points[p.at],
      b = points[p.at + t.name.length - 1]
    if (text !== blocks[p.block] || !a || !b) {
      count.textContent = '原文已变化，请重新分析'
      return false
    }
    jump(el)
    const r = new Range()
    r.setStart(a.node, a.offset)
    r.setEnd(b.node, b.offset + 1)
    const rect = r.getBoundingClientRect()
    if (rect.bottom > innerHeight - 50)
      window.scrollBy({ top: rect.top - innerHeight * 0.34, behavior: 'instant' })
    CSS.highlights.set('verso-term', new Highlight(r))
    setTimeout(() => {
      if (CSS.highlights.get('verso-term')?.has(r)) CSS.highlights.delete('verso-term')
    }, 1750)
    return true
  }
  const graph = add(row, 'button', '关系图')
  row.insertBefore(graph, count)
  let map = false
  graph.onclick = () => {
    map = !map
    render()
  }
  function render() {
    open = undefined
    results.replaceChildren()
    const q = search.value.trim().toLowerCase()
    const matches = items.filter(
      (t) =>
        (filter === 0 || (filter === 2) === !!t.existing) &&
        (!q ||
          t.name.toLowerCase().includes(q) ||
          t.meaning?.toLowerCase().includes(q) ||
          t.target.includes(q) ||
          t.existing?.target.includes(q)),
    )
    if (q) {
      const rank = (t: DomainTerm) => {
        const s = t.name.toLowerCase()
        return s === q ? 0 : s.startsWith(q) ? 1 : s.includes(q) ? 2 : 3
      }
      matches.sort((a, b) => rank(a) - rank(b))
    }
    if (q && filter !== 2 && !items.some((t) => t.name.toLowerCase() === q)) {
      const places = findTerm(blocks, q)
      if (places.length) {
        const first = places[0]
        matches.push({
          name: blocks[first.block].slice(first.at, first.at + q.length),
          places,
          target: '',
          weight: 1,
          existing: saved.find((t) => t.source.toLowerCase() === q),
        })
      }
    }
    graph.ariaPressed = String(map)
    filters.forEach((b, i) => (b.ariaPressed = String(!map && filter === i)))
    count.textContent = matches.length + ' 项'
    if (!matches.length)
      add(
        results,
        'small',
        q
          ? '本文未找到匹配内容。'
          : filter === 1
            ? '没有待确认的术语。'
            : filter === 2
              ? '本文没有已设置的术语。'
              : '暂未识别到术语，可输入原文查找。',
      )
    if (map && matches.length) {
      count.textContent = ''
      conceptMap(results, matches[0], items, blocks, visit, () => {
        map = false
        render()
        graph.focus()
      })
      return
    }
    for (const [i, t] of matches.slice(0, limit).entries()) {
      const item = add(results, 'div', '', 'entry')
      item.style.animationDelay = Math.min(i, 5) * 15 + 'ms'
      const title = add(item, 'div', '', 'term-title')
      const name = add(title, 'button', t.name)
      const position = add(title, 'button', t.places.length + ' 处')
      position.title = position.ariaLabel = '定位当前词'
      const next = add(title, 'button', '', 'icon')
      next.hidden = t.places.length < 2
      icon(next, 'back').style.rotate = '180deg'
      next.title = next.ariaLabel = '下一处'
      const plus = add(title, 'button', '', 'icon')
      plus.title = plus.ariaLabel = t.existing ? '编辑本文译法' : '加入术语表'
      icon(plus, t.existing ? 'edit' : 'term')
      plus.ariaExpanded = 'false'
      const meaning = add(item, 'button', t.conflict ? '本文出现多种定义' : t.meaning || '', 'found')
      meaning.hidden = !t.meaning
      meaning.title = t.sentence || '定位定义'
      const decisions = add(item, 'div', '', 'term-decisions')
      const review = add(decisions, 'button')
      review.ariaExpanded = 'false'
      const drawer = add(item, 'div', '', 'term-drawer')
      drawer.inert = true
      let place = 0
      function go(p: Occurrence) {
        if (!visit(t, p)) return
        position.textContent = place + 1 + ' / ' + t.places.length
      }
      position.onclick = name.onclick = () => go(t.places[place])
      if (!t.meaning && !t.existing && t.name.length < 80)
        name.addEventListener(
          'click',
          async () => {
            const here = t.places[place],
              s = blocks[here.block]
            const result = await rpc<{
              hint?: { text: string }
              technical?: string
              definition?: string
            } | null>({
              action: 'lookup',
              word: t.name,
              before: s.slice(Math.max(0, here.at - 190), here.at),
              after: s.slice(here.at + t.name.length, here.at + t.name.length + 190),
            }).catch(() => null)
            if (!item.isConnected || signal.aborted || !result) return
            const hint = result.hint?.text || result.technical || result.definition?.split('\n')[0]
            if (!hint) return
            meaning.textContent = hint
            meaning.hidden = false
            meaning.title = '词典释义'
          },
          { once: true },
        )
      next.onclick = () => {
        place = (place + 1) % t.places.length
        go(t.places[place])
      }
      meaning.onclick = () => {
        const n = t.places.findIndex((p) => p.block === t.definition?.block && p.at === t.definition.at)
        if (n >= 0) place = n
        go(t.places[place])
      }
      function status() {
        const target = t.existing?.target ?? t.target
        review.textContent =
          t.conflict && !t.existing
            ? '手动指定译法'
            : (t.existing ? '已设置 · ' : '建议 · ') +
              (target
                ? (t.existing?.bilingual ? '首次双语 · ' : t.existing ? '' : '统一为 ') + target
                : '保留英文')
        review.classList.toggle('saved', !!t.existing)
        review.title = '检查并应用到本文'
      }
      status()
      const close = () => {
        drawer.inert = true
        plus.ariaExpanded = review.ariaExpanded = 'false'
        if (open === close) open = undefined
      }
      plus.onclick = review.onclick = (e) => {
        if (!drawer.inert) {
          close()
          return
        }
        open?.()
        opener = e.currentTarget as HTMLButtonElement
        open = close
        drawer.replaceChildren()
        const edit = add(add(drawer, 'div'), 'div', '', 'term-edit')
        const inputs = add(edit, 'div', '', 'term-save')
        const field = add(inputs, 'input')
        field.maxLength = 120
        field.placeholder = '留空保留英文'
        field.ariaLabel = '本文译法'
        field.value = t.existing?.target ?? t.target
        const save = add(inputs, 'button', '应用到本文', 'primary')
        const label = add(edit, 'label')
        const both = add(label, 'input')
        both.type = 'checkbox'
        both.checked = !!t.existing?.bilingual
        both.disabled = !field.value.trim()
        field.oninput = () => {
          both.disabled = !field.value.trim()
        }
        label.append('首次出现时中英对照')
        const note = add(edit, 'small')
        note.ariaLive = 'polite'
        drawer.inert = false
        plus.ariaExpanded = review.ariaExpanded = 'true'
        field.focus({ preventScroll: true })
        const reveal = () => {
          if (drawer.inert || !drawer.isConnected) return
          const area = drawer.closest<HTMLElement>('.content')!
          const dy = edit.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom
          if (dy > 0)
            area.scrollBy({
              top: dy + 6,
              behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'instant' : 'smooth',
            })
        }
        globalThis.versoResearch.settled(drawer, reveal)
        edit.onkeydown = (e) => {
          if (e.key === 'Enter' && e.target === field && !e.isComposing) {
            e.preventDefault()
            save.click()
          }
        }
        save.onclick = async () => {
          if (
            location.href.split('#')[0] !== anchor ||
            !t.places.some(
              (p) => nodes[p.block].isConnected && indexedText(nodes[p.block]).text === blocks[p.block],
            )
          ) {
            note.textContent = '原文已变化，请重新分析。'
            return
          }
          const target = field.value.trim()
          const bilingual = !!target && both.checked
          save.disabled = field.disabled = both.disabled = true
          try {
            await rpc({
              action: 'addTerm',
              source: t.name,
              target,
              mode: target ? (bilingual ? 'both' : 'translate') : 'keep',
              range: 'article',
            })
            t.existing = { source: t.name, target, bilingual }
            if (!items.includes(t)) items.unshift(t)
            status()
            plus.replaceChildren()
            icon(plus, 'edit')
            plus.ariaLabel = plus.title = '编辑本文译法'
            close()
            review.focus({ preventScroll: true })
            if (filter === 1)
              setTimeout(() => {
                if (filter === 1 && item.isConnected && !open) render()
              }, 320)
          } catch (e) {
            note.textContent = errorText(e)
            save.disabled = field.disabled = false
            both.disabled = !field.value.trim()
          }
        }
      }
    }
    if (matches.length > limit) {
      const more = add(results, 'button', '显示更多')
      more.className = 'more-terms'
      more.onclick = () => {
        const start = limit
        limit += 30
        render()
        results.querySelectorAll<HTMLButtonElement>('.term-title button:first-child')[start]?.focus()
      }
    }
  }
  behavior.onEscape = () => {
    if (!open || box.hidden) return false
    open()
    ;(opener?.isConnected ? opener : search).focus({ preventScroll: true })
    return true
  }
  async function scan() {
    const id = ++run
    open = undefined
    loading(results)
    count.textContent = ''
    graph.disabled = refresh.disabled = true
    filters.forEach((b) => (b.disabled = true))
    search.disabled = true
    try {
      saved = await rpc<Term[]>({ action: 'glossary' })
      if (signal.aborted || id !== run) return
      nodes = readNodes()
      blocks = []
      let stop = false
      for (const [i, n] of nodes.entries()) {
        if (i % 100 === 0) {
          await new Promise((resolve) => setTimeout(resolve, 0))
          if (signal.aborted) return
        }
        if (
          n.matches('h1,h2,h3,h4') &&
          /^(?:[\d.]+\s*)?(?:references|bibliography|参考文献)$/i.test(n.innerText.trim())
        )
          stop = true
        else if (stop && n.matches('h1,h2,h3,h4')) stop = false
        blocks.push(
          stop ||
            !n.isConnected ||
            !visible(n) ||
            n.closest('.ltx_bibliography,.ltx_authors,.references,[role=doc-bibliography],pre,code')
            ? ''
            : indexedText(n).text,
        )
      }
      items = discover(blocks, saved)
      results.ariaBusy = 'false'
      render()
    } catch (e) {
      results.textContent = errorText(e)
    } finally {
      graph.disabled = refresh.disabled = search.disabled = false
      filters.forEach((b) => (b.disabled = false))
    }
  }
  refresh.onclick = () => void scan()
  search.oninput = () => {
    limit = 24
    render()
  }
  await scan()
}
