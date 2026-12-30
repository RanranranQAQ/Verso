import { Dropdown } from './dropdown.ts'
import { candidates } from './terms.ts'
import { rpc, errorText } from './shared.ts'
import { fixed } from './inline.ts'

function suggestions() {
  const root = document.querySelector('article,main') || document.body
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let text = ''
  for (let n = walker.nextNode(); n && text.length < 500000; n = walker.nextNode()) {
    if (
      n.parentElement?.closest(
        fixed +
          ',pre,script,style,nav,form,textarea,button,[hidden],[aria-hidden=true],[contenteditable],[data-chengyi-result],.ltx_authors,.ltx_bibliography,.references',
      )
    )
      continue
    text += ' ' + n.textContent
  }
  return candidates(text)
}
export function termForm(box: HTMLElement, word: string, meaning: string, pending: boolean) {
  const form = document.createElement('form')
  form.className = 'terms'
  function field(label: string) {
    const caption = document.createElement('label')
    caption.append(label)
    form.append(caption)
    return caption
  }
  function input(label: string, value: string) {
    const el = document.createElement('input')
    el.ariaLabel = el.placeholder = label
    el.maxLength = 120
    el.value = value
    field(label).append(el)
    return el
  }
  function choice(id: string, label: string, options: Record<string, string>) {
    const button = document.createElement('button')
    button.id = id
    button.ariaLabel = label
    field(label).append(button)
    return new Dropdown(
      button,
      Object.entries(options).map(([value, label]) => ({ value, label })),
      'vertical',
      box,
    )
  }
  const source = input('原词', word)
  const target = input('中文译法', meaning.split(/[（，、。；]/)[0].slice(0, 40))
  const mode = choice('strategy', '译法策略', {
    keep: '保留英文',
    translate: '指定译法',
    both: '首次中英对照',
  })
  mode.value = target.value || pending ? 'both' : 'keep'
  let untouched = pending
  const markEdited = () => {
    untouched = false
  }
  source.oninput = target.oninput = markEdited
  const scopes: Record<string, string> =
    location.protocol === 'chrome-extension:'
      ? { article: '当前文档', global: '全局' }
      : { article: '当前文章', site: '当前网站', global: '全局' }
  const range = choice('scope', '作用范围', scopes)
  const sync = () => (target.disabled = mode.value === 'keep')
  mode.onchange = () => {
    markEdited()
    sync()
  }
  sync()
  const list = document.createElement('div')
  const toggle = document.createElement('button')
  toggle.type = 'button'
  toggle.textContent = '高频术语'
  toggle.onclick = () => {
    if (list.childNodes.length) {
      list.hidden = !list.hidden
      return
    }
    const entries = suggestions()
    if (!entries.length) list.innerText = '本文暂无重复出现的术语'
    for (const { word, n } of entries) {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = word + ' · ' + n
      b.onclick = () => {
        markEdited()
        source.value = word
        target.value = ''
        mode.value = 'both'
        sync()
        target.focus()
        list.hidden = true
      }
      list.append(b)
    }
  }
  const ok = document.createElement('button')
  ok.type = 'submit'
  ok.textContent = '保存术语'
  const info = document.createElement('small')
  info.ariaLive = 'polite'
  form.append(toggle, ok, list, info)
  form.onsubmit = async (e) => {
    e.preventDefault()
    markEdited()
    ok.disabled = true
    try {
      const savedScope = scopes[range.value]
      await rpc({
        action: 'addTerm',
        source: source.value,
        target: target.value,
        mode: mode.value,
        range: range.value,
      })
      info.textContent = ''
      globalThis.versoResearch.done(ok, '已保存到' + savedScope)
    } catch (e) {
      info.textContent = errorText(e)
    } finally {
      ok.disabled = false
    }
  }
  box.append(form)
  return (text: string) => {
    if (!untouched || !text) return
    target.value = text.split(/[（，、。；]/)[0].slice(0, 40)
    untouched = false
  }
}
