import { shortcutEditor } from './shortcut-editor.ts'
import { WordHover, wordStyle } from './word-hover.ts'
import { typography } from './preference.ts'
import { library } from './library.ts'
import { PairedHover, hoverStyle } from './hover.ts'
import { Dropdown } from './dropdown.ts'
import { accountRequest, type Account } from './chatgpt.ts'
import { apiPermission, normalizeBase, checkKey } from './api.ts'
import {
  rpc,
  errorText,
  DEFAULT_MODEL,
  presetEffort,
  effectiveEffort,
  DEFAULT_EFFORT,
  type Model,
  DEFAULT_STYLE,
  type Term,
  type PublicInfo,
  type Settings,
} from './shared.ts'
const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const input = (id: string) => $<HTMLInputElement>(id)
const engine = new Dropdown('engine', [
  { value: 'chatgpt', label: 'ChatGPT 订阅' },
  { value: 'api', label: 'API' },
])
const mode = new Dropdown('mode', [
  { value: 'dual', label: '双语对照' },
  { value: 'only', label: '仅译文' },
])
const figureGesture = new Dropdown('figureGesture', [
  { value: 'shift', label: 'Shift + 拖拽' },
  { value: 'direct', label: '直接拖拽' },
])
const appearance = new Dropdown('appearance', [
  { value: 'line', label: '侧边线' },
  { value: 'tint', label: '浅色背景' },
  { value: 'plain', label: '跟随正文' },
])
let timer: number
function toast(text: string, bad = false) {
  clearTimeout(timer)
  $('toast').classList.toggle('bad', bad)
  $('toast').textContent = text
  $('toast').hidden = false
  timer = window.setTimeout(() => ($('toast').hidden = true), 3500)
}
function success(id: string, label: string) {
  const button = $<HTMLButtonElement>(id)
  const previous = button.ariaLabel
  button.ariaLabel = label
  button.classList.add('done')
  window.setTimeout(() => {
    button.ariaLabel = previous
    button.classList.remove('done')
  }, 1200)
}
function bind(id: string, handler: () => Promise<void>) {
  const button = $<HTMLButtonElement>(id)
  button.onclick = async () => {
    button.disabled = true
    try {
      await handler()
    } catch (e) {
      toast(errorText(e), true)
    } finally {
      button.disabled = false
    }
  }
}
function moveMarker() {
  const active = document.querySelector<HTMLElement>('nav .active')
  const marker = document.querySelector<HTMLElement>('.nav-track')
  if (!active || !marker) return
  marker.style.transform = 'translate(' + active.offsetLeft + 'px,' + active.offsetTop + 'px)'
  marker.style.width = active.offsetWidth + 'px'
  marker.style.height = active.offsetHeight + 'px'
}
window.addEventListener('resize', moveMarker)
document.fonts.ready.then(moveMarker)
function navigate() {
  const target = ['#reading', '#terms', '#book', '#history', '#sites'].includes(location.hash)
    ? location.hash
    : '#connection'
  document.querySelectorAll('nav a').forEach((a) => {
    const current = a.getAttribute('href') === (target === '#history' ? '#book' : target)
    a.classList.toggle('active', current)
    if (current) a.setAttribute('aria-current', 'page')
    else a.removeAttribute('aria-current')
  })
  moveMarker()
  document.querySelectorAll('section').forEach((s) => (s.hidden = '#' + s.id !== target))
  window.scrollTo(0, 0)
  if (target === '#reading') preview()
  else {
    sampleHover?.stop()
    sampleHover = undefined
  }
}
const previewStyle = new CSSStyleSheet()
previewStyle.replaceSync(hoverStyle + wordStyle)
document.adoptedStyleSheets = [...document.adoptedStyleSheets, previewStyle]
let sampleHover: PairedHover | undefined
window.addEventListener('hashchange', navigate)
navigate()
function preview() {
  const only = mode.value === 'only'
  $('original').hidden = only
  $('example').className = only ? '' : appearance.value
  $('hoverHint').textContent = only
    ? '切换到双语对照后生效。'
    : '悬停联动词语和句子，点击锁定，再点或按 Esc 解除。'
  sampleHover?.stop()
  sampleHover =
    !$('reading').hidden && !only && input('hover').checked
      ? new PairedHover(new Map([[$('readingSample'), $('example')]]), new WordHover(undefined, false))
      : undefined
}
function addTerm(term?: Term) {
  const row = document.createElement('div')
  row.className = 'grid'
  const source = document.createElement('input')
  const target = document.createElement('input')
  source.maxLength = target.maxLength = 120
  source.placeholder = '英文术语'
  source.spellcheck = false
  target.placeholder = '保留原文'
  source.ariaLabel = '原词或短语'
  target.ariaLabel = '指定译法'
  source.value = term?.source || ''
  target.value = term?.target || ''
  const remove = document.createElement('button')
  remove.textContent = '×'
  remove.className = 'icon'
  remove.title = '删除术语'
  remove.onclick = () => row.remove()
  const both = document.createElement('button')
  both.title = '首次出现时同时显示英文'
  both.className = 'term-mode'
  both.ariaPressed = String(!!term?.bilingual)
  const sync = () => {
    both.textContent = !target.value.trim()
      ? '保留英文'
      : both.ariaPressed === 'true'
        ? '首次双语'
        : '指定译法'
  }
  both.onclick = () => {
    if (!target.value.trim()) {
      target.focus()
      return
    }
    both.ariaPressed = String(both.ariaPressed !== 'true')
    sync()
  }
  target.oninput = sync
  sync()
  row.append(source, target, both, remove)
  if (term?.scope) {
    row.dataset.scope = term.scope
    const scope = document.createElement('small')
    scope.textContent = term.scope
      .replace(/^article:/, '仅此文章 · ')
      .replace(/^site:/, '仅此网站 · ')
      .replace(/^pdf:(.{12}).*/, '仅此 PDF · $1')
    scope.title = scope.textContent
    row.append(scope)
  }
  $('rows').append(row)
  if (!term) source.focus()
}
function readTerms() {
  const terms: Term[] = []
  const seen = new Set<string>()
  for (const row of $('rows').children) {
    const [a, b] = row.querySelectorAll('input')
    const source = a.value.trim()
    const target = b.value.trim()
    if (!source && !target) continue
    if (!source || /[⟦⟧]/.test(source + target)) throw Error('请填写原词，并避开保留符号 ⟦ ⟧')
    const scope = row.getAttribute('data-scope')
    const bilingual = !!target && row.querySelector('.term-mode')?.ariaPressed === 'true'
    const key = JSON.stringify([scope, source.toLowerCase()])
    if (seen.has(key)) throw Error('重复术语 “' + source + '”')
    seen.add(key)
    terms.push({ source, target, ...(scope && { scope }), ...(bilingual && { bilingual }) })
  }
  if (terms.length > 500) throw Error('当前支持最多 500 条术语')
  return terms
}
function showRules(settings: Settings) {
  $('rules').replaceChildren()
  for (const [site, rule] of Object.entries(settings.rules)) {
    const row = document.createElement('div')
    row.className = 'row'
    const title = document.createElement('span')
    title.className = 'grow'
    title.textContent = site
    const policy = document.createElement('span')
    policy.className = 'pill' + (rule === 'never' ? ' warn' : '')
    policy.textContent = rule === 'never' ? '禁止翻译' : '自动翻译'
    const remove = document.createElement('button')
    remove.className = 'link'
    remove.textContent = '移除'
    remove.onclick = async () => {
      try {
        await rpc({ action: 'rule', site, rule: 'manual' })
        showRules((await rpc<PublicInfo>({ action: 'info' })).settings)
        toast('已恢复手动翻译')
      } catch (e) {
        toast(errorText(e), true)
      }
    }
    row.append(title, policy, remove)
    $('rules').append(row)
  }
  if (!$('rules').childElementCount) {
    const empty = document.createElement('p')
    empty.className = 'muted'
    empty.textContent = '暂无规则，所有网站均需手动开启翻译。'
    $('rules').append(empty)
  }
}

