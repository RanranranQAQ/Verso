import { reference } from './language.ts'
import { expandTerm, acronym, definition, related } from './concepts.ts'
import { errorText, rpc } from './shared.ts'
import type { Entry } from './lexicon.ts'
import { definitions } from './definitions.ts'
const { add, icon, loading, prose } = globalThis.versoUI
const { original, visible, section } = globalThis.versoResearch
type Passage = { before: string; after: string; locationId?: string }
export const exploreStyle = `
section{position:relative}
.path{padding:5px 0 1px;display:flex;gap:6px;flex-wrap:wrap}
.path:empty{display:none}
.path button,.links button{color:var(--accent);font-weight:500;font-size:12px;background:var(--wash);white-space:normal;min-height:25px;padding:3px 8px;max-width:100%;text-align:left}
.path button:hover,.links button:hover{background:var(--tint)}
.path svg{width:13px;height:13px;transform:rotate(180deg)}
.drill{overflow-y:auto}
.drill .links,.prose .links{margin-top:5px}
.prose>small{display:block;color:var(--dim);margin-top:13px}
:host .stage nav{gap:3px}
:host .stage nav .icon{min-width:27px}
:host .stage .path button{font-size:12px;min-height:23px}
:host .stage .path{padding-top:4px}
.drill header{gap:5px;margin-left:-6px;align-items:center}
.drill header strong{font:600 15px/1.5 system-ui;letter-spacing:0}
.drill .sheet{gap:12px;padding-bottom:16px}
.drill small{color:var(--dim)}
.drill .quote{margin:0;background:var(--wash);padding:11px 13px;border-radius:12px;font:16px/1.55 Georgia,serif}
.drill .actions,.links{display:flex;flex-wrap:wrap;gap:6px}
.drill .actions{justify-content:flex-end}
.drill .actions button:last-child{color:var(--paper);background:var(--accent)}
.drill input{padding:10px 12px;font:15px/1.5 system-ui}
.prose .concept{display:inline;padding:0;min-width:0;min-height:0;color:inherit;font:inherit;text-decoration:underline dotted var(--dim);text-underline-offset:3px}
.prose .concept:hover{color:var(--accent)}
math{margin:6px auto}
@media(prefers-reduced-motion:no-preference){@starting-style{.view.drill:not([inert]){opacity:0;translate:9px 0}}}
`
export function explore(
  stage: HTMLElement,
  reader: HTMLElement,
  head: HTMLElement,
  nav: HTMLElement,
  pron: HTMLElement,
  entry: Entry,
  passage: Passage,
  fit: () => void,
  close: () => void,
  begin: () => string,
  finish: (id: string) => void,
  meaning: () => string,
  revise: (s: string) => void,
  hold: (on: boolean) => void,
  block?: Element,
) {
  const stack: {
    view: HTMLElement
    back: () => void
    observer: ResizeObserver
    life: AbortController
  }[] = []
  const active = () => stack.at(-1)?.view || reader
  const path = document.createElement('div')
  path.className = 'path'
  if (pron.parentElement === head) head.after(path)
  else pron.after(path)
  function push(title: string) {
    const life = new AbortController()
    const prev = active(),
      focus = (prev.getRootNode() as ShadowRoot).activeElement as HTMLElement | null
    const view = add(stage, 'div', '', 'view drill')
    const sheet = add(view, 'div', '', 'sheet')
    const bar = add(sheet, 'header')
    const back = add(bar, 'button', '', 'icon')
    icon(back, 'back')
    back.ariaLabel = back.title = '返回上一级'
    add(bar, 'strong', title)
    const end = add(bar, 'button', '', 'icon')
    icon(end, 'close')
    end.ariaLabel = '关闭词典'
    end.onclick = close
    const observer = new ResizeObserver(fit)
    observer.observe(sheet)
    function pop() {
      if (active() !== view) return
      life.abort()
      hold(false)
      stack.pop()
      observer.disconnect()
      view.inert = true
      prev.inert = false
      fit()
      ;(focus && prev.contains(focus) ? focus : prev.querySelector('button'))?.focus({
        preventScroll: true,
      })
      globalThis.versoResearch.settled(view, () => view.remove())
    }
    stack.push({ view, back: pop, observer, life })
    back.onclick = pop
    prev.inert = true
    fit()
    back.focus({ preventScroll: true })
    return { sheet, pop, view, signal: life.signal }
  }
  function linkify(el: HTMLElement) {
    for (const p of el.querySelectorAll('p')) {
      for (const n of [...p.childNodes]) {
        if (!(n instanceof Text)) continue
        const frag = document.createDocumentFragment()
        for (const token of n.data.split(/(\b[a-zA-Z][\w-]{1,48}\b)/g)) {
          if (/^[a-zA-Z][\w-]+$/.test(token)) {
            const b = add(frag, 'button', token, 'concept')
            b.onclick = () => void lookup(token)
          } else frag.append(token)
        }
        n.replaceWith(frag)
      }
    }
  }
  function chips(sheet: HTMLElement, word: string, text: string) {
    const list = related(word, text)
    if (!list.length) return
    add(sheet, 'small', '相关概念')
    const links = add(sheet, 'div', '', 'links')
    for (const name of list) add(links, 'button', name).onclick = () => void lookup(name)
  }
  async function lookup(word: string, context?: Passage) {
    const { sheet, view } = push(word)
    const body = add(sheet, 'div', '', 'prose')
    loading(body, 1)
    try {
      const data = await rpc<(Entry & { hint?: { text: string }; auto?: boolean }) | null>({
        action: 'lookup',
        word,
        ...(context || { before: '', after: '' }),
        localTitle: document.title.slice(0, 180),
      })
      if (!data) throw Error('未找到该词条')
      let main = data.hint?.text || data.custom || data.technical || definitions(data)[0]?.text
      if (data.auto && context && view.isConnected && !view.inert) {
        const run = begin()
        try {
          main =
            (await globalThis.versoResearch.stream<string>(
              { action: 'sense', ...context, word, run },
              globalThis.versoResearch.live(body),
            )) || main
        } catch {
          /* Keep the dictionary entry available offline. */
        } finally {
          finish(run)
        }
      }
      if (!view.isConnected) return
      prose(body, main || '暂无释义，可进一步查看解释。')
      linkify(body)
      const details = add(sheet, 'div', '', 'prose')
      const ask = add(sheet, 'button', '深入解释', 'main')
      ask.onclick = async () => {
        ask.disabled = true
        loading(details, 2)
        const run = begin()
        try {
          const answer = await globalThis.versoResearch.stream<{ text: string }>(
            {
              action: 'selection',
              kind: 'concept',
              run,
              text: JSON.stringify({ selected: word, ...(context || { relatedTo: entry.word }) }),
            },
            globalThis.versoResearch.live(details),
          )
          prose(details, answer.text)
          linkify(details)
          ask.remove()
        } catch (e) {
          prose(details, errorText(e))
          ask.disabled = false
        } finally {
          finish(run)
        }
      }
      chips(sheet, word, main || '')
    } catch (e) {
      prose(body, errorText(e))
    }
  }
  reference(path, entry.word, block, passage, { push, hold, fit, begin, finish })
  const phrase = expandTerm(entry.word, passage.before, passage.after)
  if (phrase) {
    if (phrase.word.length <= 18 && pron.parentElement !== head) {
      pron.append(path)
      path.style.cssText = 'padding:0;margin-left:auto'
    }
    const b = add(path, 'button', phrase.word)
    icon(b, 'back')
    b.title = '查看完整术语'
    b.onclick = () => void lookup(phrase.word, phrase)
  }
  if (acronym(entry.word)) {
    const origin = add(path, 'button', '首次定义')
    origin.onclick = () => {
      const { sheet } = push(entry.word + ' · 首次定义')
      const scope = document.querySelector('article,main') || document.body
      for (const el of scope.querySelectorAll('p,li,blockquote,figcaption,td,h1,h2,h3,h4,h5,h6,div')) {
        if (
          !el.textContent?.includes(entry.word) ||
          el.matches('div:has(p,li,div),li:has(p)') ||
          !visible(el)
        )
          continue
        const result = definition(original(el), entry.word)
        if (!result) continue
        add(sheet, 'small', section(el) || '正文开头')
        add(sheet, 'blockquote', result.sentence, 'quote')
        const buttons = add(sheet, 'div', '', 'actions')
        add(buttons, 'button', '查全称').onclick = () => void lookup(result.term)
        const jump = add(buttons, 'button', '前往原句')
        let home: number | undefined
        jump.onclick = () => {
          if (home === undefined) {
            home = scrollY
            hold(true)
            el.scrollIntoView({ block: 'center', behavior: 'instant' })
            el.animate([{ outline: '2px solid #b95670' }, { outline: '2px solid transparent' }], {
              duration: 1300,
            })
            jump.textContent = '返回阅读位置'
          } else {
            scrollTo({ top: home, behavior: 'instant' })
            home = undefined
            setTimeout(() => hold(false), 80)
            jump.textContent = '前往原句'
          }
        }
        return
      }
      add(sheet, 'div', '本文未找到 ' + entry.word + ' 的明确定义。')
    }
  }
  const edit = add(nav, 'button', '', 'icon')
  edit.title = edit.ariaLabel = '修订词义'
  icon(edit, 'edit')
  edit.onclick = () => {
    const { sheet, pop, view } = push('本段词义')
    const field = add(sheet, 'input')
    field.ariaLabel = '修订本段词义'
    field.value = meaning()
    field.maxLength = 240
    field.placeholder = '输入这个词在本段中的含义'
    const msg = add(sheet, 'small', '只用于此处，再次查阅时优先显示。')
    const controls = add(sheet, 'div', '', 'actions')
    const refresh = add(controls, 'button', '重新辨义')
    const save = add(controls, 'button', '保存')
    field.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.isComposing) save.click()
    }
    refresh.onclick = async () => {
      refresh.disabled = true
      loading(msg, 1)
      const run = begin(),
        prior = field.value
      try {
        const result = await globalThis.versoResearch.stream<string>(
          {
            action: 'sense',
            word: entry.word,
            ...passage,
            refresh: true,
            run,
          },
          (s) => {
            if (view.isConnected && field.value === prior) globalThis.versoResearch.ink(msg, s, true)
          },
        )
        if (!result) throw Error('缺少上下文，请手动修订。')
        if (field.value === prior) field.value = result
        msg.textContent = '确认后保存到本段。'
      } catch (e) {
        msg.textContent = errorText(e)
      } finally {
        finish(run)
        refresh.disabled = false
        msg.ariaBusy = 'false'
      }
    }
    save.onclick = async () => {
      const value = field.value.trim()
      if (!value) {
        msg.textContent = '请输入词义。'
        return
      }
      save.disabled = true
      try {
        await rpc({ action: 'fixSense', word: entry.word, ...passage, meaning: value })
        revise(value)
        pop()
        globalThis.versoResearch.flash(edit, 'edit')
      } catch (e) {
        msg.textContent = errorText(e)
        save.disabled = false
      }
    }
    const initial = (view.getRootNode() as ShadowRoot).activeElement
    globalThis.versoResearch.settled(view, () => {
      if (
        view.isConnected &&
        active() === view &&
        (view.getRootNode() as ShadowRoot).activeElement === initial
      )
        field.focus({ preventScroll: true })
    })
  }
  return {
    linkify,
    chips,
    back: () => stack.at(-1)?.back(),
    get open() {
      return stack.length > 0
    },
    height: () => active().firstElementChild?.getBoundingClientRect().height || 0,
    stop: () =>
      stack.forEach((s) => {
        s.life.abort()
        s.observer.disconnect()
      }),
    path,
  }
}
