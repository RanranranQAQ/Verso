import { stream } from './stream-port.ts'
import { ink, live, fade, prose, typeset } from './flow.ts'
import { motionStyle, settled, ownsEscape, navigation, fromSurface } from './motion.ts'
import { ReaderJobs } from './reader-jobs.ts'
import { hintStyle } from './check-panel.ts'
import { WordHover } from './word-hover.ts'
import { evidence, evidenceStyle } from './evidence.ts'
import type { Evidence, ReadingReply } from './evidence-data.ts'
import { placeCard, trackPointer } from './placement.ts'
import * as revisions from './revisions.ts'
import { session } from './session.ts'
import { installStyle } from './reader-style.ts'
import { dock, dockStyle } from './dock.ts'
import type { Reader, Work } from './content.ts'
import { rpc, errorText } from './shared.ts'
import { mathSource } from './formula-data.ts'
import { copyText } from './clip.ts'
import { fixed, formula, maskLiterals } from './inline.ts'
const { add, icon, loading } = globalThis.versoUI
const skipped =
  fixed +
  ',form,input,button,textarea,select,script,style,template,pre,svg,noscript,[hidden],[inert],[role=textbox],[aria-hidden=true],[contenteditable]:not([contenteditable=false]),[data-chengyi-result],.monaco-editor,.cm-editor'
