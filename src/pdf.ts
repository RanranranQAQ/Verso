import { formulaDescription } from './formula-data.ts'
import { Dropdown } from './dropdown.ts'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import { layout, graphics, protectedLine, type Region, type Run } from './pdf-layout.ts'
import { errorText, rpc, siteFor, type BatchReply, type Term } from './shared.ts'
import { termPattern } from './terms.ts'

const { add, loading, prose, icon } = globalThis.versoUI
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const file = $<HTMLInputElement>('file'),
  index = $<HTMLInputElement>('index'),
  columns = new Dropdown('layout', [
    { value: 'auto', label: '自动分栏' },
    { value: 'one', label: '单栏' },
    { value: 'two', label: '双栏' },
  ])
const paper = $('paper'),
  rows = $('rows'),
  original = $('facsimile'),
  message = $('message')
const resource = (file: string) => chrome.runtime.getURL('pdfjs/' + file)
type Config = { connectionVersion: number; size: number; terms: Term[] }
type Part = {
  id: number
  el: HTMLElement
  dest: HTMLElement
  text: string
  parts: string[]
  first: string[]
  busy?: boolean
}
let pdf: PDFDocumentProxy | undefined,
  config: Config,
  docId = '',
  pageNumber = 0,
  serial = 0,
  enabled = false,
  run = ''
