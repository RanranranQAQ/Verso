import { summaryPoint, type Evidence } from './evidence-data.ts'
import { errorText, rpc } from './shared.ts'

const { add, icon, loading, prose } = globalThis.versoUI
const { original } = globalThis.versoResearch
type Read = (node: HTMLElement) => string
export function pathIcon(parent: HTMLElement, path: string) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const stroke = document.createElementNS(ns, 'path')
  stroke.setAttribute('d', path)
  svg.append(stroke)
  parent.append(svg)
}

export const studyStyle = `
.chapter{padding:3px 2px 0;gap:11px}
.chapter-top,.pick-bar,.study-row{display:flex;align-items:center;gap:6px}
.chapter-top{color:var(--dim);font-size:12px;font-variant-numeric:tabular-nums;gap:2px}
.chapter-top span{margin-right:auto}
.chapter-top button{padding:0 6px;font-size:12px;min-height:27px}
.chapter-top button.icon{min-width:26px;padding:0}
.chapter-top button:disabled{opacity:.35;background:none}
.chapter-top button:not(.icon){color:var(--accent)}
.chapter-top button svg{width:15px;rotate:90deg}
.chapter-top button:last-child svg{rotate:-90deg}
.chapter h3{font:600 17px/1.42 system-ui;letter-spacing:-.25px;margin:-6px 0 4px;text-wrap:pretty}
.chapter>.primary{min-height:36px;font-size:13px}
.chapter>.primary:disabled,.pick-bar .primary:disabled{background:var(--wash);color:var(--dim)}
.chapter .summary-point{display:grid;grid-template-columns:20px 1fr;column-gap:8px}
.chapter .summary-point:before{content:attr(data-number);font:550 12px/24px system-ui;color:var(--accent);font-variant-numeric:tabular-nums}
.chapter .trace{grid-column:2;margin:4px 0 0 -5px}
.chapter .prose{font-size:14px}
.chapter .prose:empty,.pair-answer:empty{display:none}
.chapter .prose>b{margin:12px 0 6px}
.chapter .prose>b:first-child{margin-top:0}
.chapter:has(.summary-point)>.primary{order:1;background:none;color:var(--dim);font-size:12px}
.chapter:has(.summary-point)>.primary:hover{color:var(--accent);background:var(--wash)}
.pick-tools{position:sticky;top:36px;z-index:2;background:var(--paper);padding:7px 0 9px;margin-top:-7px}
.pick-tools:after{position:absolute;content:'';inset:100% 0 auto;height:9px;pointer-events:none;background:linear-gradient(var(--paper),transparent)}
.pick-bar{gap:5px}
.pick-bar .primary{margin-left:auto;padding:0 12px}
.pick-bar .primary:enabled,.pick-bar .primary:enabled:hover{background:var(--accent);color:var(--paper)}
.pick-bar .primary:enabled:hover{background:color-mix(in srgb,var(--accent),var(--ink) 18%)}
.pick-bar small{font-variant-numeric:tabular-nums}
.pick-bar .review{padding:0 8px;color:var(--accent);font-variant-numeric:tabular-nums}
.pick-tools input{margin-top:7px;font-size:13px;padding:6px 9px}
.pick-tools input:focus-visible,.list button:focus-visible,.study-row:has(input:focus-visible){outline:2px solid var(--accent);outline-offset:-2px}
.list{display:flex;flex-direction:column;gap:3px;margin-top:-7px}
.list h4{margin:9px 6px 3px;font:600 12px/1.5 system-ui;color:var(--dim);text-wrap:pretty}
.list h4:first-child{margin-top:1px}
.study-row{border-radius:10px;align-items:flex-start;padding-right:3px;gap:0}
.study-row:has(label:hover){background:var(--wash)}
.study-row:has(input:checked){background:var(--tint)}
.study-row label{cursor:pointer;display:grid;grid-template-columns:17px minmax(0,1fr);align-items:start;gap:10px;padding:10px 6px 10px 8px;flex:1;min-width:0}
.study-row input{cursor:pointer;appearance:none;margin:2px 0 0;padding:0;width:16px;height:16px;border:1.3px solid color-mix(in srgb,var(--dim) 50%,transparent);border-radius:5px;background:transparent}
.study-row input:checked{border-color:var(--accent);background:var(--accent)}
.study-row input:checked:before{content:'';display:block;margin:2px auto;width:5px;height:9px;border:solid var(--paper);border-width:0 1.6px 1.6px 0;rotate:45deg}
.study-row input:disabled{opacity:.36}
.study-row:has(:disabled) label,.study-row input:disabled{cursor:default}
.study-row input:focus-visible{outline:0}
.study-row span{font:13.5px/1.58 system-ui;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.study-row:has([aria-expanded=true]) span,.reviewing .study-row span{-webkit-line-clamp:unset}
.study-row button{margin-top:5px;min-width:26px}
.study-row button svg{width:14px}
.study-row button[aria-expanded=true] svg{rotate:180deg}
.reviewing button.icon{display:none}
.local-result .pair-line>b{color:var(--accent);line-height:21px;background:var(--tint);border-radius:5px}
.local-result .pair-line{grid-template-columns:21px minmax(0,1fr);gap:10px}
.local-result .pair-line>div{font-size:13.5px}
.local-result .pair-group{padding:12px 1px;border-top:1px solid var(--line)}
.local-result>small{display:block;padding:10px 0;border-top:1px solid var(--line)}
.pick-bar button:last-child{padding-left:5px}
.study-row button[aria-hidden=true]{visibility:hidden}
.local-result .pair-group:first-child{border:0;padding-top:2px}
.local-result .pair-group strong{color:var(--dim);font-size:12px}
.local-result .pair-group:first-child .pair-line>div{font-weight:600}
@media(forced-colors:active){.study-row input{appearance:auto}.study-row input:checked:before{display:none}}
@media(prefers-reduced-motion:no-preference){
 .study-row,.study-row input{transition:background var(--fade),border-color var(--fade)}
 .study-row button svg{transition:rotate var(--expand)}
 .study-row input:checked:before,.summary-point,.list h4,.chapter h3{animation:reveal var(--return)}
}
`

