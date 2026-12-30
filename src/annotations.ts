import { jumpToPhoto } from './photo-anchor.ts'
import { structureInk } from './language.ts'
import { paragraphPlace } from './local-key.ts'
import { colors, type Color, type Note } from './notebook.ts'
import { errorText, rpc } from './shared.ts'
import { layer } from './layer.ts'
const { add, icon } = globalThis.versoUI
const { visible, section } = globalThis.versoResearch
const palette = { amber: '#eead21', rose: '#f57093', mint: '#2aba91', blue: '#5998fa' }
const candidates = 'p,h1,h2,h3,h4,h5,h6,li,blockquote,figcaption,td,th,div:not(:has(p,div,li,article))'
function index(el: Element) {
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
  const positions: { node: Text; i: number }[] = []
  let text = ''
  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    if (!visible(node.parentElement!)) continue
    for (let i = 0; i < node.length; i++) {
      const s = /\s/.test(node.data[i]) ? ' ' : node.data[i]
      if (s === ' ' && text.endsWith(' ')) continue
      text += s
      positions.push({ node, i })
    }
  }
  function range(start: number, len: number) {
    const a = positions[start],
      b = positions[start + len - 1]
    if (!a || !b) return
    const r = new Range()
    r.setStart(a.node, a.i)
    r.setEnd(b.node, b.i + 1)
    return r
  }
  return { text, range }
}
export function locateNote(n: Note) {
  const excerpt = n.example.replace(/\s+/g, ' ').trim()
  const word = n.kind === 'paragraph' ? excerpt.slice(0, 70) : n.word.trim().replace(/\s+/g, ' ')
  if (!word) return
  let match: Range | undefined,
    best = 0,
    tie = false
  for (const el of document.querySelectorAll(candidates)) {
    if (
      !el.textContent?.includes(word.split(' ')[0]) ||
      !visible(el) ||
      el.matches('li:has(p),blockquote:has(p)')
    )
      continue
    const { text, range } = index(el)
    const exact = text.indexOf(excerpt)
    if (exact >= 0 && excerpt.length > word.length && n.kind === 'paragraph')
      return range(exact, excerpt.length)
    let start = -1
    while ((start = text.indexOf(word, start + 1)) !== -1) {
      const prefix = text.slice(0, start).trimEnd(),
        suffix = text.slice(start + word.length).trimStart()
      const i = excerpt.indexOf(word)
      const a = n.anchor?.prefix || excerpt.slice(0, Math.max(0, i)).trimEnd()
      const b = n.anchor?.suffix || excerpt.slice(Math.max(0, i + word.length)).trimStart()
      let score = 1
      for (const count of [8, 20, 60]) {
        if (a && prefix.endsWith(a.slice(-count))) score++
        if (b && suffix.startsWith(b.slice(0, count))) score++
      }
      if (exact >= 0 && start >= exact && start < exact + excerpt.length) score += 4
      if (n.section && section(el) === n.section) score += 2
      if (
        n.anchor?.place &&
        n.anchor.place === paragraphPlace(el) &&
        n.anchor.offset === start &&
        exact >= 0
      )
        score += 6
      if (score === best) tie = true
      if (score > best) {
        best = score
        tie = false
        match = range(start, word.length)
      }
    }
  }
  if (!tie && match) return match
  if (excerpt.length > 38) {
    const piece = excerpt.slice(-35)
    for (const el of document.querySelectorAll(candidates)) {
      if (!el.textContent?.includes(piece.split(' ')[1]) || !visible(el)) continue
      const { text, range } = index(el),
        at = text.lastIndexOf(piece)
      if (at >= 0) return range(at, piece.length)
    }
  }
}
function paint(color: Color, r: Range) {
  const key = 'verso-note-' + color
  const highlight = CSS.highlights.get(key) || new Highlight()
  highlight.priority = -2
  highlight.add(r)
  CSS.highlights.set(key, highlight)
}
export function annotate(range: Range) {
  const el = range.startContainer.parentElement?.closest(candidates)
  const word = range.toString().trim().replace(/\s+/g, ' ')
  if (!el || !word || !el.contains(range.endContainer) || word.length > 1500) return
  const { text } = index(el)
  const before = range.cloneRange()
  before.selectNodeContents(el)
  before.setEnd(range.startContainer, range.startOffset)
  const indexAt = text.indexOf(word, Math.max(0, before.toString().replace(/\s+/g, ' ').length - 1))
  const i = indexAt < 0 ? text.indexOf(word) : indexAt
  if (i < 0) return
  const anchor = {
    place: paragraphPlace(el),
    offset: i,
    prefix: text.slice(Math.max(0, i - 100), i),
    suffix: text.slice(i + word.length, i + word.length + 100),
  }
  const entry = { anchor, word, example: text, section: section(el) }
  const ui = layer(
    '高亮与批注',
    el,
    `.sample{overflow:auto;max-height:18vh;background:var(--wash);border-radius:10px;padding:10px;font:16px/1.55 Georgia,serif}
 .color{border-radius:50%;min-width:23px;min-height:23px;padding:0;margin:3px}
 .color[aria-pressed=true]{outline:1px solid var(--dim);outline-offset:3px}
 .primary{margin-left:auto}`,
    range.getBoundingClientRect(),
    352,
  )
  const { body } = ui
  const sample = add(body, 'div', word, 'sample')
  const field = add(body, 'textarea')
  field.rows = 2
  field.maxLength = 8000
  field.placeholder = '写下想法…'
  field.ariaLabel = '批注'
  const bar = add(body, 'div', '', 'actions')
  let color: Color = 'amber'
  const options = colors.map((value, i) => {
    const b = add(bar, 'button', '', 'color')
    b.ariaLabel = b.title = ['琥珀', '玫瑰', '薄荷', '湖蓝'][i]
    b.style.background = palette[value] + 'ad'
    b.onclick = () => {
      color = value
      options.forEach((x) => (x.ariaPressed = String(b === x)))
      sample.style.background = palette[value] + '35'
    }
    return b
  })
  options[0].click()
  const save = add(bar, 'button', '保存', 'primary')
  let existing: Note | undefined
  save.disabled = true
  void rpc<Note | undefined>({ action: 'marks', lookup: entry })
    .then((reply) => {
      existing = reply
      if (!existing || ui.signal.aborted) return
      if (!field.value) field.value = existing.note
      if (existing.color && color === 'amber') options[colors.indexOf(existing.color)]?.click()
    })
    .catch(() => {})
    .finally(() => {
      save.disabled = false
    })
  save.onclick = async () => {
    save.disabled = true
    try {
      await rpc({
        action: 'bookmark',
        entry: {
          kind: 'highlight',
          ...entry,
          id: existing?.id,
          color,
          meaning: '高亮摘录',
          note: field.value,
          title: document.title,
        },
      })
      getSelection()?.removeAllRanges()
      if (existing?.color) {
        const group = CSS.highlights.get('verso-note-' + existing.color)
        group?.forEach((r) => {
          if (
            r.startContainer === range.startContainer &&
            r.startOffset === range.startOffset &&
            r.endContainer === range.endContainer &&
            r.endOffset === range.endOffset
          )
            group.delete(r)
        })
      }
      paint(color, range)
      save.replaceChildren()
      icon(save, 'check')
      save.ariaLabel = '已保存'
      setTimeout(ui.close, 560)
    } catch (e) {
      save.disabled = false
      add(body, 'small', errorText(e))
    }
  }
  field.focus({ preventScroll: true })
}
export function annotations() {
  const style = new CSSStyleSheet()
  style.replaceSync(
    structureInk +
      colors
        .map((c) => '::highlight(verso-note-' + c + '){background-color:' + palette[c] + '60}')
        .join('') +
      '::highlight(verso-term),::highlight(verso-jump){background-color:#ecb84088;text-decoration:underline}',
  )
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, style]
  async function restore() {
    const value = await rpc<{ marks: Note[]; jump?: Note }>({ action: 'marks' }).catch(() => null)
    if (!value) return
    for (const c of colors) CSS.highlights.delete('verso-note-' + c)
    for (const n of value.marks) {
      const r = locateNote(n)
      if (r && n.color) paint(n.color, r)
    }
    if (value.jump) {
      const n = value.jump
      if (n.photo) {
        if (!(await jumpToPhoto(n.photo))) {
          const ui = layer('未能定位图片', document.body)
          add(ui.body, 'small', '原图可能已变动。保存的快照仍在「生词与笔记」中。')
          add(ui.body, 'div', n.photo.caption || n.word)
        }
        return true
      }
      const r = locateNote(n)
      if (!r) {
        const ui = layer('未能定位原文', document.body)
        add(ui.body, 'small', '页面内容可能已变动，原摘录已保留。')
        add(ui.body, 'div', n.example || n.word)
        return true
      }
      window.scrollBy({ top: r.getBoundingClientRect().top - innerHeight * 0.38, behavior: 'instant' })
      CSS.highlights.set('verso-jump', new Highlight(r))
      setTimeout(() => CSS.highlights.delete('verso-jump'), 2400)
      return true
    }
  }
  const jumped = restore().catch(() => false)
  chrome.runtime.onMessage.addListener((m) => {
    if (m.action === 'refreshMarks') void restore()
  })
  return jumped
}
