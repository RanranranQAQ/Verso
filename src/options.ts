import { PairedHover, hoverStyle } from './hover.ts'
import { Dropdown } from './dropdown.ts'
import { accountRequest, type Account } from './chatgpt.ts'
import { apiPermission, normalizeBase, checkKey } from './api.ts'
import {
  rpc,
  errorText,
  DEFAULT_MODEL,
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
function navigate() {
  const target = ['#reading', '#terms', '#sites'].includes(location.hash) ? location.hash : '#connection'
  document
    .querySelectorAll('nav a')
    .forEach((a) => a.classList.toggle('active', a.getAttribute('href') === target))
  document.querySelectorAll('section').forEach((s) => (s.hidden = '#' + s.id !== target))
  window.scrollTo(0, 0)
  if (target === '#reading') preview()
  else {
    sampleHover?.stop()
    sampleHover = undefined
  }
}
const previewStyle = new CSSStyleSheet()
previewStyle.replaceSync(hoverStyle)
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
    : '将鼠标移到原文或译文上，同时高亮对应的句子。'
  sampleHover?.stop()
  sampleHover =
    !$('reading').hidden && !only && input('hover').checked
      ? new PairedHover(new Map([[$('readingSample'), $('example')]]))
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
  row.append(source, target, remove)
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
    const key = source.toLowerCase()
    if (seen.has(key)) throw Error('重复术语 “' + source + '”')
    seen.add(key)
    terms.push({ source, target })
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
  function paintModel() {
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
    effort.setOptions(choices, levels.includes(settings.effort) ? settings.effort : '')
    effort.disabled = busy || !levels.length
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
            ? '翻译将使用你的 ChatGPT 套餐。登录凭据仅保存在本机连接助手中。'
            : signedIn
              ? '点击「使用此账号」后，将更新上方的模型列表。'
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
        await save({ chatgptModel: '', effort: '' })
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
    if (!same || chatgptModel !== settings.chatgptModel || nextEffort !== settings.effort)
      await save({ chatgptAccount: account.id, chatgptModel, effort: nextEffort })
    models = reply.models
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
  $('logout').onclick = () =>
    run(async () => {
      const id = picker.value
      if (settings.chatgptAccount === id) {
        await save({ chatgptAccount: '', chatgptModel: DEFAULT_MODEL, effort: DEFAULT_EFFORT })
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
  model.onchange = () => {
    const selected = models.find((m) => m.id === model.value)
    if (selected) void run(() => save({ chatgptModel: selected.id, effort: selected.defaultEffort }))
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
  const remember = input('remember')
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
      toast('已复制配置命令')
    } catch {
      window.getSelection()?.selectAllChildren(command)
      toast('请手动复制选中的命令')
    }
  })
  mode.value = settings.mode
  appearance.value = settings.appearance
  input('cache').checked = settings.cache
  input('hover').checked = settings.hover
  input('hover').onchange = preview
  mode.onchange = appearance.onchange = preview
  preview()
  $('shortcut').onclick = () => void chrome.tabs.create({ url: 'chrome://extensions/shortcuts' })
  bind('clear', async () => {
    await rpc({ action: 'clear' })
    toast('缓存已清除')
  })
  bind('saveReading', async () => {
    await rpc({
      action: 'save',
      patch: {
        mode: mode.value,
        appearance: appearance.value,
        cache: input('cache').checked,
        hover: input('hover').checked,
      },
    })
    toast('阅读偏好已保存')
  })
  const style = $<HTMLTextAreaElement>('style')
  style.value = settings.style
  $('resetStyle').onclick = () => {
    style.value = DEFAULT_STYLE
    style.focus()
  }
  settings.terms.forEach(addTerm)
  $('add').onclick = () => addTerm()
  bind('saveTerms', async () => {
    await rpc({ action: 'save', patch: { style: style.value.trim(), terms: readTerms() } })
    toast('全局翻译设置已保存，重新开启翻译即可生效')
  })
  showRules(settings)
  const shortcut = (await chrome.commands.getAll()).find((c) => c.name === 'toggle')?.shortcut
  $('keys').textContent = shortcut ? '当前快捷键为 ' + shortcut : '尚未设置快捷键'
}
void boot().catch((e) => toast(errorText(e), true))
