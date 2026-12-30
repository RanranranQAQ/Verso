import { articleParts, live } from './paper-text.ts'
import { samplePaper, topics, comparison, payload, type SavedPaper, type Shelf } from './paper-pair.ts'
import { rpc, errorText } from './shared.ts'
const { add, icon, loading } = globalThis.versoUI
export const pairStyle = `
.pair-choices,.pair-current,.pair-entry,.pair-bar{display:flex;gap:4px;align-items:center}
.pair-choices{position:sticky;top:0;z-index:3;background:var(--paper);gap:17px;height:36px;flex:none;border-bottom:1px solid var(--line)}
.pair-choices::after{content:'';position:absolute;bottom:-1px;left:0;height:2px;width:52px;border-radius:2px;background:var(--accent)}
.pair-choices:has(button:nth-child(2)[aria-pressed=true])::after{translate:69px 0;width:39px}
@media(prefers-reduced-motion:no-preference){.pair-choices::after{transition:translate var(--expand),width var(--expand)}}
.pair-choices .choose-again{margin-left:auto;gap:4px;font-weight:500}
.choose-again svg{width:14px;transition:rotate .2s}
.choose-again[aria-expanded=true] svg{rotate:180deg}
.pair-editor>div{display:flex;flex-direction:column;gap:8px}
@media(prefers-reduced-motion:reduce){.choose-again svg{transition:none}}
.pair-choices button{font-size:13px;min-height:28px;padding:0;background:none}
.pair-choices button:first-child{width:52px}
.pair-choices button:nth-child(2){width:39px}
.pair-choices .choose-again{font-size:12px}
.pair-choices button[aria-pressed=true]{color:var(--accent);background:none}
.pair-current{padding:4px 0 9px;border-bottom:1px solid var(--line)}
.pair-current strong,.pair-entry button:first-child,.pair-label{font:550 13px/1.52 system-ui;white-space:normal;text-align:left;overflow-wrap:anywhere;min-width:0;flex:1}
.pair-current button{color:var(--accent);font-size:12px;padding:0 6px}
.pair-entry button:first-child{justify-content:flex-start;padding:6px 9px}
.pair-entry button:disabled{cursor:default}
.pair-entry .icon svg{width:14px}
.pair-shelf:empty,.pair-answer:empty,.pair-info:empty{display:none}
.pair-shelf{display:grid;gap:4px}
.pair-info{display:block;line-height:1.65}
.pair-bar{justify-content:space-between}
.pair-bar .primary:disabled{color:var(--dim);background:var(--wash)}
.pair-answer .pair-group{padding:10px 0 12px;border-top:1px solid var(--line)}
.pair-group strong{font-size:13px;color:var(--accent)}
.pair-line{display:grid;grid-template-columns:19px minmax(0,1fr);gap:7px;margin-top:8px;font:14px/1.62 system-ui;align-items:baseline}
.pair-line>b{color:var(--dim);font:600 11px/19px system-ui;text-align:center}
.pair-line:first-of-type>b{color:var(--accent)}
.pair-line .trace{margin:2px 0 0 -4px}
.pair-line button.jump{display:flex;align-items:center;min-height:22px;margin-left:-4px;font:12px system-ui}
.pair-line button.jump svg{width:13px}
.pair-line .trace button.jump{display:inline;margin:0}
.pair-quote{padding:9px 11px;background:var(--wash);border-radius:10px;font:14px/1.6 Georgia,serif}
.pair-quote small{display:block}
.pair-quote a{display:block;color:var(--accent);font:500 12px system-ui;margin-top:6px;text-decoration:none}
.pair-quote a:hover{text-decoration:underline}
.pair-answer>.pair-line{margin:0 0 8px}
.pair-answer>small{display:block;margin:8px 0 14px}
@media(prefers-reduced-motion:no-preference){.pair-line button.jump svg{transition:rotate .2s}.pair-group{animation:reveal .23s backwards}}
.pair-line button[aria-expanded=true] svg{rotate:180deg}
`
export function paperCompare(
  panel: HTMLElement,
  scope: Element,
  signal: AbortSignal,
  local: (el: HTMLElement) => void,
) {
  const choices = add(panel, 'div', '', 'pair-choices')
  const first = add(choices, 'button', '本文段落')
  const second = add(choices, 'button', '跨论文')
  const edit = add(choices, 'button', '选择论文', 'choose-again')
  icon(edit, 'down')
  edit.hidden = true
  const single = add(panel, 'div', '', 'panel')
  const pair = add(panel, 'div', '', 'panel')
  const viewport = panel.parentElement!
  const offsets = [0, 0]
  function show(across: boolean) {
    if (second.ariaPressed === String(across)) return
    offsets[Number(!across)] = viewport.scrollTop
    first.ariaPressed = String(!across)
    second.ariaPressed = String(across)
    edit.hidden = !across || !pair.querySelector('.pair-group')
    single.hidden = across
    pair.hidden = !across
    if (!across && !single.childElementCount) local(single)
    if (across && !pair.childElementCount) void open()
    viewport.scrollTop = offsets[Number(across)]
  }
  first.onclick = () => show(false)
  second.onclick = () => show(true)
  show(false)
  async function open() {
    const here = location.href.split('#')[0]
    const title = () =>
      globalThis.versoResearch.original(
        scope.querySelector('h1') || document.querySelector('title') || scope,
        180,
      ) ||
      document.title.slice(0, 180) ||
      '当前文章'
    const frame = add(pair, 'div', '', 'response pair-editor')
    const editor = add(frame, 'div')
    function collapse(fold: boolean) {
      frame.inert = fold
      edit.ariaExpanded = String(!fold)
    }
    edit.onclick = () => collapse(!frame.inert)
    const head = add(editor, 'div', '', 'pair-current')
    add(head, 'strong', title())
    const keep = add(head, 'button', '加入对比')
    const shelf = add(editor, 'div', '', 'pair-shelf')
    const notice = add(editor, 'small', '', 'pair-info')
    notice.ariaLive = 'polite'
    const bar = add(editor, 'div', '', 'pair-bar')
    const info = add(bar, 'small')
    const compare = add(bar, 'button', '开始对比', 'primary')
    const result = add(pair, 'div', '', 'pair-answer')
    result.ariaLive = 'polite'
    let selected = '',
      pending = '',
      mine = false
    const current = () => !signal.aborted && here === location.href.split('#')[0]
    const stop = () => {
      if (pending) void rpc({ action: 'cancel', run: pending }).catch(() => {})
      pending = ''
    }
    signal.addEventListener('abort', stop, { once: true })
    function lock(busy: boolean) {
      keep.disabled = busy
      shelf.inert = busy
      compare.disabled = !selected || (busy && !pending)
      compare.textContent = pending ? '停止对比' : '开始对比'
    }
    function render(data: Shelf) {
      edit.hidden = true
      shelf.replaceChildren()
      result.replaceChildren()
      mine = data.papers.some((p) => p.id === data.current)
      keep.textContent = mine ? '更新节选' : '加入对比'
      const others = data.papers.filter((p) => p.id !== data.current)
      if (!others.some((p) => p.id === selected)) selected = others[0]?.id || ''
      bar.hidden = !others.length
      notice.textContent = mine
        ? '已保存本文节选。' + (!others.length ? '打开另一篇论文即可对比。' : '')
        : '加入后，标题、链接和节选会保存在本机。'
      info.textContent = '仅发送两篇的节选'
      for (const p of data.papers) {
        const line = add(shelf, 'div', '', 'pair-entry')
        const pick = add(line, 'button', p.id === data.current ? '本文节选' : p.title)
        pick.disabled = p.id === data.current
        pick.ariaPressed = String(selected === p.id)
        pick.onclick = () => {
          if (selected === p.id) return
          edit.hidden = true
          selected = p.id
          for (const b of shelf.querySelectorAll<HTMLButtonElement>('.pair-entry button:first-child'))
            b.ariaPressed = String(b === pick)
          result.replaceChildren()
        }
        const remove = add(line, 'button', '', 'icon')
        icon(remove, 'close')
        remove.ariaLabel = remove.title = '移除节选 · ' + p.title
        remove.onclick = () => void update('remove', p.id)
      }
    }
    async function update(op: string, id?: string) {
      if (!current()) return
      lock(true)
      try {
        const blocks = op === 'add' ? payload(samplePaper(await articleParts(scope, signal))) : undefined
        if (blocks && !blocks.length) throw Error('没有找到可读取的正文。')
        if (!current()) return
        const data = await rpc<Shelf>({
          action: 'paperShelf',
          op,
          id,
          blocks,
          title: op === 'add' ? title() : undefined,
        })
        if (current()) render(data)
      } catch (e) {
        notice.textContent = errorText(e)
      } finally {
        lock(false)
      }
    }
    keep.onclick = () => void update('add')
    compare.onclick = async () => {
      if (pending) {
        stop()
        result.ariaBusy = 'false'
        result.replaceChildren()
        lock(false)
        return
      }
      if (!selected || !current()) return
      const run = (pending = crypto.getRandomValues(new Uint32Array(4)).join('-'))
      lock(true)
      edit.hidden = true
      loading(result, 3)
      try {
        const [saved, all] = await Promise.all([
          rpc<SavedPaper>({ action: 'paperShelf', op: 'read', id: selected }),
          articleParts(scope, signal),
        ])
        if (run !== pending || !current()) return
        const a = samplePaper(all)
        if (!a.length) throw Error('没有找到可读取的正文。')
        const shown = new Map<number, HTMLElement>()
        const reply = await globalThis.versoResearch.stream<{ text: string }>(
          {
            action: 'study',
            kind: 'pair',
            run,
            text: JSON.stringify({ A: payload(a), B: payload(saved.blocks) }),
          },
          (text) => {
            if (run !== pending || !current()) return
            const data = comparison(text, a, saved.blocks)
            for (const [i, name] of topics.entries()) {
              const x = data.a[i],
                y = data.b[i]
              if (!x && !y) continue
              let group = shown.get(i)
              if (!group) {
                if (!shown.size) result.replaceChildren()
                group = add(result, 'div', '', 'pair-group')
                shown.set(i, group)
                add(group, 'strong', name)
                for (const label of ['A', 'B']) {
                  const row = add(group, 'div', '', 'pair-line')
                  add(row, 'b', label)
                  add(row, 'div')
                }
              }
              if (x && live(x.block, x.proof.quote))
                globalThis.versoResearch.ink(
                  group.children[1].lastElementChild as HTMLElement,
                  x.claim,
                  true,
                )
              if (y)
                globalThis.versoResearch.ink(
                  group.children[2].lastElementChild as HTMLElement,
                  y.claim,
                  true,
                )
            }
          },
        )
        if (run !== pending || !current()) return
        const pairData = comparison(reply.text, a, saved.blocks)
        result.replaceChildren()
        const line = (parent: HTMLElement, label: string) => {
          const row = add(parent, 'div', '', 'pair-line')
          add(row, 'b', label)
          return add(row, 'div')
        }
        for (const [label, name] of [
          ['A', title()],
          ['B', saved.title],
        ]) {
          add(line(result, label), 'div', name, 'pair-label')
        }
        if (pairData.a[3] || pairData.b[3]) add(result, 'small', '评测条件可能不同，请勿直接比较分数。')
        const missing: string[] = []
        for (const [i, topic] of topics.entries()) {
          if (!pairData.a[i] && !pairData.b[i]) {
            missing.push(topic)
            continue
          }
          const group = add(result, 'div', '', 'pair-group')
          if (shown.has(i)) group.style.animation = 'none'
          group.style.animationDelay = i * 35 + 'ms'
          add(group, 'strong', topic)
          const x = pairData.a[i],
            y = pairData.b[i]
          const left = line(group, 'A'),
            right = line(group, 'B')
          if (x && live(x.block, x.proof.quote)) {
            left.textContent = x.claim
            globalThis.versoResearch.evidence(left, x.block.node, x.proof, {
              index: x.block.id,
              section: x.block.heading,
              excerpts: [x.block.text],
            })
          } else add(left, 'small', x ? '原文已变化' : '节选未提供依据')
          if (y) {
            right.textContent = y.claim
            const peek = add(right, 'button', '[' + y.block.id + '] 原句', 'jump')
            icon(peek, 'down')
            peek.ariaExpanded = 'false'
            const frame = add(right, 'div', '', 'response')
            frame.inert = true
            const quote = add(add(frame, 'div'), 'div', '', 'pair-quote')
            if (y.block.heading) add(quote, 'small', y.block.heading)
            add(quote, 'div', y.proof.quote)
            const link = add(quote, 'a', '打开论文')
            link.rel = 'noopener noreferrer'
            link.target = '_blank'
            link.href =
              saved.url + '#:~:text=' + encodeURIComponent(y.proof.quote).replaceAll('-', '%2D')
            peek.onclick = () => {
              frame.inert = !frame.inert
              peek.ariaExpanded = String(!frame.inert)
            }
          } else add(right, 'small', '节选未提供依据')
        }
        if (missing.length === topics.length) {
          result.replaceChildren()
          add(result, 'small', '两篇节选都没有可核对的对比依据。')
        } else {
          if (missing.length) add(result, 'small', missing.join('、') + '未找到可核对的依据。')
          edit.hidden = pair.hidden
          if (compare.matches(':focus')) edit.focus({ preventScroll: true })
          collapse(true)
        }
      } catch (e) {
        if (run === pending) result.textContent = errorText(e)
      } finally {
        if (run === pending) {
          if (!current()) result.textContent = '文章已切换，请重新打开研读面板。'
          pending = ''
          lock(false)
          result.ariaBusy = 'false'
        }
      }
    }
    bar.hidden = true
    await update('list')
  }
}
