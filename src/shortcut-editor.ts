import {
  actions,
  browserBindings,
  builtins,
  conflict,
  keyLabel,
  keysFor,
  normalizeNative,
  titles,
  type Shortcut,
  type Bindings,
} from './shortcuts.ts'
import { rpc, errorText, type Settings } from './shared.ts'
export async function shortcutEditor(settings: Settings) {
  const container = document.getElementById('keyRows')!
  const tip = document.getElementById('keyMessage')!
  const all = document.getElementById('resetKeys') as HTMLButtonElement
  const nativeHint = document.getElementById('keys')!
  const shortcuts = document.getElementById('shortcut')!
  let native = await browserBindings(),
    custom = settings.shortcuts ?? {},
    recording: Shortcut | undefined,
    busy = false
  const rows = new Map<
    Shortcut,
    {
      record: HTMLButtonElement
      remove: HTMLButtonElement
      reset: HTMLButtonElement
      label: HTMLElement
    }
  >()
  shortcuts.onclick = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
  function button(parent: HTMLElement, label: string, name: string, path?: string) {
    const b = document.createElement('button')
    b.type = 'button'
    b.className = name
    b.title = b.ariaLabel = label
    if (path) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('aria-hidden', 'true')
      const line = document.createElementNS(svg.namespaceURI, 'path')
      line.setAttribute('d', path)
      svg.append(line)
      b.append(svg)
    }
    parent.append(b)
    return b
  }
  function render() {
    nativeHint.textContent =
      custom.toggle !== undefined || custom.palette !== undefined
        ? '原按键可在浏览器中解除绑定。'
        : native.toggle
          ? '网页翻译的当前快捷键为 ' + keyLabel(native.toggle)
          : '浏览器未分配翻译快捷键'
    all.hidden = !Object.keys(custom).length
    for (const [id, { record, remove, reset, label }] of rows) {
      const changed = custom[id] !== undefined
      const key = custom[id] ?? native[id] ?? builtins[id]
      const note = changed && key ? conflict(id, key, custom, native) : ''
      label.textContent = note || (!changed && id in native ? '浏览器' : '')
      label.classList.toggle('warning', !!note)
      record.ariaPressed = String(id === recording)
      record.replaceChildren()
      if (recording === id) record.textContent = '请按组合键…'
      else if (!key) record.textContent = changed ? '已停用' : '未设置'
      else
        for (const part of keyLabel(key).split(/\s*\+\s*|\s+/)) {
          const k = document.createElement('kbd')
          k.textContent = part
          record.append(k)
        }
      record.ariaLabel =
        titles[id] +
        '，' +
        (recording === id ? '等待按键' : key ? keyLabel(key) : record.textContent) +
        '，点击修改'
      record.title = recording === id ? 'Esc 取消录制' : '点击修改快捷键'
      remove.hidden = !key
      reset.hidden = !changed
    }
  }
  function listen(id?: Shortcut) {
    recording = id
    if (id) rows.get(id)!.record.parentElement!.append(tip)
    tip.classList.remove('warning')
    tip.textContent = id ? '按下组合键自动保存，Esc 取消。' : ''
    render()
  }
  function warn(text: string) {
    tip.textContent = text
    tip.classList.add('warning')
  }
  async function save(id?: Shortcut, value?: string) {
    if (busy) return
    busy = true
    listen()
    container.ariaBusy = 'true'
    try {
      custom = await rpc<Bindings>({ action: 'setShortcut', id, value })
      settings.shortcuts = custom
      if (id && container.contains(document.activeElement))
        rows.get(id)!.record.focus({ preventScroll: true })
    } catch (e) {
      warn(errorText(e))
    } finally {
      busy = false
      container.ariaBusy = 'false'
      render()
    }
  }
  for (const id of actions) {
    const row = document.createElement('div')
    row.dataset.command = id
    const name = document.createElement('div')
    name.textContent = titles[id]
    const label = document.createElement('small')
    name.append(label)
    row.append(name)
    const record = button(row, '', 'record-key')
    const controls = document.createElement('div')
    controls.className = 'key-tools'
    const remove = button(controls, '停用' + titles[id] + '快捷键', 'remove-key', 'M5 12h14')
    const reset = button(
      controls,
      '恢复' + titles[id] + '默认快捷键',
      'restore-key',
      'M4 5v6h6M4 11a8 8 0 1 1 2 7',
    )
    row.append(controls)
    rows.set(id, { label, record, remove, reset })
    container.append(row)
    record.onclick = () => {
      if (!busy) listen(recording === id ? undefined : id)
    }
    record.onblur = () => {
      if (recording === id) listen()
    }
    remove.onclick = () => void save(id, '')
    reset.onclick = () => void save(id)
  }
  all.onclick = async () => {
    await save()
    rows.get('toggle')!.record.focus({ preventScroll: true })
  }
  window.addEventListener(
    'keydown',
    (e) => {
      const id = recording
      if (!id || e.isComposing) return
      if (e.key === 'Tab') {
        listen()
        return
      }
      e.preventDefault()
      e.stopImmediatePropagation()
      if (e.repeat) return
      if (e.key === 'Escape') {
        listen()
        return
      }
      if (['Shift', 'Alt', 'Control', 'Meta'].includes(e.key)) return
      if (e.key === 'Backspace' || e.key === 'Delete') {
        void save(id, '')
        return
      }
      const value = keysFor(e)
      if (!value) {
        warn('请使用字母或数字搭配修饰键。')
        return
      }
      if (value === normalizeNative(native[id])) {
        void save(id)
        return
      }
      const error = conflict(id, value, custom, native)
      if (error) {
        warn(error)
        return
      }
      void save(id, value)
    },
    true,
  )
  window.addEventListener('blur', () => listen())
  window.addEventListener('focus', async () => {
    native = await browserBindings()
    render()
  })
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes.settings) {
      custom = (changes.settings.newValue as Settings | undefined)?.shortcuts ?? {}
      render()
    }
  })
  render()
}
