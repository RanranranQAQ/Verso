import {
  Zotero,
  noteBody,
  noteHTML,
  suggestQuery,
  exactMatch,
  endpoint,
  batchSize,
  type Paper,
  type Draft,
  type Receipts,
} from './zotero.ts'
import { getNotes, type Note } from './notebook.ts'
import { errorText } from './shared.ts'

function add<K extends keyof HTMLElementTagNameMap>(el: Element, tag: K, cls = '', text = '') {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  el.append(node)
  return node
}
function icon(el: Element, path: string) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const p = document.createElementNS(svg.namespaceURI, 'path')
  p.setAttribute('d', path)
  svg.append(p)
  el.append(svg)
}
const next = 'm9 6 6 6-6 6'
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
function option(list: HTMLElement, title: string, subtitle: string, run: () => void, match = false) {
  const btn = add(list, 'button', 'z-choice')
  const text = add(btn, 'span', 'grow')
  add(text, 'strong', '', title)
  if (subtitle) add(text, 'small', '', subtitle)
  if (match) add(btn, 'span', 'z-badge', '匹配')
  icon(btn, next)
  btn.onclick = run
  return btn
}
function previewRow(list: HTMLElement, d: Draft) {
  const row = add(list, 'div', 'z-row')
  const head = add(row, 'div', 'z-line')
  const input = add(head, 'input')
  input.type = 'checkbox'
  input.ariaLabel = '同步 ' + d.body.title
  input.checked = d.state === 'new' || d.state === 'update'
  input.disabled = !input.checked
  const toggle = add(head, 'button', 'z-expand')
  toggle.ariaExpanded = 'false'
  add(toggle, 'span', 'z-kind', d.body.type.split(' · ')[0])
  add(toggle, 'strong', 'grow', d.body.title)
  add(
    toggle,
    'span',
    'z-state ' + d.state,
    { same: '已同步', conflict: '有冲突', new: '新增', update: '更新' }[d.state],
  )
  icon(toggle, 'm6 9 6 6 6-6')
  const frame = add(row, 'div', 'z-frame')
  frame.inert = true
  const box = add(frame, 'div', 'z-body')
  toggle.onclick = () => {
    frame.inert = !frame.inert
    toggle.ariaExpanded = String(!frame.inert)
    if (!box.childElementCount) {
      const pad = add(box, 'div', 'z-pad')
      if (d.body.type.includes(' · ')) add(pad, 'small', '', d.body.type)

      for (const [label, value] of d.body.fields) {
        add(pad, 'small', '', label)
        add(pad, 'p', '', value)
      }
      if (d.body.url) add(pad, 'small', 'z-source', d.body.url)
    }
  }
  return input
}
export function zoteroDialog(matching: () => Note[], toast: (s: string) => void) {
  const open = document.getElementById('toZotero')!
  let client: Zotero | undefined
  let connecting: Zotero | undefined
  open.onclick = () => {
    const notes = matching()
    if (!notes.length && !client) return toast('没有可以同步的收藏')
    const groups = new Map<string, Note[]>()
    for (const n of notes) {
      const page = n.url.split('#')[0] || n.title
      if (!groups.has(page)) groups.set(page, [])
      groups.get(page)!.push(n)
    }
    const modal = add(document.body, 'dialog', 'zotero')
    modal.ariaLabel = '同步到 Zotero'
    const head = add(modal, 'div', 'z-head')
    const back = add(head, 'button', 'icon')
    back.ariaLabel = '返回'
    icon(back, 'm14 5-7 7 7 7')
    const title = add(head, 'h2', 'grow')
    const disconnect = add(head, 'button', 'link', '断开')
    const close = add(head, 'button', 'icon')
    close.ariaLabel = '关闭'
    icon(close, 'M6 6l12 12M6 18 18 6')
    const pane = add(modal, 'div', 'z-pane')
    const main = add(pane, 'div', 'z-main')
    const message = add(modal, 'div', 'z-message')
    message.role = 'status'
    const foot = add(modal, 'div', 'z-foot')
    let busy = false,
      writing = false,
      closing = false
    function dismiss() {
      if (writing || closing) return
      closing = true
      if (busy) {
        client?.stop()
        connecting?.stop()
        connecting = undefined
      }
      modal.classList.add('closing')
      if (reduced()) modal.close()
      else window.setTimeout(() => modal.close(), 160)
    }
    modal.onclose = () => {
      modal.remove()
      open.focus({ preventScroll: true })
    }
    modal.oncancel = (e) => {
      e.preventDefault()
      dismiss()
    }
    close.onclick = dismiss
    modal.onclick = (e) => {
      if (e.target !== modal) return
      const r = modal.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom)
        dismiss()
    }
    disconnect.onclick = () => {
      if (busy) return
      client?.stop()
      client = undefined
      connect()
    }
    function show(label: string, prev?: () => void) {
      const start = modal.getBoundingClientRect().height
      title.textContent = label
      back.hidden = !prev
      back.onclick = prev || null
      disconnect.hidden = !client
      disconnect.title = client ? '断开 ' + client.name : ''
      main.replaceChildren()
      message.textContent = ''
      foot.replaceChildren()
      pane.scrollTop = 0
      requestAnimationFrame(() => {
        if (!modal.open || closing) return
        if (!reduced()) {
          main.animate(
            [
              { opacity: 0.15, translate: '0 5px' },
              { opacity: 1, translate: '0 0' },
            ],
            { duration: 180, easing: 'ease-out' },
          )
          const height = modal.getBoundingClientRect().height
          if (start && Math.abs(height - start) > 1)
            modal.animate([{ height: start + 'px' }, { height: height + 'px' }], {
              duration: 210,
              easing: 'cubic-bezier(.2,.7,.2,1)',
            })
        }
        ;(main.querySelector<HTMLElement>('[autofocus],input:enabled,button:enabled') || close).focus({
          preventScroll: true,
        })
      })
    }
    async function run(label: string, fn: () => Promise<void>, write = false) {
      if (busy || closing) return
      busy = true
      writing = write
      close.disabled = write
      back.disabled = disconnect.disabled = true
      foot.inert = main.inert = true
      modal.ariaBusy = 'true'
      message.textContent = label
      try {
        await fn()
        if (message.textContent === label) message.textContent = ''
      } catch (e) {
        message.textContent = errorText(e)
      } finally {
        modal.ariaBusy = 'false'
        writing = busy = false
        close.disabled = back.disabled = disconnect.disabled = false
        foot.inert = main.inert = false
      }
    }
    function connect() {
      show('连接 Zotero')
      add(main, 'p', 'z-intro', '将收藏同步为个人文献库中的子笔记。关闭设置页时，Verso 会忘记密钥。')
      const key = add(main, 'input', 'z-key')
      key.type = 'password'
      key.autocomplete = 'off'
      key.ariaLabel = 'Zotero API 密钥'
      key.placeholder = 'Zotero API 密钥'
      key.spellcheck = false
      add(main, 'p', 'muted', '需要读取个人文献库、访问笔记和写入权限。无需文件或群组权限。')
      const link = add(foot, 'a', 'grow', '创建专用密钥')
      link.href = 'https://www.zotero.org/settings/keys/new'
      link.target = '_blank'
      link.rel = 'noopener noreferrer'
      const btn = add(foot, 'button', 'primary', '连接')
      btn.disabled = true
      key.oninput = () => (btn.disabled = !key.value.trim())
      key.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) btn.click()
      }
      btn.onclick = () =>
        void run('正在核对权限…', async () => {
          const granted = await chrome.permissions.request({ origins: [endpoint + '/*'] })
          if (closing) return
          if (!granted) throw Error('需要允许访问 api.zotero.org 才能连接。')
          const account = (connecting = new Zotero(key.value))
          key.value = ''
          btn.disabled = true
          try {
            await account.connect()
          } finally {
            if (connecting === account) connecting = undefined
          }
          if (closing) return
          client = account
          sources()
        })
    }
    function sources() {
      if (!groups.size) {
        show('同步到 Zotero')
        add(main, 'p', 'muted', '没有可以同步的收藏。')
        add(foot, 'span', 'muted', '个人文献库 · ' + client!.name)
        return
      }
      if (groups.size === 1) return find(notes)
      show('选择来源文章')
      const filter = add(main, 'input', 'z-query')
      filter.type = 'search'
      filter.placeholder = filter.ariaLabel = '搜索当前列表中的文章'
      const list = add(main, 'div', 'z-list')
      const render = () => {
        list.replaceChildren()
        for (const [url, set] of groups) {
          if (!(set[0].title + ' ' + url).toLowerCase().includes(filter.value.toLowerCase().trim()))
            continue
          const host = /^https?:/.test(url) ? new URL(url).hostname : ''
          option(list, set[0].title, [host, set.length + ' 条收藏'].filter(Boolean).join(' · '), () =>
            find(set),
          )
        }
        if (!list.childElementCount) add(list, 'p', 'muted', '没有符合条件的文章')
      }
      filter.oninput = render
      render()
      add(foot, 'span', 'muted', '个人文献库 · ' + client!.name)
    }
    function find(set: Note[], cache?: { q: string; items: Paper[] }) {
      show('匹配 Zotero 文献', groups.size > 1 ? sources : undefined)
      add(main, 'p', 'z-caption', set[0].title + ' · ' + set.length + ' 条收藏')
      const line = add(main, 'div', 'row')
      const query = add(line, 'input', 'z-query grow')
      query.placeholder = query.ariaLabel = '题名、作者或 DOI'
      query.type = 'search'
      query.value = cache?.q ?? suggestQuery(set[0])
      const search = add(line, 'button', 'primary', '搜索')
      const list = add(main, 'div', 'z-list')
      const results = (q: string, items: Paper[]) => {
        list.replaceChildren()
        if (!items.length) add(list, 'p', 'muted', '没有找到文献，试试缩短题名或输入作者。')
        for (const p of items)
          option(
            list,
            p.title,
            p.details,
            () => load(set, p, 0, () => find(set, { q, items })),
            exactMatch(p, q),
          )
        if (items.length === 50) add(list, 'p', 'muted', '仅展示前 50 项，请缩小搜索范围。')
      }
      if (cache) results(cache.q, cache.items)
      query.oninput = () => {
        list.replaceChildren()
        message.textContent = ''
      }
      query.onkeydown = (e) => {
        if (e.key === 'Enter' && !e.isComposing) search.click()
      }
      search.onclick = () =>
        void run('正在搜索个人文献库…', async () => {
          const q = query.value.trim()
          results(q, await client!.search(q))
          if (!closing)
            requestAnimationFrame(() => list.querySelector('button')?.focus({ preventScroll: true }))
        })
      add(foot, 'span', 'muted', '个人文献库 · ' + client!.name + '　仅搜索框中的内容会用于检索。')
    }
    function load(set: Note[], paper: Paper, offset: number, prev: () => void) {
      void run('正在核对已有笔记…', async () => {
        const drafts = await client!.preview(
          paper,
          set.slice(offset, offset + batchSize),
          async (keys) => (await chrome.storage.local.get(keys)) as Receipts,
        )
        if (closing) return
        show('同步预览', prev)
        add(main, 'p', 'z-caption', '写入 ' + client!.name + ' 的个人文献库')
        add(main, 'h3', 'z-paper', paper.title)
        if (paper.details) add(main, 'small', 'z-detail', paper.details)
        const tools = add(main, 'div', 'z-tools')
        const label = add(tools, 'label', 'grow')
        const all = add(label, 'input')
        all.type = 'checkbox'
        label.append('全选')
        if (set.length > batchSize) {
          const last = add(tools, 'button', 'icon')
          icon(last, 'm15 6-6 6 6 6')
          last.ariaLabel = '上一批'
          last.disabled = !offset
          last.onclick = () => load(set, paper, offset - batchSize, prev)
          add(tools, 'small', '', offset + 1 + '–' + (offset + drafts.length) + ' / ' + set.length)
          const more = add(tools, 'button', 'icon')
          more.ariaLabel = '下一批'
          icon(more, next)
          more.disabled = offset + batchSize >= set.length
          more.onclick = () => load(set, paper, offset + batchSize, prev)
        }
        const list = add(main, 'div', 'z-preview')
        const inputs = drafts.map((d) => previewRow(list, d))
        const selected = () => drafts.filter((_, i) => inputs[i].checked && !inputs[i].disabled)

        if (drafts.some((d) => d.state === 'conflict'))
          add(main, 'p', 'notice', '远端笔记已修改、移除或归属不明，已跳过。')
        const hint = add(
          foot,
          'span',
          'muted grow',
          drafts.some((d) => d.body.type === '图表')
            ? '仅同步文字，图片保留在本机。'
            : '每条收藏对应一条子笔记。',
        )
        const save = add(foot, 'button', 'primary')
        function count() {
          const eligible = inputs.filter((el) => !el.disabled).length
          const n = selected().length
          save.disabled = !n
          save.textContent = eligible ? '同步 ' + n + ' 条' : '没有待同步项'
          all.checked = n > 0 && n === eligible
          all.indeterminate = n > 0 && n < eligible
          all.disabled = !eligible
        }
        count()
        all.onchange = () => {
          for (const input of inputs) if (!input.disabled) input.checked = all.checked
          count()
        }
        for (const input of inputs) input.onchange = count
        save.onclick = () =>
          void run(
            '正在写入选中的笔记…',
            async () => {
              const batch = selected()
              const current = new Map((await getNotes()).map((n) => [n.id, n]))
              if (
                batch.some(
                  (d) => !current.has(d.id) || noteHTML(noteBody(current.get(d.id)!)) !== d.html,
                )
              )
                throw Error('本机笔记已变更，请关闭后重新预览。')
              let receipts: Receipts = {}
              try {
                receipts = await client!.write(paper, batch)
                if (Object.keys(receipts).length) await chrome.storage.local.set(receipts)
              } catch (e) {
                save.textContent = '重新核对'
                save.onclick = () => load(set, paper, offset, prev)
                list.inert = tools.inert = true
                throw e
              }
              const total = Object.keys(receipts).length
              hint.textContent = '已同步 ' + total + ' 条'
              for (const [i, d] of drafts.entries()) {
                if (!receipts[client!.receiptKey(paper.key, d.key)]) continue
                inputs[i].checked = false
                inputs[i].disabled = true
                const status = inputs[i].parentElement!.querySelector<HTMLElement>('.z-state')!
                status.className = 'z-state same'
                status.textContent = '已同步'
              }
              count()
              if (total < batch.length) {
                list.inert = tools.inert = true
                save.textContent = '重新核对'
                save.onclick = () => load(set, paper, offset, prev)
                throw Error('有 ' + (batch.length - total) + ' 条未确认写入，请重新核对。')
              }
              if (!inputs.some((i) => !i.disabled)) {
                save.disabled = false
                const more = offset + batchSize < set.length
                save.textContent = more ? '下一批' : '完成'
                save.onclick = more ? () => load(set, paper, offset + batchSize, prev) : dismiss
                save.classList.add('z-success')
              }
              requestAnimationFrame(() => save.focus())
            },
            true,
          )
      })
    }
    if (client) sources()
    else connect()
    modal.showModal()
  }
}