function feedback(id: string, text = '', bad = false) {
  $(id).textContent = text
  $(id).classList.toggle('danger', bad)
}

function setupSubscription(settings: Settings, save: (patch: Partial<Settings>) => Promise<void>) {
  const picker = new Dropdown('account')
  const model = new Dropdown('chatgptModel')
  const effort = new Dropdown('effort')
  let profiles: Account[] = []
  let models: Model[] = []
  let detected = false
  let pending: AbortController | undefined
  let busy = false
  const current = () => profiles.find((a) => a.id === picker.value)
  const tell = (message = '', bad = false) => feedback('accountResult', message, bad)
  const modelLabel = (id: string) => (id === DEFAULT_MODEL ? 'GPT-6.3-Astra' : id)
  const effortLabel = (level: string) =>
    level === 'xhigh' ? 'XHigh' : level.charAt(0).toUpperCase() + level.slice(1)
  const speeds = $<HTMLFieldSetElement>('speed')
  const tools = $<HTMLButtonElement>('accountTools')
  function more(open: boolean) {
    tools.ariaExpanded = String(open)
    const panel = $('accountMore')
    if (panel.hidden === !open) return
    panel.hidden = !open
    panel.inert = !open
  }
  tools.onclick = () => {
    const open = $('accountMore').hidden
    if (!open && profiles.some((profile) => profile.id === settings.chatgptAccount)) {
      picker.value = settings.chatgptAccount
      tell()
      paint()
    }
    more(open)
  }
  speeds.onchange = () => {
    const speed = speeds.querySelector<HTMLInputElement>(':checked')!.value as Settings['speed']
    const levels = models.find((m) => m.id === settings.chatgptModel)?.efforts || []
    void run(() => save({ speed, speedEffort: presetEffort(speed, levels) }))
  }
  function paintModel() {
    speeds.hidden = true
    if (detected && settings.chatgptAccount && picker.value !== settings.chatgptAccount) {
      model.setOptions([], '', '切换账号后获取')
      effort.setOptions([], '', '模型默认')
      effort.disabled = model.disabled = true
      feedback('modelStatus', '上次选择的账号仍在使用中。')
      return
    }
    const selected = models.find((m) => m.id === settings.chatgptModel)
    const prompt = !models.length
      ? modelLabel(settings.chatgptModel) || '暂无可用模型'
      : '请选择翻译模型'
    model.setOptions(
      models.map((m) => ({ value: m.id, label: m.name === m.id ? modelLabel(m.id) : m.name })),
      selected?.id ?? '',
      prompt,
    )
    model.disabled = busy || !models.length
    const levels = selected?.efforts ?? []
    const choices = levels.map((value) => ({ value, label: effortLabel(value) }))
    if (!selected?.defaultEffort || !levels.includes(settings.effort)) {
      choices.unshift({
        value: '',
        label: !models.length && settings.effort ? effortLabel(settings.effort) : '模型默认',
      })
    }
    const actual = effectiveEffort(settings)
    effort.setOptions(choices, levels.includes(actual) ? actual : '')
    effort.disabled = busy || !levels.length || settings.speed !== 'normal'
    speeds.hidden = !selected
    speeds.disabled = busy
    if (!busy)
      speeds.querySelector<HTMLInputElement>('input[value="' + settings.speed + '"]')!.checked = true
    const detail = settings.speedEffort
      ? '使用 ' + effortLabel(settings.speedEffort) + '，'
      : '模型无更低档，保留原强度，'
    $('speedHint').textContent =
      settings.speed === 'normal'
        ? '按所选推理强度翻译，首批最多 10 段。'
        : detail +
          '首批最多 ' +
          (settings.speed === 'fast' ? '5' : '2') +
          ' 段。小批次可能增加请求次数。'

    const status = !models.length
      ? !settings.chatgptAccount
        ? '登录后显示该账号可用的模型和推理强度。'
        : ''
      : !selected
        ? '请选择此账号可用的翻译模型。'
        : !levels.length
          ? '该模型未提供推理强度选项，将使用模型默认值。'
          : ''
    feedback('modelStatus', status)
  }
  function paint() {
    const profile = current()
    const state = profile?.state
    const signedIn = !!profile && state !== 'signedOut'
    const active = signedIn && profile?.id === settings.chatgptAccount
    const ready = active && state === 'ready' && !!settings.chatgptModel
    const email = $('accountEmail')
    email.textContent = profile?.email || ''
    email.hidden = !signedIn || !profile?.email
    tools.hidden = !detected || !profiles.length || !!pending
    tools.disabled = busy
    if (!detected || !profiles.length) more(false)
    else if (!signedIn && !pending) more(true)
    $('accountPicker').hidden = !profiles.length
    $('accountPanel').hidden = !detected
    $('assistantSetup').hidden = detected
    $('accountState').classList.toggle('connected', ready && !pending)
    $('accountState').textContent = pending
      ? '等待授权'
      : !detected
        ? busy
          ? '正在检测'
          : '需要连接助手'
        : state === 'noPlan'
          ? '待授权'
          : state === 'unavailable'
            ? '暂无模型'
            : ready
              ? '使用中'
              : signedIn
                ? '已登录'
                : '未登录'
    $('accountGuide').textContent = pending
      ? '请在新标签页完成登录和授权，然后返回此页。'
      : state === 'noPlan'
        ? '请再次授权，允许 Verso 使用你的 ChatGPT 套餐。'
        : state === 'unavailable'
          ? '此账号暂时没有可选模型，请切换账号或刷新模型。'
          : active
            ? ready
              ? ''
              : '请选择可用模型以开始翻译。'
            : signedIn
              ? '点击「使用此账号」后，将更新下方的模型列表。'
              : '在 OpenAI 页面选择账号并授权，使用你的 ChatGPT 套餐翻译。'
    $('login').hidden = !!pending || (signedIn && state !== 'noPlan')
    $('cancelLogin').hidden = !pending
    $('activate').hidden = !signedIn || active || state === 'noPlan' || !!pending
    $('checkAccount').hidden = !active || state === 'noPlan' || !!pending
    $('logout').hidden = !signedIn || !!pending
    $('reconnect').hidden = !signedIn || state === 'noPlan' || !!pending
    $('managePlan').hidden = !signedIn || !!pending
    picker.disabled = engine.disabled = busy
    for (const id of ['activate', 'checkAccount', 'logout', 'login', 'reconnect', 'detect'])
      $<HTMLButtonElement>(id).disabled = busy
    paintModel()
  }
  function showProfiles(list: Account[], selected = settings.chatgptAccount) {
    if (!list.some((a) => a.id === settings.chatgptAccount && a.state === 'ready')) models = []
    profiles = list
    detected = true
    picker.setOptions(
      [
        ...list.map((a, i) => ({
          value: a.id,
          label: (a.email || 'ChatGPT') + (list.length > 1 ? ' (' + (i + 1) + ')' : ''),
        })),
        { value: '', label: '添加其他账号或工作区' },
      ],
      list.some((a) => a.id === selected) ? selected : list[0]?.id || '',
    )
    paint()
  }
  async function run(job: () => Promise<void>) {
    if (busy) return
    busy = true
    tell()
    paint()
    try {
      await job()
    } catch (e) {
      tell(errorText(e), !pending?.signal.aborted)
    } finally {
      pending = undefined
      busy = false
      paint()
    }
  }
  async function refresh(login = false) {
    if (login) pending = new AbortController()
    else tell('正在获取模型列表…')
    paint()
    let reply
    try {
      reply = await accountRequest(
        login ? 'signIn' : 'checkAccount',
        picker.value || undefined,
        pending?.signal,
      )
    } catch (error) {
      // Authorization can finish before a catalog request fails. Allow a
      // refresh on that account instead of creating another registration.
      if (!pending?.signal.aborted) {
        const local = await accountRequest('accounts').catch(() => undefined)
        if (local) {
          const added = local.accounts.find((a) => !profiles.some((old) => old.id === a.id))
          showProfiles(local.accounts, added?.id || picker.value)
        }
      }
      throw error
    }
    showProfiles(reply.accounts, reply.account)
    const account = current()
    if (!account || account.state !== 'ready' || !reply.models?.length) {
      if (account?.id === settings.chatgptAccount && settings.chatgptModel) {
        models = []
        await save({ chatgptModel: '', effort: '', speedEffort: '' })
      }
      tell()
      return
    }
    const same = account.id === settings.chatgptAccount
    const wanted = same && settings.chatgptModel ? settings.chatgptModel : DEFAULT_MODEL
    const match = reply.models.find((m) => m.id === wanted)
    const chatgptModel = match?.id ?? ''
    const nextEffort =
      match && same && match.efforts.includes(settings.effort)
        ? settings.effort
        : (match?.defaultEffort ?? '')
    const speedEffort = presetEffort(settings.speed, match?.efforts || [])
    if (
      !same ||
      chatgptModel !== settings.chatgptModel ||
      nextEffort !== settings.effort ||
      speedEffort !== settings.speedEffort
    )
      await save({ chatgptAccount: account.id, chatgptModel, effort: nextEffort, speedEffort })
    models = reply.models
    more(false)
    tell()
    if (login && !(await chrome.storage.local.get('planWelcome')).planWelcome) {
      $<HTMLDialogElement>('welcome').showModal()
      await chrome.storage.local.set({ planWelcome: true })
    }
  }
  function detect() {
    return run(async () => {
      let reply
      try {
        reply = await accountRequest('accounts')
      } catch {
        detected = false
        models = []
        return
      }
      showProfiles(reply.accounts)
      const active = current()
      if (
        active &&
        active.id === settings.chatgptAccount &&
        ['unchecked', 'ready', 'unavailable'].includes(active.state)
      )
        await refresh()
    })
  }
  picker.onchange = () => {
    tell()
    paint()
  }
  $('detect').onclick = detect
  $('login').onclick = $('reconnect').onclick = () => run(() => refresh(true))
  $('cancelLogin').onclick = () => pending?.abort()
  $('activate').onclick = $('checkAccount').onclick = () => run(() => refresh())
  const dialog = $<HTMLDialogElement>('signOutDialog')
  $('logout').onclick = () => {
    $('signOutHint').textContent =
      '将清除此设备上 ' + (current()?.email || '该账号') + ' 的登录凭据。再次使用需要重新登录。'
    dialog.returnValue = ''
    dialog.showModal()
  }
  dialog.onclose = () => {
    if (dialog.returnValue !== 'logout') return
    void run(async () => {
      const id = picker.value
      if (settings.chatgptAccount === id) {
        await save({
          chatgptAccount: '',
          chatgptModel: DEFAULT_MODEL,
          effort: DEFAULT_EFFORT,
          speedEffort: '',
        })
        models = []
      }
      tell('正在退出登录…')
      const reply = await accountRequest('signOut', id)
      showProfiles(reply.accounts, id)
      tell(
        reply.revoked
          ? '已退出登录。'
          : '本机凭据已清除。未能确认远端撤销，请在 ChatGPT 设置里断开 Verso。',
        !reply.revoked,
      )
    })
  }
  model.onchange = () => {
    const selected = models.find((m) => m.id === model.value)
    if (selected)
      void run(() =>
        save({
          chatgptModel: selected.id,
          effort: selected.defaultEffort,
          speedEffort: presetEffort(settings.speed, selected.efforts),
        }),
      )
  }
  effort.onchange = () => {
    const value = effort.value
    void run(() => save({ effort: value }))
  }
  return detect
}

