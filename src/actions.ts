import type { ReadingReply } from './evidence-data.ts'
import { Paper } from './paper.ts'
import type { Reader, Work } from './content.ts'
import { copyText, type Pair } from './clip.ts'
import { darkSurface } from './theme.ts'
import { errorText } from './shared.ts'

import type { shapes } from './reading-ui.ts'
const { add, icon, loading, prose, dismiss, surface } = globalThis.versoUI

const style = new CSSStyleSheet()
style.replaceSync(
  surface +
    globalThis.versoResearch.css +
    `
section{padding:4px;max-height:calc(100vh - 20px)}
.bar{border-radius:20px;box-shadow:0 3px 14px #25171b20}
div:has(>.fold){width:24px;height:24px}
.fold{position:relative;display:flex;align-items:center;overflow:clip;width:var(--w);height:var(--h);translate:var(--x) calc(12px - var(--h)/2)}
.fold nav{flex:none;width:max-content;max-width:calc(100vw - 30px)}
.dot{position:absolute;inset:-1px;padding:0;min-width:24px;min-height:24px;font:700 16px system-ui;border-radius:inherit}
.dot:focus-visible{outline-offset:-2px}
.fold:not(.open){width:24px;height:24px;translate:0 0;background:#8678801c;border-color:transparent;box-shadow:none}
.fold:not(.open) nav,.open .dot{opacity:0}
.open .dot{visibility:hidden}
@media(prefers-reduced-motion:no-preference){
.fold{transition:width var(--return),height var(--return),translate var(--return),border-radius var(--return),box-shadow var(--return),background-color var(--fade),border-color var(--fade),opacity var(--fade),transform var(--return)}
.fold nav{transition:opacity .08s}
.dot{transition:opacity .09s .09s}
.open nav{transition-delay:.05s}
.open .dot{transition:opacity .045s,visibility .16s}
}
nav,[role=group]{gap:1px;flex-wrap:wrap}
nav{justify-content:center}
[role=separator]{height:15px;width:1px;background:var(--line);margin:0 5px}
.bar nav button{border-radius:15px}
.bar .refine,.bar button:hover{color:var(--accent)}
.progress{padding:0 8px;font-size:13px}
[popover]{inset:auto;position-area:block-end;position-try-fallbacks:flip-block;margin:8px 0;padding:4px 8px;color:white;background:#252429;font:12px/1.5 system-ui;border:none;border-radius:7px;pointer-events:none}
.bar>.prose:not(:empty){font-size:13px;padding:3px 8px;text-align:center;max-width:260px}
.fold.reading{width:var(--cw);height:var(--ch);translate:var(--cx) var(--cy);border-radius:17px;box-shadow:var(--elevation)}
.fold:has(article) nav{align-self:flex-start}
.reading nav{opacity:0;transition-delay:0s}
article.note{position:absolute;inset:0 auto auto 0;width:min(354px,calc(100vw - 22px));max-height:calc(100vh - 22px);display:flex;flex-direction:column;opacity:0}
article.note header{margin:0 -7px 10px 0;gap:2px}
article.note .prose{overflow:auto;overscroll-behavior:contain}
article .retry{align-self:start}
.reading article{opacity:1}
@media(prefers-reduced-motion:no-preference){
.fold.reading{transition-duration:var(--open-time)}

.fold.open:has(article):not(.reading) nav{transition-delay:.09s}
article{transition:opacity .08s}
.reading article{transition:opacity var(--fade) 45ms}
}
section.note{width:356px}
.note{padding:13px 18px 18px}
.note nav{justify-content:flex-start;margin:0 -7px 10px 0}
.note strong{display:flex;align-items:center;gap:7px;color:var(--accent);margin-right:auto;font-size:13px}
.note .prose{border-top:1px solid var(--line);padding-top:13px}
.note .retry{margin-top:10px;background:var(--tint);color:var(--accent)}
`,
)
class Tools {
  paper = new Paper()
  sources = new WeakMap<HTMLElement, Work>()
  busy = new Set<HTMLElement>()
  #notes = new WeakMap<HTMLElement, Promise<ReadingReply & { excerpt: string }>>()
  #dock?: ReturnType<typeof globalThis.versoResearch.dock>
  #detail?: HTMLElement
  #resume?: (focus: boolean) => void
  #returned = false
  #host = document.createElement('div')
  #dot = document.createElement('button')
  #panel = document.createElement('section')
  #nav = document.createElement('nav')
  #status = document.createElement('div')
  #group = this.#nav
  #anchor?: HTMLElement
  #id = 0
  #abort = new AbortController()
  #timer = 0
  #hideTimer = 0
  #selected?: HTMLElement
  #candidate?: HTMLElement
  #pinned = false
  #reader: Reader
  #rect?: DOMRect
  constructor(reader: Reader) {
    this.#reader = reader
    const root = this.#host.attachShadow({ mode: 'closed' })
    this.#host.translate = false
    this.#host.style.cssText =
      'all:initial!important;position:fixed!important;z-index:2147483645!important;display:block!important;inset:auto!important;width:max-content!important;'
    globalThis.versoResearch.navigation(this.#nav)
    this.#status.role = 'status'
    this.#status.className = 'prose'
    this.#host.lang = 'zh-CN'
    root.adoptedStyleSheets = [style]
    const dot = this.#dot
    dot.type = 'button'
    dot.className = 'dot'
    dot.textContent = '⋯'
    dot.ariaLabel = '段落操作'
    dot.setAttribute('aria-controls', 'tools')
    this.#nav.id = 'tools'
    dot.onmousedown = (e) => e.preventDefault()
    this.#panel.onpointermove = () => {
      if (!dot.hidden) this.#expand(true)
    }
    dot.onclick = (e) => {
      this.#expand(true)
      if (!e.detail) this.#nav.querySelector('button')?.focus({ preventScroll: true })
    }
    add(root, 'div').append(this.#panel)
    this.#panel.append(dot, this.#nav, this.#status)
    this.#nav.onmousedown = (e) => e.preventDefault()
    this.#host.addEventListener('focusout', () =>
      queueMicrotask(() => {
        if (!this.#pinned && !this.#host.matches(':focus-within,:hover')) this.#close()
      }),
    )
    this.#host.onpointerleave = () => {
      if (!dot.hidden && !this.#returned && !this.#pinned)
        window.setTimeout(() => {
          if (
            !dot.hidden &&
            !this.#returned &&
            !this.#pinned &&
            !this.#host.matches(':hover,:focus-within')
          )
            this.#expand(false)
        }, 50)
    }
    this.#host.addEventListener('focusin', () => {
      clearTimeout(this.#hideTimer)
      this.#hideTimer = 0
    })
    const opt = { capture: true, signal: this.#abort.signal }
    document.addEventListener('pointermove', this.#move, opt)
    document.addEventListener(
      'pointerdown',
      (e) => {
        if (e.target !== this.#host && !this.#dock?.active) this.#close()
      },
      opt,
    )
    document.addEventListener('mouseup', this.#selection, opt)
    document.addEventListener(
      'keyup',
      (e) => {
        if (e.shiftKey && e.key.startsWith('Arrow')) this.#selection(e)
      },
      opt,
    )
    document.addEventListener(
      'keydown',
      (e) => {
        if (globalThis.versoResearch.ownsEscape(e, this.#host)) {
          if (this.#detail && !this.#detail.inert) {
            e.preventDefault()
            this.#back()
          } else this.#close()
        }
      },
      opt,
    )
    document.addEventListener(
      'scroll',
      (e) => {
        if (
          e.target !== this.#host &&
          !this.#dock?.active &&
          !this.#detail?.querySelector('[data-visiting]')
        )
          this.#close()
      },
      { ...opt, passive: true },
    )
    window.addEventListener(
      'resize',
      () => (this.#dock?.active ? this.#dock.place() : this.#close()),
      opt,
    )
    // A focused retry button is replaced in place. Its blur should not close the card.
    window.addEventListener(
      'blur',
      () => {
        if (!this.#dock?.active) this.#close()
      },
      { signal: this.#abort.signal },
    )
  }
  #undock() {
    this.#dock?.reset()
    this.#dock?.grip.remove()
    this.#dock = undefined
  }
  #close = () => {
    this.#undock()
    clearTimeout(this.#timer)
    clearTimeout(this.#hideTimer)
    this.#hideTimer = 0
    this.#candidate = this.#selected = undefined
    this.#pinned = false
    this.#anchor = undefined
    this.#resume = this.#detail = undefined
    this.#host.removeAttribute('data-verse-tools')
    dismiss(this.#host, this.#panel)
  }
  #move = (event: PointerEvent) => {
    if (
      this.#pinned ||
      this.#host.matches(':focus-within') ||
      event.buttons ||
      event.pointerType === 'touch'
    )
      return
    const target = event.target
    if (target === this.#host) {
      this.#returned = false
      clearTimeout(this.#timer)
      this.#candidate = undefined
      clearTimeout(this.#hideTimer)
      this.#hideTimer = 0
      return
    }
    let el =
      target instanceof Element
        ? target.closest<HTMLElement>('[data-chengyi-result]')?.parentElement
        : null
    if (!el && target instanceof HTMLElement) {
      for (let n: HTMLElement | null = target; n && n !== document.body; n = n.parentElement) {
        if (this.#reader.failed.has(n) || this.#reader.rendered.get(n)?.hidden) {
          el = n
          break
        }
      }
    }

    if (el && ((!this.sources.has(el) && !this.#reader.failed.has(el)) || this.#reader.inFlight.has(el)))
      el = null
    if (!el) {
      this.#candidate = undefined
      clearTimeout(this.#timer)
      if (this.#host.isConnected && !this.#hideTimer)
        this.#hideTimer = window.setTimeout(this.#close, 280)
      return
    }
    clearTimeout(this.#hideTimer)
    this.#hideTimer = 0
    if (el === this.#selected) {
      clearTimeout(this.#timer)
      if (this.#returned)
        this.#timer = window.setTimeout(() => {
          if (this.#returned && !this.#pinned && !this.#host.matches(':hover,:focus-within')) {
            this.#returned = false
            this.#expand(false)
          }
        }, 250)
      this.#candidate = undefined
      return
    }
    if (el === this.#candidate) return
    clearTimeout(this.#timer)
    this.#candidate = el
    this.#timer = window.setTimeout(() => {
      if (el) this.#show(el)
    }, 260)
  }
  #expand(open: boolean) {
    if (this.#pinned || this.#nav.inert !== open) return
    this.#dot.ariaExpanded = String(open)
    this.#nav.inert = !open
    this.#panel.classList.toggle('open', open)
  }
  #position() {
    if (!this.#rect) return
    const r = this.#rect
    const { offsetWidth: w, offsetHeight: h } = this.#host
    let x = r.right - w
    const top = r.top - 10,
      bottom = innerHeight - r.bottom - 10
    let y = bottom >= h + 10 || bottom >= top ? r.bottom + 9 : r.top - h - 9
    // Fit alongside the final line whenever possible. Include adjacent
    // line boxes so a tall toolbar cannot cover glyphs on the preceding line.
    if (this.#anchor) {
      const right = r.right + w + 20 <= innerWidth
      if (right || r.left >= w + 20) {
        x = right ? r.right + 10 : r.left - w - 10
        y = r.bottom - Math.min(18, r.height / 2) - h / 2
      }
      if (this.#panel.classList.contains('bar') && r.width >= w) {
        const range = document.createRange()
        range.selectNodeContents(this.#anchor)
        const lines = [...range.getClientRects()]
        const last = lines.at(-1)
        if (last) {
          const mid = (last.top + last.bottom) / 2
          const edge = lines.reduce(
            (end, l) => (l.bottom > mid - 23 && l.top < mid + 23 ? Math.max(end, l.right) : end),
            r.left,
          )
          if (edge + 10 + w <= r.right && mid > h / 2 + 8 && mid + h / 2 + 8 < innerHeight) {
            x = edge + 10
            y = mid - h / 2
          }
        }
      }
    }
    if (!this.#dot.hidden && x + this.#nav.offsetWidth + 20 > innerWidth) {
      x = r.right - w
      y = bottom >= 50 || bottom >= top ? r.bottom + 13 : r.top - h - 13
    }
    this.#host.style.setProperty(
      'top',
      Math.round(Math.max(8, Math.min(innerHeight - h - 8, y))) + 'px',
      'important',
    )
    this.#host.style.setProperty(
      'left',
      Math.round(Math.max(8, Math.min(innerWidth - w - 8, x))) + 'px',
      'important',
    )
  }
  #reset() {
    this.#returned = false
    this.#resume = this.#detail = undefined
    this.#panel.querySelector('article')?.remove()
    if (this.#nav.matches(':focus-within'))
      queueMicrotask(() => this.#nav.querySelector('button')?.focus({ preventScroll: true }))
    this.#nav.replaceChildren()
    this.#group = this.#nav
    this.#status.replaceChildren()
    this.#status.ariaBusy = 'false'
    this.#panel.querySelector('.retry')?.remove()
    this.#dot.hidden = true
    this.#nav.inert = false
    this.#panel.className = 'bar'
    this.#nav.ariaLabel = '段落操作'
  }
  #open(el: HTMLElement, rect: DOMRect, anchor?: HTMLElement) {
    this.#close()
    this.#rect = rect
    this.#anchor = anchor
    this.#selected = el
    this.#reset()
    this.#host.dataset.verseTools = ''
    this.#host.inert = false
    this.#host.style.removeProperty('pointer-events')
    this.#host.toggleAttribute('data-dark', darkSurface(el))
    if (!this.#host.isConnected) document.documentElement.append(this.#host)
  }
  #groupOf(label: string) {
    this.#group = add(this.#nav, 'div')
    this.#group.role = 'group'
    this.#group.ariaLabel = label
  }
  #button(text: string, fn: () => unknown, shape?: keyof typeof shapes, compact = false, title = '') {
    const first = !this.#nav.querySelector('button')
    const button = add(this.#group, 'button')
    if (shape) icon(button, shape)
    if (compact) {
      button.ariaLabel = title || text
      button.className = 'icon'
      add(button, 'span', text, 'sr')
    } else button.append(text)
    if (!('focusGroup' in HTMLElement.prototype) && !first) button.tabIndex = -1
    if (compact || title) {
      if (
        'interestForElement' in HTMLButtonElement.prototype &&
        CSS.supports('position-area', 'block-end')
      ) {
        const tip = add(this.#group, 'span', title || text)
        tip.popover = 'hint'
        tip.id = 'hint' + ++this.#id
        button.setAttribute('interestfor', tip.id)
      } else button.title = title || text
    }
    button.onclick = () => {
      void fn()
    }
    return button
  }
  #show(el: HTMLElement) {
    if (
      this.#reader.failed.has(el) &&
      el.isConnected &&
      !this.#pinned &&
      !document.querySelector('[data-verse-dictionary]')
    ) {
      this.#open(el, el.getBoundingClientRect(), el)
      this.#button(
        '重试此段',
        () => {
          this.#close()
          this.#reader.retryOne(el)
        },
        'redo',
        true,
      )
      this.#position()
      return
    }
    const view = this.#reader.rendered.get(el)
    const row = this.sources.get(el)
    if (
      !view?.isConnected ||
      !row ||
      this.busy.has(el) ||
      this.#pinned ||
      document.querySelector('[data-verse-dictionary]')
    )
      return
    const anchor = view.hidden ? el : view
    this.#open(el, anchor.getBoundingClientRect(), anchor)
    const fold = () => {
      this.#close()
      return this.#reader.paragraph(el, row.input).finally(globalThis.versoResearch.session.changed)
    }
    if (!view.hidden) {
      this.#groupOf('阅读')
      this.#button('解释', () => this.#explain(row), 'book')
      this.#button(
        '精译',
        () => this.#request(row, 'refine'),
        'sparkle',
        false,
        '提高此段翻译质量',
      ).className = 'refine'
      const divider = add(this.#nav, 'span')
      divider.role = 'separator'
      divider.ariaOrientation = 'vertical'
      this.#groupOf('译文')
      this.#button('重译', () => this.#request(row, 'retry'), 'redo', true, '重新翻译')
      this.#button('复制', () => this.#menu([[el, view]]), 'copy', true, '复制…')
      const edit = this.#button(
        '修订',
        () => {
          this.#close()
          globalThis.versoResearch.revisions.editor(this.#reader, row)
        },
        'edit',
        true,
        '修订与版本对比',
      )
      globalThis.versoResearch.revisions.flag(this.#reader, row, this.#dot, edit)
      this.#button('隐藏', fold, 'hide', true, '隐藏译文')
    } else {
      this.#dot.removeAttribute('data-doubt')
      this.#dot.ariaDescription = null
      this.#button('展开译文', fold, 'book')
    }
    this.#dot.hidden = false
    this.#panel.classList.add('fold')
    this.#expand(false)
    this.#position()
    // Keep one surface anchored to the original 24px target in both directions.
    const w = this.#nav.offsetWidth + 10
    const x = this.#host.offsetLeft
    this.#panel.style.cssText = `--w:${w}px;--h:${this.#nav.offsetHeight + 10}px;--x:${Math.min(0, innerWidth - 10 - x - w)}px`
  }
  replace(row: Work, text: string) {
    if (this.sources.get(row.el) !== row || !row.el.isConnected) return
    const restore = this.#reader.viewport.anchor()
    const hidden = this.#reader.rendered.get(row.el)?.hidden
    this.#reader.removeView(row.el)
    this.#reader.state.translated--
    this.#reader.show(row, text)
    if (hidden) {
      this.#reader.rendered.get(row.el)!.hidden = true
      row.el.removeAttribute('data-chengyi-only')
    }
    restore?.()
  }
  #back() {
    const detail = this.#detail
    if (!detail || detail.inert) return
    const focus = detail.matches(':focus-within')
    if (this.#dock?.active) this.#dock.reset()
    this.#returned = true
    this.#pinned = false
    this.#nav.inert = false
    detail.inert = true
    this.#panel.classList.remove('reading')
    if (focus) this.#nav.querySelector('button')?.focus({ preventScroll: true })
  }
  async #read(row: Work, update: (s: string) => void) {
    const text = row.input.text.replace(/⟦C\d+⟧/g, '[略]').replace(/⟦\/?\d+⟧/g, '')
    const result = await globalThis.versoResearch.stream<ReadingReply & { tokens: number }>(
      {
        action: 'explain',
        connectionVersion: this.#reader.connectionVersion,
        run: this.#reader.run,
        text,
      },
      update,
    )
    this.#reader.state.requests++
    this.#reader.state.tokens += result.tokens
    return { ...result, excerpt: text }
  }
  async #explain(row: Work) {
    const { el } = row
    if (this.sources.get(el) !== row) return
    const focus = this.#panel.matches(':focus-within')
    this.#pinned = true
    this.#returned = false
    clearTimeout(this.#timer)
    clearTimeout(this.#hideTimer)
    this.#hideTimer = 0
    this.#nav.inert = true
    if (this.#detail?.inert && this.#resume) {
      this.#resume(focus)
      return
    }
    this.#detail?.remove()
    const detail = add(this.#panel, 'article', '', 'note')
    this.#detail = detail
    const head = add(detail, 'header')
    head.onmousedown = (e) => e.preventDefault()
    const title = add(head, 'strong')
    icon(title, 'book')
    title.append('段落解读')
    detail.ariaLabel = '段落解读'
    const control = (label: string, shape: keyof typeof shapes) => {
      const b = add(head, 'button', '', 'icon')
      b.ariaLabel = b.title = label
      icon(b, shape)
      add(b, 'span', label, 'sr')
      return b
    }
    const save = control('收藏段落', 'star')
    save.hidden = true
    const copy = control('复制解读', 'copy')
    copy.hidden = true
    const back = control('收起', 'down')
    back.title = '收回工具栏'
    back.onclick = () => this.#back()
    const body = globalThis.versoResearch.scrollBody(detail, 'prose', '段落解释与追问')
    body.role = 'status'
    loading(body)
    // Measure the content at its final width, independently of the animated
    // shell. Preserve the original toolbar geometry for the reverse transition.
    const fit = () => {
      const fixed = this.#dock?.active
      detail.style.width = fixed ? parseFloat(this.#panel.style.width) - 2 + 'px' : ''
      detail.style.maxHeight = fixed ? parseFloat(this.#panel.style.maxHeight) - 2 + 'px' : ''
      detail.style.height = fixed && this.#dock?.height ? detail.style.maxHeight : ''
      const w = detail.offsetWidth + 2,
        h = detail.offsetHeight + 2
      const x = this.#host.offsetLeft,
        y = this.#host.offsetTop
      const vars = this.#panel.style
      const set = (key: string, n: number) => vars.setProperty('--c' + key, n + 'px')
      set('w', w)
      set('h', h)
      if (fixed) {
        set('x', 0)
        set('y', 0)
        return
      }
      const proposed = {
        x: Math.min(x, innerWidth - w - 10),
        y: Math.max(10, Math.min(y + 7 - this.#nav.offsetHeight / 2, innerHeight - h - 10)),
      }
      // The toolbar already sits in whitespace beside the last line. A block
      // rectangle includes that whitespace. Only clear an actual selection.
      const selection = getSelection()
      const at = globalThis.versoResearch.placeCard(
        this.#host,
        { width: w, height: h },
        proposed,
        selection?.rangeCount && !selection.isCollapsed
          ? selection.getRangeAt(0).getBoundingClientRect()
          : undefined,
        true,
      )
      set('x', at.x - x)
      set('y', at.y - y)
    }
    this.#undock()
    this.#dock = globalThis.versoResearch.dock(this.#host, this.#panel, head, fit)
    back.before(this.#dock.pin)
    this.#resume = (focus) => {
      detail.inert = false
      fit()
      this.#panel.classList.add('reading')
      if (focus) back.focus({ preventScroll: true })
    }
    this.#resume(focus)
    const current = () => this.#detail === detail
    let request = this.#notes.get(el)
    if (!request) {
      request = this.#read(row, globalThis.versoResearch.live(body, current, fit))
      this.#notes.set(el, request)
    }
    try {
      const { text, evidence, excerpt } = await request
      if (!current()) return
      prose(body, text)
      globalThis.versoResearch.evidence(body, el, evidence, { excerpts: [excerpt], fit })
      copy.hidden = false
      globalThis.versoResearch.discuss(this.#reader, row, text, body, save, fit, current)
      copy.onclick = async () => {
        try {
          await navigator.clipboard.writeText(text)
          copy.querySelector('svg')?.remove()
          icon(copy, 'check')
          copy.ariaLabel = '已复制'
          setTimeout(() => {
            copy.querySelector('svg')?.remove()
            icon(copy, 'copy')
            copy.ariaLabel = '复制解读'
          }, 1300)
        } catch {
          if (current()) {
            add(body, 'p', '复制失败，请检查剪贴板权限。')
            fit()
          }
        }
      }
    } catch (e) {
      if (this.#notes.get(el) === request) this.#notes.delete(el)
      if (!current()) return
      prose(body, errorText(e))
      add(detail, 'button', '重试', 'retry').onclick = () => void this.#explain(row)
    }
    fit()
  }
  async #request(row: Work, kind: 'retry' | 'refine') {
    const { el } = row
    if (globalThis.versoResearch.revisions.protectedRow(row)) {
      this.#close()
      globalThis.versoResearch.revisions.editor(this.#reader, row)
      return
    }
    if (this.busy.has(el) || this.#reader.inFlight.has(el)) return
    this.busy.add(el)
    this.#pinned = true
    this.#reset()
    const current = () => this.#selected === el && this.#host.hasAttribute('data-verse-tools')
    const label = add(this.#nav, 'span', kind === 'refine' ? '精译中' : '重译中', 'progress')
    this.#button('收起', this.#close, 'close', true)
    this.#position()
    const animation = globalThis.versoViewport.shimmer(this.#reader.rendered.get(el)!)
    try {
      await this.#reader.submit([row], kind)
      if (current()) this.#close()
    } catch (e) {
      if (current()) {
        this.#panel.className = 'note'
        label.textContent = kind === 'refine' ? '精译失败' : '重译失败'
        prose(this.#status, errorText(e))
        const retry = add(this.#panel, 'button', '重试', 'retry')
        retry.onclick = () => void this.#request(row, kind)
      }
    } finally {
      animation?.cancel()
      this.busy.delete(el)
      if (current()) this.#position()
    }
  }
  #selection = (e: Event) => {
    if (this.#dock?.active) return
    if (globalThis.versoResearch.fromSurface(e) || (e instanceof MouseEvent && e.button !== 0)) return
    const sel = getSelection()
    if (!sel || sel.isCollapsed || !sel.rangeCount) return
    const range = sel.getRangeAt(0).cloneRange()
    const pairs = [...this.#reader.rendered].filter(
      ([el, view]) => view.isConnected && !view.hidden && range.intersectsNode(el),
    )
    if (pairs.length === 1) {
      const ask = globalThis.versoResearch.revisions.pick(this.#reader, pairs[0], range)
      if (ask) {
        this.#open(pairs[0][0], range.getBoundingClientRect())
        this.#pinned = true
        this.#button(
          '局部重译',
          () => {
            this.#close()
            ask()
          },
          'redo',
        )
        this.#position()
      }
    }
    if (pairs.length < 2) return
    pairs.sort(([a], [b]) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1))
    const rect = range.getBoundingClientRect()
    this.#open(pairs[0][0], rect)
    this.#menu(pairs, range)
  }
  #menu(pairs: Pair[], range?: Range) {
    this.#pinned = true
    this.#reset()
    this.#nav.ariaLabel = '复制段落'
    const opener = this.#selected
    const copy = async (side: 'source' | 'translated' | 'both', md = false) => {
      const text = copyText(pairs, side, md, range)
      if (!text) return
      try {
        await navigator.clipboard.writeText(text)
        if (this.#selected !== opener) return
        const label = md ? 'Markdown' : side === 'source' ? '仅原文' : '仅译文'
        const chosen = [...this.#nav.querySelectorAll('button')].find((b) => b.textContent === label)
        if (chosen) globalThis.versoResearch.done(chosen, '已复制')
        this.#hideTimer = window.setTimeout(this.#close, 650)
      } catch {
        if (this.#selected !== opener) return
        this.#status.textContent = '无法写入剪贴板，请允许当前网页复制。'
      }
      this.#position()
    }
    this.#button('仅原文', () => copy('source'))
    this.#button('仅译文', () => copy('translated'))
    this.#button('Markdown', () => copy('both', true), undefined, false, '复制双语 Markdown')
    this.#button('关闭', this.#close, 'close', true)
    this.#position()
  }
  release(el: HTMLElement) {
    if (this.#selected === el) this.#close()
    this.sources.delete(el)
    this.#notes.delete(el)
    globalThis.versoResearch.release(el)
  }
  stop() {
    this.#abort.abort()
    this.#close()
  }
}
declare global {
  var versoTools: typeof Tools
}
globalThis.versoTools = Tools
