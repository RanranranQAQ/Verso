import { filterHistory, type ReadingRow } from './history-data.ts'
import { rpc, errorText } from './shared.ts'
export function readingHistory(
  toast: (msg: string, error?: boolean) => void,
  showNotes: (url: string) => void,
) {
  const list = document.getElementById('readingList')!
  const search = document.getElementById('findVisit') as HTMLInputElement
  const count = document.getElementById('visitCount')!
  const optIn = document.getElementById('optInHistory')!
  const filters = Array.from(document.querySelectorAll<HTMLButtonElement>('.history-tabs button'))
  let all: ReadingRow[] = []
  let filter = 0,
    limit = 30,
    request = 0
  const time = new Intl.DateTimeFormat('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
  function make<K extends keyof HTMLElementTagNameMap>(el: Element, tag: K, name: string, text = '') {
    const item = document.createElement(tag)
    item.className = name
    item.textContent = text
    el.append(item)
    return item
  }
  function paint() {
    list.replaceChildren()
    const rows = filterHistory(all, filter, search.value)
    filters.forEach((b, i) => (b.ariaPressed = String(i === filter)))
    count.textContent = rows.length + ' 篇'
    if (!rows.length)
      make(
        list,
        'p',
        'history-empty',
        search.value
          ? '没有匹配的记录'
          : filter === 2
            ? '阅读记录中暂无收藏'
            : filter === 1
              ? '没有未读完的文章'
              : '暂无阅读记录',
      )
    for (const [idx, r] of rows.slice(0, limit).entries()) {
      const article = make(list, 'article', 'visit')
      article.style.animationDelay = Math.min(idx, 5) * 24 + 'ms'
      const details = make(article, 'div', 'visit-details')
      make(details, 'span', 'visit-site', new URL(r.url).hostname.replace(/^www\./, ''))
      const stamp = make(details, 'time', '', time.format(r.time))
      stamp.dateTime = new Date(r.time).toISOString()
      const remove = make(details, 'button', 'delete-visit')
      remove.title = remove.ariaLabel = '移除阅读记录'
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      const path = document.createElementNS(svg.namespaceURI, 'path')
      path.setAttribute('d', 'M6 6l12 12M6 18 18 6')
      svg.append(path)
      remove.append(svg)
      const reset = () => {
        remove.replaceChildren(svg)
        remove.ariaLabel = remove.title = '移除阅读记录'
        remove.ariaExpanded = 'false'
      }
      reset()
      remove.onblur = reset
      remove.onkeydown = (e) => {
        if (e.key === 'Escape') reset()
      }
      remove.onclick = async () => {
        if (remove.ariaExpanded === 'false') {
          remove.textContent = '确认移除'
          remove.ariaExpanded = 'true'
          remove.title = remove.ariaLabel = '移除记录和阅读位置，保留笔记'
          remove.focus({ preventScroll: true })
          return
        }
        remove.disabled = true
        try {
          await rpc({ action: 'removeVisit', key: r.key })
          const next = article.nextElementSibling || article.previousElementSibling
          if (!matchMedia('(prefers-reduced-motion:reduce)').matches)
            await article.animate([{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], {
              duration: 145,
              fill: 'forwards',
            }).finished
          all = all.filter((x) => x.key !== r.key)
          if (article.isConnected) {
            paint()
            const buttons = list.querySelectorAll<HTMLAnchorElement>('.visit-title')
            const index = next ? Math.min(idx, buttons.length - 1) : -1
            ;(buttons[index] || search).focus({ preventScroll: true })
          }
        } catch (e) {
          remove.disabled = false
          reset()
          toast(errorText(e), true)
        }
      }
      const title = make(article, 'a', 'visit-title', r.title)
      title.href = r.url
      title.target = '_blank'
      title.rel = 'noopener noreferrer'
      title.onclick = (e) => {
        e.preventDefault()
        void rpc({ action: 'openVisit', key: r.key }).catch((err) => toast(errorText(err), true))
      }
      const footer = make(article, 'div', 'visit-bottom')
      const track = make(footer, 'div', 'visit-progress')
      track.ariaHidden = 'true'
      make(track, 'div', '').style.width = r.percent + '%'
      make(footer, 'span', 'visit-percent', r.percent === 100 ? '已读完' : r.percent + '%')
      if (r.section && r.section !== r.title) make(footer, 'span', 'visit-heading', r.section)
      if (r.saved) {
        const saved = make(footer, 'button', 'visit-notes', r.saved + ' 条收藏')
        saved.onclick = () => showNotes(r.url)
      }
    }
    if (rows.length > limit)
      make(list, 'button', 'link', '显示更多').onclick = () => {
        limit += 30
        paint()
      }
  }
  async function load() {
    if (location.hash !== '#history') return
    const id = ++request
    try {
      const data = await rpc<{ remember: boolean; rows: ReadingRow[] }>({ action: 'history' })
      if (request !== id) return
      optIn.hidden = data.remember
      all = data.rows
      paint()
    } catch (e) {
      toast(errorText(e), true)
    }
  }
  filters.forEach(
    (b, i) =>
      (b.onclick = () => {
        filter = i
        limit = 30
        paint()
      }),
  )
  search.oninput = () => {
    limit = 30
    paint()
  }
  window.addEventListener('hashchange', load)
  window.addEventListener('focus', load)
  chrome.storage.onChanged.addListener((c, area) => {
    if (
      area === 'local' &&
      (c.notebook || c.settings || c.recentReadings) &&
      !list.contains(document.activeElement)
    )
      void load()
  })
  void load()
}
