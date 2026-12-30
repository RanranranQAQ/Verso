import { readPhoto } from './photo-store.ts'
import type { Note } from './notebook.ts'
function make<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, cls: string, value = '') {
  const el = document.createElement(tag)
  el.className = cls
  el.textContent = value
  parent.append(el)
  return el
}
function viewer(src: string, n: Note) {
  const modal = make(document.body, 'dialog', 'photo-viewer')
  modal.ariaLabel = n.word
  const image = make(modal, 'img', '')
  image.alt = n.photo?.caption || n.word
  image.src = src
  const bar = make(modal, 'div', 'photo-footer')
  make(bar, 'span', '', n.photo?.caption || n.word)
  const download = make(bar, 'a', 'link', '下载图片')
  download.href = src
  download.download = n.word.replace(/[\\/:*?"<>|]/g, '-') + '.jpg'
  const exit = make(bar, 'button', 'link', '关闭')
  function close() {
    if (modal.classList.contains('closing')) return
    modal.classList.add('closing')
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) modal.close()
    else setTimeout(() => modal.close(), 150)
  }
  modal.oncancel = (e) => {
    e.preventDefault()
    close()
  }
  exit.onclick = close
  image.onclick = close
  modal.onclick = (e) => {
    if (e.target === modal) close()
  }
  modal.onclose = () => modal.remove()
  modal.showModal()
  exit.focus()
}
export function photoCard(parent: HTMLElement, n: Note, observer: IntersectionObserver) {
  const content = make(parent, 'div', 'photo-grid')
  const button = make(content, 'button', 'photo-thumb')
  button.dataset.photo = n.id
  button.ariaLabel = '查看大图 · ' + n.word
  button.disabled = true
  const image = make(button, 'img', '')
  image.alt = n.photo?.caption || n.word
  button.onclick = () => viewer(image.src, n)
  observer.observe(button)
  const description = make(content, 'div', 'photo-text')
  if (n.photo?.caption && n.photo.caption.length > 58)
    make(description, 'p', 'photo-caption', n.photo.caption)
  if (n.meaning) {
    const [intro, ...rest] = n.meaning.split('\n\n')
    const cut = intro.length > 280 ? intro.slice(0, 280) : intro
    make(description, 'p', '', cut + (cut.length < intro.length ? '…' : ''))
    const more = [intro.slice(cut.length), ...rest].filter(Boolean).join('\n\n')
    if (more) make(disclosure(description, '更多解读'), 'p', '', more)
  }
  if (n.translation) {
    const lines = n.translation.split('\n')
    const originals = n.example.split('\n')
    const target = disclosure(description, '双语对照 · ' + lines.length, !n.meaning && lines.length <= 3)
    for (const [i, text] of lines.entries()) {
      const row = make(target, 'div', 'photo-pair')
      make(row, 'span', 'muted', originals[i])
      make(row, 'span', '', text)
    }
  }
  if (!description.childElementCount) content.classList.add('image-only')
}
function disclosure(parent: HTMLElement, title: string, open = false) {
  const toggle = make(parent, 'button', 'photo-toggle', title)
  const frame = make(parent, 'div', 'photo-frame')
  toggle.ariaExpanded = String(open)
  frame.inert = !open
  toggle.onclick = () => {
    frame.inert = !frame.inert
    toggle.ariaExpanded = String(!frame.inert)
  }
  return make(frame, 'div', '')
}
export function observePhotos() {
  const urls = new Set<string>()
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        observer.unobserve(entry.target)
        const button = entry.target as HTMLButtonElement
        const image = button.querySelector('img')!
        void readPhoto(button.dataset.photo!)
          .then((blob) => {
            if (!button.isConnected) return
            if (!blob) throw Error()
            const url = URL.createObjectURL(blob)
            urls.add(url)
            image.src = url
            return image.decode().then(() => (button.disabled = false))
          })
          .catch(() => {
            button.textContent = '快照不可用'
          })
      }
    },
    { rootMargin: '300px' },
  )
  return {
    observer,
    clear: () => {
      observer.disconnect()
      for (const url of urls) URL.revokeObjectURL(url)
      urls.clear()
    },
  }
}
