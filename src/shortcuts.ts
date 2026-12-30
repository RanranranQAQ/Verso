// Keep browser assignments distinct from per-document overrides. Edge owns
// the former and may change them independently of extension storage.
export const titles = {
  toggle: '翻译网页 / 恢复原文',
  palette: '快捷命令面板',
  desk: '文章研读',
  summary: '章节摘要',
  ask: '全文问答',
  mode: '双语 / 仅译文',
  retry: '重试失败段落',
  original: '按住查看原图',
}
export type Shortcut = keyof typeof titles
export type Bindings = Partial<Record<Shortcut, string>>
export const actions = Object.keys(titles) as Shortcut[]
export const builtins: Bindings = { original: 'Alt' }
export const nativeActions = ['toggle', 'palette'] as const
export async function browserBindings(): Promise<Bindings> {
  const commands = (await chrome.commands?.getAll()) ?? []
  return Object.fromEntries(
    nativeActions.map((name) => [name, commands.find((c) => c.name === name)?.shortcut || '']),
  )
}
export function keysFor(e: KeyboardEvent) {
  const letter = /^(?:Key[A-Z]|Digit[0-9])$/.test(e.code) ? e.code.at(-1) : ''
  if (!letter) return ''
  return [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Meta', letter]
    .filter(Boolean)
    .join('+')
}
export function normalizeNative(value = '') {
  const text = value.replace(/\s/g, '').toLowerCase()
  const letter = text.at(-1)
  if (!letter || !/[a-z0-9]/.test(letter)) return ''
  const mods = text.slice(0, -1).replaceAll('+', '')
  const keys = [
    /ctrl|control|⌃/.test(mods) && 'Ctrl',
    /alt|option|⌥/.test(mods) && 'Alt',
    /shift|⇧/.test(mods) && 'Shift',
    /cmd|command|meta|⌘/.test(mods) && 'Meta',
  ]
  return [...keys.filter(Boolean), letter.toUpperCase()].join('+')
}
export function keyLabel(value: string) {
  return value
    .replace(/Meta/g, '⌘')
    .replace(/\s*\+\s*/g, ' + ')
    .replace(/([⌥⌘⇧⌃])(?=[^\s+])/g, '$1 ')
}
export function conflict(id: Shortcut, value: string, custom: Bindings, native: Bindings) {
  if (value === '' || (id === 'original' && value === 'Alt')) return ''
  if (
    !/^(?:Ctrl\+)?(?:Alt\+)?(?:Shift\+)?(?:Meta\+)?[A-Z0-9]$/.test(value) ||
    !/(Ctrl|Meta|Alt)\+/.test(value)
  )
    return '请同时按住 Alt、Ctrl 或 ⌘，再按字母或数字。'
  for (const name of nativeActions) {
    if (value === normalizeNative(native[name]))
      return '浏览器已将此键分配给「' + titles[name] + '」。请先在浏览器中修改。'
  }
  for (const name of actions) {
    if (name !== id && (custom[name] ?? builtins[name]) === value)
      return '与「' + titles[name] + '」冲突，请换一组键。'
  }
  if (
    /^(Ctrl|Meta)\+[ACDFGHJKLNOPQRSTUVWXZ0-9]$|^(Ctrl\+Shift|Shift\+Meta)\+[ABCDIJMNOPRTVWZ]$|^Alt\+[EDF]$|^Alt\+Shift\+[BIT]$|^Alt\+Meta\+[CIJU]$/.test(
      value,
    )
  )
    return '这组键常用于浏览器或系统操作，请换一组键。'
  return ''
}
export function validate(custom: Bindings, native: Bindings) {
  if (!custom || typeof custom !== 'object' || Array.isArray(custom)) throw Error('快捷键设置无效')
  for (const [k, v] of Object.entries(custom)) {
    if (!actions.includes(k as Shortcut) || typeof v !== 'string') throw Error('快捷键设置无效')
    const error = conflict(k as Shortcut, v, custom, native)
    if (error) throw Error(error)
  }
}
export function editing(e: KeyboardEvent) {
  return (
    document.designMode === 'on' ||
    e
      .composedPath()
      .some(
        (node) =>
          node instanceof Element &&
          (node.matches(
            'input,textarea,select,[role=textbox],[role=searchbox],[role=combobox],[contenteditable]:not([contenteditable=false]),[data-verse-layer],[data-verse-dictionary],[data-verse-tools]',
          ) ||
            (node instanceof HTMLElement && node.isContentEditable)),
      )
  )
}
