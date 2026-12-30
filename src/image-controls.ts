import { editing, keysFor, keyLabel } from './shortcuts.ts'
// Controls live only for the currently displayed set of labels.
export function originalShortcut(
  signal: AbortSignal,
  host: HTMLElement,
  compare: HTMLButtonElement,
  pins: HTMLElement,
) {
  const opts = { capture: true, signal }
  const shortcuts = globalThis.versoResearch.session.shortcuts
  let key = shortcuts.binding('original')
  function sync() {
    release()
    key = shortcuts.binding('original')
    compare.title = key ? '按住 ' + keyLabel(key) + ' 临时查看原图' : '对照原图'
  }
  let timer = 0
  function release() {
    clearTimeout(timer)
    timer = 0
    pins.classList.remove('original')
  }
  sync()
  shortcuts.watch(sync, signal)
  window.addEventListener(
    'keydown',
    (e) => {
      if (e.repeat || e.isComposing) return
      if (!e.isTrusted || !key || e.defaultPrevented || e.getModifierState('AltGraph')) return release()
      if (key === 'Alt' ? e.key !== 'Alt' || e.ctrlKey || e.shiftKey || e.metaKey : keysFor(e) !== key)
        return release()
      if (e.target !== host && editing(e)) return release()
      const target = e.target === host ? (pins.getRootNode() as ShadowRoot) : document
      const focus = target.activeElement
      if (
        focus instanceof HTMLElement &&
        (focus.isContentEditable || focus.matches('input,textarea,select'))
      )
        return
      if (compare.hidden || pins.querySelector('button[hidden]')) return
      if (key !== 'Alt') e.preventDefault()
      timer = window.setTimeout(() => pins.classList.add('original'), 130)
    },
    opts,
  )
  window.addEventListener('keyup', release, opts)
  window.addEventListener('blur', release, opts)
  document.addEventListener('visibilitychange', release, opts)
  signal.addEventListener('abort', release, { once: true })
}

export function labelEditor(pins: HTMLElement, signal: AbortSignal) {
  let pending: HTMLButtonElement | undefined
  let timer = 0
  let editor: HTMLInputElement | undefined
  let target: HTMLInputElement | undefined
  function stop() {
    clearTimeout(timer)
    pending = undefined
  }
  function finish(commit: boolean) {
    if (!editor) return
    const field = editor
    editor = undefined
    if (commit && target && field.value.trim() && target.value !== field.value) {
      target.value = field.value
      target.dispatchEvent(new Event('input'))
    }
    target = undefined
    field.remove()
  }
  signal.addEventListener(
    'abort',
    () => {
      stop()
      finish(true)
    },
    { once: true },
  )
  window.addEventListener(
    'keydown',
    (e) => {
      if (!editor || e.isComposing || (e.key !== 'Escape' && e.key !== 'Enter')) return
      e.preventDefault()
      e.stopImmediatePropagation()
      finish(e.key === 'Enter')
    },
    { capture: true, signal },
  )
  return (pin: HTMLButtonElement, input: HTMLInputElement, select: () => void) => {
    if (pending !== pin) {
      stop()
      pending = pin
      timer = window.setTimeout(() => {
        stop()
        select()
      }, 230)
      return
    }
    stop()
    finish(true)
    const field = (editor = document.createElement('input'))
    field.className = 'label-editor'
    field.ariaLabel = '编辑图上译文'
    field.value = input.value
    field.maxLength = input.maxLength
    const width = Math.min(
      pins.clientWidth,
      Math.max(104, pin.offsetWidth, Math.min(260, input.value.length * 15 + 24)),
    )
    const place = (a: number, length: number, limit: number) =>
      Math.max(0, Math.min(limit - length, a - length / 2)) + 'px'
    Object.assign(field.style, {
      left: place(pin.offsetLeft + pin.offsetWidth / 2, width, pins.clientWidth),
      top: place(pin.offsetTop + pin.offsetHeight / 2, 28, pins.clientHeight),
      width: width + 'px',
    })
    target = input
    field.onblur = () => finish(true)
    field.onpointerdown = (e) => e.stopPropagation()
    pins.append(field)
    field.focus({ preventScroll: true })
    field.select()
  }
}