function visible(el: Element) {
  return !el.closest(skipped) && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
}
function original(el: Element, limit = 8000) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  let result = '',
    i = 0
  while (walker.nextNode() && i++ < 1500 && result.length < limit) {
    const node = walker.currentNode
    if (visible(node.parentElement!))
      result += maskLiterals(node.textContent || '').replace(/\uFFFC+/g, ' ')
  }
  return result.replace(/\s+/g, ' ').trim().slice(0, limit)
}
// Include inline notation only for an explicit formula or figure request.
// Read each math subtree once, never its hidden accessibility copy as well.
function notation(block: Element, limit = 720) {
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT)
  let text = '',
    count = 0
  let node = walker.nextNode()
  while (node && ++count < 1200 && text.length < limit) {
    if (node instanceof Element) {
      if (node.matches(formula)) {
        const tex = mathSource(node)
        if (
          tex &&
          node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
          !node.closest('[hidden],[aria-hidden=true],[inert]')
        )
          text += ' ' + tex.slice(0, 160) + ' '
      } else if (!node.matches(skipped)) {
        node = walker.nextNode()
        continue
      }
      while (node && node !== block && !node.nextSibling) node = walker.parentNode()
      if (!node || node === block) break
      node = walker.nextSibling()
    } else {
      if (visible(node.parentElement!))
        text += maskLiterals(node.textContent || '').replace(/\uFFFC+/g, ' ')
      node = walker.nextNode()
    }
  }
  return text.replace(/\s+/g, ' ').trim().slice(0, limit)
}
function equationContext(math: Element) {
  const root = math.closest('section,article,main,[role=main]') || document.body
  const para = math.closest('p,blockquote,li')
  if (para && visible(para)) return { before: notation(para), after: '' }
  const prev: string[] = [],
    next: string[] = []
  const blocks = [...root.querySelectorAll('p,blockquote,li')].filter(
    (p) =>
      !p.closest('aside,nav,footer,figure,table') &&
      !p.contains(math) &&
      !p.matches('li:has(p),blockquote:has(p)'),
  )
  const at = blocks.findIndex(
    (p) => !!(math.compareDocumentPosition(p) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
  const mid = at < 0 ? blocks.length : at
  for (const p of blocks.slice(Math.max(0, mid - 4), mid).reverse()) {
    if (visible(p)) prev.unshift(notation(p))
    if (prev.length === 2) break
  }
  for (const p of blocks.slice(mid, mid + 3)) {
    if (visible(p)) next.push(notation(p))
    if (next.length) break
  }
  return { before: prev.join(' ').slice(-1040), after: next.join(' ').slice(0, 560) }
}
const headings = 'h1,h2,h3,h4,h5,h6,[role=heading]'
function section(el: Element) {
  const nodes = document.querySelectorAll(headings)
  for (let i = nodes.length - 1; i >= 0; i--) {
    const node = nodes[i]
    if (
      (node === el || node.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) &&
      visible(node)
    )
      return original(node, 180)
  }
  return ''
}
function neighbors(el: Element, withMath = false) {
  const nodes = [
    ...(el.closest('article,main,[role=main]') || document.body).querySelectorAll(
      'p,blockquote,li,figcaption',
    ),
  ]
  const index = nodes.findIndex(
    (n) => !n.contains(el) && !!(el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING),
  )
  function adjacent(dir: number) {
    for (let i = (index < 0 ? nodes.length : index) + (dir < 0 ? -1 : 0); nodes[i]; i += dir) {
      const node = nodes[i]
      if (el.contains(node) || node.contains(el) || !visible(node)) continue
      const s = withMath ? notation(node) : original(node)
      if (s) return dir < 0 ? s.slice(-900) : s.slice(0, 900)
    }
    return ''
  }
  return {
    title: document.title.slice(0, 180),
    section: section(el),
    previous: adjacent(-1),
    next: adjacent(1),
  }
}
const css =
  hintStyle +
  `
@media(forced-colors:none){
 .viewport[data-above],.viewport[data-below]{mask-image:linear-gradient(to bottom,transparent,#000 var(--fade-top,0px),#000 calc(100% - var(--fade-bottom,0px)),transparent)}
 .viewport[data-above]{--fade-top:12px}
 .viewport[data-below]{--fade-bottom:16px}
}
.note .prose{max-height:min(46vh,420px)}
.prompt{display:flex;align-items:center;gap:4px;margin:14px -5px -6px;padding:4px;background:var(--wash);border:1px solid transparent;border-radius:13px}
.prompt:focus-within{border-color:color-mix(in srgb,var(--accent) 45%,transparent)}
.prompt input,.sense-edit input{font:14px/1.5 system-ui;background:none;color:var(--ink);outline:none;border:0;min-width:0;flex:1;padding:4px}
.prompt button:enabled:hover,.prompt button[aria-pressed=true]{background:var(--tint);color:var(--accent)}
.prompt button:disabled{opacity:.45}
.prompt button:last-child:enabled{background:var(--accent);color:var(--paper)}
.question{width:fit-content;max-width:90%;margin:16px 0 9px auto;background:var(--wash);border-radius:13px 13px 3px 13px;padding:6px 11px;font-size:13px}
.note .answer{white-space:pre-wrap}
.note .answer button{color:var(--accent)}
.note .prose p:first-child:has(+.question){font:inherit}
button[aria-pressed=true]{color:var(--accent)}
@media(prefers-reduced-motion:no-preference){.prompt{transition:border-color .18s}}
`
type Turn = {
  evidence?: Evidence
  excerpts?: string[]
  question: string
  answer?: string
  error?: string
  context: boolean
}
type Thread = { turns: Turn[]; context: boolean; draft: string; draw?: () => void; offset?: number }
const threads = new WeakMap<HTMLElement, Thread>()
function discuss(
  reader: Reader,
  row: Work,
  text: string,
  body: HTMLElement,
  save: HTMLButtonElement,
  fit: () => void,
  current: () => boolean,
) {
  const { el } = row
  const thread: Thread = threads.get(el) || { turns: [], context: false, draft: '' }
  threads.set(el, thread)
  const form = add(body.closest('article')!, 'div', '', 'prompt')
  const context = add(form, 'button', '', 'icon')
  icon(context, 'layers')
  context.ariaLabel = context.title = '联系前后文'
  const input = add(form, 'input')
  input.maxLength = 600
  input.value = thread.draft
  input.ariaLabel = '追问这一段'
  const send = add(form, 'button', '', 'icon')
  icon(send, 'send')
  send.title = send.ariaLabel = '发送追问'
  const pending = () => thread.turns.some((t) => !t.answer && !t.error)
  function sync() {
    context.ariaPressed = String(thread.context)
    input.placeholder = thread.context ? '结合前后文追问…' : '追问这一段…'
    send.disabled = pending() || !input.value.trim()
  }
  context.onclick = () => {
    thread.context = !thread.context
    sync()
    input.focus({ preventScroll: true })
  }
  input.oninput = () => {
    thread.draft = input.value
    sync()
  }
  const log = add(body, 'div')
  const bubbles = new Map<Turn, HTMLElement>()
  function draw() {
    if (!current()) return
    for (const t of thread.turns) {
      let a = bubbles.get(t)
      if (a && a.dataset.finished) continue
      if (!a) {
        add(log, 'div', t.question, 'question')
        a = add(log, 'div', '', 'answer')
        bubbles.set(t, a)
      }
      if (t.answer) {
        a.dataset.finished = 'yes'
        prose(a, t.answer)
        evidence(a, el, t.evidence, { excerpts: t.excerpts, fit })
      } else if (t.error) {
        a.textContent = t.error
        add(a, 'button', '重试').onclick = () => void ask(t)
      } else loading(a, 1)
    }
    sync()
    fit()
    body.scrollTop = thread.offset ?? (thread.turns.length ? body.scrollHeight : 0)
  }
  thread.draw = draw
  body.onscroll = () => {
    if (current()) thread.offset = body.scrollTop
  }
  async function ask(t: Turn) {
    if (pending()) return
    if (!thread.turns.includes(t)) thread.turns.push(t)
    delete t.error
    thread.offset = undefined
    draw()
    const history = thread.turns
      .slice(0, thread.turns.indexOf(t))
      .filter((v) => v.answer)
      .slice(-4)
      .map((v) => [v.question, v.answer!.slice(0, 650)])
    try {
      const context = t.context ? neighbors(el) : undefined
      const paragraph = row.input.text.replace(/⟦C\d+⟧/g, '[略]').replace(/⟦\/?\d+⟧/g, '')
      t.excerpts = context ? [paragraph, context.previous, context.next] : [paragraph]
      const bubble = bubbles.get(t)!
      const write = live(bubble, current, fit)
      const value = await stream<ReadingReply & { tokens: number }>(
        {
          action: 'explain',
          kind: 'followup',
          run: reader.run,
          connectionVersion: reader.connectionVersion,
          text: JSON.stringify({
            paragraph,
            explanation: text.slice(0, 1400),
            history,
            question: t.question,
            context,
          }),
        },
        (s) => {
          const follow = body.scrollHeight - body.scrollTop - body.clientHeight <= 24
          write(s)
          if (follow) body.scrollTop = body.scrollHeight
        },
      )
      reader.state.requests++
      reader.state.tokens += value.tokens
      t.answer = value.text
      t.evidence = value.evidence
    } catch (e) {
      t.error = errorText(e)
    }
    // A deliberate scroll away from a pending answer wins over auto-follow.
    if (current() && body.scrollHeight - body.scrollTop - body.clientHeight <= 24)
      thread.offset = undefined
    thread.draw?.()
  }
  function submit() {
    if (send.disabled) return
    const question = input.value.trim()
    thread.draft = input.value = ''
    void ask({ question, context: thread.context })
    input.focus({ preventScroll: true })
  }
  input.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault()
      submit()
    }
  }
  send.onclick = submit
  save.hidden = false
  save.onclick = async () => {
    const view = reader.rendered.get(el)
    if (!view) return
    save.disabled = true
    try {
      const pair: [HTMLElement, HTMLElement] = [el, view]
      const meaning = [
        text,
        ...thread.turns.filter((t) => t.answer).map((t) => t.question + '\n' + t.answer),
      ].join('\n\n')
      await rpc({
        action: 'bookmark',
        entry: {
          kind: 'paragraph',
          word: '段落 · ' + (section(el) || document.title).slice(0, 55),
          example: copyText([pair], 'source', false),
          translation: copyText([pair], 'translated', false),
          meaning,
          title: document.title,
          section: section(el),
        },
      })
      flash(save, 'star', '已收藏')
    } catch (e) {
      add(log, 'p', errorText(e))
      fit()
      body.scrollTop = body.scrollHeight
    } finally {
      save.disabled = false
    }
  }
  draw()
}
const timeouts = new WeakMap<HTMLElement, number>()
function flash(button: HTMLButtonElement, shape: Parameters<typeof icon>[1], label = '已保存') {
  clearTimeout(timeouts.get(button))
  const previous = button.title
  button.querySelector('svg')?.remove()
  button.prepend(icon(button, 'check'))
  button.title = label
  timeouts.set(
    button,
    window.setTimeout(() => {
      button.querySelector('svg')?.remove()
      button.prepend(icon(button, shape))
      button.title = previous
    }, 1200),
  )
}
function done(button: HTMLButtonElement, label = '已保存') {
  const previous = button.ariaLabel
  clearTimeout(timeouts.get(button))
  button.ariaLabel = label
  button.classList.add('done')
  timeouts.set(
    button,
    window.setTimeout(() => {
      button.classList.remove('done')
      button.ariaLabel = previous
    }, 1150),
  )
}
// The page still scrolls through the browser's own scrollport. Only the
// visual thumb lives outside it, so showing it cannot rewrap the text.
function scrollBody(parent: HTMLElement, name: string, label: string) {
  const frame = add(parent, 'div', '', 'rail-wrap')
  const el = add(frame, 'div', '', name + ' viewport')
  const rail = add(frame, 'div', '', 'rail')
  rail.ariaHidden = 'true'
  rail.hidden = true
  const thumb = add(rail, 'i')
  let idle = 0,
    range = 0,
    travel = 0,
    length = 0
  function reveal() {
    if (rail.hidden) return
    clearTimeout(idle)
    rail.classList.add('show')
    idle = window.setTimeout(() => rail.classList.remove('show'), 1050)
  }
  function move() {
    el.toggleAttribute('data-above', range > 0 && el.scrollTop > 2)
    el.toggleAttribute('data-below', range > 0 && range - el.scrollTop > 2)
    if (!range) return
    thumb.style.transform = 'translateY(' + (2 + (travel * el.scrollTop) / range) + 'px)'
  }
  function measure() {
    const h = el.clientHeight
    const overflow = h > 0 && el.scrollHeight > h + 1 && getComputedStyle(el).overflowY !== 'hidden'
    range = overflow ? el.scrollHeight - h : 0
    if (rail.hidden === overflow) {
      rail.hidden = !overflow
      if (overflow) {
        el.tabIndex = 0
        el.ariaLabel = label
        reveal()
      } else {
        el.removeAttribute('tabindex')
        el.removeAttribute('aria-label')
      }
    }
    if (!overflow) return move()
    length = Math.min(h - 4, Math.max(26, ((h - 4) * h) / el.scrollHeight))
    travel = h - 4 - length
    thumb.style.height = length + 'px'
    move()
  }
  const observer = new ResizeObserver(measure)
  function observe() {
    observer.disconnect()
    observer.observe(el)
    for (const child of el.children) observer.observe(child)
  }
  observe()
  new MutationObserver(observe).observe(el, { childList: true })
  el.addEventListener(
    'scroll',
    () => {
      move()
      reveal()
    },
    { passive: true },
  )
  frame.addEventListener('pointerenter', reveal)
  rail.onwheel = (e) => {
    if (e.ctrlKey) return
    e.preventDefault()
    el.scrollTop += e.deltaY * (e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? el.clientHeight : 1)
  }
  rail.onpointerdown = (e) => {
    if (e.button || !travel || !e.isPrimary) return
    e.preventDefault()
    const top = rail.getBoundingClientRect().top + 2
    const offset = e.clientY - top - (el.scrollTop * travel) / range
    const grab = offset >= 0 && offset <= length ? offset : length / 2
    const drag = (p: PointerEvent) => {
      if (travel) el.scrollTop = ((p.clientY - top - grab) * range) / travel
    }
    rail.setPointerCapture(e.pointerId)
    rail.classList.add('drag')
    drag(e)
    rail.onpointermove = drag
    rail.onlostpointercapture = () => {
      rail.onpointermove = null
      rail.classList.remove('drag')
      reveal()
    }
  }
  return el
}
if (!globalThis.versoResearch) trackPointer()
const research = {
  stream,
  ink,
  live,
  fade,
  prose,
  typeset,
  ReaderJobs,
  WordHover,
  placeCard,
  scrollBody,
  done,
  revisions,
  session: session(),
  installStyle,
  dock,
  css: motionStyle + css + dockStyle + evidenceStyle,
  settled,
  ownsEscape,
  fromSurface,
  navigation,
  evidence,
  discuss,
  visible,
  original,
  section,
  neighbors,
  equationContext,
  notation,
  flash,
  release: (el: HTMLElement) => threads.delete(el),
}
declare global {
  var versoResearch: typeof research
}
globalThis.versoResearch ??= research
