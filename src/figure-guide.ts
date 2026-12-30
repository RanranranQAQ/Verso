import type { Evidence, ReadingReply } from './evidence-data.ts'
import { mappedReading, figureQuestion, type Exchange, type Module } from './figure-map.ts'
import { rpc, errorText } from './shared.ts'
const { add, icon, loading, prose } = globalThis.versoUI
export const guideStyle = `
.figure-guide{display:grid;gap:10px;margin:12px 0 0}
.flow-bar,.flow-parts,.flow-ask{display:flex;align-items:center;gap:5px}
.flow-bar{border-top:1px solid var(--line);padding-top:8px}
.flow-bar .step{font:550 12px system-ui;font-variant-numeric:tabular-nums;color:var(--dim);margin-right:auto}
.flow-bar button{min-height:26px;min-width:26px;padding:0}
.flow-bar button:disabled{opacity:.3}
.flow-bar .next svg{rotate:180deg}
.flow-bar .play{color:var(--accent);padding:0 7px}
.flow-parts{flex-wrap:wrap}
.flow-parts button{padding:4px 9px;min-height:27px;border-radius:8px;background:var(--wash);white-space:normal;overflow-wrap:anywhere;max-width:100%}
.flow-parts button:is(:hover,.lit,[aria-pressed=true]){color:var(--accent);background:var(--tint)}
.flow-detail{display:grid;grid-template-rows:0fr;opacity:0}
.flow-detail.open{grid-template-rows:1fr;opacity:1}
.flow-detail>div{min-height:0;overflow:hidden}
.flow-detail p{margin:0;padding:0 2px 8px;font:14px/1.7 system-ui}
.flow-detail strong{color:var(--accent);margin-right:8px}
.flow-ref{display:inline;padding:0;min-height:0;min-width:0;border-radius:3px;font:inherit;white-space:normal;color:inherit;text-decoration:underline dotted var(--dim);text-underline-offset:4px}
.flow-ref:is(.lit,:hover){color:var(--accent);background:var(--tint);text-decoration:none}
.flow-map{position:absolute;inset:0;pointer-events:none}
.flow-area{position:absolute;border-radius:5px;opacity:0;box-shadow:inset 0 0 0 1.5px #96304e,inset 0 0 0 2.5px #fffe;background:#96304e0c}
.flow-area.lit{opacity:1}
.flow-area button.focus-part{position:absolute;top:3px;right:3px;display:grid;place-items:center;border-radius:50%;color:#96304e;background:#fffefc;box-shadow:0 1px 5px #32101c2a;width:24px;height:24px;min-width:0;min-height:0;padding:0;pointer-events:auto}
.flow-area .focus-part svg{pointer-events:none;width:15px;height:15px}
.flow-ask{padding:4px 5px 4px 11px;border:1px solid var(--line);background:var(--wash);border-radius:15px}
.flow-ask:focus-within{border-color:var(--accent);background:var(--paper)}
.flow-ask input{min-width:0;background:none;padding:0;border:none;outline:none!important}
.flow-ask button{min-width:28px;min-height:28px;border-radius:11px;color:var(--paper);background:var(--accent)}
.flow-ask button:disabled{background:none;color:var(--dim);opacity:.5}
.flow-thread:empty{display:none}
.flow-thread .asked{width:fit-content;max-width:90%;background:var(--tint);color:var(--accent);padding:6px 12px;border-radius:13px 13px 4px 13px;margin:9px 0 9px auto;font:14px/1.55 system-ui;overflow-wrap:anywhere}
.flow-thread .prose{overflow-wrap:anywhere}
@media(prefers-reduced-motion:no-preference){
 .flow-area,.flow-parts button,.flow-ask{transition:background-color .16s,opacity .16s,border-color .16s,color .16s}
 .flow-detail{transition:grid-template-rows var(--expand),opacity var(--fade)}
 .flow-thread .asked,.flow-detail p,.flow-thread .prose p{animation:flow-in .21s ease-out}
 @keyframes flow-in{from{opacity:0;translate:0 3px}}
}
`

