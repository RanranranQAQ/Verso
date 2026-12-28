import {
  STREAM_BATCH_SIZE,
  MAX_CHARS,
  errorText,
  connectionError,
  siteFor,
  type Block,
  type BatchReply,
  type Settings,
  type PageState,
  type PublicInfo,
  type Policy,
} from './shared.ts'
import { checkKey, discoverModels, normalizeBase, apiPermission } from './api.ts'
import { translateBatch } from './translate.ts'
import { digest, cacheContext, readCache, saveCache, clearCache } from './cache.ts'

import { migrateSettings, resolveSettings } from './migrate.ts'

const ready = Promise.all([
  chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
  chrome.storage.session.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' }),
]).then(async () => {
  const { settings: previous } = await chrome.storage.local.get('settings')
  const settings = migrateSettings(previous)
  if (settings) await chrome.storage.local.set({ settings, legacySettingsV010: previous })
})
async function config() {
  await ready
  const [local, session] = await Promise.all([
    chrome.storage.local.get(['settings', 'key']),
    chrome.storage.session.get('key'),
  ])
  const settings = resolveSettings(local.settings as Parameters<typeof resolveSettings>[0])
  const stored = (session.key || local.key) as
    string | { base: string; id: string; secret: string } | undefined
  // Before 0.5 keys were raw strings and could only belong to this endpoint.
  if (typeof stored === 'string' && stored && !settings.apiBase)
    settings.apiBase = 'https://api.deepseek.com'
  const key =
    typeof stored === 'string'
      ? settings.apiBase === 'https://api.deepseek.com' && !settings.apiKeyId
        ? stored
        : ''
      : stored && stored.base === settings.apiBase && stored.id === settings.apiKeyId
        ? stored.secret
        : ''
  const info: PublicInfo = { settings, key: !key ? 'none' : session.key ? 'session' : 'local' }
  return { settings, key: String(key), info }
}
async function requireApiPermission(base: string) {
  if (!(await chrome.permissions.contains({ origins: [apiPermission(base)] })))
    throw Error('请在模型连接中点击「获取模型」，允许访问 API 服务。')
}
async function releasePermission(base: string, settings: Settings) {
  if (!base) return
  const site = siteFor(base)
  if (settings.rules[site] === 'auto' || (settings.apiBase && site === siteFor(settings.apiBase))) return
  if (!chrome.runtime.getManifest().host_permissions?.includes(pattern(site)))
    await chrome.permissions.remove({ origins: [pattern(site)] })
}
const pattern = (site: string) => site + '/*'
async function syncRules() {
  const { settings } = await config()
  const matches: string[] = []
  for (const [site, rule] of Object.entries(settings.rules)) {
    if (rule === 'auto' && (await chrome.permissions.contains({ origins: [pattern(site)] })))
      matches.push(pattern(site))
  }
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids: ['auto'] })
  if (!matches.length) {
    if (registered.length) await chrome.scripting.unregisterContentScripts({ ids: ['auto'] })
    return
  }
  const scripts: chrome.scripting.RegisteredContentScript[] = [
    {
      id: 'auto',
      matches,
      js: ['content.js', 'auto.js'],
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]
  if (registered.length) await chrome.scripting.updateContentScripts(scripts)
  else await chrome.scripting.registerContentScripts(scripts)
}