let originalMode = false
let tasks: Part[] = []
let observer: IntersectionObserver | undefined
const loader = async () => {
  const path = resource('pdf.min.mjs')
  const lib: typeof import('pdfjs-dist') = await import(path)
  lib.GlobalWorkerOptions.workerSrc = resource('pdf.worker.min.mjs')
  return lib
}
function cancel() {
  if (run) void rpc({ action: 'cancel', run }).catch(() => {})
  observer?.disconnect()
  tasks = []
  run = crypto.randomUUID()
  return ++serial
}
function fail(e: unknown) {
  message.textContent = errorText(e)
}
async function load(bytes: ArrayBuffer, name: string) {
  const job = cancel()
  message.textContent = '正在解析 PDF…'
  const previous = pdf
  pdf = undefined
  if (previous) void previous.loadingTask.destroy()
  original.hidden = paper.hidden = true
  $('welcome').hidden = false
  document.querySelector<HTMLElement>('.controls')!.hidden = true
  const lib = await loader()
  const fingerprint =
    'pdf:' +
    Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), (x) =>
      x.toString(16).padStart(2, '0'),
    ).join('')
  const task = lib.getDocument({
    data: bytes,
    cMapUrl: resource('cmaps/'),
    cMapPacked: true,
    standardFontDataUrl: resource('standard_fonts/'),
    wasmUrl: resource('wasm/'),
    useWasm: false,
    disableWorkerRendering: true,
    useWorkerFetch: false,
  })
  task.onPassword = () => {
    if (job === serial) message.textContent = '请先用 PDF 阅读软件解锁文档，再打开副本。'
    void task.destroy()
  }
  const doc = await task.promise
  if (job !== serial) {
    await doc.loadingTask.destroy()
    return
  }
  docId = fingerprint
  config = await rpc({ action: 'pdfOpen', id: docId })
  if (job !== serial) {
    await doc.loadingTask.destroy()
    return
  }
  pdf = doc
  enabled = false
  originalMode = false
  $('translate').textContent = '开启双语'
  $('name').textContent = name
  document.title = name + ' · Verso'
  $('welcome').hidden = true
  document.querySelector<HTMLElement>('.controls')!.hidden = false
  $('pages').textContent = '/ ' + pdf.numPages
  index.max = String(pdf.numPages)
  await show(1)
}
function button(el: HTMLElement, label: string, fn: (b: HTMLButtonElement) => Promise<void>) {
  const b = document.createElement('button')
  b.textContent = label
  b.onclick = () => {
    b.disabled = true
    fn(b)
      .catch(fail)
      .finally(() => (b.disabled = false))
  }
  el.append(b)
  return b
}
function explanation(el: HTMLElement, text: string, formula = false) {
  const label = formula ? '解释公式' : '解释'
  let note: HTMLElement | undefined
  let cached = ''
  let failed = false
  const trigger = button(el, label, async (b) => {
    if (note && !failed) {
      note.remove()
      note = undefined
      b.textContent = label
      b.ariaExpanded = 'false'
      return
    }
    failed = false
    note?.remove()
    note = add(el, 'aside')
    const title = add(note, 'strong')
    icon(title, 'book')
    title.append(formula ? '公式解读' : '段落解读')
    const body = add(note, 'div')
    body.role = 'status'
    b.ariaExpanded = 'true'
    b.textContent = '收起解释'
    const currentRun = run
    if (!cached) {
      loading(body, 2)
      try {
        const result = await globalThis.versoResearch.stream<{ text: string }>(
          formula
            ? { action: 'selection', kind: 'formula', text, run }
            : { action: 'explain', text, connectionVersion: config.connectionVersion, run },
          (s) => {
            if (run === currentRun && body.isConnected)
              globalThis.versoResearch.ink(body, formula ? formulaDescription(s) : s)
          },
        )
        if (run !== currentRun || !el.isConnected) {
          note.remove()
          note = undefined
          b.ariaExpanded = 'false'
          b.textContent = label
          return
        }
        cached = formula ? formulaDescription(result.text) : result.text
      } catch (e) {
        prose(body, errorText(e))
        b.textContent = '重试'
        failed = true
        return
      }
    }
    prose(body, cached)
  })
  trigger.className = 'explain'
  trigger.ariaExpanded = 'false'
}
function picture(region: Region, canvas: HTMLCanvasElement, scale: number) {
  const figure = document.createElement('figure')
  figure.className = region.kind
  const source = document.createElement('canvas')
  const pad = 4
  const x = Math.max(0, region.x - pad),
    y = Math.max(0, region.y - pad)
  source.width = Math.ceil((region.w + pad * 2) * scale)
  source.height = Math.ceil((region.h + pad * 2) * scale)
  source.getContext('2d')!.drawImage(canvas, -x * scale, -y * scale)
  source.style.width = Math.max(72, (region.w + pad * 2) * 1.45) + 'px'
  const box = document.createElement('div')
  box.className = 'selectable'
  box.append(source)
  figure.append(box)
  if (region.kind === 'math') {
    const text = document.createElement('span')
    text.dataset.tex = region.text
    text.textContent = region.text
    box.append(text)
    explanation(figure, region.text, true)
  }
  rows.append(figure)
}
function passage(region: Region, seen: Set<string>, pattern: RegExp | null) {
  const el = document.createElement('div')
  el.className = 'pair'
  el.dataset.column = String(region.column)
  const p = document.createElement('p')
  const dest = document.createElement('div')
  dest.className = 'translated'
  dest.lang = 'zh-CN'
  p.lang = 'en'
  const { body, parts } = protectedLine(region.text)
  for (const part of body.split(/(⟦C\d+⟧)/)) {
    const id = part.match(/^⟦C(\d+)⟧$/)?.[1]
    if (!id) p.append(part)
    else {
      const span = document.createElement('span')
      span.textContent = parts[Number(id) - 1] || ''
      if (/[=≈≤≥$]/.test(span.textContent)) span.dataset.tex = span.textContent
      p.append(span)
    }
  }
  el.append(p, dest)
  const first: string[] = []
  for (const m of pattern ? body.matchAll(pattern) : []) {
    const k = m[0].toLowerCase()
    if (!seen.has(k)) {
      first.push(k)
      seen.add(k)
    }
  }
  if (/[a-z]{2}/i.test(body.replace(/⟦C\d+⟧/g, ''))) {
    tasks.push({ id: tasks.length + 1, text: body, el, dest, parts, first })
    explanation(el, body.replace(/⟦C\d+⟧/g, '[略]'))
  } else dest.textContent = region.text
  rows.append(el)
}
function translate() {
  const current = run
  const pending = new Set<Part>()
  let busy = false
  const pump = async () => {
    if (!enabled || busy || run !== current || !pending.size || document.hidden) return
    busy = true
    let size = 0
    const parts: Part[] = []
    for (const t of pending) {
      if (parts.length >= config.size || size + t.text.length > 8000) break
      size += t.text.length
      pending.delete(t)
      t.el.classList.add('pending')
      t.busy = true
      parts.push(t)
    }
    if (!parts.length) {
      busy = false
      return
    }
    try {
      const render = (t: Part, text: string, final = false) => {
        const restored = text.replace(/⟦C(\d+)⟧/g, (_, i) => t.parts[Number(i) - 1] || '')
        globalThis.versoResearch.ink(t.dest, restored, true, final)
      }
      const result = await globalThis.versoResearch.stream<BatchReply>(
        {
          action: 'batch',
          connectionVersion: config.connectionVersion,
          run,
          title: 'PDF',
          blocks: parts.map(({ id, text, first }) => ({ id, text, first })),
        },
        (s, id) => {
          const t = parts.find((t) => t.id === id)
          if (t && run === current) render(t, s)
        },
      )
      if (run !== current) return
      for (const t of parts) {
        const text = result.translations.find((x) => x.id === t.id)?.text
        if (text) {
          render(t, text, true)
          observer?.unobserve(t.el)
        }
      }
      if (result.error) throw Error(result.error)
    } catch (e) {
      if (run === current) fail(e)
    } finally {
      busy = false
      for (const t of parts) {
        t.el.classList.remove('pending')
        t.busy = false
        if (t.dest.ariaBusy === 'true') {
          t.dest.replaceChildren()
          t.dest.ariaBusy = 'false'
        }
        if (run === current && !t.dest.textContent) {
          observer?.unobserve(t.el)
          button(t.dest, '重试', async () => {
            t.dest.replaceChildren()
            message.textContent = ''
            pending.add(t)
            await pump()
          })
        }
      }
      if (run === current && pending.size) void pump()
    }
  }
  const byEl = new Map(tasks.map((t) => [t.el, t]))
  observer?.disconnect()
  observer = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        const t = byEl.get(e.target as HTMLElement)
        if (!t || t.busy || t.dest.textContent) continue
        if (e.isIntersecting) pending.add(t)
        else pending.delete(t)
      }
      void pump()
    },
    { rootMargin: '360px 0px' },
  )
  for (const t of tasks) if (!t.dest.textContent) observer.observe(t.el)
  document.onvisibilitychange = () => void pump()
}
async function show(number: number) {
  if (!pdf) return
  const job = cancel()
  pageNumber = Math.max(1, Math.min(pdf.numPages, Math.round(number) || 1))
  index.value = String(pageNumber)
  $<HTMLButtonElement>('prev').disabled = pageNumber === 1
  $<HTMLButtonElement>('next').disabled = pageNumber === pdf.numPages
  message.textContent = '正在读取第 ' + pageNumber + ' 页…'
  const page = await pdf.getPage(pageNumber)
  const viewport = page.getViewport({ scale: 1 })
  const { width, height } = viewport
  const scale = Math.min(2.2, 3000 / Math.max(width, height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(width * scale)
  canvas.height = Math.ceil(height * scale)
  const [content] = await Promise.all([
    page.getTextContent(),
    page.render({ canvas, viewport: page.getViewport({ scale }) }).promise,
  ])
  if (job !== serial) return
  const runs: Run[] = []
  for (const item of content.items) {
    if (!('str' in item) || !item.str.trim()) continue
    const [x, y] = viewport.convertToViewportPoint(item.transform[4], item.transform[5])
    const h = Math.max(1, item.height)
    if (x >= -1 && y >= 0 && x <= width && y <= height && item.width > 0)
      runs.push({ x, y: y - h * 0.8, w: Math.min(width, item.width), h, text: item.str })
  }
  const small = document.createElement('canvas')
  const ratio = Math.min(1, 1300 / Math.max(width, height))
  small.width = Math.ceil(width * ratio)
  small.height = Math.ceil(height * ratio)
  const ctx = small.getContext('2d')!
  ctx.drawImage(canvas, 0, 0, small.width, small.height)
  const boxes = graphics(
    ctx.getImageData(0, 0, small.width, small.height).data,
    small.width,
    small.height,
    runs.map((r) => ({ ...r, x: r.x * ratio, y: r.y * ratio, w: r.w * ratio, h: r.h * ratio })),
  ).map((b) => ({ x: b.x / ratio, y: b.y / ratio, w: b.w / ratio, h: b.h / ratio }))
  const ordered = layout(runs, width, boxes, columns.value)
  const pattern = termPattern(config.terms.filter((t) => t.bilingual).map((t) => t.source))
  const seen = new Set<string>()
  if (pattern) {
    for (let n = 1; n < pageNumber && job === serial; n++) {
      const previous = await pdf.getPage(n)
      const text = (await previous.getTextContent()).items
        .flatMap((i) => ('str' in i ? [i.str] : []))
        .join(' ')
      for (const hit of text.matchAll(pattern)) seen.add(hit[0].toLowerCase())
      if (seen.size === config.terms.filter((t) => t.bilingual).length) break
    }
    if (job !== serial) return
  }
  const keepOriginal = originalMode
  original.replaceChildren(canvas)
  rows.replaceChildren()
  for (const r of ordered) {
    if (r.kind === 'prose') passage(r, seen, pattern)
    else picture(r, canvas, scale)
  }
  original.hidden = !keepOriginal && !!runs.length
  paper.hidden = !original.hidden
  $('original').textContent = original.hidden ? '查看原版' : '双语排版'
  $<HTMLButtonElement>('original').disabled = !runs.length
  message.textContent = !runs.length
    ? '本页没有可提取的文字，已显示原版。暂不支持扫描件 OCR。'
    : (ordered.some((r) => r.column) ? '双栏 · 先左后右' : '单栏') + '  ·  第 ' + pageNumber + ' 页'
  window.scrollTo(0, 0)
  if (enabled) translate()
  page.cleanup()
}
$('prev').onclick = () => void show(pageNumber - 1).catch(fail)
$('next').onclick = () => void show(pageNumber + 1).catch(fail)
index.onchange = () => void show(index.valueAsNumber).catch(fail)
columns.onchange = () => void show(pageNumber).catch(fail)
$('original').onclick = () => {
  paper.hidden = !paper.hidden
  original.hidden = !paper.hidden
  originalMode = !original.hidden
  $('original').textContent = original.hidden ? '查看原版' : '双语排版'
}
$('translate').onclick = async () => {
  enabled = !enabled
  $('translate').textContent = enabled ? '暂停翻译' : '开启双语'
  if (enabled) {
    if (!original.hidden && rows.childElementCount) $('original').click()
    try {
      config = await rpc({ action: 'pdfOpen', id: docId })
      translate()
    } catch (e) {
      fail(e)
    }
  } else observer?.disconnect()
}
chrome.storage.onChanged.addListener(async (change, area) => {
  if (!pdf || !change.settings || area !== 'local') return
  try {
    const current = run
    const next = await rpc<Config>({ action: 'pdfOpen', id: docId })
    if (current !== run) return
    const changed = next.connectionVersion !== config.connectionVersion
    const prior = config.terms
    config = next
    if (changed) {
      enabled = false
      $('translate').textContent = '开启双语'
      observer?.disconnect()
      return
    }
    if (JSON.stringify(prior) !== JSON.stringify(next.terms)) {
      const updated = new Set(
        [...prior, ...next.terms]
          .filter(
            (t) =>
              !prior.some(
                (p) => p.source === t.source && p.target === t.target && p.bilingual === t.bilingual,
              ) ||
              !next.terms.some(
                (p) => p.source === t.source && p.target === t.target && p.bilingual === t.bilingual,
              ),
          )
          .map((t) => t.source),
      )
      const pattern = termPattern([...updated])
      if (!pattern) return
      const seen = new Set<string>()
      for (const t of tasks) {
        const matches = [...t.text.matchAll(pattern)]
        if (!matches.length) continue
        t.first = t.first.filter((k) => ![...updated].some((word) => word.toLowerCase() === k))
        for (const match of matches) {
          const word = match[0].toLowerCase()
          if (
            !seen.has(word) &&
            next.terms.some((x) => x.source.toLowerCase() === word && x.bilingual)
          ) {
            t.first.push(word)
            seen.add(word)
          }
        }
        t.dest.replaceChildren()
      }
      if (enabled) translate()
    }
  } catch (e) {
    fail(e)
  }
})
const browse = () => file.click()
$('open').onclick = browse
$('browse').onclick = browse
function read(f?: File) {
  if (!f) return
  if (!/\.pdf$/i.test(f.name) && f.type !== 'application/pdf') return fail(Error('请打开 PDF 文件'))
  void f
    .arrayBuffer()
    .then((data) => load(data, f.name))
    .catch(fail)
}
file.onchange = () => {
  read(file.files?.[0])
  file.value = ''
}
window.ondragover = (e) => e.preventDefault()
window.ondrop = (e) => {
  e.preventDefault()
  read(e.dataTransfer?.files[0])
}
window.onpagehide = () => cancel()
const from = Number(new URLSearchParams(location.search).get('from'))
async function openTab() {
  const { url } = await chrome.tabs.get(from)
  if (!url || !siteFor(url) || !/\.pdf(?:[?#]|$)/i.test(url)) throw Error()
  const settings = (await chrome.storage.local.get('settings')).settings as {
    rules?: Record<string, string>
  }
  if (settings?.rules?.[siteFor(url)] === 'never') throw Error()
  const response = await fetch(url, {
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    redirect: 'error',
  })
  if (!response.ok) throw Error()
  const bytes = await response.arrayBuffer()
  if (!new TextDecoder().decode(bytes.slice(0, 1024)).includes('%PDF-')) throw Error()
  await load(bytes, decodeURIComponent(new URL(url).pathname.split('/').at(-1) || 'PDF'))
}
if (from)
  void openTab().catch(() => fail(Error('无法直接读取该网页的 PDF。请先下载文档，再选择本地文件。')))
