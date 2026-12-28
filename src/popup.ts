import { Dropdown } from './dropdown.ts'
import {
  connectionError,
  displayModel,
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
  $('connection').textContent = login ? '未连接 ChatGPT' : missing ? '待配置' : displayModel(s)
  $('connection').title = $('connection').textContent || ''
  $('connection').classList.toggle('warn', !!missing)
  $('manageUsage').hidden = s.engine !== 'chatgpt' || login || !state?.error?.includes('用量上限')
  toggle.textContent = login
    ? '连接 ChatGPT'
    : missing
      ? '配置模型'
      : active
        ? '恢复原文'
        : never
          ? '本站已禁止翻译'
          : '翻译此页'
  toggle.disabled = busy || (!missing && (blocked || never))
  policy.disabled = busy || blocked
  policy.value = s.rules[site] || 'manual'
  for (const mode of ['dual', 'only'])
    $(mode).setAttribute('aria-pressed', String((state?.mode || s.mode) === mode))
  $('activity').hidden = !active
  error(actionError || (active ? state?.error : ''))
  if (state && active) {
    const done = '已译 ' + state.translated.toLocaleString() + ' 段'
    $('status').textContent = state.pending ? (state.translated ? '翻译中，' + done : '翻译中…') : done
    $('tokens').textContent = state.tokens
      ? state.tokens.toLocaleString() + ' tokens'
      : state.hits
        ? '缓存命中 ' + state.hits.toLocaleString() + ' 段'
        : ''
    $('failure').hidden = !(state.failed || state.error)
    $('failed').textContent = state.failed ? state.failed.toLocaleString() + ' 段未完成' : '翻译未完成'
    paintMetrics()
  }
}
function paintMetrics() {
  if (!details.open || !state?.active) return
  const metrics = {
    首段: state.firstMs.toFixed(1),
    调用次数: state.requests.toLocaleString(),
    已扫描段数: state.scanned.toLocaleString(),
    缓存命中段数: state.hits.toLocaleString(),
    ...(state.repaired || state.retried
      ? {
          本地修复段数: (state.repaired || 0).toLocaleString(),
          自动补译段数: (state.retried || 0).toLocaleString(),
        }
      : {}),
    扫描: state.scanMs.toFixed(1),
    最长扫描片: state.maxScanMs.toFixed(1),
    提取: state.prepareMs.toFixed(1),
    渲染: state.renderMs.toFixed(1),
    读缓存: state.cacheMs.toFixed(1),
    模型请求: state.modelMs.toFixed(1),
    ...(state.usage
      ? {
          输入: state.usage.input.toLocaleString(),
          缓存输入: state.usage.cached.toLocaleString(),
          输出: state.usage.output.toLocaleString(),
          推理输出: state.usage.reasoning.toLocaleString(),
        }
      : {}),
  }
  $('timing').replaceChildren(
    ...Object.entries(metrics).map(([label, text]) => {
      const row = document.createElement('span')
      const value = document.createElement('strong')
      value.textContent = text
      row.append(label, value)
      return row
    }),
  )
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
$('options').onclick = () => void chrome.runtime.openOptionsPage()
details.ontoggle = paintMetrics
$('dual').onclick = () => void patch({ mode: 'dual' })
$('only').onclick = () => void patch({ mode: 'only' })
toggle.onclick = () => {
  if (connectionError(info.settings, info.key !== 'none')) void chrome.runtime.openOptionsPage()
  else void perform(() => rpc({ action: 'toggle', tab }))
}
$('retry').onclick = () => void perform(() => rpc({ action: 'retry', tab }))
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
  blocked = !site || /\.pdf(?:[?#]|$)/i.test(current.url || '')
  $('site').textContent = blocked ? '请切换到 HTML 网页' : site
  await refresh()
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