const active = new Map<AbortController, { tab: number; run: string }>()
const waiting: (() => void)[] = []
let slots = 3
function cancel(tab: number, run?: string) {
  for (const [controller, job] of active) {
    if (job.tab === tab && (!run || job.run === run)) controller.abort()
  }
}
let cacheEpoch = 0
const identity = (b: Block) => JSON.stringify([b.section || '', b.text])
async function batch(
  tab: number,
  site: string,
  msg: { run: string; title: string; blocks: Block[]; connectionVersion: number },
  documentId?: string,
) {
  if (
    !site ||
    !Array.isArray(msg.blocks) ||
    !msg.blocks.length ||
    msg.blocks.length > STREAM_BATCH_SIZE ||
    msg.blocks.some(
      (b) =>
        !Number.isInteger(b.id) ||
        typeof b.text !== 'string' ||
        (b.section !== undefined && (typeof b.section !== 'string' || b.section.length > 100)),
    ) ||
    msg.blocks.reduce((n, b) => n + b.text.length, 0) > MAX_CHARS
  )
    throw Error('段落长度超出限制')
  const controller = new AbortController()
  const signal = controller.signal
  active.set(controller, { tab, run: msg.run })
  if (!slots) await new Promise<void>((resolve) => waiting.push(resolve))
  else slots--
  try {
    signal.throwIfAborted()
    const { settings, key } = await config()
    if (msg.connectionVersion !== settings.connectionVersion)
      throw Error('模型连接已改变，请重新开启网页翻译。')
    if (settings.rules[site] === 'never') throw Error('本站已禁用翻译')
    const issue = connectionError(settings, !!key)
    if (issue) throw Error(issue)
    const result: BatchReply = {
      translations: [],
      hits: 0,
      requests: 0,
      tokens: 0,
      cacheMs: 0,
      modelMs: 0,
    }
    const title = msg.title.slice(0, 150)
    const epoch = cacheEpoch
    const blocks = [...new Map(msg.blocks.map((b) => [identity(b), b])).values()]
    const beforeCache = performance.now()
    const context = settings.cache ? cacheContext(settings, title) : ''
    const keys = settings.cache
      ? await Promise.all(blocks.map((b) => digest(context + '\n' + identity(b))))
      : []
    const cached = keys.length ? await readCache(keys).catch(() => []) : []
    if (settings.cache) result.cacheMs = performance.now() - beforeCache
    const outputs = new Map<string, string>()
    const missing = blocks.filter((b, i) => {
      if (!cached[i]) return true
      outputs.set(identity(b), cached[i])
      return false
    })
    result.hits = msg.blocks.filter((b) => outputs.has(identity(b))).length
    const preview = (translations: Block[]) => {
      if (!translations.length || signal.aborted || !documentId) return
      void chrome.tabs
        .sendMessage(tab, { action: 'partial', run: msg.run, translations }, { documentId })
        .catch(() => {})
    }
    if (missing.length) {
      if (result.hits)
        preview(
          msg.blocks.flatMap((b) => {
            const text = outputs.get(identity(b))
            return text ? [{ id: b.id, text }] : []
          }),
        )
      const beforeModel = performance.now()
      try {
        if (settings.engine === 'api') await requireApiPermission(settings.apiBase)
        signal.throwIfAborted()
        const translated = await translateBatch(
          key,
          missing,
          title,
          settings,
          signal,
          result,
          (item) => {
            const src = missing.find((b) => b.id === item.id)!
            preview(
              msg.blocks
                .filter((b) => identity(b) === identity(src))
                .map(({ id }) => ({ id, text: item.text })),
            )
          },
        )
        result.modelMs = performance.now() - beforeModel
        signal.throwIfAborted()
        const writes: [string, string][] = []
        for (const item of translated) {
          const i = blocks.findIndex((b) => b.id === item.id)
          outputs.set(identity(blocks[i]), item.text)
          if (keys[i]) writes.push([keys[i], item.text])
        }
        if (epoch === cacheEpoch) await saveCache(writes).catch(() => {})
      } catch (e) {
        result.modelMs = performance.now() - beforeModel
        result.error = errorText(e)
      }
      // Never log the request, page metadata, or model-generated text.
      if (result.diagnostics) console.info('[Verso]', settings.engine, result.diagnostics)
    }
    for (const b of msg.blocks) {
      const text = outputs.get(identity(b))
      if (text) result.translations.push({ id: b.id, text })
    }
    return result
  } finally {
    active.delete(controller)
    if (waiting.length) waiting.shift()!()
    else slots++
  }
}

const send = (tab: number, message: object) => chrome.tabs.sendMessage(tab, message, { frameId: 0 })
const status = (tab: number): Promise<PageState | undefined> =>
  send(tab, { action: 'status' }).catch(() => undefined)