// Only the fixed set of paragraphs shown when the user presses the button is submitted.
async function generate(
  result: HTMLElement,
  signal: AbortSignal,
  title: string,
  refs: HTMLElement[],
  source: Read,
  compare = false,
) {
  const chunks: { id: number; text: string }[][] = [[]]
  let size = 0
  for (const [i, node] of refs.entries()) {
    const text = source(node)
    if (size + text.length > 20500) {
      chunks.push([])
      size = 0
    }
    chunks.at(-1)!.push({ id: i + 1, text })
    size += text.length
  }
  const run = crypto.getRandomValues(new Uint32Array(4)).join('-')
  const cancel = () => void rpc({ action: 'cancel', run }).catch(() => {})
  signal.addEventListener('abort', cancel, { once: true })
  loading(result, 2)
  try {
    for (const [i, blocks] of chunks.entries()) {
      if (signal.aborted) return
      const { stream, ink } = globalThis.versoResearch
      const groups = new Map<number, HTMLElement>()
      let started = false
      const prepare = () => {
        if (started) return
        started = true
        if (!i) result.replaceChildren()
        if (chunks.length > 1) add(result, 'b', '第 ' + (i + 1) + ' 部分')
      }
      const cite = (parent: HTMLElement, id: number, proof?: Evidence) => {
        const block = blocks.find((b) => b.id === id)
        if (!block || !refs[id - 1]) return
        globalThis.versoResearch.evidence(parent, refs[id - 1], proof, {
          index: id,
          excerpts: [block.text],
        })
      }
      function draw(text: string, final = false) {
        if (signal.aborted) return
        const lines = text.split('\n').filter(Boolean)
        if (final) prepare()
        if (compare) {
          const rows = lines
            .map((line) => line.split('|').map((v) => v.trim()))
            .filter((r) => r.length >= 2 && r.length <= 6 && /^[1-5]$/.test(r[0]) && refs[+r[0] - 1])
            .sort((a, b) => +a[0] - +b[0])
          if (
            final &&
            (rows.length !== refs.length || rows.some((r, j) => r.length !== 6 || +r[0] !== j + 1))
          )
            throw Error('对比结果与所选段落不匹配，请重试。')
          const absent: string[] = []
          for (const [j, key] of ['方法', '机制', '假设', '实验条件', '结果'].entries()) {
            if (j && rows.every((row) => !row[j + 1] || row[j + 1] === '原文未说明')) {
              if (final) {
                groups.get(j)?.remove()
                absent.push(key)
              }
              continue
            }
            if (!rows.length) continue
            prepare()
            let group = groups.get(j)
            if (!group) {
              group = add(result, 'div', '', 'pair-group')
              groups.set(j, group)
              add(group, 'strong', key)
              for (let k = j + 1; k < 5; k++)
                if (groups.has(k)) {
                  groups.get(k)!.before(group)
                  break
                }
              for (let k = 0; k < refs.length; k++) {
                const line = add(group, 'div', '', 'pair-line')
                add(line, 'b', String.fromCharCode(65 + k))
                add(line, 'div')
              }
            }
            for (const row of rows) {
              const cell = group.children[+row[0]].lastElementChild as HTMLElement
              ink(cell, row[j + 1] || (final ? '原文未说明' : ''), true, final)
              if (final && !j) cite(cell, +row[0])
            }
          }
          if (absent.length) add(result, 'small', '所选段落未说明' + absent.join('、') + '。')
        } else {
          let count = 0
          for (const line of lines) {
            const point = summaryPoint(line)
            if (!point || !blocks.some((b) => b.id === point.id)) continue
            prepare()
            let group = groups.get(++count)
            if (!group) {
              group = add(result, 'div', '', 'summary-point')
              groups.set(count, group)
              group.dataset.number = String(count).padStart(2, '0')
              add(group, 'p').style.animation = 'none'
            }
            ink(group.firstElementChild as HTMLElement, point.claim, true, final)
            if (final) cite(group, point.id, point.evidence)
          }
          if (final) {
            for (const [j, group] of groups) if (j > count) group.remove()
            if (!count) add(result, 'small', '这部分没有可定位的原文依据。')
          }
        }
      }
      const reply = await stream<{ text: string }>(
        {
          action: 'study',
          kind: compare ? 'compare' : 'summary',
          run,
          text: JSON.stringify({ title, blocks }),
        },
        (text) => draw(text),
      )
      draw(reply.text, true)
    }
  } catch (e) {
    prose(result, errorText(e))
  } finally {
    result.ariaBusy = 'false'
    signal.removeEventListener('abort', cancel)
  }
}

