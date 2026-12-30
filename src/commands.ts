import { layer } from './layer.ts'
import type { Reader } from './content.ts'
import { rpc, errorText } from './shared.ts'
import {
  actions,
  builtins,
  editing,
  keysFor,
  keyLabel,
  normalizeNative,
  type Bindings,
  type Shortcut,
} from './shortcuts.ts'

const { add, icon } = globalThis.versoUI
type Page = 'desk' | 'summary' | 'ask' | 'terms' | 'compare' | 'export' | 'outline'
type Action = Page | 'toggle' | 'mode' | 'retry' | 'settings' | 'hover'
type Command = { id: Action; label: string; words: string; shape: Parameters<typeof icon>[1] }
const style = `
.inside{padding:10px 14px 12px;gap:7px}
header{margin:0;border-bottom:1px solid var(--line);padding:0 1px 9px;gap:9px;color:var(--dim)}
header>strong{display:none}
header>svg{margin-left:6px;width:19px;height:19px}
header input{padding:5px 0;background:none;outline:none!important;min-width:0;border:0;font-size:15px}
header input::placeholder{color:var(--dim)}
header button.icon{min-height:27px;min-width:32px;border:1px solid var(--line);font-size:11px;font-weight:500;border-radius:6px}
.rail{right:-12px}
.content{padding:2px 0;max-height:min(54vh,405px)}
.content>*+*{margin:2px 0 0}
[role=option]{display:flex;align-items:center;gap:11px;cursor:pointer;line-height:22px;border-radius:10px;color:var(--ink);padding:10px 11px;font-size:13.5px}
[role=option] svg{color:var(--dim)}
[role=option][aria-selected=true]{background:var(--tint);color:var(--accent);font-weight:560}
[role=option][aria-selected=true] svg{color:var(--accent)}
[role=option] small{margin-left:auto;font-size:11.5px;font-weight:450}
.content>small{display:block;text-align:center;padding:24px 0}
@media(prefers-reduced-motion:no-preference){
 [role=option]{transition:background var(--fade),color var(--fade)}
 .content>small{animation:reveal var(--return)}
}
`
export function commands(getReader: () => Reader | undefined) {
  let bindings: Bindings = {},
    native: Bindings = {},
    enabled = false
  let deskRoot: ShadowRoot | undefined
  let activate: ((name: Page) => void) | undefined
  let panel: ReturnType<typeof layer> | undefined
  let refresh: (() => void) | undefined
  const listeners = new Set<() => void>()
  function binding(id: Shortcut) {
    const value = bindings[id]
    if (value === undefined) return native[id] ?? builtins[id] ?? ''
    return Object.values(native).some((v) => normalizeNative(v) === value) ? '' : value
  }
  function update(custom: Bindings = {}, browser: Bindings = {}) {
    bindings = custom
    native = browser
    enabled = true
    for (const listener of listeners) listener()
    refresh?.()
  }
  function available() {
    const reader = getReader()
    const active = reader?.state.active
    const result: Command[] = []
    function entry(id: Action, label: string, words: string, shape: Command['shape']) {
      result.push({ id, label, words, shape })
    }
    if (active && !reader.single) entry('toggle', '恢复原文', '停止 翻译 toggle restore', 'back')
    else entry('toggle', '翻译此页', '全文 双语 translate toggle', 'translate')
    if (active) {
      entry(
        'mode',
        reader.display.mode === 'dual' ? '切换到仅译文' : '切换到双语对照',
        '显示 mode bilingual',
        'layers',
      )
      if (reader.display.mode === 'dual')
        entry(
          'hover',
          reader.display.hover ? '关闭悬浮对照' : '开启悬浮对照',
          'hover 词语联动',
          'marker',
        )
      if (reader.failed.size || reader.state.error)
        entry('retry', '重试失败段落', '重新翻译 retry', 'redo')
    }
    if (document.querySelector('article,main,[role=main],p,li,blockquote,h1,h2,h3')) {
      entry('desk', '文章研读', '阅读 论文 desk paper', 'book')
      if (document.querySelector('h1,h2,h3,h4,h5,h6,[role=heading]'))
        entry('outline', '章节目录', '大纲 阅读路线 outline', 'layers')
      entry('summary', '章节摘要', '总结 summary', 'sparkle')
      entry('terms', '本文术语', '翻译 术语表 概念关系图 terms glossary', 'term')
      entry('compare', '方法对比', '跨论文 比较 compare', 'layers')
      entry('ask', '全文问答', '提问 ask question', 'book')
      entry('export', '导出本文笔记', 'markdown export notes', 'copy')
    }
    entry('settings', '阅读偏好', '设置 快捷键 settings keyboard', 'edit')
    return result
  }
  function close(restore = false) {
    if (!panel) return
    if (restore) panel.behavior.onDismiss()
    else panel.close()
  }
  async function run(id: Action) {
    const reader = getReader()
    if (!available().some((c) => c.id === id)) {
      refresh?.()
      return
    }
    close()
    try {
      switch (id) {
        case 'toggle':
        case 'settings':
          await rpc({ action: 'pageAction', name: id })
          break
        case 'mode':
          reader?.setDisplay({ mode: reader.display.mode === 'dual' ? 'only' : 'dual' })
          break
        case 'hover':
          reader?.setDisplay({ hover: !reader.display.hover })
          break
        case 'retry':
          reader?.retry()
          break
        default:
          if (!activate) await rpc({ action: 'pageAction', name: 'desk' })
          activate?.(id)
      }
    } catch (e) {
      if (!chrome.runtime.id) return
      const error = layer('快捷命令', document.body)
      add(error.body, 'small', errorText(e)).role = 'alert'
    }
  }
  function palette() {
    if (panel) {
      close(true)
      return
    }
    if (!enabled || !document.body) return
    const previous =
      document.activeElement === deskRoot?.host ? deskRoot?.activeElement : document.activeElement
    const ui = (panel = layer('快捷命令', document.body, style, undefined, 448, false))
    const { host, header, body, signal } = ui
    const place = () => {
      host.style.setProperty('left', '50%', 'important')
      host.style.setProperty('right', 'auto', 'important')
      host.style.setProperty('top', Math.min(116, innerHeight * 0.12) + 'px', 'important')
      host.style.setProperty('transform', 'translateX(-50%)', 'important')
    }
    place()
    window.addEventListener('resize', place, { signal })
    ui.behavior.onDismiss = () => {
      ui.close()
      if (previous instanceof HTMLElement && previous.isConnected)
        previous.focus({ preventScroll: true })
    }
    signal.addEventListener(
      'abort',
      () => {
        panel = undefined
        refresh = undefined
      },
      { once: true },
    )
    const glass = icon(header, 'sparkle')
    glass.firstElementChild!.setAttribute('d', 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0m-2 5 6 6')
    header.insertBefore(glass, ui.exit)
    ui.exit.textContent = 'Esc'
    const field = add(header, 'input')
    header.insertBefore(field, ui.exit)
    field.placeholder = '搜索命令…'
    field.autocomplete = 'off'
    field.spellcheck = false
    field.ariaLabel = '搜索命令'
    field.role = 'combobox'
    field.ariaExpanded = 'true'
    field.setAttribute('aria-controls', 'commands')
    body.id = 'commands'
    body.role = 'listbox'
    let matches: Command[] = [],
      index = -1
    function choose(next: number, scroll = true) {
      if (!matches.length) return
      if (index >= 0) body.children[index].ariaSelected = 'false'
      index = (next + matches.length) % matches.length
      const item = body.children[index] as HTMLElement
      item.ariaSelected = 'true'
      field.setAttribute('aria-activedescendant', item.id)
      if (scroll) {
        const row = item.getBoundingClientRect(),
          box = body.getBoundingClientRect()
        if (row.bottom > box.bottom - 10) body.scrollTop += row.bottom - box.bottom + 10
        else if (row.top < box.top + 10) body.scrollTop += row.top - box.top - 10
      }
    }
    function filter() {
      const query = field.value.toLowerCase().trim().split(/\s+/)
      matches = available().filter((c) =>
        query.every((q) => (c.label + ' ' + c.words).toLowerCase().includes(q)),
      )
      index = -1
      body.replaceChildren()
      field.removeAttribute('aria-activedescendant')
      body.scrollTop = 0
      if (!matches.length) add(body, 'small', '没有匹配的命令').role = 'status'
      matches.forEach((c, i) => {
        const row = add(body, 'div')
        row.role = 'option'
        row.id = 'cmd-' + c.id
        row.ariaSelected = 'false'
        const svg = icon(row, c.shape)
        const paths: Partial<Record<Action, string>> = {
          outline: 'M8 5h13M8 12h13M8 19h13M3 5h.1M3 12h.1M3 19h.1',
          compare: 'M4 7h16l-4-4M20 17H4l4 4',
          ask: 'M4 4h16v12H9l-5 4zM9 10h6',
          export: 'M12 3v12m-5-5 5 5 5-5M4 15v4q0 2 2 2h12q2 0 2-2v-4',
          settings:
            'M3 6h4m4 0h10M3 18h9m4 0h5M7 6a2 2 0 1 0 4 0 2 2 0 1 0-4 0m5 12a2 2 0 1 0 4 0 2 2 0 1 0-4 0',
        }
        if (paths[c.id]) svg.firstElementChild!.setAttribute('d', paths[c.id]!)
        add(row, 'span', c.label)
        if (actions.some((id) => id === c.id)) {
          const key = binding(c.id as Shortcut)
          if (key) add(row, 'small', keyLabel(key))
        }
        row.onpointermove = (e) => {
          if (e.pointerType === 'mouse' && index !== i) choose(i, false)
        }
        row.onmousedown = (e) => e.preventDefault()
        row.onclick = () => void run(c.id)
      })
      choose(0, false)
    }
    refresh = filter
    field.oninput = filter
    field.onkeydown = (e) => {
      e.stopPropagation()
      if (e.isComposing || e.keyCode === 229) return
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault()
        choose(index + (e.key === 'ArrowDown' ? 1 : -1))
      } else if (e.key === 'Enter') {
        e.preventDefault()
        if (!e.repeat && matches[index]) void run(matches[index].id)
      } else if (e.key === 'Tab') {
        e.preventDefault()
        ui.exit.focus()
      }
    }
    ui.exit.onkeydown = (e) => {
      if (e.key === 'Tab') {
        e.preventDefault()
        field.focus()
      }
    }
    filter()
    field.focus({ preventScroll: true })
  }
  function keydown(e: KeyboardEvent) {
    if (
      !enabled ||
      !chrome.runtime.id ||
      !e.isTrusted ||
      e.defaultPrevented ||
      e.isComposing ||
      e.repeat ||
      e.keyCode === 229 ||
      (!e.altKey && !e.ctrlKey && !e.metaKey) ||
      e.getModifierState('AltGraph')
    )
      return
    const value = keysFor(e)
    if (
      !value ||
      (editing(e) &&
        !(deskRoot?.host === e.target && deskRoot.activeElement instanceof HTMLButtonElement))
    )
      return
    const id = actions.find((id) => bindings[id] === value && binding(id) === value)
    if (!id || id === 'original') return
    if (id !== 'palette' && !available().some((c) => c.id === id)) return
    e.preventDefault()
    e.stopPropagation()
    if (id === 'palette') palette()
    else void run(id)
  }
  return {
    init() {
      window.addEventListener('keydown', keydown)
    },
    update,
    palette,
    binding,
    register(handler: (id: Page) => void, signal: AbortSignal, root: ShadowRoot) {
      deskRoot = root
      activate = handler
      signal.addEventListener(
        'abort',
        () => {
          if (activate === handler) {
            activate = undefined
            deskRoot = undefined
          }
        },
        { once: true },
      )
    },
    watch(fn: () => void, signal: AbortSignal) {
      listeners.add(fn)
      signal.addEventListener('abort', () => listeners.delete(fn), { once: true })
    },
    disable() {
      enabled = false
      close()
    },
    close: () => close(),
  }
}
