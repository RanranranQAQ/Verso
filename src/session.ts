import { commands } from './commands.ts'
import type { Bindings } from './shortcuts.ts'
import { pagePercent } from './history-data.ts'
import type { Reader } from './content.ts'
import type { Extracted } from './dom.ts'
import { rpc, siteFor, errorText, type Typography, type Settings } from './shared.ts'
import { typography } from './preference.ts'
import { maskLiterals } from './inline.ts'
import { layer } from './layer.ts'
type Position = { path: number[]; text: string }
type Progress = { mark?: Position; offset?: number; full: boolean; mode: string; rows: Position[] }
type Prefs = {
  shortcuts?: Bindings
  native?: Bindings
  onDemand: boolean
  figureGesture: Settings['figureGesture']
  typography: Typography
  remember: boolean
  authorized?: boolean
  progress?: Progress
}
function quote(el: Element) {
  const copy = el.cloneNode(true) as Element
  copy
    .querySelectorAll(
      '[data-chengyi-result],input,textarea,script,style,[hidden],button,[contenteditable]',
    )
    .forEach((n) => n.remove())
  return copy.textContent?.trim().replace(/\s+/g, ' ') || ''
}
function signature(el: Element) {
  const text = quote(el)
  let hash = 0
  for (let i = 0; i < text.length; i++) hash = (Math.imul(31, hash) + text.charCodeAt(i)) | 0
  return text.length + '-' + hash + '-' + text.slice(0, 48)
}
function locate(el: Element): Position {
  const path: number[] = []
  for (let n: Element | null = el; n && n !== document.body; n = n.parentElement) {
    let i = 0
    for (let s = n.previousElementSibling; s; s = s.previousElementSibling)
      if (!s.hasAttribute('data-chengyi-result')) i++
    path.unshift(i)
  }
  return { path, text: signature(el) }
}
function find(p: Position) {
  let el: Element | null = document.body
  for (const i of p.path) {
    if (!el) return
    el = el.querySelectorAll(':scope > :not([data-chengyi-result])')[i]
  }
  if (el instanceof HTMLElement && signature(el) === p.text) return el
}
function bookmark() {
  for (const y of [70, 130, 215, 320])
    for (const x of [0.5, 0.33, 0.67]) {
      const el = document
        .elementFromPoint(x * innerWidth, y)
        ?.closest('p,li,h1,h2,h3,h4,h5,h6,blockquote,figcaption,td')
      if (
        el &&
        el.closest('article,main,body') &&
        !el.closest('form,[contenteditable],nav') &&
        el.textContent?.trim()
      )
        return el
    }
}
function peek() {
  let label: ReturnType<typeof layer> | undefined
  let timer = 0,
    run = '',
    last = ''
  const cache = new Map<string, string>()
  const clear = () => {
    clearTimeout(timer)
    last = ''
    label?.close()
    label = undefined
    if (run) void rpc({ action: 'cancel', run }).catch(() => {})
    run = ''
  }
  const segmenter = new Intl.Segmenter('en', { granularity: 'sentence' })
  // Join inline runs at their original offsets, without sending hidden or literal data.
  function sentenceAt(el: Element, node: Text, offset: number) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    let index = -1,
      text = '',
      steps = 0
    while (walker.nextNode() && steps++ < 500 && text.length <= 12000) {
      const n = walker.currentNode as Text
      if (!globalThis.versoResearch.visible(n.parentElement!)) {
        text += ' '
        continue
      }
      if (n === node) index = text.length + offset
      text += maskLiterals(n.data).replace(/\uFFFC/g, ' ')
    }
    if (index < 0) return ''
    return segmenter.segment(text).containing(index)?.segment.replace(/\s+/g, ' ').trim() || ''
  }
  function move(e: PointerEvent) {
    if (label?.host === e.target) return
    const el =
      e.target instanceof Element
        ? e.target.closest('p,li,blockquote,figcaption,td,h1,h2,h3,h4,h5,h6')
        : null
    if (
      !e.isTrusted ||
      e.buttons ||
      !el ||
      el.querySelector('[data-chengyi-result]') ||
      !getSelection()?.isCollapsed ||
      !globalThis.versoResearch.visible(e.target as Element)
    ) {
      clear()
      return
    }
    const range = document.caretRangeFromPoint(e.clientX, e.clientY)
    if (!range || !(range.startContainer instanceof Text) || !el.contains(range.startContainer)) {
      clear()
      return
    }
    const node = range.startContainer
    const offset = Math.min(range.startOffset, node.length - 1)
    if (offset < 0) {
      clear()
      return
    }
    const text = sentenceAt(el, node, offset)
    if (!/[a-z]{3}/i.test(text) || text.length > 2400) {
      clear()
      return
    }
    const key = text + '-' + el.getBoundingClientRect().top
    if (key === last) return
    clear()
    last = key
    range.selectNodeContents(node)
    const rect = [...range.getClientRects()].find(
      (r) => r.left <= e.clientX && r.right >= e.clientX && r.top <= e.clientY && r.bottom >= e.clientY,
    )
    if (!rect) {
      clear()
      return
    }
    timer = window.setTimeout(async () => {
      if (
        !el.isConnected ||
        !getSelection()?.isCollapsed ||
        sentenceAt(el, node, offset) !== text ||
        el.querySelector('[data-chengyi-result]')
      )
        return
      const box = (label = layer(
        '句子翻译',
        el,
        '.inside{padding:11px 15px}header{display:none}',
        rect,
        360,
        false,
      ))
      const { body } = box
      body.classList.add('prose')
      const known = cache.get(text)
      if (known) {
        body.textContent = known
        return
      }
      globalThis.versoUI.loading(body, 1)
      const id = (run = crypto.getRandomValues(new Uint32Array(4)).join('-'))
      try {
        const result = await globalThis.versoResearch.stream<{ text: string }>(
          { action: 'peek', text, run: id },
          (s) => {
            if (run === id) globalThis.versoResearch.ink(body, s, true)
          },
        )
        if (id !== run) return
        if (cache.size >= 100) cache.clear()
        cache.set(text, result.text)
        globalThis.versoResearch.ink(body, result.text, true, true)
      } catch (e) {
        body.textContent = errorText(e)
      } finally {
        body.ariaBusy = 'false'
        if (run === id) run = ''
      }
    }, 420)
  }
  const controller = new AbortController()
  const opt = { passive: true, signal: controller.signal }
  document.addEventListener('pointermove', move, opt)
  document.addEventListener('pointerdown', clear, opt)
  window.addEventListener('scroll', clear, opt)
  window.addEventListener('blur', clear, opt)
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') clear()
    },
    opt,
  )
  return () => {
    clear()
    controller.abort()
  }
}
export function session() {
  let desk: AbortSignal | undefined
  let articleUrl = ''
  const currentUrl = () => location.href.split('#')[0]
  let reader: Reader | undefined, prefs: Prefs | undefined, undo: (() => void) | undefined
  let progress: Progress | undefined,
    timer = 0,
    initialized = false,
    restoring = false,
    unloading = false
  const shortcuts = commands(() => reader)
  let pending: Promise<Prefs | null> | undefined
  let disabled = false
  const hidden = new WeakSet<HTMLElement>()
  const css = new CSSStyleSheet()
  function update(next: Prefs) {
    prefs = next
    shortcuts.update(next.shortcuts, next.native)
    undo?.()
    undo = next.onDemand ? peek() : undefined
    if (!document.adoptedStyleSheets.includes(css))
      document.adoptedStyleSheets = [...document.adoptedStyleSheets, css]
    const t = next.typography
    css.replaceSync(`[data-chengyi-result][data-chengyi-result]:not([data-chengyi-result="only"]){${typography(t)}}
 [data-chengyi-result="only"][data-chengyi-result]{font-family:${t.font}!important;font-size:calc(var(--cy-font)*${t.size / 100})!important;opacity:${t.opacity / 100};line-height:${t.line / 100}!important}`)
  }
  function save() {
    if (!prefs?.remember || restoring || articleUrl !== currentUrl() || (!desk && !reader?.state.active))
      return
    const activeReader = reader?.state.active ? reader : undefined
    const mark =
      bookmark() ||
      [...(activeReader?.rendered.keys() || [])].find((el) => {
        const r = el.getBoundingClientRect()
        return r.bottom > 0 && r.top < innerHeight
      })
    const rows: Position[] = []
    for (const [el, view] of activeReader?.rendered || []) {
      if (view.hidden === activeReader?.single || !el.isConnected) continue
      rows.push(locate(el))
      if (rows.length === 180) break
    }
    const value = {
      full: !!activeReader && !activeReader.single,
      mode: activeReader?.display.mode || 'dual',
      mark: mark && locate(mark),
      offset: mark?.getBoundingClientRect().top,
      rows,
    }
    const scope =
      mark?.closest('article,main,[role=main]') ||
      document.querySelector('article,main,[role=main]') ||
      document.documentElement
    const bounds = scope.getBoundingClientRect()
    const trail = {
      title: document.title,
      section: mark ? globalThis.versoResearch.section(mark) : '',
      quote: mark ? globalThis.versoResearch.original(mark, 140) : '',
      percent: pagePercent(bounds.top, bounds.bottom, innerHeight),
    }
    void rpc({ action: 'position', value, trail, deskOnly: !activeReader }).catch(() => {})
  }
  function changed() {
    if (!prefs?.remember || (!reader && !desk) || restoring) return
    clearTimeout(timer)
    timer = window.setTimeout(save, 240)
  }
  async function init(jumped?: Promise<boolean | undefined>) {
    if (initialized || !/^https?:$/.test(location.protocol)) return
    initialized = true
    shortcuts.init()
    window.addEventListener('scroll', changed, { passive: true })
    window.addEventListener('pagehide', () => {
      unloading = true
      save()
    })
    window.addEventListener('pageshow', () => {
      unloading = false
    })
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg.site && msg.site !== siteFor(location.href)) return
      if (msg.action === 'shortcuts' && !disabled) shortcuts.update(msg.shortcuts, msg.native)
      if (msg.action === 'stop') shortcuts.close()
      if (['stop', 'glossary', 'peekReset'].includes(msg.action) && !disabled && prefs?.onDemand) {
        undo?.()
        undo = peek()
      }
      if (msg.action === 'preferences' && !disabled) {
        update(msg.prefs)
        changed()
      }
      if (msg.action === 'disableHold') {
        disabled = true
        shortcuts.disable()
        undo?.()
        undo = undefined
      }
    })
    pending = rpc<Prefs>({ action: 'preferences' }).catch(() => null)
    const next = await pending
    if (!next || disabled) return
    update(next)
    if (desk || reader) changed()
    progress = next.progress
    if (!progress || (await jumped) || reader || location.hash || CSS.highlights.has('verso-jump'))
      return
    const mark = progress.mark && find(progress.mark)
    if (!mark && !progress.rows.some(find)) return
    if (mark) {
      mark.scrollIntoView({ block: 'start', behavior: 'instant' })
      scrollBy({ top: -(progress.offset || 0), behavior: 'instant' })
    }
    if (next.authorized && (progress.full || progress.rows.length))
      await rpc({ action: 'resume' }).catch(() => {})
  }
  async function restoreKeys() {
    if (!disabled) return
    const next = await rpc<Prefs>({ action: 'preferences' }).catch(() => null)
    if (!next) return
    disabled = false
    update(next)
  }
  async function start(
    r: Reader,
    extract: (el: HTMLElement) => Extracted | undefined | null,
    resume: boolean,
  ) {
    reader = r
    articleUrl = currentUrl()
    if (resume && progress) {
      restoring = true
      for (const pos of progress.rows) {
        const el = find(pos)
        if (!el || !r.state.active) continue
        if (progress.full) {
          hidden.add(el)
          continue
        }
        const input = extract(el)
        if (input && !r.rendered.has(el)) await r.paragraph(el, input)
      }
      restoring = false
    }
    changed()
  }
  function shown(el: HTMLElement, view: HTMLElement) {
    if (hidden.has(el)) {
      hidden.delete(el)
      view.hidden = true
      el.removeAttribute('data-chengyi-only')
    }
    changed()
  }
  function stop(r: Reader, manual: boolean) {
    if (reader !== r) return
    clearTimeout(timer)
    if (!unloading && manual && prefs?.remember)
      void rpc({ action: 'position', value: null }).catch(() => {})
    reader = undefined
  }
  function readingDesk(signal: AbortSignal) {
    if (signal.aborted) return
    desk = signal
    articleUrl = currentUrl()
    changed()
    signal.addEventListener(
      'abort',
      () => {
        if (desk === signal) {
          if (!reader) save()
          desk = undefined
        }
      },
      { once: true },
    )
  }
  return {
    shortcuts,
    async palette() {
      await pending
      if (disabled) await restoreKeys()
      shortcuts.palette()
    },
    restoreKeys,
    readingDesk,
    init,
    start,
    stop,
    shown,
    changed,
    get figureGesture() {
      return prefs?.figureGesture ?? 'shift'
    },
    get reader() {
      return reader
    },
  }
}