export function chapterSummary(
  panel: HTMLElement,
  body: HTMLElement,
  signal: AbortSignal,
  titles: HTMLElement[],
  current: () => HTMLElement | undefined,
  range: (title?: HTMLElement) => HTMLElement[],
  source: Read,
) {
  panel.classList.add('chapter')
  const nav = add(panel, 'div', '', 'chapter-top')
  const meta = add(nav, 'span')
  const follow = add(nav, 'button', '回到当前章节')
  const prev = add(nav, 'button', '', 'icon'),
    next = add(nav, 'button', '', 'icon')
  prev.title = prev.ariaLabel = '上一章'
  next.title = next.ariaLabel = '下一章'
  icon(prev, 'down')
  icon(next, 'down')
  prev.hidden = next.hidden = titles.length < 2
  const name = add(panel, 'h3')
  const go = add(panel, 'button', '', 'primary')
  const result = add(panel, 'div', '', 'prose')
  result.ariaLive = 'polite'
  const saved = new Map<HTMLElement | undefined, ChildNode[]>()
  let selected = current(),
    tracking = true,
    blocks: HTMLElement[] = []
  function refresh() {
    const index = selected ? titles.indexOf(selected) : -1
    follow.hidden = selected === current() || (go.disabled && result.ariaBusy === 'true')
    prev.disabled = index <= 0 || result.ariaBusy === 'true'
    next.disabled = index >= titles.length - 1 || result.ariaBusy === 'true'
    meta.textContent =
      (index < 0 ? '全文' : index + 1 + ' / ' + titles.length) + '  ·  ' + blocks.length + ' 段'
  }
  function label() {
    go.replaceChildren()
    const retry = !!result.childElementCount
    icon(go, retry ? 'redo' : 'sparkle')
    go.append(retry ? '重新生成' : selected ? '总结当前章节' : '总结全文')
  }
  function show(title: HTMLElement | undefined, auto: boolean) {
    if (result.querySelector('.summary-point')) saved.set(selected, [...result.childNodes])
    tracking = auto && !saved.has(title)
    selected = title
    blocks = range(title)
    name.textContent = (title && original(title, 180)) || document.title || '未命名文章'
    result.replaceChildren(...(saved.get(title) ?? []))
    go.disabled = !blocks.length
    label()
    if (!blocks.length) add(result, 'small', '本节没有可读取的正文。')
    refresh()
    if (!panel.hidden) body.scrollTop = 0
  }
  prev.onclick = () => show(titles[titles.indexOf(selected!) - 1], false)
  next.onclick = () => show(titles[titles.indexOf(selected!) + 1], false)
  follow.onclick = () => show(current(), true)
  go.onclick = async () => {
    tracking = false
    go.disabled = true
    const pending = generate(result, signal, name.textContent || '', blocks, source)
    go.hidden = true
    refresh()
    body.scrollTop = 0
    await pending
    if (signal.aborted) return
    go.hidden = go.disabled = false
    label()
    refresh()
  }
  show(selected, true)
  return () => {
    if (tracking && selected !== current()) show(current(), true)
    else refresh()
  }
}