function setupApi(info: PublicInfo) {
  const { settings } = info
  const address = input('apiBase')
  const key = input('key')
  const remember = input('rememberKey')
  const model = new Dropdown('apiModel')
  const fetchButton = $<HTMLButtonElement>('getModels')
  const saveButton = $<HTMLButtonElement>('saveKey')
  const remove = $<HTMLButtonElement>('removeKey')
  const status = (text = '', bad = false) => feedback('apiStatus', text, bad)
  let busy = false
  let ids: string[] = []
  let detected: ReturnType<typeof fields> | undefined
  function paint() {
    engine.disabled = address.disabled = key.disabled = remember.disabled = remove.disabled = busy
    fetchButton.disabled = busy
    model.disabled = busy || !ids.length
    saveButton.disabled = busy || !ids.includes(model.value)
    fetchButton.textContent = ids.length ? '刷新模型' : '获取模型'
  }
  function reset() {
    ids = []
    detected = undefined
    model.setOptions([], '', '先获取模型列表')
    status()
    paint()
  }
  function showSaved(result: PublicInfo) {
    Object.assign(settings, result.settings)
    info.key = result.key
    address.value = settings.apiBase
    key.value = ''
    key.placeholder = info.key === 'none' ? '粘贴 API Key' : '已保存，输入新密钥可替换'
    $('keyState').textContent = { none: '尚未配置', local: '已保存至本机', session: '仅本次会话' }[
      info.key
    ]
    $('keyState').classList.toggle('warn', info.key === 'none')
    remember.checked = info.key === 'local'
    remove.hidden = info.key === 'none'
  }
  function fields() {
    const base = normalizeBase(address.value)
    const secret = key.value.trim()
    if (!secret && base !== settings.apiBase && info.key !== 'none')
      throw Error('地址已更改，请重新输入该服务的 API Key。')
    if (secret || info.key === 'none') checkKey(secret)
    return { base, secret, keyId: settings.apiKeyId }
  }
  async function run(job: () => Promise<void>) {
    if (busy) return
    busy = true
    paint()
    try {
      await job()
    } catch (e) {
      status(errorText(e), true)
    } finally {
      busy = false
      paint()
    }
  }
  function load(interactive: boolean) {
    return run(async () => {
      const previous =
        model.value || (key.value || address.value !== settings.apiBase ? '' : settings.apiModel)
      reset()
      const params = fields()
      const origins = [apiPermission(params.base)]
      const granted = interactive
        ? await chrome.permissions.request({ origins })
        : await chrome.permissions.contains({ origins })
      if (!granted) throw Error('点击「获取模型」并允许 Verso 访问该 API 地址。')
      status('正在获取模型列表…')
      ids = await rpc<string[]>({ action: 'models', ...params })
      detected = params
      const removed = !!previous && !ids.includes(previous)
      const preferred = ids.includes(previous) ? previous : !removed && ids.length === 1 ? ids[0] : ''
      model.setOptions(
        ids.map((value) => ({ value, label: value })),
        preferred,
        '请选择模型',
      )
      if (removed) status('之前选择的模型已不在列表中，请重新选择并保存。', true)
      else status('已获取 ' + ids.length + ' 个模型，请选用支持文本聊天和 JSON 输出的模型。')
    })
  }
  address.oninput = () => {
    if (key.value) key.value = ''
    key.placeholder =
      info.key !== 'none' && address.value === settings.apiBase
        ? '已保存，输入新密钥可替换'
        : '粘贴 API Key'
    reset()
  }
  key.oninput = reset
  model.onchange = () => {
    paint()
    status('点击「保存并使用」后，新选择才会生效。')
  }
  fetchButton.onclick = () => load(true)
  saveButton.onclick = () =>
    run(async () => {
      const params = fields()
      if (
        !detected ||
        params.base !== detected.base ||
        params.secret !== detected.secret ||
        params.keyId !== detected.keyId ||
        !ids.includes(model.value)
      ) {
        reset()
        throw Error('请重新获取模型。')
      }
      const result = await rpc<PublicInfo>({
        action: 'saveApi',
        ...params,
        model: model.value,
        remember: remember.checked,
      })
      showSaved(result)
      detected = fields()
      status('已保存，重新开启翻译即可使用。')
    })
  remove.onclick = () =>
    run(async () => {
      showSaved(await rpc<PublicInfo>({ action: 'removeKey' }))
      reset()
      status('密钥已移除。')
    })
  return (visible: boolean) => {
    reset()
    key.value = ''
    if (!visible) return
    showSaved(info)
    if (info.key !== 'none') void load(false)
  }
}

