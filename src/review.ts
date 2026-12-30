import { rpc, errorText } from './shared.ts'
import type { Note } from './notebook.ts'
export function studyCards(notes: () => Note[], toast: (s: string, bad: boolean) => void) {
  const start = document.getElementById('review') as HTMLButtonElement
  const box = document.getElementById('studyCards')!
  const due = () =>
    notes()
      .filter(
        (n) =>
          (!n.kind || n.kind === 'word') &&
          n.word.split(' ').length <= 6 &&
          n.word.length < 81 &&
          (!n.review || n.review.due <= Date.now()),
      )
      .sort((a, b) => (a.review?.due || 0) - (b.review?.due || 0))
  function reset() {
    document.getElementById('entries')!.hidden = false
    box.hidden = true
    box.replaceChildren()
    const count = due().length
    start.disabled = !count
    start.textContent = count ? '复习 · ' + count : '暂无待复习'
  }
  function show() {
    const list = due()
    if (!list.length) {
      reset()
      return
    }
    const n = list[0]
    document.getElementById('entries')!.hidden = true
    box.hidden = false
    box.replaceChildren()
    function add<K extends keyof HTMLElementTagNameMap>(
      el: HTMLElement,
      tag: K,
      text: string,
      cls = '',
    ) {
      const node = document.createElement(tag)
      node.textContent = text
      node.className = cls
      el.append(node)
      return node
    }
    const head = add(box, 'div', '', 'row between')
    add(head, 'span', '本轮剩余 ' + list.length + ' 个词', 'muted')
    add(head, 'button', '结束复习', 'link').onclick = reset
    add(box, 'h2', n.word)
    add(box, 'blockquote', n.example || n.title)
    const reveal = add(box, 'button', '查看语境义', 'primary')
    reveal.focus({ preventScroll: true })
    reveal.onclick = () => {
      reveal.remove()
      add(box, 'p', n.meaning, 'gloss')
      if (n.translation) add(box, 'p', n.translation, 'muted')
      const choices = add(box, 'div', '', 'row')
      const grades = ['again', 'good', 'easy'] as const
      for (const [i, grade] of grades.entries()) {
        const b = add(choices, 'button', ['再看一次', '有印象', '已掌握'][i])
        b.onclick = async () => {
          const buttons = choices.querySelectorAll('button')
          buttons.forEach((n) => (n.disabled = true))
          try {
            const updated = await rpc<Note>({ action: 'metadata', id: n.id, change: { grade } })
            Object.assign(n, updated)
            if (choices.isConnected) {
              reset()
              show()
            }
          } catch (e) {
            buttons.forEach((n) => (n.disabled = false))
            toast(errorText(e), true)
          }
        }
      }
      choices.querySelector('button')?.focus({ preventScroll: true })
    }
  }
  start.onclick = () => {
    if (!box.hidden) {
      reset()
      return
    }
    show()
  }
  return reset
}