export function compareBlocks(
  panel: HTMLElement,
  body: HTMLElement,
  signal: AbortSignal,
  nodes: HTMLElement[],
  headings: string,
  source: Read,
) {
  const tools = add(panel, 'div', '', 'pick-tools')
  const bar = add(tools, 'div', '', 'pick-bar')
  const search = add(bar, 'button', '', 'icon')
  pathIcon(search, 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6')
  search.ariaLabel = search.title = '搜索段落'
  search.ariaExpanded = 'false'
  const hint = add(bar, 'small', '选择 2–5 段')
  const review = add(bar, 'button', '', 'review')
  const go = add(bar, 'button', '生成对比', 'primary')
  const edit = add(bar, 'button', '调整选段')
  edit.prepend(icon(edit, 'back'))
  edit.hidden = true
  const frame = add(tools, 'div', '', 'response')
  frame.inert = true
  const field = add(add(frame, 'div'), 'input')
  field.type = 'search'
  field.ariaLabel = field.placeholder = '搜索章节或正文'
  const list = add(panel, 'div', '', 'list')
  const result = add(panel, 'div', '', 'local-result')
  result.ariaLive = 'polite'
  const selected = new Set<HTMLElement>()
  const groups: {
    label: HTMLElement
    heading: string
    rows: { node: HTMLElement; el: HTMLElement; input: HTMLInputElement; text: string }[]
  }[] = []
  let heading = '',
    reviewing = false,
    offset = 0,
    reviewOffset = 0
  // Measure clamping after layout, including narrow cards and font changes.
  const clipped = new ResizeObserver((entries) => {
    for (const { target } of entries) {
      const expand = target.parentElement?.nextElementSibling
      if (expand && target.clientHeight && !reviewing && expand.ariaExpanded === 'false')
        expand.ariaHidden = String(target.scrollHeight <= target.clientHeight + 1)
    }
  })
  signal.addEventListener('abort', () => clipped.disconnect(), { once: true })
  for (const node of nodes) {
    if (node.matches(headings)) {
      heading = original(node, 180)
      continue
    }
    const text = source(node)
    if (!text) continue
    if (!groups.length || groups.at(-1)!.heading !== heading) {
      groups.push({ heading, label: add(list, 'h4', heading), rows: [] })
    }
    const el = add(list, 'div', '', 'study-row')
    const label = add(el, 'label')
    const input = add(label, 'input')
    input.type = 'checkbox'
    const span = add(label, 'span', text)
    if (text.length > 12) {
      clipped.observe(span)
      const expand = add(el, 'button', '', 'icon')
      icon(expand, 'down')
      expand.title = expand.ariaLabel = '展开原段'
      expand.ariaExpanded = 'false'
      expand.onclick = () => {
        const start = span.getBoundingClientRect().height
        for (const effect of span.getAnimations()) effect.cancel()
        const open = expand.ariaExpanded === 'false'
        expand.ariaExpanded = String(open)
        expand.title = expand.ariaLabel = open ? '收起原段' : '展开原段'
        if (!matchMedia('(prefers-reduced-motion:reduce)').matches) {
          const end = span.getBoundingClientRect().height
          span.animate(
            [
              { height: start + 'px', webkitLineClamp: 'unset' },
              { height: end + 'px', webkitLineClamp: 'unset' },
            ],
            { duration: 200, easing: 'cubic-bezier(.22,.76,.28,1)' },
          )
        }
      }
    }
    groups.at(-1)!.rows.push({ node, el, input, text: text.toLowerCase() })
    input.onchange = () => {
      if (input.checked) selected.add(node)
      else selected.delete(node)
      const reset = !selected.size && reviewing
      if (reset) reviewing = false
      render()
      if (reset) body.scrollTop = reviewOffset
    }
  }
  const empty = add(list, 'small')
  function render() {
    const count = selected.size
    hint.hidden = !!count
    review.hidden = !count
    review.ariaPressed = String(reviewing)
    review.textContent = reviewing ? '全部段落' : '已选 ' + count + ' / 5'
    review.title = reviewing ? '返回全部段落' : '查看已选段落'
    search.hidden = reviewing
    frame.inert = reviewing || search.ariaExpanded !== 'true'
    list.classList.toggle('reviewing', reviewing)
    go.disabled = count < 2
    const q = frame.inert ? '' : field.value.trim().toLowerCase()
    let total = 0
    for (const group of groups) {
      const before = total
      const match = group.heading.toLowerCase().includes(q)
      for (const row of group.rows) {
        row.input.disabled = count === 5 && !row.input.checked
        row.el.hidden = reviewing ? !selected.has(row.node) : !match && !row.text.includes(q)
        if (!row.el.hidden) total++
      }
      group.label.hidden = !group.heading || total === before
    }
    empty.hidden = total > 0
    empty.textContent = groups.length ? '没有匹配的段落。' : '本文没有可供对比的段落。'
  }
  search.onclick = () => {
    search.ariaExpanded = String(search.ariaExpanded !== 'true')
    render()
    body.scrollTop = 0
    if (!frame.inert) field.focus({ preventScroll: true })
  }
  field.oninput = () => {
    render()
    body.scrollTop = 0
  }
  review.onclick = () => {
    if (!reviewing) reviewOffset = body.scrollTop
    reviewing = !reviewing
    render()
    body.scrollTop = reviewing ? 0 : reviewOffset
  }
  function display(answer: boolean) {
    list.hidden = review.hidden = search.hidden = go.hidden = answer
    edit.hidden = result.hidden = !answer
    if (answer) {
      hint.hidden = true
      frame.inert = true
    } else render()
  }
  edit.onclick = () => {
    display(false)
    body.scrollTop = offset
    go.focus({ preventScroll: true })
  }
  go.onclick = async () => {
    offset = body.scrollTop
    display(true)
    edit.disabled = true
    body.scrollTop = 0
    await generate(
      result,
      signal,
      '本文段落',
      nodes.filter((node) => selected.has(node)),
      source,
      true,
    )
    edit.disabled = false
  }
  display(false)
  return () => {
    if (panel.hidden || list.hidden) return false
    if (reviewing) {
      review.click()
      review.focus({ preventScroll: true })
      return true
    }
    if (frame.inert) return false
    search.click()
    search.focus({ preventScroll: true })
    return true
  }
}
