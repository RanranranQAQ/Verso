import { countBatch } from './reader-jobs.ts'
import { fixed } from './inline.ts'
import { fragmentAt, selectedFragment, patchFragment, type Fragment } from './fragment.ts'
import type { Pair } from './clip.ts'
import { checkPanel, checkStyle, decorate } from './check-panel.ts'
import { validMarkers } from './markers.ts'
import { rpc, errorText, type BatchReply } from './shared.ts'
import type { Reader, Work } from './content.ts'
import { layer } from './layer.ts'
const { add, loading, prose, icon } = globalThis.versoUI
type State = { current: string; versions: Map<string, string>; manual?: string; prior?: string }
const records = new WeakMap<Work, State>()
const labels = {
  original: '初译',
  literal: '直译',
  free: '意译',
  refine: '精译',
  retry: '重译',
  manual: '我的修订',
}
type Version = keyof typeof labels
const css =
  checkStyle +
  `
 .partial{display:grid;grid-template-rows:1fr;opacity:1;margin:0}
 .partial[inert]{grid-template-rows:0fr;opacity:0}
 .partial>div{overflow:hidden;min-height:0}
 .partial .buttons{display:flex;align-items:center;gap:3px;flex-wrap:wrap;padding-top:6px}
 .partial small{flex:1;min-width:60px}
 .partial button{font-size:12px;min-height:26px}
 .partial button svg{height:13px;width:13px}
 @media(prefers-reduced-motion:no-preference){.partial{transition:grid-template-rows var(--expand),opacity var(--fade)}}
.variants{display:flex;flex-wrap:wrap;gap:2px;padding:3px;border-radius:11px;background:var(--wash)}
.variants button{flex:1;padding-inline:7px}
.variants [aria-pressed=true]{background:var(--paper);box-shadow:0 1px 4px #25171b14}
.actions{justify-content:flex-end;flex:none;border-top:1px solid var(--line);padding-top:8px}
@media(max-width:410px){.actions{gap:2px}.actions button{padding-inline:6px;font-size:12px}}
.actions button:first-child{margin-right:auto}
textarea{resize:none;field-sizing:content;min-height:80px;max-height:36vh;display:block;font:15px/1.8 system-ui}
.prose:empty{display:none}
.prose{padding:10px;background:var(--wash);border-radius:10px}
small{display:block}
`
export function flag(reader: Reader, row: Work, dot: HTMLButtonElement, edit: HTMLButtonElement) {
  decorate(dot, edit, row, records.get(row)?.current || '', reader.tools.paper.glossary)
}
export function record(reader: Reader, row: Work, view: HTMLElement, text: string) {
  let state = records.get(row)
  if (!state) {
    state = { current: text, versions: new Map([['original', text]]) }
    records.set(row, state)
  }
  state.current = text
  view.ondblclick = (e) => {
    if ((e.target as Element).closest('a,button,math,code')) return
    e.stopPropagation()
    getSelection()?.removeAllRanges()
    editor(reader, row, true)
  }
}
export function saved(row: Work, text: string, prior: string) {
  records.set(row, {
    current: text,
    manual: text,
    prior,
    versions: new Map([
      ['original', prior],
      ['manual', text],
    ]),
  })
}
export function protectedRow(row: Work) {
  return !!records.get(row)?.manual
}
export function pick(reader: Reader, [el, view]: Pair, range: Range) {
  if (!view.contains(range.commonAncestorContainer) || reader.inFlight.has(el)) return
  if (
    range.startContainer.parentElement?.closest(fixed) ||
    range.endContainer.parentElement?.closest(fixed) ||
    range.cloneContents().querySelector(fixed)
  )
    return
  const row = reader.tools.sources.get(el)
  const draft = row && records.get(row)?.current
  if (!draft || !row) return
  const prefix = document.createRange()
  prefix.selectNodeContents(view)
  prefix.setEnd(range.startContainer, range.startOffset)
  const from = prefix.toString().length
  const part = fragmentAt(draft, view.textContent || '', from, from + range.toString().length)
  if (!part) return
  return () => {
    if (draft !== records.get(row)?.current || !view.isConnected || view !== reader.rendered.get(el))
      return
    getSelection()?.removeAllRanges()
    editor(reader, row, false, part)
  }
}
export function editor(reader: Reader, row: Work, focus = false, fragment?: Fragment) {
  const state = records.get(row)!,
    view = reader.rendered.get(row.el)
  if (!state || !view || reader.inFlight.has(row.el)) return
  const rect = view.getBoundingClientRect()
  const ui = layer(
    '译文修订',
    row.el,
    css,
    rect.bottom > innerHeight - 160 && rect.top < 190 ? undefined : rect,
    442,
  )
  const { body, signal } = ui
  const valid = () => !signal.aborted && reader.state.active && reader.tools.sources.get(row.el) === row
  const versions = add(body, 'div', '', 'variants')
  const field = add(body, 'textarea')
  field.ariaLabel = '编辑译文'
  field.value = state.current
  field.maxLength = 18000
  const partial = add(body, 'div', '', 'partial')
  const controls = add(add(partial, 'div'), 'div', '', 'buttons')
  const caption = add(controls, 'small')
  caption.role = 'status'
  const revert = add(controls, 'button', '撤销重译')
  const rewrite = add(controls, 'button', '局部重译', 'primary')
  rewrite.prepend(icon(rewrite, 'redo'))
  rewrite.title = '将英文原段和当前译文发给模型，仅重译选区'
  let change: { draft: string; result: string; part: Fragment } | undefined
  let changed = false
  const hints = checkPanel(
    body,
    row,
    field,
    () => reader.tools.paper.glossary,
    () => {
      clean()
      sync()
    },
  )
  const tip = add(body, 'small')
  const legacy = add(body, 'button', '载入旧版修订')
  const oldText = row.legacy
  legacy.hidden = !oldText || !!state.manual || oldText === state.current
  legacy.title = '旧版修订没有段落位置，请核对内容后保存'
  legacy.onclick = () => {
    if (!oldText || locked || !valid()) return
    change = undefined
    field.value = oldText
    clean()
    sync()
    field.focus()
  }
  const notes = add(body, 'div', '', 'prose')
  const commands = add(ui.wrap, 'div', '', 'actions')
  const check = add(commands, 'button', '质量检查')
  const undo = add(commands, 'button', '撤销修订')
  const save = add(commands, 'button', '保存修订', 'primary')
  icon(save, 'check')
  const buttons = new Map<Version, HTMLButtonElement>()
  let locked = false
  let chosen = state.current
  const selection = () => selectedFragment(field.value, field.selectionStart, field.selectionEnd)
  function refresh() {
    const part = selection()
    const range = field.selectionStart < field.selectionEnd
    const canUndo = !!change && change.result === field.value
    partial.inert =
      (!range ||
        (!part && !/[\p{L}]/u.test(field.value.slice(field.selectionStart, field.selectionEnd)))) &&
      !canUndo
    revert.hidden = !canUndo
    revert.disabled = locked
    rewrite.disabled = locked || !part
    rewrite.hidden = !range
    caption.textContent = canUndo
      ? '已替换选区，尚未保存'
      : range && !part
        ? '请选择完整的文字或格式片段'
        : part
          ? '已选 ' + part.text.length + ' 字'
          : ''
  }
  field.addEventListener('select', refresh)
  field.addEventListener('selectionchange', refresh)
  function sync() {
    refresh()
    hints(locked)
    save.disabled = locked || !field.value.trim() || field.value === state.manual
    undo.hidden = !state.manual
    check.disabled = undo.disabled = field.readOnly = locked
    tip.hidden = !!change
    tip.textContent = state.manual
      ? '已保留你的修订，切换版本只影响本次预览。'
      : row.input.text.includes('⟦')
        ? '保留 ⟦ ⟧ 中的标记，原文样式和公式会自动还原。'
        : '双击译文可随时修改，保存后仅对当前段落生效。'
    for (const [key, b] of buttons) {
      b.hidden = (key === 'manual' || key === 'retry') && !state.versions.has(key) && !state.manual
      b.disabled = locked
      b.ariaPressed = String(state.versions.get(key) === field.value)
    }
  }
  function display(text: string) {
    if (!valid()) return
    change = undefined
    changed = false
    chosen = field.value = text
    if (state!.current !== text) reader.tools.replace(row, text)
    sync()
  }
  async function task(fn: () => Promise<void>) {
    if (locked || !valid()) return
    locked = true
    sync()
    loading(notes, 1)
    try {
      await fn()
    } catch (e) {
      prose(notes, errorText(e))
    } finally {
      locked = false
      sync()
      notes.ariaBusy = 'false'
    }
  }
  function clean() {
    notes.replaceChildren()
  }
  for (const key of Object.keys(labels) as Version[]) {
    const b = add(versions, 'button', labels[key])
    buttons.set(key, b)
    b.onclick = () => {
      if (field.value !== chosen) {
        prose(notes, '有尚未保存的改动。请先保存，或放弃改动后切换。')
        add(notes, 'button', '放弃改动').onclick = () => {
          field.value = chosen
          b.click()
        }
        return
      }
      const previous = state.versions.get(key)
      if (previous) {
        clean()
        display(previous)
        return
      }
      void task(async () => {
        const answer = await globalThis.versoResearch.stream<BatchReply>(
          {
            action: 'batch',
            refresh: key,
            connectionVersion: reader.connectionVersion,
            run: reader.run,
            title: document.title.slice(0, 150),
            blocks: [reader.tools.paper.block(row)],
          },
          (s) => {
            if (valid()) globalThis.versoResearch.ink(notes, s.replace(/⟦[^⟧]+⟧/g, ''))
          },
        )
        countBatch(reader.state, answer)
        const text = answer.translations[0]?.text
        if (!text || !validMarkers(row.input.text, text))
          throw Error(answer.error || '译文格式不完整，已保留上一版。')
        state.versions.set(key, text)
        clean()
        display(text)
      })
    }
  }
  revert.onclick = () => {
    if (locked || !change || field.value !== change.result) return
    const { draft, part } = change
    change = undefined
    field.value = draft
    changed = draft !== chosen
    field.focus()
    field.setSelectionRange(part.start, part.end)
    clean()
    sync()
  }
  rewrite.onclick = () => {
    const part = selection()
    if (!part) return
    const draft = field.value
    void task(async () => {
      if (!validMarkers(row.input.text, draft)) throw Error('请先补全译文中的格式标记。')
      const run = crypto.getRandomValues(new Uint32Array(4)).join('-')
      const cancel = () => void rpc({ action: 'cancel', run }).catch(() => {})
      signal.addEventListener('abort', cancel, { once: true })
      try {
        const answer = await globalThis.versoResearch.stream<{ text: string; tokens: number }>(
          {
            action: 'explain',
            kind: 'fragment',
            run,
            connectionVersion: reader.connectionVersion,
            text: JSON.stringify({
              source: row.input.text,
              before: draft.slice(0, part.start),
              selected: part.text,
              after: draft.slice(part.end),
            }),
          },
          (s) => {
            if (valid()) globalThis.versoResearch.ink(notes, s.replace(/⟦[^⟧]+⟧/g, ''))
          },
        )
        if (
          !valid() ||
          field.value !== draft ||
          records.get(row) !== state ||
          reader.inFlight.has(row.el) ||
          state.current !== chosen
        )
          return clean()
        reader.state.requests++
        reader.state.tokens += answer.tokens
        if (answer.text.trim() === part.text) throw Error('选区译文未变化。')
        const next = patchFragment(row.input.text, draft, part, answer.text)
        if (!next) throw Error('返回内容超出选区或格式不完整，已保留原译。')
        change = { draft, result: next.result, part }
        changed = true
        field.value = next.result
        field.focus({ preventScroll: true })
        field.setSelectionRange(part.start, next.end)
        clean()
      } finally {
        signal.removeEventListener('abort', cancel)
      }
    })
  }
  check.onclick = () =>
    void task(async () => {
      const target = field.value
      const answer = await globalThis.versoResearch.stream<{ text: string; tokens: number }>(
        {
          action: 'explain',
          kind: 'review',
          run: reader.run,
          connectionVersion: reader.connectionVersion,
          text: JSON.stringify({ source: row.input.text, target, section: row.section }),
        },
        (s) => {
          if (valid()) globalThis.versoResearch.ink(notes, s.replace(/⟦[^⟧]+⟧/g, ''))
        },
      )
      reader.state.requests++
      reader.state.tokens += answer.tokens
      const [report, candidate] = answer.text.split(/(?:^|\n)建议译文[：:]\s*/)
      prose(notes, report)
      if (candidate && validMarkers(row.input.text, candidate.trim())) {
        add(notes, 'p', candidate.trim())
        add(notes, 'button', '采用建议', 'primary').onclick = () => {
          field.value = candidate.trim()
          clean()
          sync()
          field.focus()
        }
      }
    })
  save.onclick = () =>
    void task(async () => {
      const text = field.value.trim(),
        prior = state.prior || chosen
      if (!validMarkers(row.input.text, text)) throw Error('请保留完整的格式标记和嵌套顺序。')
      await rpc({
        action: 'revision',
        revision: row.revision,
        source: row.input.text,
        text,
        prior,
        ...(changed && { fragment: true }),
      })

      legacy.hidden = true
      state.prior = prior
      state.manual = text
      state.versions.set('manual', text)
      clean()
      display(text)
      globalThis.versoResearch.done(save)
    })
  undo.onclick = () =>
    void task(async () => {
      const reply = await rpc<true | { restored: string; prior: string }>({
        action: 'revision',
        revision: row.revision,
        source: row.input.text,
        text: null,
      })
      if (reply && reply !== true && reply.restored) {
        state.manual = reply.restored
        state.prior = reply.prior
        state.versions.set('manual', reply.restored)
        clean()
        display(reply.restored)
        return
      }
      const prev = state.prior!
      delete state.manual
      delete state.prior
      state.versions.delete('manual')
      clean()
      display(prev)
    })
  field.oninput = () => {
    clean()
    sync()
  }
  field.onkeydown = (e) => {
    if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.isComposing) save.click()
  }
  sync()
  if (focus) field.focus({ preventScroll: true })
  if (fragment) {
    field.setSelectionRange(fragment.start, fragment.end)
    refresh()
    rewrite.click()
  }
}
