import { keyLabel } from './shortcuts.ts'
import { duration, hitRate, tokenLabel } from './usage.ts'
import { Dropdown } from './dropdown.ts'
import {
  connectionError,
  modelName,
  effectiveEffort,
  errorText,
  needsLogin,
  rpc,
  siteFor,
  type PageState,
  type PublicInfo,
  type Settings,
} from './shared.ts'
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const toggle = $<HTMLButtonElement>('toggle')
const hold = $<HTMLInputElement>('hold')
const policy = new Dropdown(
  'policy',
  [
    { value: 'manual', label: '手动翻译' },
    { value: 'auto', label: '自动翻译' },
    { value: 'never', label: '禁止翻译' },
  ],
  'horizontal',
)
const details = $<HTMLDetailsElement>('metrics')
let tab: number
let site = ''
let state: PageState | undefined
let info: PublicInfo
let busy = false
let blocked = false
let pdfTab = false
$('pdf').onclick = () =>
  void chrome.tabs.create({
    url: chrome.runtime.getURL('pdf.html') + (pdfTab && site ? '?from=' + tab : ''),
  })
let actionError = ''

function error(message = '') {
  if ($('error').textContent === message) return
  $('error').textContent = message
  $('error').hidden = !message
}
function paint() {
  const { settings: s, key } = info
  const active = !!state?.active
  const missing = connectionError(s, key !== 'none')
  const login = needsLogin(s)
  const never = s.rules[site] === 'never'
  const level = s.engine === 'chatgpt' ? effectiveEffort(s) : ''
  const speed = s.speed === 'ultrafast' ? 'UltraFast' : s.speed === 'fast' ? 'Fast' : ''
  const badge = speed || (level && level[0].toUpperCase() + level.slice(1))
  $('modelLink').hidden = !!missing
  $('connection').textContent = modelName(s)
  $('modelEffort').hidden = !badge
  $('modelEffort').textContent = badge
  const description = [modelName(s), speed, level && '推理强度 ' + level, '管理模型连接']
    .filter(Boolean)
    .join(' · ')
  $('modelLink').title = description
  $('modelLink').setAttribute('aria-label', description)
  $('manageUsage').hidden = s.engine !== 'chatgpt' || login || !state?.error?.includes('用量上限')
  const globally = s.holdSites.includes('*')
  hold.checked = !never && !blocked && (globally || s.holdSites.includes(site))
  $<HTMLButtonElement>('desk').disabled = blocked || busy || never
  hold.disabled = busy || blocked || never || globally
  hold.title = globally
    ? '已在阅读偏好中全局开启，禁用翻译的网站除外'
    : '按住原文 0.55 秒翻译该段，再次长按收起'
  toggle.classList.toggle('restoring', active && !state?.single && !missing)
  $('toggleKey').hidden = !!missing || blocked || never || !$('toggleKey').textContent
  $('toggleLabel').textContent = login
    ? '连接 ChatGPT'
    : missing
      ? '配置模型'
      : active && !state?.single
        ? '恢复原文'
        : never
          ? '本站已禁止翻译'
          : '翻译此页'
  toggle.disabled = busy || (!missing && (blocked || never))
  if (pdfTab && !never) {
    $('toggleLabel').textContent = '在双语 PDF 阅读器中打开'
    toggle.disabled = false
  }
  policy.disabled = busy || blocked
  policy.value = s.rules[site] || 'manual'
  for (const mode of ['dual', 'only'])
    $(mode).setAttribute('aria-pressed', String((state?.mode || s.mode) === mode))
  if (!active && details.open && !details.classList.contains('closing')) fold()
  $('activity').hidden = !active
  error(actionError || (active ? state?.error : ''))
  if (state && active) {
    const done = '已译 ' + state.translated.toLocaleString() + ' 段'
    $('status').classList.toggle('pending', !!state.pending)
    $('status').textContent = state.pending ? (state.translated ? '翻译中，' + done : '翻译中…') : done
    $('tokens').textContent = tokenLabel(state)
    $('failure').hidden = !(state.failed || state.error)
    $('failed').textContent = state.failed ? state.failed.toLocaleString() + ' 段未完成' : '翻译未完成'
    paintMetrics()
  }
}
let timing = false
const summary = details.querySelector('summary')!
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches
let closeTimer = 0
function fold() {
  clearTimeout(closeTimer)
  const show = !details.open || details.classList.contains('closing')
  details.classList.toggle('closing', !show)
  summary.ariaExpanded = String(show)
  $('activity').classList.toggle('expanded', show)
  details.querySelector<HTMLElement>('.metric-fold')!.inert = !show
  if (show) {
    details.open = true
    paintMetrics()
  } else if (reduced()) details.open = false
  else
    closeTimer = window.setTimeout(() => {
      details.open = false
    }, 215)
}
summary.onclick = (e) => {
  e.preventDefault()
  fold()
}
for (const id of ['amount', 'latency']) {
  $(id).onclick = () => {
    if (timing === (id === 'latency')) return
    timing = !timing
    $('amount').ariaPressed = String(!timing)
    $('latency').ariaPressed = String(timing)
    paintMetrics()
    if (!reduced())
      $('timing').animate(
        [
          { opacity: 0.32, translate: timing ? '5px 0' : '-5px 0' },
          { opacity: 1, translate: '0 0' },
        ],
        { duration: 175, easing: 'ease-out' },
      )
  }
}
function paintMetrics() {
  if (!details.open || !state?.active) return
  const s = state
  $('firstTime').textContent = duration(s.firstMs)
  $('callCount').textContent = s.requests.toLocaleString()
  $('hitRate').textContent = hitRate(s)
  const hits = (s.cacheHits || 0).toLocaleString() + ' / ' + (s.lookups || 0).toLocaleString()
  $('hitRate').title = s.lookups ? '命中 ' + hits + ' 段' : '本次未读取译文缓存'
  const count = (value?: number) => (value === undefined ? '—' : value.toLocaleString())
  const fields: [string, string][] = timing
    ? [
        ['翻译用时', duration(s.busyMs || 0)],
        ['模型累计', duration(s.modelMs)],
        ['扫描', duration(s.scanMs)],
        ['最长扫描', duration(s.maxScanMs)],
        ['提取', duration(s.prepareMs)],
        ['渲染', duration(s.renderMs)],
        ['读缓存', duration(s.cacheMs)],
        ['命中段数', s.lookups ? hits : '—'],
      ]
    : [
        ['服务返回', count(s.tokens || undefined)],
        ['估算用量', count(s.estimated || undefined)],
        ...(s.estimated && !s.usage
          ? ([
              ['估算输入', count(s.estimatedInput)],
              ['估算输出', count(s.estimatedInput ? s.estimated - s.estimatedInput : undefined)],
            ] as [string, string][])
          : ([
              ['输入', count(s.usage?.input)],
              ['输出', count(s.usage?.output)],
            ] as [string, string][])),
        ['缓存输入', count(s.usage?.cached)],
        ['推理输出', count(s.usage?.reasoning)],
      ]
  const list = $('timing')
  while (list.childElementCount > fields.length) list.lastElementChild!.remove()
  for (const [i, [label, value]] of fields.entries()) {
    let row = list.children[i]
    if (!row) {
      row = document.createElement('span')
      row.append(document.createTextNode(label), document.createElement('strong'))
      list.append(row)
    }
    if (row.firstChild!.nodeValue !== label) row.firstChild!.nodeValue = label
    const el = row.lastElementChild!
    if (el.textContent !== value) el.textContent = value
  }
  const breakdown = [
    s.shared && '复用 ' + s.shared + ' 段',
    s.repaired && '修复 ' + s.repaired + ' 段',
    s.retried && '补译 ' + s.retried + ' 段',
  ]
    .filter(Boolean)
    .join('，')
  $('metricNote').textContent = timing
    ? breakdown || '翻译用时扣除空闲，模型耗时按请求累计。'
    : s.estimated
      ? '缺少用量的译文按字符估算 token，单独列出。'
      : s.tokens
        ? s.usage
          ? '单位为 token，输入和输出已包含对应子项。'
          : '单位为 token，服务仅返回用量总数。'
        : s.requests
          ? '尚无服务返回的用量。'
          : '本次没有发起模型请求。'
}
async function refresh() {
  info = await rpc<PublicInfo>({ action: 'info' })
  state = blocked ? undefined : await rpc<PageState>({ action: 'status', tab })
}
async function perform(task: () => Promise<unknown>) {
  if (busy) return
  busy = true
  actionError = ''
  error()
  try {
    await task()
  } catch (e) {
    actionError = errorText(e)
  } finally {
    busy = false
    await refresh()
    paint()
  }
}
const patch = (patch: Partial<Settings>) => perform(() => rpc({ action: 'save', patch, tab }))
$('desk').onclick = () =>
  void perform(async () => {
    await rpc({ action: 'desk', tab })
    window.close()
  })