type GuideState = { evidence?: Evidence; reading?: string; exchanges?: Exchange[]; draft?: string }
export function guide(
  answer: HTMLElement,
  state: GuideState,
  context: string,
  image: () => string,
  signal: AbortSignal,
  cite: (parent: HTMLElement, proof?: Evidence) => void,
  source?: () => HTMLElement,
) {
  const { summary, modules, steps } = mappedReading(state.reading!)
  if (!summary) throw Error('未收到有效解读，请重试')
  prose(answer, summary)
  cite(answer, state.evidence)
  const ui = add(answer, 'div', '', 'figure-guide')
  let chosen: Module | undefined
  let focusLabel: string | undefined
  if (modules.length && source) {
    const map = add(source(), 'div', '', 'flow-map')
    const bar = add(ui, 'div', '', 'flow-bar')
    const status = add(bar, 'span', '图中区域', 'step')
    const play = add(bar, 'button', '', 'play')
    const prev = add(bar, 'button', '', 'icon')
    prev.title = prev.ariaLabel = '上一步'
    icon(prev, 'back')
    const next = add(bar, 'button', '', 'icon next')
    next.title = next.ariaLabel = '下一步'
    icon(next, 'back')
    const parts = add(ui, 'div', '', 'flow-parts')
    const detail = add(ui, 'div', '', 'flow-detail')
    detail.ariaLive = 'polite'
    const content = add(detail, 'div')
    let hot = -1
    let selected = -1,
      timer = 0
    const list = modules.map((m, i) => {
      const area = add(map, 'div', '', 'flow-area')
      Object.assign(area.style, {
        left: m.x / 10 + '%',
        top: m.y / 10 + '%',
        width: m.w / 10 + '%',
        height: m.h / 10 + '%',
      })
      const focus = add(area, 'button', '', 'focus-part')
      focus.ariaLabel = focus.title = '解读 ' + m.label
      focus.tabIndex = -1
      focus.hidden = true
      icon(focus, 'sparkle')
      const item = add(parts, 'button', m.label)
      item.title = m.detail
      item.ariaPressed = 'false'
      item.onpointerenter = item.onfocus = () => light([i])
      item.onpointerleave = item.onblur = () => light()
      item.onclick = focus.onclick = () => {
        const toggle = chosen === m
        stop()
        choose(toggle ? -1 : steps.indexOf(m.step), toggle ? undefined : m)
      }
      return { area, focus, item, m, refs: [] as HTMLButtonElement[] }
    })
    // Match phrases inside the narrative without touching markup or treating
    // model text as a regular expression. Prefer longer overlapping names.
    const names = list
      .filter(({ m }) => m.label.length > 1)
      .sort((a, b) => b.m.label.length - a.m.label.length)
    for (const p of answer.querySelectorAll(':scope > p')) {
      for (const n of [...p.childNodes]) {
        if (n.nodeType !== Node.TEXT_NODE) continue
        let text = n.textContent || ''
        const fragment = document.createDocumentFragment()
        while (text) {
          let at = text.length,
            hit: (typeof names)[number] | undefined
          for (const candidate of names) {
            const index = text.indexOf(candidate.m.label)
            if (index >= 0 && index < at) {
              hit = candidate
              at = index
            }
          }
          fragment.append(text.slice(0, at))
          if (!hit) break
          const ref = add(fragment, 'button', hit.m.label, 'flow-ref')
          ref.onfocus = hit.item.onfocus
          ref.onblur = hit.item.onblur
          ref.onpointerenter = hit.item.onpointerenter
          ref.onpointerleave = hit.item.onpointerleave
          ref.onclick = hit.item.onclick
          hit.refs.push(ref)
          text = text.slice(at + hit.m.label.length)
        }
        n.replaceWith(fragment)
      }
    }
    function light(indices?: number[], hot = -1) {
      list.forEach(({ area, focus, item, refs }, i) => {
        const on = indices ? indices.includes(i) : item.ariaPressed === 'true'
        area.classList.toggle('lit', on)
        item.classList.toggle('lit', on)
        for (const ref of refs) ref.classList.toggle('lit', on)
        focus.hidden = i !== hot
      })
    }
    function choose(n: number, one?: Module) {
      hot = -1
      selected = n
      chosen = one
      focusLabel =
        one?.label ||
        modules
          .filter((m) => m.step === steps[n])
          .map((m) => m.label)
          .join('、') ||
        undefined
      status.textContent = n < 0 ? '图中区域' : '步骤 ' + (n + 1) + ' / ' + steps.length
      prev.disabled = n < 1
      next.disabled = n === steps.length - 1
      if (n >= 0) content.replaceChildren()
      for (const { item, m } of list) {
        const on = one ? m === one : m.step === steps[n]
        item.ariaPressed = String(on)
        if (on) {
          const p = add(content, 'p')
          add(p, 'strong', m.label)
          p.append(m.detail)
        }
      }
      light()
      detail.classList.toggle('open', n >= 0)
      detail.inert = n < 0
    }
    function stop() {
      clearTimeout(timer)
      timer = 0
      play.replaceChildren()
      icon(play, 'play')
      play.append('演示')
    }
    function advance() {
      if (signal.aborted || selected === steps.length - 1) return stop()
      choose(selected + 1)
      timer = window.setTimeout(
        advance,
        Math.max(2600, Math.min(8000, content.textContent.length * 100)),
      )
    }
    play.onclick = () => {
      if (timer) return stop()
      if (selected === steps.length - 1) selected = -1
      play.replaceChildren()
      icon(play, 'pause')
      play.append('暂停')
      advance()
    }
    prev.onclick = () => {
      stop()
      choose(selected - 1)
    }
    next.onclick = () => {
      stop()
      choose(selected + 1)
    }
    for (const el of [play, prev, next]) el.hidden = steps.length < 2
    stop()
    choose(-1)
    // Leave the site's links, zoom and drag gestures untouched. Only the small
    // sparkle over the hovered module accepts a click. Repeated steps can
    // share one box, so keep the selected occurrence ahead of earlier ones.
    const reset = () => {
      if (hot >= 0) {
        hot = -1
        light()
      }
    }
    const root = map.getRootNode() as ShadowRoot
    const move = (e: PointerEvent) => {
      if (e.buttons || e.shiftKey || timer || map.closest('[hidden]')) return reset()
      if (e.currentTarget === document && e.target === root.host) return
      const path = e.composedPath()
      if (e.currentTarget === root && !path.includes(map.closest('.figure-region')!)) {
        if (hot >= 0 && path.some((el) => el instanceof Element && el.closest('.flow-parts,.flow-ref')))
          hot = -1
        return reset()
      }
      if (path.some((el) => el instanceof Element && el.classList.contains('focus-part'))) return
      const rect = map.getBoundingClientRect()
      if (!rect.width || !rect.height) return reset()
      const x = ((e.clientX - rect.left) * 1000) / rect.width,
        y = ((e.clientY - rect.top) * 1000) / rect.height
      let pick = -1
      if (x >= 0 && y >= 0 && x <= 1000 && y <= 1000)
        for (const [i, m] of modules.entries()) {
          if (x < m.x || x > m.x + m.w || y < m.y || y > m.y + m.h) continue
          if (pick < 0 || m.w * m.h < modules[pick].w * modules[pick].h || m.step === steps[selected])
            pick = i
        }
      if (hot === pick) return
      hot = pick
      light(hot < 0 ? undefined : [hot], hot)
    }
    root.addEventListener('pointermove', move as EventListener, { signal, capture: true, passive: true })
    document.addEventListener('pointermove', move, { signal, capture: true, passive: true })
    window.addEventListener(
      'blur',
      () => {
        reset()
        stop()
      },
      { signal },
    )
    window.addEventListener('scroll', reset, { capture: true, signal, passive: true })
    signal.addEventListener(
      'abort',
      () => {
        stop()
        map.remove()
      },
      { once: true },
    )
  }
  const turns = (state.exchanges ??= [])
  const thread = add(ui, 'div', '', 'flow-thread')
  thread.ariaLive = 'polite'
  for (const turn of turns) {
    add(thread, 'div', turn.question, 'asked')
    const bubble = add(thread, 'div', '', 'prose')
    prose(bubble, turn.answer)
    cite(bubble, turn.evidence)
  }
  const form = add(ui, 'form', '', 'flow-ask')
  const field = add(form, 'input')
  field.placeholder = field.ariaLabel = '追问这张图…'
  field.maxLength = 600
  field.autocomplete = 'off'
  field.value = state.draft || ''
  const send = add(form, 'button', '', 'icon')
  send.type = 'submit'
  send.ariaLabel = send.title = '发送追问'
  icon(send, 'send')
  let run = ''
  function sync() {
    state.draft = field.value
    send.disabled = !!run || !field.value.trim()
    field.readOnly = !!run
  }
  field.oninput = sync
  sync()
  signal.addEventListener(
    'abort',
    () => {
      if (run) void rpc({ action: 'cancel', run }).catch(() => {})
    },
    { once: true },
  )
  const scroll = answer.closest<HTMLElement>('.content')!
  form.onsubmit = async (e) => {
    e.preventDefault()
    const question = field.value.trim()
    if (run || !question || signal.aborted) return
    run = crypto.getRandomValues(new Uint32Array(4)).join('-')
    thread.querySelector('.issue')?.remove()
    const asked = add(thread, 'div', question, 'asked')
    const reply = add(thread, 'div', '', 'prose')
    loading(reply, 2)
    field.value = ''
    field.placeholder = ''
    field.readOnly = send.disabled = true
    const reveal = () =>
      requestAnimationFrame(() => {
        if (!signal.aborted) scroll.scrollTop = scroll.scrollHeight
      })
    reveal()
    try {
      const res = await globalThis.versoResearch.stream<ReadingReply>(
        {
          action: 'figure',
          followup: true,
          run,
          image: image(),
          text: figureQuestion(context, summary, turns, question, focusLabel),
        },
        (s) => {
          if (signal.aborted) return
          const follow = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 55
          globalThis.versoResearch.ink(reply, s)
          if (follow) reveal()
        },
      )
      if (signal.aborted) return
      const follow = scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 55
      turns.push({ question, answer: res.text, evidence: res.evidence })
      state.draft = ''
      prose(reply, res.text)
      cite(reply, res.evidence)
      if (follow) reveal()
    } catch (e) {
      if (signal.aborted) return
      asked.remove()
      reply.remove()
      field.value = question
      add(thread, 'small', errorText(e), 'issue')
      reveal()
    } finally {
      run = ''
      field.placeholder = '追问这张图…'
      if (!signal.aborted) sync()
    }
  }
}