async function start(tab: number, automatic = false, documentId?: string) {
  const { settings, key } = await config()
  const current = await chrome.tabs.get(tab)
  const site = siteFor(current.url)
  if (!site || /\.pdf(?:$|[?#])/i.test(current.url || ''))
    throw Error('请在普通网页或 HTML 论文页面使用')
  if (settings.rules[site] === 'never') throw Error('本站已禁用翻译')
  const issue = connectionError(settings, !!key)
  if (automatic && (settings.rules[site] !== 'auto' || issue)) return
  if (issue) throw Error(issue)
  const { mode, appearance, hover } = settings
  if (!automatic) {
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab }, files: ['content.js'] })
    } catch {
      throw Error('此页面不允许注入扩展，请尝试普通网页')
    }
  }
  const options = documentId ? { documentId } : { frameId: 0 }
  const state = await chrome.tabs.sendMessage(
    tab,
    {
      action: 'start',
      site,
      engine: settings.engine,
      connectionVersion: settings.connectionVersion,
      display: { mode, appearance, hover },
    },
    options,
  )
  if (state?.error) throw Error(state.error)
  await chrome.action.setBadgeText({ tabId: tab, text: '' })
  await chrome.action.setTitle({ tabId: tab, title: chrome.runtime.getManifest().name })
}
async function toggle(tab: number) {
  if ((await status(tab))?.active) await send(tab, { action: 'stop' })
  else await start(tab)
}
async function broadcast(message: object) {
  const tabs = await chrome.tabs.query({})
  await Promise.all(tabs.map((t) => t.id && send(t.id, message).catch(() => {})))
}
async function stopReading() {
  for (const job of active.keys()) job.abort()
  await broadcast({ action: 'stop' })
}
async function setRule(site: string, rule: Policy, tab?: number) {
  if (!site || siteFor(site) !== site || !['auto', 'never', 'manual'].includes(rule))
    throw Error('站点无效')
  if (rule === 'auto' && !(await chrome.permissions.contains({ origins: [pattern(site)] })))
    throw Error('未获得本站访问权限')
  const { settings } = await config()
  if (rule === 'manual') delete settings.rules[site]
  else settings.rules[site] = rule
  await chrome.storage.local.set({ settings })
  await syncRules()
  if (rule !== 'auto') {
    if (rule === 'never') await broadcast({ action: 'stop', site })
    await releasePermission(site, settings)
  } else if (tab && siteFor((await chrome.tabs.get(tab)).url) === site && !(await status(tab))?.active) {
    await start(tab)
  }
}

