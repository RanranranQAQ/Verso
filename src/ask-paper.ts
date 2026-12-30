import { rpc, errorText, type Term } from './shared.ts'
import { articleParts, live } from './paper-text.ts'
import { retrieve, answerPoints } from './retrieval.ts'

const { add, loading, icon } = globalThis.versoUI
export const questionStyle = `
.ask-box{display:flex;gap:5px;align-items:flex-end;padding:7px;background:var(--wash);border:1px solid transparent;border-radius:14px}
.ask-box:focus-within{border-color:color-mix(in srgb,var(--accent) 45%,transparent)}
.ask-box textarea{flex:1;min-width:0;resize:none;display:block;color:var(--ink);background:none;min-height:30px;max-height:110px;field-sizing:content;font:14px/1.55 system-ui;border:0;outline:0;padding:4px 5px}
.ask-box button{flex:none;border-radius:50%;width:30px;height:30px;background:var(--accent);color:var(--paper)}
.ask-box button:disabled{background:var(--line);color:var(--dim)}
.ask-box button:enabled:hover{background:color-mix(in srgb,var(--ink) 19%,var(--accent));color:var(--paper)}
.ask-hints{display:flex;flex-wrap:wrap;gap:6px;margin-top:4px}
.ask-hints button{font:12px system-ui;color:var(--accent);background:var(--wash);border-radius:10px;padding:6px 10px}
.ask-hints button:hover{background:var(--tint)}
.responses:empty{display:none}
.responses article{padding:11px 1px 12px}
.responses article+article{border-top:1px solid var(--line)}
.responses .ask-title{font:600 14px/1.55 system-ui;display:flex;text-align:left;justify-content:space-between;white-space:normal;overflow-wrap:anywhere;width:100%;margin:0;color:var(--ink);padding:0 1px 0 0}
.ask-title svg{color:var(--dim);width:14px;height:14px;flex:none}
.ask-title[aria-expanded=true] svg{rotate:180deg}
.response{display:grid;grid-template-rows:1fr;opacity:1}
.response[inert]{grid-template-rows:0fr;opacity:0}
.response>div{min-height:0;overflow:hidden}
.response .point{font:14px/1.73 system-ui;margin-top:10px}
.response .trace{margin:3px 0 0}
.response .trace-links{gap:3px 5px}
.response .trace-links button.jump:first-child{margin-left:-5px}
.response small{display:block;margin-top:9px}
.response .retry{color:var(--accent);margin-top:4px}
@media(prefers-reduced-motion:no-preference){.response{transition:grid-template-rows var(--expand),opacity var(--fade)}.ask-title svg{transition:rotate .2s}.responses article,.response .point{animation:reveal .2s ease-out}.ask-box button{transition:background .18s}}
`
export function questions(panel: HTMLElement, scope: Element, signal: AbortSignal) {
  const form = add(panel, 'form', '', 'ask-box')
  const field = add(form, 'textarea')
  field.rows = 1
  field.maxLength = 480
  field.placeholder = '向这篇文章提问…'
  field.ariaLabel = '全文问答'
  const send = add(form, 'button', '', 'icon')
  const hints = add(panel, 'div', '', 'ask-hints')
  const answers = add(panel, 'div', '', 'responses')
  let active: AbortController | undefined
  const refresh = () => {
    send.disabled = !active && !field.value.trim()
    send.title = send.ariaLabel = active ? '停止回答' : '发送问题'
    send.replaceChildren()
    icon(send, active ? 'close' : 'send')
  }
  const page = () => location.href.split('#')[0]
  async function ask(question: string) {
    if (active || !question.trim() || signal.aborted) return
    const url = page()
    hints.hidden = true
    field.value = ''
    const request = (active = new AbortController())
    const run = crypto.getRandomValues(new Uint32Array(4)).join('-')
    const stop = () => request.abort()
    signal.addEventListener('abort', stop, { once: true })
    const cancel = () => void rpc({ action: 'cancel', run }).catch(() => {})
    request.signal.addEventListener('abort', cancel, { once: true })
    refresh()
    const row = add(answers, 'article')
    answers.prepend(row)
    const toggle = add(row, 'button', question, 'ask-title')
    toggle.ariaExpanded = 'true'
    icon(toggle, 'down')
    const frame = add(row, 'div', '', 'response')
    frame.id = 'answer-' + run
    toggle.setAttribute('aria-controls', frame.id)
    toggle.onclick = () => {
      frame.inert = !frame.inert
      toggle.ariaExpanded = String(!frame.inert)
    }
    const content = add(frame, 'div')
    content.ariaLive = 'polite'
    const wait = add(content, 'div')
    loading(wait, 2)
    const done = () => !signal.aborted && !request.signal.aborted && url === page()
    const fail = (msg: string) => {
      content.replaceChildren()
      add(content, 'small', msg)
      const retry = add(content, 'button', '重新提问', 'retry')
      retry.onclick = () => {
        if (!active) {
          field.value = question
          refresh()
          field.focus()
          field.select()
        }
      }
    }
    request.signal.addEventListener(
      'abort',
      () => {
        if (signal.aborted || active !== request) return
        active = undefined
        if (!field.value) field.value = question
        refresh()
        fail('已停止回答。')
      },
      { once: true },
    )
    const input = async (kind: string, data: unknown, update?: (s: string) => void) => {
      if (!done()) throw Error('文章已切换，请重新打开研读面板。')
      const msg = { action: 'study', kind, run, text: JSON.stringify(data) }
      return (
        await (update
          ? globalThis.versoResearch.stream<{ text: string }>(msg, update)
          : rpc<{ text: string }>(msg))
      ).text
    }
    try {
      const [all, terms] = await Promise.all([
        articleParts(scope, request.signal),
        rpc<Term[]>({ action: 'glossary' }),
      ])
      if (!done()) return
      if (!all.length) return fail('没有找到可读取的正文。')
      let chosen = retrieve(all, question, terms)
      // Translate search vocabulary only on a miss. No article contents needed for this step.
      if (!chosen.length && /\p{Script=Han}/u.test(question)) {
        const query = await input('searchTerms', { question })
        if (!done()) return
        chosen = retrieve(all, question + ' ' + query.replace(/[^a-z\d -]/gi, ' ').slice(0, 180), terms)
      }
      if (!chosen.length) return fail('本文没有找到相关段落。可以换用原文术语再试。')
      const passes = new Set<string>()
      const text = await input(
        'question',
        {
          question,
          blocks: chosen.map(({ id, text, heading }) => ({ id, text, heading })),
        },
        (s) => {
          if (!done()) return
          for (const { claim, block, proof } of answerPoints(s, chosen)) {
            if (passes.has(claim) || !live(block, proof.quote)) continue
            if (!passes.size) content.replaceChildren()
            passes.add(claim)
            globalThis.versoResearch.ink(add(content, 'div', '', 'point'), claim, true)
          }
        },
      )
      if (!done()) return
      const points = answerPoints(text, chosen)
      content.replaceChildren()
      let count = 0
      for (const { claim, block, proof } of points) {
        if (!live(block, proof.quote)) continue
        const line = add(content, 'div', '', 'point')
        if (passes.has(claim)) line.style.animation = 'none'
        globalThis.versoResearch.ink(line, claim, true, true)
        globalThis.versoResearch.evidence(line, block.node, proof, {
          index: block.id,
          section: block.heading,
          excerpts: [block.text],
        })
        if (!line.querySelector('button.jump')?.textContent?.endsWith('原句')) {
          line.remove()
          continue
        }
        count++
      }
      if (!count)
        fail(points.length ? '原文已变化，未能核对出处。' : '检索到的段落没有提供可核对的答案。')
    } catch (e) {
      if (done()) fail(errorText(e))
    } finally {
      if (!done() && !signal.aborted && active === request)
        fail(url !== page() ? '文章已切换，请重新打开研读面板。' : '已停止回答。')
      request.signal.removeEventListener('abort', cancel)
      signal.removeEventListener('abort', stop)
      if (active === request) {
        active = undefined
        refresh()
      }
    }
  }
  for (const label of ['主要贡献是什么？', '实验结果如何？', '有哪些局限？'])
    add(hints, 'button', label).onclick = () => void ask(label)
  form.onsubmit = (e) => {
    e.preventDefault()
    if (!active) void ask(field.value.trim())
  }
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing && !e.shiftKey) {
      e.preventDefault()
      if (!active) form.requestSubmit()
    }
  }
  field.oninput = () => {
    send.disabled = !active && !field.value.trim()
  }
  send.onclick = () => {
    if (active) active.abort()
    else form.requestSubmit()
  }
  refresh()
}
