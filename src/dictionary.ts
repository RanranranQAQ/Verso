import { clearStructure, languageStyle, structureStyle, structure } from './language.ts'
import type { ReadingReply } from './evidence-data.ts'
import { annotations, annotate } from './annotations.ts'
import { formulaCopy, formulaGuide, formulaPreview, formulaStyle } from './formula-guide.ts'
import { parseStructure } from './language-data.ts'
import { mathSource } from './formula-data.ts'
import { tables } from './experiment.ts'
import { media } from './media.ts'
import { explore, exploreStyle } from './explore.ts'
import type { shapes } from './reading-ui.ts'
import { darkSurface } from './theme.ts'
import { termForm } from './term-form.ts'
import { fixed, formula, literal, maskLiterals } from './inline.ts'
import { definitions } from './definitions.ts'
import { rpc, siteFor, errorText } from './shared.ts'
import type { Entry } from './lexicon.ts'

const { add, icon, surface, dismiss, prose, loading } = globalThis.versoUI
const excluded =
  fixed +
  ',input,textarea,select,button,form,pre,script,style,svg,[aria-hidden=true],[role=textbox],[contenteditable]:not([contenteditable=false]),[data-verse-dictionary],.monaco-editor,.cm-editor'

type Lookup = Entry & {
  kind?: 'sentence' | 'formula'
  hint?: { label: string; text: string }
  auto: boolean
}
type Context = { locationId?: string; before: string; after: string; translated: string }
const blocks = 'p,li,td,th,blockquote,figcaption,h1,h2,h3,h4,h5,h6,[role=heading],div,section,article'
// Capture only visible text in the selected block. Preserve exact offsets when
// a word occurs more than once; never include our own translations in model input.
function context(range: Range): Context {
  const empty = { before: '', after: '', translated: '' }
  const start =
    range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
  const block = start?.closest(blocks)
  if (
    !block ||
    block.matches('article,section') ||
    !block.contains(range.endContainer) ||
    start?.closest('[data-chengyi-result]')
  )
    return empty
  if (!(range.startContainer instanceof Text && range.endContainer instanceof Text)) {
    // Selection boundaries may be inline elements rather than text nodes.
    const scan = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
    let first: Node | undefined,
      last: Node | undefined,
      count = 0
    while (scan.nextNode() && ++count <= 500) {
      if (!range.intersectsNode(scan.currentNode)) continue
      first ??= scan.currentNode
      last = scan.currentNode
    }
    if (!first || !last) return empty
    range = range.cloneRange()
    if (!(range.startContainer instanceof Text)) range.setStart(first, 0)
    if (!(range.endContainer instanceof Text)) range.setEnd(last, last.textContent?.length || 0)
  }
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT)
  let before = '',
    after = '',
    past = false,
    started = false,
    count = 0
  while (walker.nextNode() && ++count <= 500) {
    const n = walker.currentNode
    const el = n.parentElement!
    if (
      el.closest(excluded + ',[hidden],[data-chengyi-result],noscript,template,[inert]') ||
      el.closest(blocks) !== block ||
      !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
    )
      continue
    const value = maskLiterals(n.textContent || '').replace(/\uFFFC/g, ' ')
    if (n === range.startContainer) {
      started = true
      before += value.slice(0, range.startOffset)
    }
    if (n === range.endContainer) {
      past = true
      after = value.slice(range.endOffset)
    } else if (past) after += value
    else if (!started) before = (before + value).slice(-800)
    if (after.length >= 800) break
  }
  if (!started || !past) return empty
  before = before.replace(/\s+/g, ' ').slice(-Math.max(400, 800 - after.length))
  after = after.replace(/\s+/g, ' ').slice(0, 800 - before.length)
  const pairing = block.closest('.pair')
  const translated =
    (location.protocol === 'chrome-extension:' &&
      pairing?.querySelector('.translated')?.textContent?.slice(0, 4000)) ||
    block.querySelector(':scope > [data-chengyi-result]')?.textContent?.slice(0, 4000) ||
    ''
  return { before, after, translated }
}
const css = new CSSStyleSheet()
css.replaceSync(
  surface +
    globalThis.versoResearch.css +
    exploreStyle +
    languageStyle +
    structureStyle +
    formulaStyle +
    `
 section{width:344px;overflow:clip}
 section.long{width:384px}
 .stage{position:relative;overflow:clip}
 .view{position:absolute;inset:0;overscroll-behavior:contain;overflow-anchor:none}
 .sheet{padding:16px 18px 11px;display:flex;flex-direction:column}
 .view[inert]{visibility:hidden;opacity:0;translate:-10px 0}
 .editor[inert],.drill[inert]:last-child{translate:10px 0}
 header,.pron,.body,nav,.feedback,.sheet>.rail-wrap{flex:none}
 @media(max-width:365px){.rail{right:-12px}}
 .sheet>.rail-wrap{margin-top:8px}
 .sheet>.rail-wrap .rail i{width:3px;margin:0}
 .phrase strong{letter-spacing:-.32px;text-wrap:balance;line-height:1.22}
 .phrase{width:378px}
 .phrase .sheet>header{flex-wrap:wrap;row-gap:7px}
 .phrase .sheet>header strong{flex:1 0 100%;order:1}
 .phrase .sheet>header::before{content:"划词词典";margin-right:auto;font:550 12px system-ui;color:var(--dim)}
 .phrase .sheet>header strong{font-size:22px}
 .sheet .drawer .prose p{font:400 14px/1.78 system-ui}
 .sheet .drawer .prose p+p{margin-top:10px}
 .sheet .drawer .prose{padding-bottom:6px}
 .sheet .drawer .prose p:first-child{font-weight:400}
 .sheet .drawer .prose button.concept{text-decoration:none;color:inherit;font-weight:500;box-shadow:inset 0 -1px color-mix(in srgb,var(--accent) 28%,transparent);border-radius:0}
 .sheet .drawer .prose button.concept:hover{background:var(--tint);border-radius:3px}

 #analysis[aria-busy=true]>p:last-child::after{content:"";display:inline-block;vertical-align:middle;width:4px;height:4px;border-radius:50%;background:var(--accent);margin-inline-start:5px;opacity:.5}
 @media(prefers-reduced-motion:no-preference){#analysis[aria-busy=true]>p:last-child::after{animation:waiting .88s ease-in-out infinite alternate}@keyframes waiting{to{opacity:.18}}}
 .body{overflow:auto;overflow-anchor:none;overscroll-behavior:contain}
 .drawer{display:grid;grid-template-rows:max-content;height:0;overflow:clip}
 .drawer>div{grid-area:1/1;align-self:start;min-width:0;padding-top:10px}
 .drawer .prose::before{content:"";display:block;height:1px;background:var(--line);margin:2px 0 12px}
 .drawer [inert]{visibility:hidden;opacity:0;translate:0 -3px}
 @media(prefers-reduced-motion:no-preference){
   .view{transition:opacity var(--fade) 45ms,translate var(--expand)}
   .view[inert]{transition:opacity var(--exit),translate var(--return),visibility 0s 100ms}
   .stage,.body{transition:height var(--expand)}
   .stage.closed,.body.closed{transition:height var(--return)}
   .body.closed .drawer{transition:height 0s .08s}
   .drawer>div{transition:opacity var(--fade) 45ms,translate var(--return) 25ms}
   .drawer [inert]{transition:opacity .08s,translate .1s,visibility 0s .08s}
   nav .more svg{transition:transform .2s}
   nav .main svg{animation:reveal .16s ease-out}
 }
 header{gap:2px;align-items:start;margin-right:-7px}
 strong{font:600 25px/1.2 Georgia,"Songti SC",serif;flex:1;min-width:0;letter-spacing:-.55px;padding-right:6px}
 .long strong{font:500 17px/1.45 Georgia,serif;letter-spacing:0;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
 section.formula{width:438px}
 .formula header{align-items:center}
 .formula header strong{display:block;font:600 14px system-ui;color:var(--accent)}
 .equation{flex:none;overflow:auto;background:var(--wash);padding:10px 12px;border-radius:11px;margin-top:10px;max-height:115px;font:14px/1.5 ui-monospace,monospace}
 .equation:has(math){font:18px/1.4 math}
 .equation math{display:block math;width:max-content;margin:2px auto}
 .formula .sense.prose p{font:400 14px/1.72 system-ui}
 .formula .sense.prose p:first-child:not(:has(b)){font-weight:550}
 .formula nav:has(button[hidden].main){display:none}
 .formula .sense.prose b{margin-bottom:2px}
 .formula .sense.prose p+p{margin-top:12px}
 .formula .main:disabled{color:var(--dim);background:var(--wash)}
 .formula .main:disabled svg{animation:none}

 button[aria-pressed=true] svg{fill:var(--accent);stroke:var(--accent)}
 .pron.inline{margin:0 auto 0 0}
 header:has(.inline) strong{flex:0 1 auto}
 .pron{display:flex;align-items:center;color:var(--dim);gap:6px;flex-wrap:wrap;font:13px/1.65 system-ui;margin:3px 0 0}
 .pron>button{border-radius:50%;color:var(--accent);min-width:25px;min-height:25px}
 .pron>button svg{width:16px;height:16px}
 @media(max-width:365px){
 .sheet{padding:13px 13px 10px}
 header{gap:0;margin-right:-5px}
 header button.icon{min-width:27px;min-height:27px}
 header strong{font-size:21px}
 .pron{font-size:12px;gap:3px}
 .pron .path button{padding:2px 5px;gap:2px}
 nav{margin-top:11px;padding-top:8px}
 .stage nav .main{padding-inline:7px}
 }
 .pron small{font-size:12px;margin-left:auto}
 .pron:not(:has(span)) small{margin-left:0;order:-1}
 .sense{padding:4px 0 2px;font:550 16px/1.62 system-ui;text-wrap:pretty}
 .long .sense{font:450 15px/1.7 system-ui}
 i{font:italic 15px Georgia,serif;margin-right:9px;color:var(--accent)}
 .sense.pending{min-height:34px}
 .sense.pending .skeleton{max-width:200px}
 .sense[data-context]{display:grid;grid-template-areas:"answer";align-items:center;min-height:34px}
 .sense[data-context]>*{grid-area:answer}
 .sense .result{font:550 16px/1.62 system-ui;color:var(--ink)}
 .definition.candidate{color:var(--dim)}
 @media(prefers-reduced-motion:no-preference){
   .sense .result{animation:sense-in .2s cubic-bezier(.2,.72,.28,1) both}
   @keyframes sense-in{from{opacity:0;translate:0 3px}}
 }
 .sense.pending .skeleton{width:75%;padding:8px 0}
 .sense.pending,.feedback{font:13px/1.6 system-ui;color:var(--dim)}
 .feedback{margin-top:9px}
 .pron:empty,.feedback:empty,.sense:empty,nav:not(:has(button:not([hidden]))){display:none}
 nav{gap:5px;margin:14px -4px 0;padding-top:10px;position:relative;flex-wrap:wrap}
 nav::before{position:absolute;content:"";height:1px;left:4px;right:4px;top:0;background:var(--line)}
 nav button{padding:0 7px}
 nav .main{color:var(--accent);background:var(--tint);padding:0 11px}
 nav .main:hover,form button[type=submit]{color:var(--paper);background:var(--accent)}
 nav .main svg,nav .more svg{width:15px;height:15px}
 nav .more{gap:3px;padding:0 4px;font-weight:450}
 nav .more[aria-expanded=true] svg{transform:rotate(180deg)}
 nav button[aria-expanded=true]:not(.main){color:var(--accent);background:var(--wash)}
 .spacer{flex:1}
 .terms{margin:12px 0 4px}
 .sense.prose{font-size:14px;font-weight:400}
 .main[aria-expanded=true]{background:transparent;color:var(--dim)}
 .main[aria-expanded=true] svg{transform:rotate(180deg)}
 .main[aria-expanded=true]:hover{background:var(--wash);color:var(--ink)}
 .edit-head{display:flex;align-items:center;gap:6px;color:var(--ink);margin:-4px -6px 0;font-size:14px;font-weight:600}
 .edit-head button:last-child{margin-left:auto}
 .definition{display:flex;align-items:baseline;font-size:13.5px;padding:5px 0}
 .definition i{min-width:28px}
 form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
 label{font-size:12px;color:var(--dim);display:grid;gap:4px}
 input,.dropdown{min-width:0;width:100%;padding:7px;border:1px solid var(--line);background:var(--wash);color:var(--ink);border-radius:8px;font:13px system-ui}
 input:disabled{opacity:.55}
 form button:where(:not(.dropdown)){background:var(--wash);white-space:normal}
 .dropdown{display:flex;justify-content:space-between;text-align:left;cursor:pointer;gap:5px}
 .dropdown span{overflow:hidden;text-overflow:ellipsis}
 .dropdown>svg{width:16px;height:16px;color:var(--dim)}
 .dropdown[aria-expanded=true]>svg{transform:rotate(180deg);color:var(--accent)}
 .dropdown[aria-expanded=true],input:focus{outline:0;border-color:var(--accent);box-shadow:0 0 0 3px var(--tint)}
 .dropdown-menu{position:fixed;inset:auto;margin:0;padding:5px;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:12px;box-shadow:var(--elevation);font:13px/20px system-ui;overflow:auto;overscroll-behavior:contain}
 [role=option]{display:flex;align-items:center;justify-content:space-between;border-radius:7px;cursor:pointer;padding:9px 10px}
 [role=option].active,[role=option]:hover,.dropdown:hover{background:var(--wash)}
 [role=option][aria-selected=true]{color:var(--accent);background:var(--tint);font-weight:550}
 [role=option][aria-selected=true]::after{content:"";width:5px;height:10px;border:solid currentColor;border-width:0 1.6px 1.6px 0;transform:rotate(45deg);margin-right:4px}
 @media(prefers-reduced-motion:no-preference){
   input,.dropdown,[role=option]{transition:background-color .14s,border-color .14s,box-shadow .14s}
   .dropdown>svg{transition:transform .18s}
   .dropdown-menu{opacity:0;transform:scale(.965);transition:opacity .1s,transform .14s,display .14s allow-discrete,overlay .14s allow-discrete}
   .dropdown-menu[inert]{pointer-events:none}
   .dropdown-menu:popover-open{opacity:1;transform:none;transition-duration:.15s,.18s,.18s,.18s;@starting-style{opacity:0;transform:scale(.965)}}
 }
 form div{display:flex;flex-wrap:wrap;gap:5px;max-height:112px;overflow:auto}
 form div,form small{grid-column:1/-1}
 form small:empty,form div:empty{display:none}
 @media(pointer:coarse){.pron button{min-width:38px;min-height:38px}}
`,
)
function install() {
  let surface: HTMLElement | undefined
  let card: HTMLElement | undefined,
    version = 0,
    timer = 0,
    enabled = true
  // A deliberate explanation request must not queue behind automatic word sense.
  const runs = new Set<string>()
  function begin() {
    const run = crypto.getRandomValues(new Uint32Array(4)).join('-')
    runs.add(run)
    return run
  }
  let resize: ResizeObserver | undefined, formulaResize: ResizeObserver | undefined
  let dock: ReturnType<typeof globalThis.versoResearch.dock> | undefined
  let guide: ReturnType<typeof explore> | undefined
  let visiting = false
  const kept = () => visiting || dock?.active
  const inside = (e: Event) => !!card && e.composedPath().includes(card)
  function close() {
    version++
    clearTimeout(timer)
    resize?.disconnect()
    formulaResize?.disconnect()
    formulaResize = undefined
    clearStructure()
    guide?.stop()
    guide = undefined
    dock = undefined
    visiting = false
    if (chrome.runtime.id) for (const run of runs) void rpc({ action: 'cancel', run }).catch(() => {})
    runs.clear()
    const old = card,
      box = surface
    surface = card = undefined
    if (!old || !box) return
    box.querySelector<HTMLElement>(':popover-open')?.hidePopover()
    const active = (box.getRootNode() as ShadowRoot).activeElement
    if (active instanceof HTMLElement) active.blur()
    old.removeAttribute('data-verse-dictionary')
    dismiss(old, box)
  }
  function show(entry: Lookup, anchor: DOMRect, passage: Context, source?: Element, selection?: Range) {
    const host = document.createElement('div')
    host.dataset.verseDictionary = ''
    host.toggleAttribute(
      'data-dark',
      darkSurface(getSelection()?.anchorNode?.parentElement || document.body),
    )
    host.translate = false
    host.lang = 'zh-CN'
    host.style.cssText =
      'all:initial!important;position:fixed!important;inset:auto!important;z-index:2147483647!important;display:block!important;visibility:hidden!important;'
    const set = (key: string, value: string) => host.style.setProperty(key, value, 'important')
    const root = host.attachShadow({ mode: 'closed' })
    root.adoptedStyleSheets = [css]
    function control(parent: HTMLElement, label: string, name: keyof typeof shapes) {
      const button = add(parent, 'button', '', 'icon')
      button.title = button.ariaLabel = label
      icon(button, name)
      return button
    }
    const box = add(root, 'section')
    box.role = 'dialog'
    box.ariaLabel = entry.kind === 'sentence' ? '句子翻译与分析' : entry.kind ? '公式解读' : '划词词典'
    const stage = add(box, 'div', '', 'stage')
    const reader = add(stage, 'div', '', 'view')
    const sheet = add(reader, 'div', '', 'sheet')
    const editor = add(stage, 'div', '', 'view editor')
    editor.inert = true
    editor.id = 'editor'
    const editSheet = add(editor, 'div', '', 'sheet')
    const head = add(sheet, 'header')
    if (entry.kind) box.className = 'long ' + entry.kind
    else if (entry.word.length > 16) box.className = 'phrase'
    const heading = add(head, 'strong', entry.word)
    heading.lang = 'en'
    let equation: HTMLElement | undefined
    let rendered: Promise<void> | undefined
    if (entry.kind === 'formula') {
      heading.textContent = '公式解读'
      heading.lang = 'zh-CN'
      equation = add(sheet, 'div', entry.word, 'equation')
      const strip = equation
      formulaCopy(control(head, '复制 LaTeX', 'copy'), entry.word)
      if (entry.word.length > 80) box.style.width = '478px'
      const adjust = () => {
        const math = strip.querySelector('math')
        if (!math || !strip.clientWidth) return
        const natural = math.scrollWidth / parseFloat(getComputedStyle(math).fontSize)
        if (!natural) return
        const size = Math.max(12, Math.min(18, Math.floor((strip.clientWidth - 26) / natural)))
        if (strip.style.fontSize !== size + 'px') strip.style.fontSize = size + 'px'
      }
      rendered = globalThis.versoResearch.typeset(strip, entry.word).then(() => {
        if (card !== host) return
        adjust()
        const observer = new ResizeObserver(adjust)
        observer.observe(strip)
        formulaResize = observer
      })
    }
    const selected = getSelection()
    if (selected?.rangeCount && !selected.isCollapsed && !entry.kind) {
      const mark = control(head, '高亮与批注', 'marker')
      const savedRange = selected.getRangeAt(0).cloneRange()
      mark.onclick = () => {
        close()
        annotate(savedRange)
      }
    }
    const star = control(head, '收藏', 'star')
    star.title = '收藏到生词与笔记'
    star.ariaPressed = 'false'
    const node = getSelection()?.anchorNode
    star.onclick = async () => {
      if (!meaning) {
        feedback.textContent = '请先获取释义'
        return
      }
      let section = ''
      if (node)
        for (const heading of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')) {
          if (!(heading.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING)) break
          const copy = heading.cloneNode(true) as Element
          copy
            .querySelectorAll('[data-chengyi-result],button,script,style,[hidden]')
            .forEach((n) => n.remove())
          section = copy.textContent?.trim() || ''
        }
      star.disabled = true
      try {
        await rpc({
          action: 'bookmark',
          entry: {
            word: entry.word,
            meaning,
            example: passage.before + entry.word + passage.after,
            translation: passage.translated,
            section,
            title: document.title,
          },
        })
        star.ariaPressed = 'true'
        star.ariaLabel = '已收藏'
        star.title = '已收藏'
        globalThis.versoResearch.flash(star, 'star', '已收藏')
        feedback.textContent = ''
      } catch (e) {
        feedback.textContent = errorText(e)
        star.disabled = false
      }
    }
    const exit = control(head, '关闭词典', 'close')
    exit.onclick = close
    const pron = add(sheet, 'div', '', 'pron')
    if (entry.phonetic && !entry.word.includes(' ')) add(pron, 'span', '/' + entry.phonetic + '/')
    const voice = window.speechSynthesis
      ?.getVoices()
      .find((v) => v.localService && /^en[-_]/i.test(v.lang))
    if (voice && !entry.kind && !entry.word.includes(' ')) {
      if (!entry.phonetic && !entry.base && entry.word.length <= 16) {
        star.before(pron)
        pron.className = 'pron inline'
      }
      const speak = control(pron, '朗读单词', 'voice')
      speak.onclick = () => {
        const sound = new SpeechSynthesisUtterance(entry.word)
        sound.voice = voice
        sound.lang = voice.lang
        window.speechSynthesis.speak(sound)
      }
    }
    if (entry.base) add(pron, 'small', '原形 · ' + entry.base)
    const body = globalThis.versoResearch.scrollBody(sheet, 'body', '释义与解释')
    const sense = add(body, 'div', '', 'sense')
    sense.ariaLive = 'polite'
    const nav = add(sheet, 'nav')
    const more = add(nav, 'button', '其他释义', 'more')
    icon(more, 'down')
    more.hidden = true
    add(nav, 'span', '', 'spacer')
    const feedback = add(sheet, 'div', '', 'feedback')
    feedback.role = 'status'
    // Both panels share the same grid cell. Their natural heights stay measurable
    // even while the outer clip is closing or a model response is pending.
    const drawer = add(body, 'div', '', 'drawer')
    const others = add(drawer, 'div')
    const analysis = add(drawer, 'div', '', 'prose')
    others.id = 'senses'
    more.setAttribute('aria-controls', others.id)
    analysis.id = 'analysis'
    let active: HTMLElement | undefined
    // Only the shared frame changes size. Both sheets retain their natural
    // layout, focus targets, scroll position and any unsaved form values.
    const fit = () => {
      if (!host.isConnected || host !== card) return
      const limit = parseFloat(box.style.maxHeight) - 2
      const fixed = Math.round(
        parseFloat(getComputedStyle(sheet).height) - parseFloat(getComputedStyle(body).height),
      )
      const available = limit - fixed
      const extra = active?.offsetHeight || 0
      const full = sense.offsetHeight + extra
      const scrollBody = available >= 72 && full > available
      const height = scrollBody ? available : full
      const content = editor.inert ? fixed + height : editSheet.offsetHeight
      drawer.style.height = extra + 'px'
      body.style.height = height + 'px'
      body.style.overflowY = scrollBody ? 'auto' : 'hidden'
      reader.style.overflowY = fixed + height > limit ? 'auto' : 'hidden'
      editor.style.overflowY = content > limit ? 'auto' : 'hidden'
      stage.classList.toggle('closed', editor.inert && !active)
      stage.style.height =
        (dock?.height ? limit : Math.min(limit, guide?.open ? guide.height() : content)) + 'px'
    }
    analysis.ariaLive = 'polite'
    const editHead = add(editSheet, 'div', '', 'edit-head')
    const back = control(editHead, '返回释义', 'back')
    editHead.append('加入术语表')
    control(editHead, '关闭词典', 'close').onclick = close
    let paintStructure: ReturnType<typeof structure>
    let explainButton: HTMLButtonElement | undefined
    const offsets = new Map<HTMLElement, [number, number]>()
    function expand(panel?: HTMLElement) {
      const previous = active ?? sense
      if (panel !== active) offsets.set(previous, [body.scrollTop, reader.scrollTop])
      active = panel
      others.inert = active !== others
      analysis.inert = active !== analysis
      paintStructure?.(!analysis.inert)
      more.ariaExpanded = String(!others.inert)
      body.classList.toggle('closed', !active)
      fit()
      const [inner, outer] = offsets.get(panel ?? sense) ?? [0, 0]
      // On collapse the old text fades where it was read. Removing the
      // drawer clamps the scroll range without flashing its first line.
      if (panel || inner) body.scrollTop = inner
      if (panel || outer) reader.scrollTop = outer
      if (explainButton && explainButton.ariaExpanded !== String(!analysis.inert)) {
        explainButton.ariaExpanded = String(!analysis.inert)
        const label = panel === analysis ? '收起解释' : entry.kind ? '分析句子' : '深入解释'
        explainButton.replaceChildren()
        icon(explainButton, panel === analysis ? 'down' : 'sparkle')
        explainButton.append(label)
      }
    }
    let refreshDrawer: (() => void) | undefined
    more.onclick = () => {
      if (others.inert) {
        refreshDrawer?.()
        refreshDrawer = undefined
        if (more.hidden) return
      }
      expand(others.inert ? others : undefined)
    }
    let corrected = false
    let senseGeneration = 0
    let senseRun = ''
    const candidate = entry.hint?.text
    function cancelSense() {
      senseGeneration++
      clearTimeout(timer)
      if (senseRun && runs.delete(senseRun))
        void rpc({ action: 'cancel', run: senseRun }).catch(() => {})
      senseRun = ''
    }
    let meaning = ''
    let suggest: ((text: string) => void) | undefined
    function paint(preferred?: string, pending = false) {
      const contextual = entry.auto || corrected || !!preferred
      const rows = definitions(entry, preferred)
      const main = rows.shift()
      // The primary line is reserved for the actual answer. Keep alternative
      // meanings in their own drawer even while a model request is pending.
      if (pending && main) rows.unshift(main)
      if (
        !pending &&
        candidate &&
        preferred &&
        candidate !== preferred &&
        !rows.some((r) => r.text === candidate)
      )
        rows.unshift({ pos: '', text: candidate })
      sense.replaceChildren()
      sense.toggleAttribute('data-context', contextual)
      sense.classList.toggle('pending', pending)
      meaning = pending ? '' : main?.text || ''
      star.disabled = pending
      if (!pending) suggest?.(meaning)
      if (pending) loading(sense, 1)
      else if (contextual) {
        const result = add(sense, 'span', '', 'result')
        if (main?.pos) add(result, 'i', main.pos)
        result.append(main?.text || '暂无释义')
      } else {
        if (main?.pos) add(sense, 'i', main.pos)
        sense.append(main?.text || '暂无释义')
      }
      sense.ariaBusy = String(pending)
      // Don't move a list under the reader's cursor. Reconcile on the next
      // open, once the outgoing content has had a chance to fade.
      if (active === others && !others.inert && others.childElementCount && rows.length) {
        refreshDrawer = () => renderOthers(rows)
        return
      }
      refreshDrawer = undefined
      renderOthers(rows)
    }
    function renderOthers(rows: ReturnType<typeof definitions>) {
      others.replaceChildren()
      more.hidden = !rows.length
      if (more.hidden && active === others) expand()
      for (const row of rows) {
        const line = add(others, 'div', '', 'definition')
        if (row.text === candidate) line.classList.add('candidate')
        if (row.pos) add(line, 'i', row.pos)
        add(line, 'span', row.text)
      }
    }
    function action(label: string, kind: string) {
      const b = add(nav, 'button', label)
      b.onclick = () => void ask(b, kind)
      return b
    }
    const ask = async (b: HTMLButtonElement, kind: string) => {
      const main = kind === 'translation' || kind === 'formula'
      if (!main && (!analysis.inert || analysis.dataset.success || analysis.ariaBusy === 'true')) {
        expand(analysis.inert ? analysis : undefined)
        return
      }
      if (b.disabled) return
      if (main || entry.kind) clearTimeout(timer)
      const target = main ? sense : analysis
      if (kind === 'formula') target.classList.add('prose')
      loading(target, main ? 2 : 3)
      if (!main) expand(analysis)
      feedback.textContent = ''
      b.disabled = main
      const run = begin()
      const mathematical = kind === 'formula' ? formulaPreview(target) : undefined
      const preview = (s: string) => {
        if (card !== host || !runs.has(run)) return
        if (mathematical) return mathematical(s)
        if (kind === 'sentence') {
          const { logic, parts } = parseStructure(s, entry.word)
          if (s.includes('@')) s = [logic, ...parts.map((p) => p.role + '：' + p.why)].join('\n')
        }
        globalThis.versoResearch.ink(target, s, kind === 'translation')
      }
      try {
        const text =
          kind === 'concept' || kind === 'formula'
            ? JSON.stringify({ selected: entry.word, before: passage.before, after: passage.after })
            : entry.word
        const answer = await globalThis.versoResearch.stream<ReadingReply>(
          {
            action: 'selection',
            kind,
            text,
            run,
          },
          preview,
        )
        if (card !== host) return
        if (kind === 'formula' && equation) {
          await rendered
          if (card !== host) return
          answer.text = await formulaGuide(
            equation,
            target,
            source || document.body,
            answer.text,
            (on) => {
              if (card === host) visiting = on
            },
          )
          if (card !== host) return
          if (source)
            globalThis.versoResearch.evidence(target, source, answer.evidence, {
              object: '原式',
              caption: entry.word,
              excerpts: [passage.before, passage.after],
              hold: (on) => {
                if (card === host) visiting = on
              },
            })
        } else if (kind === 'sentence')
          paintStructure = structure(target, heading, entry.word, selection, answer.text)
        else if (kind === 'translation') globalThis.versoResearch.ink(target, answer.text, true, true)
        else {
          prose(target, answer.text)
          if (kind === 'concept' && guide) {
            guide.linkify(target)
            guide.chips(target, entry.word, answer.text)
          }
        }
        if (main) {
          meaning = answer.text
          suggest?.(meaning)
          b.hidden = true
        } else target.dataset.success = 'yes'
      } catch (e) {
        if (card !== host) return
        target.replaceChildren()
        if (!main && analysis.inert) return
        if (!main) expand()
        feedback.textContent = errorText(e)
      } finally {
        runs.delete(run)
        target.ariaBusy = 'false'
        b.disabled = false
      }
    }
    if (entry.kind === 'formula') {
      const b = action('解释公式', 'formula')
      b.title = '结合公式和附近的正文解读'
      b.prepend(icon(b, 'sparkle'))
      b.className = 'main'
    } else if (entry.kind === 'sentence') {
      const translate = action('翻译句子', 'translation')
      explainButton = action('分析句子', 'sentence')
      if (entry.auto)
        timer = window.setTimeout(() => {
          if (card === host) void ask(translate, 'translation')
        }, 280)
    } else {
      paint(entry.hint?.text, entry.auto)
      if (!entry.definition && !entry.technical && !entry.custom && !entry.auto)
        action('翻译选区', 'translation')
      guide = explore(
        stage,
        reader,
        head,
        nav,
        pron,
        entry,
        passage,
        fit,
        close,
        begin,
        (id) => runs.delete(id),
        () => meaning,
        (text) => {
          corrected = true
          feedback.querySelector('button')?.remove()
          cancelSense()
          paint(text)
        },
        (on) => {
          if (card === host) visiting = on
        },
        source,
      )
      const termButton = control(nav, '加入术语表', 'term')
      termButton.ariaExpanded = 'false'
      termButton.setAttribute('aria-controls', editor.id)
      function edit(open: boolean) {
        if (open && !suggest)
          suggest = termForm(editSheet, entry.word, meaning, sense.ariaBusy === 'true')
        if (open) editor.scrollTop = 0
        editor.inert = !open
        reader.inert = open
        termButton.ariaExpanded = String(open)
        fit()
        const focus = open ? back : termButton
        focus.focus({ preventScroll: true })
      }
      termButton.onclick = () => edit(true)
      back.onclick = () => edit(false)
      explainButton = action('深入解释', 'concept')
    }
    if (explainButton) {
      explainButton.className = 'main'
      explainButton.setAttribute('aria-controls', analysis.id)
    }
    expand()
    surface = box
    card = host
    document.documentElement.append(host)
    const below = innerHeight - anchor.bottom - 22,
      above = anchor.top - 22
    const up = below < 410 && above > below
    box.style.maxHeight = Math.max(85, Math.min(490, up ? above : below)) + 'px'
    const width = box.offsetWidth
    const middle = anchor.left + anchor.width / 2
    const x = Math.max(12, Math.min(innerWidth - width - 12, middle - width / 2))
    // Reserve room for the expanded view so the card stays on the same edge
    // when the model answers or the user opens the secondary definitions.
    const h = parseFloat(box.style.maxHeight)
    const at = globalThis.versoResearch.placeCard(
      host,
      { width, height: h },
      { x, y: up ? anchor.top - 10 - h : anchor.bottom + 10 },
      anchor,
    )
    set(up ? 'bottom' : 'top', (up ? innerHeight - at.y - h : at.y) + 'px')
    set('left', at.x + 'px')
    set(
      'transform-origin',
      Math.max(0, Math.min(width, middle - at.x)) + 'px ' + (up ? 'bottom' : 'top'),
    )
    dock = globalThis.versoResearch.dock(host, box, head, fit)
    exit.before(dock.pin)
    resize = new ResizeObserver(fit)
    if (guide) resize.observe(guide.path)
    fit()
    resize.observe(head)
    if (equation) resize.observe(equation)
    resize.observe(pron)
    resize.observe(editSheet)
    resize.observe(sense)
    resize.observe(nav)
    resize.observe(feedback)
    resize.observe(others)
    resize.observe(analysis)
    set('visibility', 'visible')
    box.style.transformOrigin = host.style.transformOrigin
    box.style.setProperty('--from', up ? '5px' : '-5px')
    if (entry.auto && !entry.kind) timer = window.setTimeout(requestSense, 145)
    async function requestSense() {
      if (card !== host) return
      if (
        document.hidden ||
        !host.isConnected ||
        (getSelection()?.isCollapsed && !box.matches(':focus-within') && analysis.inert && editor.inert)
      ) {
        close()
        return
      }
      cancelSense()
      const generation = senseGeneration
      const run = (senseRun = begin())
      const current = () =>
        card === host && !corrected && generation === senseGeneration && host.isConnected
      let draft: HTMLElement | undefined
      try {
        const text = await globalThis.versoResearch.stream<string>(
          {
            action: 'sense',
            word: entry.word,
            before: passage.before,
            after: passage.after,
            run,
          },
          (s) => {
            if (!current() || s.length > 120) return
            if (!draft) {
              sense.replaceChildren()
              draft = add(sense, 'span', '', 'result')
              draft.style.animation = 'none'
            }
            globalThis.versoResearch.ink(draft, s, true)
          },
        )
        if (!current()) return
        if (!text) throw Error()
        paint(text)
        if (draft && sense.firstElementChild instanceof HTMLElement)
          sense.firstElementChild.style.animation = 'none'
      } catch {
        if (current()) {
          paint(entry.hint?.text)
          const retry = add(feedback, 'button', '重新辨义')
          retry.title = '暂未获取语境义，点击重试'
          icon(retry, 'redo')
          retry.onclick = () => {
            if (!current()) return
            feedback.replaceChildren()
            paint(entry.hint?.text, true)
            void requestSense()
          }
        }
      } finally {
        runs.delete(run)
      }
    }
  }
  function openMath(math: Element) {
    if (
      !enabled ||
      kept() ||
      !chrome.runtime.id ||
      document.designMode === 'on' ||
      math.closest(
        'a,form,textarea,button,select,pre,code,script,style,[contenteditable]:not([contenteditable=false]),[role=textbox],[hidden],[inert],[aria-hidden=true]',
      )
    )
      return
    const word = (mathSource(math) || math.getAttribute('aria-label') || math.textContent || '').trim()
    if (!word || word.length > 1500) return
    const anchor = math.getBoundingClientRect()
    if (!anchor.width || !anchor.height || anchor.bottom < 0 || anchor.top > innerHeight) return
    close()
    const current = version
    timer = window.setTimeout(async () => {
      try {
        if (
          !math.isConnected ||
          !(await rpc<{ auto: boolean } | null>({ action: 'selectionInfo' })) ||
          current !== version
        )
          return
        const context = globalThis.versoResearch.equationContext(math)
        show(
          { kind: 'formula', word, phonetic: '', definition: '', base: '', auto: false },
          anchor,
          {
            ...context,
            translated: '',
          },
          math,
        )
      } catch {
        /* navigation during lookup */
      }
    }, 75)
  }
  function select() {
    if (kept()) return
    close()
    if (!enabled || !chrome.runtime.id || document.designMode === 'on') return
    const sel = getSelection()
    if (!sel || sel.isCollapsed || sel.rangeCount !== 1) return
    const range = sel.getRangeAt(0)
    const start =
      range.startContainer instanceof Element ? range.startContainer : range.startContainer.parentElement
    const end =
      range.endContainer instanceof Element ? range.endContainer : range.endContainer.parentElement
    if (!start || !end || start.closest(blocks) !== end.closest(blocks)) return
    if (
      [start, end].some((el) =>
        el.closest(
          'form,input,textarea,button,select,pre,code,script,style,[contenteditable]:not([contenteditable=false]),[role=textbox],[data-verse-dictionary],[data-verse-tools]',
        ),
      )
    )
      return
    let value = sel.toString().trim().replace(/\s+/g, ' ')
    if (value.length > 1500) return
    const math = start.closest(formula)
    let kind: Lookup['kind']
    if (math && math.contains(end)) return openMath(math)
    if (start.closest(excluded) || end.closest(excluded)) return
    if (
      range.startContainer !== range.endContainer &&
      range.cloneContents().querySelector(excluded + ',[hidden],[data-chengyi-result]')
    )
      return
    for (const node of new Set([range.startContainer, range.endContainer])) {
      if (!(node instanceof Text)) continue
      for (const m of node.data.matchAll(literal)) {
        if (
          (node !== range.endContainer || m.index < range.endOffset) &&
          (node !== range.startContainer || m.index + m[0].length > range.startOffset)
        ) {
          if (
            node !== range.startContainer ||
            node !== range.endContainer ||
            !/^[$\\]/.test(m[0]) ||
            range.startOffset < m.index ||
            range.endOffset > m.index + m[0].length
          )
            return
          kind = 'formula'
          value = m[0]
        }
      }
    }
    if (!value || value.length > 1500) return
    if (
      !kind &&
      /[a-z]/i.test(value) &&
      ((/\s/.test(value) && /[.!?]$/.test(value)) ||
        value.split(' ').length > 6 ||
        value.length > 80 ||
        /[,;:]/.test(value))
    )
      kind = 'sentence'
    const word = kind ? value : value.replace(/[’]/g, "'").replace(/^[("'“‘]+|[)"'”’.,!?;:]+$/g, '')
    if (!kind && !/^[a-z][a-z0-9. '\-]{0,79}$/i.test(word)) return
    const anchor = range.getBoundingClientRect()
    if (!anchor.width || !anchor.height || anchor.bottom < 0 || anchor.top > innerHeight) return
    const current = version
    timer = window.setTimeout(async () => {
      try {
        if (sel.isCollapsed || sel.getRangeAt(0) !== range) return
        const passage = context(range)
        const block = start.closest(blocks)
        if (block) {
          const path = []
          for (let n: Element | null = block; n && n !== document.body; n = n.parentElement) {
            if (n.id) {
              path.unshift(n.id)
              break
            }
            path.unshift(
              [...(n.parentElement?.children || [])]
                .filter((el) => el.tagName === n!.tagName)
                .indexOf(n),
            )
          }
          passage.locationId = path.join('/')
          if (kind === 'formula' && !passage.before && !passage.after)
            passage.before = globalThis.versoResearch.original(block, 750)
        }
        if (kind) {
          const config = await rpc<{ auto: boolean } | null>({ action: 'selectionInfo' })
          if (config && current === version && !sel.isCollapsed)
            show(
              {
                kind,
                word,
                phonetic: '',
                definition: '',
                base: '',
                auto: kind === 'sentence' && config.auto,
              },
              anchor,
              passage,
              start,
              range.cloneRange(),
            )
          return
        }
        const entry = await rpc<Lookup | null>({
          action: 'lookup',
          word,
          ...passage,
          localTitle: document.title.slice(0, 180),
        })
        if (current === version && entry && !sel.isCollapsed)
          show(
            entry,
            anchor,
            passage,
            start.closest('[data-chengyi-result],.translated') ? undefined : block || undefined,
          )
      } catch {
        /* Ignore navigation or extension reload during a local read. */
      }
    }, 75)
  }
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (!inside(e) && !kept()) close()
    },
    true,
  )
  document.addEventListener(
    'mouseup',
    (e) => {
      if (!e.isTrusted || e.button !== 0 || inside(e) || globalThis.versoResearch.fromSurface(e)) return
      const math = e.detail === 2 && e.target instanceof Element && e.target.closest(formula)
      if (math) openMath(math)
      else select()
    },
    true,
  )
  document.addEventListener(
    'keyup',
    (e) => {
      if (
        e.isTrusted &&
        e.shiftKey &&
        e.key.startsWith('Arrow') &&
        !inside(e) &&
        !globalThis.versoResearch.fromSurface(e)
      )
        select()
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (
        !card ||
        !surface ||
        !globalThis.versoResearch.ownsEscape(e, card) ||
        surface.querySelector(':popover-open')
      )
        return
      if (guide?.open) {
        e.preventDefault()
        guide.back()
        return
      }
      const back = surface.querySelector<HTMLButtonElement>('.editor:not([inert]) .edit-head button')
      if (back) {
        e.preventDefault()
        back.click()
      } else close()
    },
    true,
  )
  document.addEventListener(
    'scroll',
    (e) => {
      if (!inside(e) && !kept()) close()
    },
    { capture: true, passive: true },
  )
  window.addEventListener('resize', () => (dock?.active ? dock.place() : close()))
  window.addEventListener('pagehide', close)
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.site && msg.site !== siteFor(location.href)) return
    if (msg.action === 'dictionary') {
      enabled = msg.enabled
      close()
    }
    if (msg.action === 'disableHold' || msg.action === 'stop') close()
  })
}
const scope = globalThis as typeof globalThis & { versoDictionary?: boolean }
if (!scope.versoDictionary && document.contentType === 'text/html') {
  scope.versoDictionary = true
  install()
  media()
  tables()
  void globalThis.versoResearch.session.init(annotations())
} else if (scope.versoDictionary) void globalThis.versoResearch.session.restoreKeys()