// Only extension UI pages may read settings, edit keys or grant site policies.
// Content scripts can request translations only for their own document.
async function route(msg: any, sender: chrome.runtime.MessageSender) {
  const tab = sender.tab?.id
  const site = siteFor(sender.url)
  if (tab && sender.frameId === 0 && site) {
    switch (msg.action) {
      case 'auto':
        return start(tab, true, sender.documentId)
      case 'cancel':
        return cancel(tab, msg.run)
      case 'batch':
        return batch(tab, site, msg, sender.documentId)
    }
  }
  if (
    ![chrome.runtime.getURL('options.html'), chrome.runtime.getURL('popup.html')].includes(
      sender.url?.split(/[?#]/)[0] || '',
    )
  ) {
    throw Error('无访问权限')
  }
  const { settings, info, key } = await config()
  switch (msg.action) {
    case 'info':
      return info
    case 'status':
      return status(msg.tab)
    case 'toggle':
      return toggle(msg.tab)
    case 'retry':
      return send(msg.tab, { action: 'retry' })
    case 'rule':
      return setRule(msg.site, msg.rule, msg.tab)
    case 'clear':
      cacheEpoch++
      return clearCache()
    case 'models':
    case 'saveApi': {
      const base = normalizeBase(msg.base)
      if (!msg.secret && (base !== settings.apiBase || msg.keyId !== settings.apiKeyId))
        throw Error('API 地址或密钥已变更，请重新填写 API Key。')
      const secret = checkKey(msg.secret || key)
      await requireApiPermission(base)
      if (msg.action === 'models') return discoverModels(base, secret)
      if (!msg.model || typeof msg.model !== 'string') throw Error('请先获取并选择 API 模型')
      const id = msg.secret ? crypto.randomUUID() : settings.apiKeyId || crypto.randomUUID()
      const next = {
        ...settings,
        apiBase: base,
        apiModel: msg.model,
        apiKeyId: id,
        connectionVersion: settings.connectionVersion + 1,
      }
      const credential = { base, id, secret }
      if (msg.remember) {
        await chrome.storage.local.set({ settings: next, key: credential })
        await chrome.storage.session.remove('key')
      } else {
        await chrome.storage.session.set({ key: credential })
        await chrome.storage.local.set({ settings: next })
        await chrome.storage.local.remove('key')
      }
      await stopReading()
      await releasePermission(settings.apiBase, next)
      return (await config()).info
    }
    case 'removeKey': {
      await Promise.all([chrome.storage.local.remove('key'), chrome.storage.session.remove('key')])
      const next = {
        ...settings,
        apiKeyId: '',
        apiModel: '',
        connectionVersion: settings.connectionVersion + 1,
      }
      await chrome.storage.local.set({ settings: next })
      await stopReading()
      await releasePermission(settings.apiBase, { ...next, apiBase: '' })
      return (await config()).info
    }
    case 'save': {
      if (
        Object.keys(msg.patch).some(
          (k) =>
            ![
              'mode',
              'appearance',
              'hover',
              'style',
              'terms',
              'cache',
              'engine',
              'chatgptAccount',
              'chatgptModel',
              'effort',
            ].includes(k),
        )
      )
        throw Error('设置项无效')
      const next: Settings = { ...settings, ...msg.patch, rules: settings.rules }
      if (
        !['chatgpt', 'api'].includes(next.engine) ||
        ![next.chatgptAccount, next.chatgptModel, next.effort].every((x) => typeof x === 'string')
      )
        throw Error('无效的连接方式')
      if (typeof next.hover !== 'boolean') throw Error('无效的悬浮对照设置')
      const changed = ['engine', 'chatgptModel', 'chatgptAccount', 'effort', 'style', 'terms'].some(
        (k) => k in msg.patch,
      )
      if (changed) next.connectionVersion++
      await chrome.storage.local.set({ settings: next })
      if (changed) {
        await stopReading()
      } else if ('mode' in msg.patch || 'appearance' in msg.patch || 'hover' in msg.patch) {
        const { mode, appearance, hover } = next
        const update = { action: 'display', display: { mode, appearance, hover } }
        if (msg.tab) await send(msg.tab, update).catch(() => {})
        else await broadcast(update)
      }
      return (await config()).info
    }
    default:
      throw Error('未知操作')
  }
}
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  route(msg, sender).then(
    (data) => respond({ ok: true, data }),
    (e) => respond({ ok: false, error: errorText(e) }),
  )
  return true
})
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'toggle' || !tab?.id) return
  try {
    await toggle(tab.id)
  } catch (e) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' })
    await chrome.action.setTitle({ tabId: tab.id, title: errorText(e) })
    const { settings, key } = await config()
    if (connectionError(settings, !!key)) await chrome.runtime.openOptionsPage()
  }
})
chrome.runtime.onInstalled.addListener(() => {
  void syncRules()
})
chrome.runtime.onStartup.addListener(() => {
  void syncRules()
})
chrome.tabs.onRemoved.addListener((tab) => cancel(tab))
chrome.permissions.onRemoved.addListener(async () => {
  const { settings } = await config()
  let changed = false
  for (const [site, rule] of Object.entries(settings.rules)) {
    if (rule === 'auto' && !(await chrome.permissions.contains({ origins: [pattern(site)] }))) {
      delete settings.rules[site]
      changed = true
      await broadcast({ action: 'stop', site })
    }
  }
  if (changed) {
    await chrome.storage.local.set({ settings })
    await syncRules()
  }
})
