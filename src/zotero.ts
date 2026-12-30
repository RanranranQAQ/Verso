import type { Note } from './notebook.ts'

export const endpoint = 'https://api.zotero.org'
export type Paper = { key: string; title: string; details: string; doi: string; version: number }
type Item = {
  key: string
  version: number
  meta?: { creatorSummary?: string; parsedDate?: string }
  data: {
    itemType: string
    title?: string
    DOI?: string
    note?: string
    parentItem?: string
    deleted?: number
  }
}
type Receipt = { id: string; local: string; remote: string }
export type Receipts = Record<string, Receipt>
export type Draft = {
  key: string
  id: string
  body: ReturnType<typeof noteBody>
  html: string
  version: number
  state: 'new' | 'update' | 'conflict' | 'same'
}
export const batchSize = 50
const validKey = /^[23456789A-NP-Z]{8}$/
function doi(value: string) {
  return value.match(/\b10\.\d{4,9}\/[^?#\s]+/i)?.[0].toLowerCase() || ''
}
export function suggestQuery(n: Note) {
  const id = doi(n.url) || doi(n.title)
  if (id) return id
  if (n.title === n.url) return ''
  return n.title
    .replace(/^\s*\[(?:arXiv:)?\d{4}\.\d{4,5}(?:v\d+)?\]\s*/i, '')
    .replace(/\s+[|–—-]\s+(arXiv.*|OpenReview|ScienceDirect|PubMed)$/i, '')
    .trim()
    .slice(0, 180)
}
const normalize = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, '')
export function exactMatch(p: Paper, q: string) {
  return doi(q) ? doi(q) === p.doi : !!normalize(q) && normalize(q) === normalize(p.title)
}
function plainURL(raw: string) {
  try {
    const link = new URL(raw)
    if (/^https?:$/.test(link.protocol) && !link.username && !link.password) {
      link.hash = ''
      link.search = ''
      return link.href
    }
  } catch {}
  return ''
}
// The preview and the remote note are built from the same fields. Never parse page text as HTML.
export function noteBody(n: Note) {
  const color = n.color && { amber: '琥珀', rose: '玫瑰', blue: '湖蓝', mint: '薄荷' }[n.color]
  const type =
    n.kind === 'image'
      ? '图表'
      : n.kind === 'paragraph'
        ? '段落'
        : n.kind === 'highlight'
          ? '高亮' + (color ? ' · ' + color : '')
          : '生词'
  const title =
    n.kind === 'image' || n.kind === 'paragraph' ? n.word.replace(/^(?:图表|段落) · /, '') : n.word
  const fields = [
    ['图注', n.photo?.caption],
    ['原文', n.example !== title ? n.example : ''],
    ['译文', n.translation],
    [
      n.kind === 'image' || n.kind === 'paragraph' ? '解读' : '释义',
      n.kind === 'highlight' && n.meaning === '高亮摘录' ? '' : n.meaning,
    ],
    ['笔记', n.note],
    ['主题与标签', [n.theme, ...(n.tags || [])].filter(Boolean).join(' · ')],
    ['来源', [n.title === n.url ? '' : n.title, n.section].filter(Boolean).join(' · ')],
  ].filter(([, v]) => v) as [string, string][]
  return { type, title, fields, url: plainURL(n.url) }
}
function escape(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replace(/\r?\n/g, '<br/>')
}
export function noteHTML({ type, title, fields, url }: ReturnType<typeof noteBody>) {
  return (
    '<h3>' +
    escape(title) +
    '</h3><p>' +
    escape(type) +
    '</p>' +
    fields.map(([k, v]) => '<p><strong>' + escape(k) + '</strong><br/>' + escape(v) + '</p>').join('') +
    (url ? '<p><a href="' + escape(url) + '">' + escape(url) + '</a></p>' : '')
  )
}
async function digest(value: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return new Uint8Array(bytes)
}
async function fingerprint(value: string) {
  return [...(await digest(value))].map((x) => x.toString(16).padStart(2, '0')).join('')
}
// Stable per account, parent and note. Version 0 makes a create fail if the key already exists.
async function itemKey(owner: number, parent: string, id: string) {
  const bytes = await digest(JSON.stringify(['verso', owner, parent, id]))
  return Array.from(bytes.slice(0, 8), (x) => '23456789ABCDEFGHIJKLMNPQRSTUVWXYZ'[x % 33]).join('')
}
function itemVersion(it: Item) {
  return Number.isSafeInteger(it.version) && it.version > 0 && validKey.test(it.key)
}
export class Zotero {
  private secret: string
  private cancel = new AbortController()
  private user = 0
  name = ''
  private until = 0
  constructor(secret: string) {
    this.secret = secret.trim()
  }
  stop() {
    this.cancel.abort()
    this.cancel = new AbortController()
  }
  private async request(path: string, body?: unknown) {
    if (!/^[A-Za-z0-9_-]{8,128}$/.test(this.secret)) throw Error('请检查 Zotero 密钥。')
    if (this.until > Date.now())
      throw Error('请在 ' + Math.ceil((this.until - Date.now()) / 1000) + ' 秒后重试。')
    const headers: Record<string, string> = { 'Zotero-API-Version': '3', 'Zotero-API-Key': this.secret }
    if (body) headers['Content-Type'] = 'application/json'
    let res: Response
    try {
      res = await fetch(endpoint + path, {
        method: body ? 'POST' : 'GET',
        headers,
        body: body ? JSON.stringify(body) : undefined,
        credentials: 'omit',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([this.cancel.signal, AbortSignal.timeout(20000)]),
      })
    } catch {
      throw Error(body ? '暂时无法确认写入结果，请重新预览。' : '无法连接 Zotero，请检查网络后重试。')
    }
    const delay = Number(res.headers.get('Backoff') || res.headers.get('Retry-After'))
    if (delay > 0) this.until = Date.now() + delay * 1000
    if (res.status === 403 || res.status === 401) throw Error('密钥无效或权限不足，请重新连接。')
    if (res.status === 429 || res.status === 503) throw Error('Zotero 繁忙，请稍后重试。')
    if (res.status === 404 || res.status === 412) throw Error('文献库已变化，请重新匹配。')
    if (!res.ok) throw Error('Zotero 请求失败（' + res.status + '）。')
    try {
      return await res.json()
    } catch {
      throw Error('Zotero 返回异常，请重新预览。')
    }
  }
  async connect() {
    const info = await this.request('/keys/current')
    const access = info?.access?.user
    if (
      !Number.isSafeInteger(info?.userID) ||
      info.userID <= 0 ||
      !access?.library ||
      !access.notes ||
      !access.write
    )
      throw Error('需要个人文献库的读取、笔记访问和写入权限。')
    this.user = info.userID
    this.name = String(info.username || info.userID)
  }
  private get items() {
    if (!this.user) throw Error('请先连接 Zotero。')
    return '/users/' + this.user + '/items'
  }
  private async list(path: string): Promise<Item[]> {
    const data = await this.request(this.items + path)
    if (!Array.isArray(data) || !data.every((it) => it?.data && itemVersion(it)))
      throw Error('无法核对 Zotero 条目。')
    return data
  }
  async search(input: string) {
    const q = doi(input) || input.trim()
    if (!q) throw Error('请输入题名、作者或 DOI。')
    const params = new URLSearchParams({
      q,
      qmode: doi(q) ? 'everything' : 'titleCreatorYear',
      limit: '50',
    })
    const items = await this.list('/top?' + params)
    return items
      .filter(
        ({ data: d }) =>
          d.title && !d.deleted && !['note', 'attachment', 'annotation'].includes(d.itemType),
      )
      .map(({ data, meta, key, version }): Paper => ({
        key,
        version,
        title: data.title!,
        doi: doi(data.DOI || ''),
        details: [meta?.creatorSummary, meta?.parsedDate?.slice(0, 4), data.DOI]
          .filter(Boolean)
          .join(' · '),
      }))
      .sort((a, b) => Number(exactMatch(b, q)) - Number(exactMatch(a, q)))
  }
  receiptKey(parent: string, key: string) {
    return 'zotero:' + this.user + ':' + parent + ':' + key
  }
  async preview(
    paper: Paper,
    notes: Note[],
    receipts: (keys: string[]) => Promise<Receipts>,
  ): Promise<Draft[]> {
    if (!notes.length || notes.length > batchSize || !validKey.test(paper.key))
      throw Error('请选择文献和笔记。')
    const keys = await Promise.all(notes.map((n) => itemKey(this.user, paper.key, n.id)))
    if (new Set(keys).size !== keys.length) throw Error('存在重复的笔记标识，无法同步。')
    const saved = await receipts(keys.map((key) => this.receiptKey(paper.key, key)))
    const entries = await this.list('?itemKey=' + keys.join(',') + '&limit=50&includeTrashed=1')
    return Promise.all(
      notes.map(async (n, i): Promise<Draft> => {
        const key = keys[i],
          body = noteBody(n),
          html = noteHTML(body),
          old = saved[this.receiptKey(paper.key, key)]
        const found = entries.find((it) => it.key === key)
        const draft = { key, id: n.id, body, html, version: found?.version || 0 }
        if (!found) return { ...draft, state: old ? 'conflict' : 'new' }
        const { data } = found
        if (
          data.deleted ||
          data.itemType !== 'note' ||
          data.parentItem !== paper.key ||
          typeof data.note !== 'string' ||
          (old && old.id !== n.id)
        )
          return { ...draft, state: 'conflict' }
        if (data.note === html) return { ...draft, state: 'same' }
        if (!old || old.remote !== (await fingerprint(data.note))) return { ...draft, state: 'conflict' }
        return { ...draft, state: old.local === (await fingerprint(html)) ? 'same' : 'update' }
      }),
    )
  }
  async write(paper: Paper, drafts: Draft[]) {
    if (
      !drafts.length ||
      drafts.length > batchSize ||
      new Set(drafts.map((d) => d.key)).size !== drafts.length
    )
      throw Error('请重新勾选笔记。')
    const payload = await Promise.all(
      drafts.map(async (d) => {
        if (
          (d.state !== 'new' && d.state !== 'update') ||
          (d.state === 'new') !== (d.version === 0) ||
          d.key !== (await itemKey(this.user, paper.key, d.id))
        )
          throw Error('请重新预览笔记。')
        return d.version
          ? { key: d.key, version: d.version, note: d.html }
          : {
              itemType: 'note',
              key: d.key,
              version: 0,
              parentItem: paper.key,
              note: d.html,
              tags: [],
              collections: [],
              relations: {},
            }
      }),
    )
    const parent = await this.request(this.items + '/' + paper.key)
    if (
      parent?.key !== paper.key ||
      parent.version !== paper.version ||
      parent.data?.deleted ||
      parent.data?.title !== paper.title
    )
      throw Error('文献已变更，请返回重新匹配。')
    const result = await this.request(this.items, payload)
    const saved: Receipts = {}
    // Some v3 responses contain only keys. Accept those only after reading back the child.
    const keys = drafts.flatMap((d, i) =>
      !result?.successful?.[i] && (result?.success?.[i] === d.key || result?.unchanged?.[i] === d.key)
        ? [d.key]
        : [],
    )
    const confirmed = keys.length ? await this.list('?itemKey=' + keys.join(',') + '&limit=50') : []

    for (const [i, d] of drafts.entries()) {
      const item: Item | undefined =
        result?.successful?.[i] || confirmed.find((it) => it.key === d.key && it.data.note === d.html)
      if (
        item?.key !== d.key ||
        item.data?.parentItem !== paper.key ||
        item.data.itemType !== 'note' ||
        typeof item.data.note !== 'string'
      )
        continue
      saved[this.receiptKey(paper.key, d.key)] = {
        id: d.id,
        local: await fingerprint(d.html),
        remote: await fingerprint(item.data.note),
      }
    }
    return saved
  }
}
