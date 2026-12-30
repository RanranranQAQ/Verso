import { zoteroDialog } from './zotero-ui.ts'
import { readingHistory } from './history-ui.ts'
import { photoCard, observePhotos } from './photo-library.ts'
import { studyCards } from './review.ts'
import { Dropdown } from './dropdown.ts'
import { getNotes, exportNotes, type Note } from './notebook.ts'
import { rpc, errorText } from './shared.ts'
export function library(toast: (s: string, error?: boolean) => void) {
  const list = document.getElementById('entries')!
  const filter = document.getElementById('findNote') as HTMLInputElement
  const photos = observePhotos()
  const images = document.getElementById('imageNotes')!
  let imagesOnly = false
  images.onclick = () => {
    imagesOnly = !imagesOnly
    images.ariaPressed = String(imagesOnly)
    limit = 30
    paint()
  }
  let notes: Note[] = []
  let selectors: Dropdown[] = []
  const article = (n: Note) => n.url.split('#')[0]
  function filters() {
    if (!selectors.length) {
      selectors = ['byArticle', 'byTheme', 'byTag'].map((id) => new Dropdown(id))
      for (const menu of selectors)
        menu.onchange = () => {
          limit = 30
          paint()
        }
    }
    const articles = new Map(notes.map((n) => [article(n), n.title]))
    const sets = [
      Array.from(articles.keys()),
      [...new Set(notes.flatMap((n) => (n.theme ? [n.theme] : [])))],
      [...new Set(notes.flatMap((n) => n.tags || []))],
    ]
    selectors.forEach((menu, i) => {
      const values = sets[i]
      menu.setOptions(
        [
          { value: '', label: ['所有文章', '所有主题', '所有标签'][i] },
          ...values.map((v) => ({ value: v, label: i === 0 ? articles.get(v)! : v })),
        ],
        values.includes(menu.value) ? menu.value : '',
      )
    })
  }
  const matching = () =>
    notes
      .filter(
        (n) =>
          (!imagesOnly || n.kind === 'image') &&
          (!selectors[0]?.value || article(n) === selectors[0].value) &&
          (!selectors[1]?.value || n.theme === selectors[1].value) &&
          (!selectors[2]?.value || n.tags?.includes(selectors[2].value)),
      )
      .filter((n) =>
        [
          n.word,
          n.meaning,
          n.photo?.caption,
          n.url,
          n.example,
          n.translation,
          n.note,
          n.title,
          n.section,
          n.theme,
          ...(n.tags || []),
        ]
          .join(' ')
          .toLowerCase()
          .includes(filter.value.trim().toLowerCase()),
      )
  zoteroDialog(matching, toast)
  const resetReview = studyCards(matching, toast)
  let limit = 30
  let wanted = ''
  const fresh = async () => {
    notes = await getNotes()
    filters()
    if (wanted) {
      selectors.forEach((s, i) => (s.value = i === 0 ? wanted : ''))
      imagesOnly = false
      images.ariaPressed = 'false'
      filter.value = ''
      limit = 30
      wanted = ''
    }
    paint()
  }
  function paint() {
    photos.clear()
    list.replaceChildren()
    images.hidden = !imagesOnly && !notes.some((n) => n.photo)
    resetReview()
    const rows = matching()
    document.getElementById('bookCount')!.textContent = rows.length + ' 条'
    function make<K extends keyof HTMLElementTagNameMap>(parent: Element, tag: K, text = '', cls = '') {
      const el = document.createElement(tag)
      el.textContent = text
      el.className = cls
      parent.append(el)
      return el
    }
    if (!rows.length)
      make(
        list,
        'p',
        filter.value || notes.length || imagesOnly
          ? '没有符合条件的收藏'
          : '点划词、段落解释或图表卡片上的星形图标，即可收藏。',
        'muted',
      )
    for (const n of rows.slice(0, limit)) {
      const article = make(list, 'article', '', 'card')
      const head = make(article, 'div', '', 'row between')
      make(head, 'h2', n.word)
      const remove = make(head, 'button', '移除', 'link')
      remove.onclick = async () => {
        if (!confirm('移除这条收藏及其笔记？')) return
        await rpc({ action: 'deleteNote', id: n.id })
        await fresh()
      }
      if (n.photo) {
        article.classList.add('photo-note')
        photoCard(article, n, photos.observer)
      } else {
        make(article, 'p', n.meaning, 'gloss')
        if (n.example) make(article, 'blockquote', n.example)
        if (n.translation) make(article, 'p', n.translation, 'muted')
      }
      const source = make(article, 'div', '', 'source muted')
      if (/^https?:/.test(n.url)) {
        const a = make(source, 'a', n.title)
        a.target = '_blank'
        a.rel = 'noopener noreferrer'
        a.href = n.url
        a.onclick = (e) => {
          e.preventDefault()
          void rpc({ action: 'openNote', id: n.id }).catch((err) => toast(errorText(err), true))
        }
      } else make(source, 'span', n.title)
      source.append(
        ' · ' + [n.section, new Date(n.time).toLocaleString('zh-CN')].filter(Boolean).join(' · '),
      )
      const area = make(article, 'textarea')
      area.rows = 2
      area.maxLength = 8000
      area.value = n.note
      area.placeholder = '添加笔记…'
      area.ariaLabel = n.word + ' 的笔记'
      let timer = 0
      let sent = n.note
      const send = () => {
        clearTimeout(timer)
        if (sent === n.note) return
        sent = n.note
        void rpc({ action: 'note', id: n.id, note: sent }).catch((e) => {
          sent = ''
          toast(errorText(e), true)
        })
      }
      area.oninput = () => {
        clearTimeout(timer)
        n.note = area.value
        timer = window.setTimeout(send, 300)
      }
      area.onblur = send
      const controls = make(article, 'details', '', 'note-meta')
      const summary = make(controls, 'summary')
      const label = () => {
        summary.textContent =
          [n.theme, ...(n.tags || []).map((t) => '#' + t)].filter(Boolean).join('  ·  ') ||
          '添加主题和标签'
      }
      label()
      const fields = make(controls, 'div', '', 'noteFields')
      const theme = make(fields, 'input'),
        tags = make(fields, 'input')
      theme.ariaLabel = theme.placeholder = '主题'
      theme.value = n.theme || ''
      theme.maxLength = 60
      tags.ariaLabel = tags.placeholder = '标签，用逗号分隔'
      tags.maxLength = 500
      tags.value = n.tags?.join('，') || ''
      async function meta() {
        const change = { theme: theme.value, tags: tags.value.split(/[,，、]/) }
        try {
          const updated = await rpc<Note>({ action: 'metadata', id: n.id, change })
          n.theme = updated.theme
          n.tags = updated.tags
          filters()
          label()
        } catch (e) {
          toast(errorText(e), true)
        }
      }
      theme.onchange = tags.onchange = meta
      if (n.review)
        make(article, 'small', '下次复习 · ' + new Date(n.review.due).toLocaleString('zh-CN'), 'muted')
    }
    if (rows.length > limit)
      make(list, 'button', '显示更多').onclick = () => {
        limit += 30
        paint()
      }
  }
  filter.oninput = () => {
    limit = 30
    paint()
  }
  for (const format of ['md', 'anki', 'obsidian'] as const) {
    document.getElementById('export-' + format)!.onclick = () => {
      const rows = matching()
      if (!rows.length) return toast('没有可导出的收藏')
      const href = URL.createObjectURL(
        new Blob([exportNotes(rows, format)], { type: 'text/plain;charset=utf-8' }),
      )
      const a = document.createElement('a')
      a.href = href
      a.download =
        'Verso-' +
        format +
        '-' +
        new Date().toISOString().slice(0, 10) +
        (format === 'anki' ? '.tsv' : '.md')
      a.click()
      setTimeout(() => URL.revokeObjectURL(href), 10000)
    }
  }
  const update = () => {
    if (location.hash === '#book' && document.activeElement?.tagName !== 'TEXTAREA') void fresh()
  }
  window.addEventListener('hashchange', update)
  window.addEventListener('focus', update)
  chrome.storage.onChanged.addListener((c) => {
    if (
      c.notebook &&
      c.notebook.newValue instanceof Array &&
      (document.querySelector('dialog.zotero[open]') ||
        c.notebook.newValue.length !== notes.length ||
        c.notebook.newValue.some(
          (n: Note, i: number) =>
            n.kind === 'image' &&
            (n.id !== notes[i]?.id ||
              n.meaning !== notes[i]?.meaning ||
              n.translation !== notes[i]?.translation ||
              n.example !== notes[i]?.example),
        ))
    )
      update()
  })
  readingHistory(toast, (url) => {
    wanted = url
    location.hash = '#book'
  })
  update()
}