$('options').onclick = () => void chrome.runtime.openOptionsPage()
$('modelLink').onclick = () =>
  void chrome.tabs.create({ url: chrome.runtime.getURL('options.html#connection') })
details.ontoggle = paintMetrics
$('dual').onclick = () => void patch({ mode: 'dual' })
$('only').onclick = () => void patch({ mode: 'only' })
toggle.onclick = () => {
  if (pdfTab) {
    $('pdf').click()
    return
  }
  if (connectionError(info.settings, info.key !== 'none')) void chrome.runtime.openOptionsPage()
  else void perform(() => rpc({ action: 'toggle', tab }))
}
$('retry').onclick = () => void perform(() => rpc({ action: 'retry', tab }))
hold.onchange = () =>
  void perform(async () => {
    const enabled = hold.checked
    if (enabled && !(await chrome.permissions.request({ origins: [site + '/*'] })))
      throw Error('未授权，仍保持原来的设置')
    await rpc({ action: 'holdSetting', site, enabled, tab })
  })
policy.onchange = () =>
  void perform(async () => {
    const rule = policy.value
    if (rule === 'auto') {
      if (connectionError(info.settings, info.key !== 'none'))
        throw Error(connectionError(info.settings, info.key !== 'none'))
      if (!(await chrome.permissions.request({ origins: [site + '/*'] })))
        throw Error('未授权，仍保持原来的规则')
    }
    await rpc({ action: 'rule', site, rule, tab })
  })
async function boot() {
  const [current] = await chrome.tabs.query({ active: true, currentWindow: true })
  tab = current.id!
  site = siteFor(current.url)
  pdfTab = /\.pdf(?:[?#]|$)/i.test(current.url || '')
  blocked = !site || pdfTab
  $('site').textContent = pdfTab ? 'PDF 文档' : blocked ? '请切换到网页' : new URL(site).hostname
  $('site').title = site
  await refresh()
  const assigned = (await chrome.commands?.getAll())?.find((c) => c.name === 'toggle')?.shortcut
  const local = info.settings.shortcuts?.toggle
  const shortcut = local ?? assigned
  if (shortcut) {
    $('toggleKey').textContent = keyLabel(shortcut)
    if (local) $('toggleKey').title = '仅在已启用 Verso 的阅读页生效'
  }
  paint()
  window.setInterval(async () => {
    if (busy || !state?.active) return
    const updated = await rpc<PageState>({ action: 'status', tab })
    if (!busy) {
      state = updated
      paint()
    }
  }, 700)
}
void boot().catch((e) => error(errorText(e)))