async function boot() {
  library(toast)
  $('version').textContent = 'v' + chrome.runtime.getManifest().version
  const info = await rpc<PublicInfo>({ action: 'info' })
  const { settings } = info
  async function saveConnection(patch: Partial<Settings>) {
    const updated = await rpc<PublicInfo>({ action: 'save', patch })
    Object.assign(settings, updated.settings)
    info.key = updated.key
  }
  const detect = setupSubscription(settings, saveConnection)
  const api = setupApi(info)
  function showEngine() {
    const chatgpt = settings.engine === 'chatgpt'
    engine.value = settings.engine
    engine.disabled = false
    $('subscriptionPanel').hidden = $('subscriptionSettings').hidden = !chatgpt
    $('apiPanel').hidden = chatgpt
    api(!chatgpt)
    if (chatgpt) void detect()
  }
  engine.onchange = async () => {
    engine.disabled = true
    try {
      await saveConnection({ engine: engine.value as Settings['engine'] })
    } catch (e) {
      toast(errorText(e), true)
    }
    showEngine()
  }
  // Opening the glossary or reading preferences needs no network request.
  if (!$('connection').hidden) showEngine()
  else {
    const loadConnection = () => {
      if ($('connection').hidden) return
      window.removeEventListener('hashchange', loadConnection)
      showEngine()
    }
    window.addEventListener('hashchange', loadConnection)
  }
  bind('copySetup', async () => {
    const command = $('setupCommand')
    try {
      await navigator.clipboard.writeText(command.textContent!)
      success('copySetup', '已复制')
    } catch {
      window.getSelection()?.selectAllChildren(command)
      toast('请手动复制选中的命令')
    }
  })
  // Save just the control that changed so each tab can keep its own display mode.
  function refreshReading() {
    $('contextRow').hidden = !input('dictionary').checked
    preview()
  }
  function preference<
    K extends
      | 'mode'
      | 'appearance'
      | 'figureGesture'
      | 'cache'
      | 'hover'
      | 'dictionary'
      | 'contextAI'
      | 'onDemand'
      | 'remember'
      | 'adaptive',
  >(key: K, control: Dropdown | HTMLInputElement) {
    const restore = () => {
      const value = settings[key]
      if (control instanceof Dropdown) control.value = String(value)
      else control.checked = Boolean(value)
    }
    restore()
    control.onchange = async () => {
      const value = control instanceof Dropdown ? control.value : control.checked
      refreshReading()
      control.disabled = true
      try {
        const result = await rpc<PublicInfo>({ action: 'save', patch: { [key]: value } })
        settings[key] = result.settings[key]
      } catch (e) {
        restore()
        refreshReading()
        toast(errorText(e), true)
      } finally {
        control.disabled = false
      }
    }
  }
  preference('mode', mode)
  preference('appearance', appearance)
  preference('figureGesture', figureGesture)
  for (const key of [
    'cache',
    'hover',
    'dictionary',
    'contextAI',
    'onDemand',
    'remember',
    'adaptive',
  ] as const)
    preference(key, input(key))
  const type = { ...settings.typography }
  let seq = 0
  const render = () => {
    $('example').style.cssText = typography(type)
    for (const key of ['size', 'line', 'gap', 'opacity'] as const) {
      const slider = input('type-' + key)
      slider.value = String(type[key])
      slider.style.setProperty(
        '--fill',
        ((slider.valueAsNumber - Number(slider.min)) * 100) / (Number(slider.max) - Number(slider.min)) +
          '%',
      )
      $('value-' + key).textContent = type[key] + (key === 'line' || key === 'gap' ? '' : '%')
      if (key === 'line' || key === 'gap')
        $('value-' + key).textContent = (type[key] / 100).toFixed(2) + (key === 'gap' ? ' em' : '')
    }
    for (const b of document.querySelectorAll<HTMLButtonElement>('[data-font]'))
      b.ariaPressed = String(b.dataset.font === type.font)
  }
  const store = async () => {
    const id = ++seq
    try {
      const v = await rpc<PublicInfo>({ action: 'save', patch: { typography: type } })
      if (seq === id) settings.typography = v.settings.typography
    } catch (e) {
      if (seq === id) {
        Object.assign(type, settings.typography)
        render()
        toast(errorText(e), true)
      }
    }
  }
  for (const key of ['size', 'line', 'gap', 'opacity'] as const) {
    const bar = input('type-' + key)
    bar.oninput = () => {
      type[key] = bar.valueAsNumber
      render()
    }
    bar.onchange = store
  }
  for (const b of document.querySelectorAll<HTMLButtonElement>('[data-font]'))
    b.onclick = () => {
      type.font = b.dataset.font as typeof type.font
      render()
      void store()
    }
  render()
  refreshReading()
  const holdAll = input('holdAll')
  holdAll.checked = settings.holdSites.includes('*')
  holdAll.onchange = async () => {
    holdAll.disabled = true
    try {
      const enabled = holdAll.checked
      if (enabled && !(await chrome.permissions.request({ origins: ['https://*/*', 'http://*/*'] })))
        throw Error('未授权，仍按网站设置')
      await rpc({ action: 'holdSetting', site: '*', enabled })
      toast(enabled ? '长按翻译已开启，已打开的网页请刷新' : '已恢复按网站设置')
    } catch (e) {
      holdAll.checked = !holdAll.checked
      toast(errorText(e), true)
    } finally {
      holdAll.disabled = false
    }
  }
  void shortcutEditor(settings).catch((e) => toast(errorText(e), true))
  bind('clear', async () => {
    await rpc({ action: 'clear' })
    toast('缓存已清除')
  })
  const style = $<HTMLTextAreaElement>('style')
  style.value = settings.style
  $('resetStyle').onclick = () => {
    style.value = DEFAULT_STYLE
    style.focus()
  }
  const signature = (terms: Term[]) =>
    JSON.stringify(terms.map((t) => [t.source, t.target, t.scope || '', !!t.bilingual]))
  let initialTerms = signature(settings.terms)
  settings.terms.forEach(addTerm)
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes.settings) return
    const terms = (changes.settings.newValue as Settings | undefined)?.terms
    if (!terms || signature(terms) === initialTerms) return
    try {
      if (signature(readTerms()) !== initialTerms) return
    } catch {
      return
    }
    $('rows').replaceChildren()
    terms.forEach(addTerm)
    initialTerms = signature(terms)
  })
  $('add').onclick = () => addTerm()
  bind('saveTerms', async () => {
    const current = await rpc<{ settings: Settings }>({ action: 'info' })
    if (signature(current.settings.terms) !== initialTerms)
      throw Error('术语表已在其他页面更新，请刷新后再编辑')
    const terms = readTerms()
    await rpc({ action: 'save', patch: { style: style.value.trim(), terms } })
    initialTerms = signature(terms)
    success('saveTerms', '已保存')
  })
  showRules(settings)
}
void boot().catch((e) => toast(errorText(e), true))
