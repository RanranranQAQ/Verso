import { actions, browserBindings, validate, type Shortcut } from './shortcuts.ts'
import { registerStreams, type StreamProgress } from './stream-port.ts'
import { Scheduler, type Ticket } from './scheduler.ts'
import { removeVisit, saveVisit, visits } from './history-store.ts'
import { withCounts } from './history-data.ts'
import { savePhoto } from './save-photo.ts'
import { paperShelf } from './paper-shelf.ts'
import { cleanProgress, type Progress } from './route-data.ts'
import { editLine, imagePins, recognizeImage } from './image-memory.ts'
import { capturePng } from './capture.ts'
import { complex, adaptive } from './strategy.ts'
import { validMarkers } from './markers.ts'
import { validType } from './preference.ts'
import katex from 'katex'
import {
  sameHighlight,
  bookmark,
  changeNote,
  articleMarkdown,
  reviseNote,
  getNotes,
} from './notebook.ts'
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
import { accountRequest } from './chatgpt.ts'
import { explain, refinedSettings } from './study.ts'
import { effectiveTerms, upsert, checkTerms } from './terms.ts'
import { translateBatch, protector } from './translate.ts'
import { digest, cacheContext, readCache, saveCache, clearCache } from './cache.ts'

import { localSense, modelSense } from './sense.ts'
import { lookupWord, wordGlosses } from './lexicon.ts'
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
  if (settings.holdSites.includes('*') || settings.holdSites.includes(site)) return
  if (!chrome.runtime.getManifest().host_permissions?.includes(pattern(site)))
    await chrome.permissions.remove({ origins: [pattern(site)] })
}
const pattern = (site: string) => site + '/*'
const web = ['https://*/*', 'http://*/*']
const holdOrigins = (site: string) => (site === '*' ? web : [pattern(site)])
function allowsHold(settings: Settings, site: string) {
  return (
    settings.rules[site] !== 'never' &&
    (settings.holdSites.includes('*') || settings.holdSites.includes(site))
  )
}
async function syncHold(settings: Settings) {
  const matches: string[] = []
  for (const site of settings.holdSites) {
    const origins = holdOrigins(site)
    if (await chrome.permissions.contains({ origins })) matches.push(...origins)
  }
  const ids = ['hold']
  const registered = await chrome.scripting.getRegisteredContentScripts({ ids })
  if (!matches.length) {
    if (registered.length) await chrome.scripting.unregisterContentScripts({ ids })
    return
  }
  const excludeMatches = Object.keys(settings.rules)
    .filter((site) => settings.rules[site] === 'never')
    .map(pattern)
  const scripts: chrome.scripting.RegisteredContentScript[] = [
    {
      id: 'hold',
      matches,
      excludeMatches,
      js: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]
  if (registered.length) await chrome.scripting.updateContentScripts(scripts)
  else await chrome.scripting.registerContentScripts(scripts)
}
async function setHold(settings: Settings, site: string, enabled: boolean, tab?: number) {
  if (!site || (site !== '*' && siteFor(site) !== site) || typeof enabled !== 'boolean')
    throw Error('站点无效')
  if (enabled && settings.rules[site] === 'never') throw Error('本站已禁用翻译')
  if (enabled && !(await chrome.permissions.contains({ origins: holdOrigins(site) })))
    throw Error('未获得网站访问权限')
  const targets = new Set(settings.holdSites)
  if (enabled) targets.add(site)
  else targets.delete(site)
  const next = { ...settings, holdSites: [...targets] }
  await syncHold(next)
  await chrome.storage.local.set({ settings: next })
  if (enabled && tab && siteFor((await chrome.tabs.get(tab)).url) === site) {
    await chrome.scripting.executeScript({
      target: { tabId: tab },
      files: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
    })
  }
  if (!enabled) {
    const tabs = await chrome.tabs.query({})
    await Promise.all(
      tabs.map((t) => {
        const current = siteFor(t.url)
        if (t.id && (site === '*' || site === current) && !allowsHold(next, current))
          return send(t.id, { action: 'disableHold' }).catch(() => {})
      }),
    )
    if (site !== '*') await releasePermission(site, next)
    else {
      // Removing a broad grant may also revoke narrower grants. Preserve sites
      // still used by API access, explicit holds or automatic translation.
      const required = [
        ...next.holdSites,
        ...Object.keys(next.rules).filter((s) => next.rules[s] === 'auto'),
      ]
      if (next.apiBase) required.push(siteFor(next.apiBase))
      for (const origin of web) {
        if (!required.some((s) => s.startsWith(origin.split('*')[0])))
          await chrome.permissions.remove({ origins: [origin] })
      }
    }
  }
}
async function syncRules() {
  const { settings } = await config()
  await syncHold(settings)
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
      js: [
        'reading-ui.js',
        'research.js',
        'dictionary.js',
        'paired.js',
        'actions.js',
        'content.js',
        'auto.js',
      ],
      runAt: 'document_idle',
      persistAcrossSessions: true,
    },
  ]
  if (registered.length) await chrome.scripting.updateContentScripts(scripts)
  else await chrome.scripting.registerContentScripts(scripts)
}

const active = new Map<AbortController, { tab: number; run: string; job?: number; ticket?: Ticket }>()
const queue = new Scheduler(3)
function cancel(tab: number, run?: string) {
  for (const [controller, job] of active) {
    if (job.tab === tab && (!run || job.run === run)) controller.abort()
  }
}
let levelsCache: { id: string; until: number; value: Promise<string[]> } | undefined
async function modelLevels(settings: Settings) {
  const id = JSON.stringify([settings.chatgptAccount, settings.chatgptModel, settings.connectionVersion])
  if (levelsCache?.id === id && levelsCache.until > Date.now()) return levelsCache.value
  const value = accountRequest('checkAccount', settings.chatgptAccount).then((catalog) => {
    const model = catalog.models?.find((m) => m.id === settings.chatgptModel)
    if (catalog.account !== settings.chatgptAccount || !model) throw Error('请刷新模型列表后重试')
    return model.efforts
  })
  levelsCache = { id, until: Date.now() + 300000, value }
  try {
    return await value
  } catch (e) {
    if (levelsCache?.value === value) levelsCache = undefined
    throw e
  }
}
const revisionKey = (url: string, text: string, place: string) =>
  digest(JSON.stringify([url.split('#')[0], text, place])).then((s) => 'revision:v2:' + s)
async function requireModel(settings: Settings, key: string) {
  const issue = connectionError(settings, !!key)
  if (issue) throw Error(issue)
  if (settings.engine === 'api') await requireApiPermission(settings.apiBase)
}
function requestController(progress?: StreamProgress) {
  const controller = new AbortController()
  if (progress) {
    if (progress.signal.aborted) throw Error('已取消')
    progress.signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  return controller
}
let cacheEpoch = 0
const identity = (b: Block) => JSON.stringify([b.section || '', b.text, b.first])
async function batch(
  tab: number,
  site: string,
  msg: {
    run: string
    title: string
    blocks: Block[]
    job?: number
    priority?: number
    connectionVersion: number
    refresh?: 'retry' | 'refine' | 'terms' | 'literal' | 'free'
  },
  documentId?: string,
  url = site,
  progress?: StreamProgress,
): Promise<BatchReply> {
  if (
    !site ||
    !Array.isArray(msg.blocks) ||
    (msg.refresh !== undefined &&
      (!['retry', 'literal', 'free', 'refine', 'terms'].includes(msg.refresh) ||
        msg.blocks.length !== 1)) ||
    !msg.blocks.length ||
    msg.blocks.length > STREAM_BATCH_SIZE ||
    msg.blocks.some(
      (b) =>
        !Number.isInteger(b.id) ||
        (b.first !== undefined &&
          (!Array.isArray(b.first) ||
            b.first.length > 500 ||
            b.first.some((x) => typeof x !== 'string' || x.length > 120))) ||
        typeof b.text !== 'string' ||
        (b.revision !== undefined && !/^[a-f0-9]{16}$/.test(b.revision)) ||
        (b.section !== undefined && (typeof b.section !== 'string' || b.section.length > 100)),
    ) ||
    msg.blocks.reduce((n, b) => n + b.text.length, 0) > MAX_CHARS
  )
    throw Error('段落长度超出限制')
  const controller = requestController(progress)
  const signal = controller.signal
  const ticket = { priority: msg.refresh || msg.priority === 0 ? 0 : msg.priority === 2 ? 2 : 1, signal }
  active.set(controller, { tab, run: msg.run, job: msg.job, ticket })
  try {
    signal.throwIfAborted()
    const { settings: profile, key } = await config()
    let settings = { ...profile, terms: effectiveTerms(profile.terms, url) }
    if (msg.connectionVersion !== settings.connectionVersion)
      throw Error('模型连接已改变，请重新开启网页翻译。')
    if (settings.rules[site] === 'never') throw Error('本站已禁用翻译')
    const issue = connectionError(settings, !!key)
    if (issue) throw Error(issue)
    if (msg.refresh === 'literal' || msg.refresh === 'free')
      settings.style +=
        '\n' +
        (msg.refresh === 'literal'
          ? '请直译，尽量保留原句结构、术语和语序。'
          : '请意译，在不省略任何事实的前提下用自然的中文重组句子。')
    if (settings.adaptive && settings.engine === 'chatgpt' && !msg.refresh) {
      const high = msg.blocks.filter((b) => complex(b.text))
      const low = msg.blocks.filter((b) => !complex(b.text))
      if (high.length && low.length) {
        const first = await batch(
          tab,
          site,
          { ...msg, priority: ticket.priority, blocks: low },
          documentId,
          url,
          progress,
        )
        signal.throwIfAborted()
        const second = await batch(
          tab,
          site,
          { ...msg, priority: ticket.priority, blocks: high },
          documentId,
          url,
          progress,
        )
        first.translations.push(...second.translations)
        for (const k of ['requests', 'tokens', 'hits', 'cacheMs', 'modelMs'] as const)
          first[k] += second[k]
        for (const k of ['estimated', 'estimatedInput', 'shared', 'lookups', 'cacheHits'] as const)
          first[k] = (first[k] || 0) + (second[k] || 0)
        first.error ||= second.error
        if (second.diagnostics) (first.diagnostics ??= []).push(...second.diagnostics)
        if (second.usage) {
          if (!first.usage) first.usage = second.usage
          else
            for (const k of ['input', 'cached', 'output', 'reasoning'] as const)
              first.usage[k] += second.usage[k]
        }
        return first
      }
      settings = adaptive(settings, !!high.length, await modelLevels(settings))
      signal.throwIfAborted()
    }
    if (msg.refresh === 'refine' && settings.engine === 'chatgpt') {
      const catalog = await accountRequest('checkAccount', settings.chatgptAccount, signal)
      const model = catalog.models?.find((m) => m.id === settings.chatgptModel)
      if (catalog.account !== settings.chatgptAccount || !model) throw Error('请刷新模型列表后重试')
      settings = refinedSettings(settings, model.efforts)
    }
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
    // Resolve manual edits per occurrence BEFORE deduplicating model inputs.
    // A revision never participates in the shared translation cache.
    const beforeCache = performance.now()
    const legacy = new Map<number, string>()
    const edits = new Map<number, { text: string; prior: string }>()
    if (!msg.refresh || msg.refresh === 'terms') {
      const scoped = msg.blocks.filter((b) => b.revision)
      const ids = await Promise.all(
        scoped.map((b) =>
          Promise.all([
            revisionKey(url, b.text, b.revision!),
            digest(url.split('#')[0] + '\n' + b.text).then((s) => 'revision:' + s),
          ]),
        ),
      )
      const saved = ids.length ? await chrome.storage.local.get(ids.flat()) : {}
      for (const [i, b] of scoped.entries()) {
        const [key, oldKey] = ids[i]
        const edit = saved[key] as { text: string; prior: string } | undefined
        const old = saved[oldKey] as { text?: string } | undefined
        if (edit?.text && validMarkers(b.text, edit.text)) edits.set(b.id, edit)
        else if (old?.text && validMarkers(b.text, old.text)) legacy.set(b.id, old.text)
      }
    }
    const automatic = msg.blocks.filter((b) => !edits.has(b.id))
    const blocks = [...new Map(automatic.map((b) => [identity(b), b])).values()]
    const context = settings.cache ? cacheContext({ ...settings, terms: [] }, title) : ''
    const protect = protector(settings.terms)
    const keys = settings.cache
      ? await Promise.all(
          blocks.map((b) =>
            digest('text-v2:' + context + '\n' + identity(b) + JSON.stringify(protect(b).hints)),
          ),
        )
      : []
    const cached =
      keys.length && (!msg.refresh || msg.refresh === 'terms')
        ? await readCache(keys).catch(() => [])
        : []
    const checking = settings.cache && (!msg.refresh || msg.refresh === 'terms')
    const fromCache = new Set(blocks.filter((_, i) => cached[i]).map(identity))
    if (checking) {
      result.lookups = automatic.length
      result.cacheHits = automatic.filter((b) => fromCache.has(identity(b))).length
    }
    if (settings.cache) result.cacheMs = performance.now() - beforeCache
    const outputs = new Map<string, string>()
    const missing = blocks.filter((b, i) => {
      if (!cached[i]) return true
      outputs.set(identity(b), cached[i])
      return false
    })
    result.hits = edits.size + automatic.filter((b) => outputs.has(identity(b))).length
    const preview = (translations: Block[], draft = false) => {
      if (signal.aborted) return
      if (progress) {
        for (const row of translations) progress.update(row.text, row.id, draft, row.prior)
        return
      }
      if (draft) return
      if (msg.refresh || !translations.length || signal.aborted || !documentId) return
      void chrome.tabs
        .sendMessage(tab, { action: 'partial', run: msg.run, translations }, { documentId })
        .catch(() => {})
    }
    if (missing.length) {
      if (result.hits)
        preview(
          msg.blocks.flatMap((b) => {
            const edit = edits.get(b.id)
            const text = edit?.text ?? outputs.get(identity(b))
            return text ? [{ id: b.id, text, prior: edit?.prior }] : []
          }),
        )
      // Cache hits bypass contention. Never share work across documents, model
      // settings, revision modes or glossary changes, even with the same text.
      const scope = JSON.stringify([
        tab,
        documentId,
        url,
        msg.run,
        msg.refresh,
        epoch,
        settings.connectionVersion,
        cacheContext(settings, title),
      ])
      const identities = missing.map(identity)
      try {
        const reply = await queue.run(
          ticket,
          identities.map((id) => scope + id),
          async (indices, jobSignal, emit) => {
            const owned = indices.map((i) => missing[i])
            if (settings.engine === 'api') await requireApiPermission(settings.apiBase)
            jobSignal.throwIfAborted()
            const beforeModel = performance.now()
            try {
              const translated = await translateBatch(
                key,
                owned,
                title,
                settings,
                jobSignal,
                result,
                (item) => {
                  const j = owned.findIndex((b) => b.id === item.id)
                  if (j >= 0) emit(j, item.text)
                },
                undefined,
                msg.refresh === 'refine',
                (item) => {
                  const j = owned.findIndex((b) => b.id === item.id)
                  if (j >= 0) emit(j, item.text, true)
                },
              )
              jobSignal.throwIfAborted()
              return owned.map((b) => translated.find((t) => t.id === b.id)?.text)
            } finally {
              result.modelMs = performance.now() - beforeModel
            }
          },
          (index, text, draft) =>
            preview(
              automatic.filter((b) => identity(b) === identities[index]).map(({ id }) => ({ id, text })),
              draft,
            ),
        )
        result.shared = reply.shared
        if (reply.error) result.error = errorText(reply.error)
        const writes: [string, string][] = []
        for (const [index, text] of reply.values.entries()) {
          if (!text) continue
          const id = identities[index]
          outputs.set(id, text)
          const k = keys[blocks.indexOf(missing[index])]
          if (k) writes.push([k, text])
        }
        if (writes.length && epoch === cacheEpoch) await saveCache(writes).catch(() => {})
      } catch (e) {
        if (signal.aborted) result.cancelled = true
        else result.error = errorText(e)
      }
      // Never log the request, page metadata, or model-generated text.
      if (result.diagnostics) console.info('[Verso]', settings.engine, result.diagnostics)
    }
    for (const b of msg.blocks) {
      const edit = edits.get(b.id)
      const text = edit?.text ?? outputs.get(identity(b))
      if (text)
        result.translations.push({
          id: b.id,
          text,
          ...(edit && { prior: edit.prior }),
          ...(legacy.has(b.id) && { legacy: legacy.get(b.id) }),
        })
    }
    return result
  } finally {
    active.delete(controller)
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
      await chrome.scripting.executeScript({
        target: documentId ? { tabId: tab, documentIds: [documentId] } : { tabId: tab },
        files: [
          'reading-ui.js',
          'research.js',
          'dictionary.js',
          'paired.js',
          'actions.js',
          'content.js',
        ],
      })
    } catch {
      throw Error('此页面不允许注入扩展，请尝试普通网页')
    }
  }
  const options = documentId ? { documentId } : { frameId: 0 }
  const state = await chrome.tabs.sendMessage(
    tab,
    {
      action: 'start',
      terms: effectiveTerms(settings.terms, current.url!),
      site,
      engine: settings.engine,
      firstBatch:
        settings.speed === 'ultrafast' || (settings.adaptive && settings.engine === 'chatgpt')
          ? 2
          : settings.speed === 'fast'
            ? 5
            : STREAM_BATCH_SIZE,
      connectionVersion: settings.connectionVersion,
      display: { mode, appearance, hover },
    },
    options,
  )
  if (state?.error) throw Error(state.error)
  await chrome.action.setBadgeText({ tabId: tab, text: '' })
  await chrome.action.setTitle({ tabId: tab, title: chrome.runtime.getManifest().name })
}
async function toggle(tab: number, documentId?: string) {
  const state = await status(tab)
  if (state?.active && !state.single)
    await chrome.tabs.sendMessage(
      tab,
      { action: 'stop', animate: true },
      documentId ? { documentId } : { frameId: 0 },
    )
  else await start(tab, false, documentId)
}
async function shortcutPrefs(settings: Settings) {
  return { shortcuts: settings.shortcuts, native: await browserBindings() }
}
async function injectDesk(tab: number, documentId: string) {
  await chrome.storage.session.set({ ['desk' + tab]: documentId })
  await chrome.scripting.executeScript({
    target: { tabId: tab, documentIds: [documentId] },
    files: ['desk.js'],
  })
  return true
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
    if (rule === 'never') {
      await broadcast({ action: 'stop', site })
      await broadcast({ action: 'disableHold', site })
    } else if (tab && allowsHold(settings, site) && siteFor((await chrome.tabs.get(tab)).url) === site) {
      await chrome.scripting.executeScript({
        target: { tabId: tab },
        files: ['reading-ui.js', 'research.js', 'dictionary.js', 'hold.js'],
      })
    }
    await releasePermission(site, settings)
  } else if (tab && siteFor((await chrome.tabs.get(tab)).url) === site && !(await status(tab))?.active) {
    await start(tab)
  }
}

// Only extension UI pages may read settings, edit keys or grant site policies.
// Content scripts can request translations only for their own document.
async function route(msg: any, sender: chrome.runtime.MessageSender, progress?: StreamProgress) {
  const tab = sender.tab?.id
  const pdf = sender.url?.split(/[?#]/)[0] === chrome.runtime.getURL('pdf.html')
  let source = sender.url || ''
  let site = siteFor(source)
  if (pdf && tab && sender.frameId === 0) {
    const id = 'pdf-' + tab
    if (msg.action === 'pdfOpen') {
      if (!/^pdf:[0-9a-f]{64}$/.test(msg.id)) throw Error('无效文档')
      const { settings } = await config()
      await chrome.storage.session.set({ [id]: msg.id })
      return {
        connectionVersion: settings.connectionVersion,
        terms: effectiveTerms(settings.terms, msg.id),
        size: settings.speed === 'ultrafast' ? 2 : settings.speed === 'fast' ? 5 : 6,
      }
    }
    source = (await chrome.storage.session.get(id))[id] as string
    if (!source || ['hold', 'auto'].includes(msg.action)) throw Error('请先打开文档')
    site = 'pdf'
  }
  if (tab && sender.frameId === 0 && site) {
    // Keep cancellation and cleanup identical across all single reading requests.
    const read = async <T>(
      task: (signal: AbortSignal, preview?: (text: string) => void) => Promise<T>,
      timeout?: number,
    ) => {
      const controller = requestController(progress)
      const signal = timeout
        ? AbortSignal.any([controller.signal, AbortSignal.timeout(timeout)])
        : controller.signal
      const preview =
        progress &&
        ((text: string) => {
          if (!signal.aborted) progress.update(text)
        })
      active.set(controller, { tab, run: msg.run })
      try {
        return await task(signal, preview)
      } finally {
        active.delete(controller)
      }
    }
    switch (msg.action) {
      case 'pageAction': {
        const { settings } = await config()
        if (pdf || !sender.documentId || settings.rules[site] === 'never' || !sender.tab?.active)
          throw Error('当前页面不支持此操作。')
        if (msg.name === 'toggle') return toggle(tab, sender.documentId)
        if (msg.name === 'desk') return injectDesk(tab, sender.documentId)
        if (msg.name === 'settings')
          return chrome.tabs
            .create({ url: chrome.runtime.getURL('options.html#reading') })
            .then(() => true)
        throw Error('不支持此命令。')
      }
      case 'wordPairs':
        return wordGlosses(msg.words)
      case 'marks': {
        const { settings } = await config()
        if (settings.rules[site] === 'never') return null
        const related = (await getNotes()).filter((n) => n.url.split('#')[0] === source.split('#')[0])
        if (msg.lookup) return related.find((n) => sameHighlight(n, msg.lookup))
        const key = 'jump' + tab
        const pending = (await chrome.storage.session.get(key))[key]
        const jump = related.find((n) => n.id === pending)
        if (jump) await chrome.storage.session.remove(key)
        return { jump, marks: related.filter((n) => n.kind === 'highlight') }
      }
      case 'preferences':
      case 'position':
      case 'resume': {
        const { settings } = await config()
        if (settings.rules[site] === 'never') return null
        const article = await digest(source.split('#')[0])
        const key = 'progress:' + article
        const remember = settings.remember && !sender.tab?.incognito && !pdf
        const authorized = allowsHold(settings, site) || settings.rules[site] === 'auto'
        if (msg.action === 'preferences') {
          const progress = remember ? (await chrome.storage.local.get(key))[key] : null
          return {
            ...(await shortcutPrefs(settings)),
            onDemand: settings.onDemand,
            figureGesture: settings.figureGesture,
            typography: settings.typography,
            remember,
            progress,
            authorized,
          }
        }
        if (!remember) return
        if (msg.action === 'position') {
          if (!msg.value) return chrome.storage.local.remove(key)
          if (JSON.stringify(msg.value).length > 90000) throw Error('阅读记录过长')
          if (msg.trail) {
            const existing = msg.deskOnly
              ? ((await chrome.storage.local.get(key))[key] as
                  { full: boolean; mode: string; rows: unknown[] } | undefined)
              : undefined
            const position = existing
              ? { ...existing, mark: msg.value.mark, offset: msg.value.offset }
              : msg.value
            await saveVisit(article, source, sender.documentId || '', msg.trail, position)
          } else await chrome.storage.local.set({ [key]: msg.value })
          return true
        }
        if (!authorized || !sender.documentId || pdf || (await status(tab))?.active) return
        const pos = (await chrome.storage.local.get(key))[key] as
          { full: boolean; mode: string } | undefined
        if (!pos) return
        await chrome.scripting.executeScript({
          target: { tabId: tab, documentIds: [sender.documentId] },
          files: ['paired.js', 'actions.js', 'content.js'],
        })
        const { appearance, hover, engine, connectionVersion } = settings
        return chrome.tabs.sendMessage(
          tab,
          {
            action: 'resume',
            site,
            terms: effectiveTerms(settings.terms, source),
            engine,
            connectionVersion,
            display: { mode: pos.mode === 'only' ? 'only' : 'dual', appearance, hover },
            full: pos.full,
            firstBatch: settings.speed === 'ultrafast' ? 2 : 5,
          },
          { documentId: sender.documentId },
        )
      }
      case 'typeset': {
        if (typeof msg.tex !== 'string' || msg.tex.length > 1500) return ''
        const tex = msg.tex.trim().replace(/^(?:\$\$?|\s*\\[([])|(?:\$\$?|\\[)\]])$/g, '')
        try {
          return katex.renderToString(tex, {
            output: 'mathml',
            displayMode: true,
            throwOnError: true,
            trust: false,
            maxExpand: 400,
            maxSize: 12,
            strict: 'ignore',
          })
        } catch {
          return ''
        }
      }
      case 'revision': {
        const { settings } = await config()
        if (
          settings.rules[site] === 'never' ||
          !(await status(tab))?.active ||
          typeof msg.source !== 'string' ||
          msg.source.length > MAX_CHARS
        )
          throw Error('当前翻译已结束')
        if (!/^[a-f0-9]{16}$/.test(msg.revision)) throw Error('请刷新网页后再修订译文')
        const key = await revisionKey(source, msg.source, msg.revision)
        type StoredEdit = { text: string; prior: string; previous?: { text: string; prior: string } }
        const readEdit = async () => (await chrome.storage.local.get(key))[key] as StoredEdit | undefined
        if (msg.text === null) {
          const prior = (await readEdit())?.previous
          if (
            typeof prior?.text === 'string' &&
            typeof prior.prior === 'string' &&
            validMarkers(msg.source, prior.text) &&
            validMarkers(msg.source, prior.prior)
          ) {
            await chrome.storage.local.set({ [key]: { text: prior.text, prior: prior.prior } })
            return { restored: prior.text, prior: prior.prior }
          }
          await chrome.storage.local.remove(key)
          return true
        }
        for (const v of [msg.text, msg.prior])
          if (typeof v !== 'string' || !v.trim() || v.length > 18000 || !validMarkers(msg.source, v))
            throw Error('请保留原来的格式标记。')
        const old = msg.fragment ? await readEdit() : undefined
        const previous = old?.text && old.prior ? { text: old.text, prior: old.prior } : undefined
        await chrome.storage.local.set({
          [key]: { text: msg.text, prior: msg.prior, ...(previous && { previous }) },
        })
        return true
      }
      case 'explain': {
        const { settings, key } = await config()
        if (
          !msg.run ||
          msg.connectionVersion !== settings.connectionVersion ||
          settings.rules[site] === 'never' ||
          (!pdf && !(await status(tab))?.active)
        )
          throw Error('当前翻译已结束')
        if (
          typeof msg.text !== 'string' ||
          !msg.text.trim() ||
          msg.text.length > (['followup', 'review', 'fragment'].includes(msg.kind) ? 36000 : MAX_CHARS)
        )
          throw Error('段落长度超出限制')
        await requireModel(settings, key)
        return read((signal, preview) => {
          settings.terms = effectiveTerms(settings.terms, source)
          let input = msg.text
          if (msg.kind === 'review' || msg.kind === 'fragment') {
            const payload = JSON.parse(msg.text)
            input = JSON.stringify({
              ...payload,
              terms: settings.terms
                .filter((term) => payload.source.toLowerCase().includes(term.source.toLowerCase()))
                .slice(0, 30),
            })
          }
          const kind = ['fragment', 'review', 'followup'].includes(msg.kind) ? msg.kind : 'paragraph'
          return explain(kind, input, settings, key, signal, undefined, preview)
        })
      }
      case 'photoNote':
      case 'paperShelf':
      case 'readRoute':
      case 'study':
      case 'articleNotes':
      case 'peek':
      case 'imagePins':
      case 'keepImage':
      case 'imageEdit':
      case 'figure':
      case 'crop':
      case 'glossary':
      case 'bookmark':
      case 'addTerm':
      case 'selectionInfo':
      case 'selection': {
        const { settings, key } = await config()
        if (
          settings.rules[site] === 'never' ||
          (!pdf &&
            !allowsHold(settings, site) &&
            settings.rules[site] !== 'auto' &&
            !(await status(tab))?.active &&
            (!sender.documentId ||
              (await chrome.storage.session.get('desk' + tab))['desk' + tab] !== sender.documentId))
        )
          throw Error('此页面尚未启用阅读')
        if (msg.action === 'photoNote') return savePhoto(msg.entry, msg.image, source)
        if (msg.action === 'paperShelf') {
          if (pdf || sender.tab?.incognito) throw Error('请在普通网页中使用跨论文对比。')
          return paperShelf(source, msg)
        }
        if (msg.action === 'readRoute') {
          const remember = settings.remember && !sender.tab?.incognito
          const area = remember ? chrome.storage.local : chrome.storage.session
          const article = await digest(source.split('#')[0])
          const id = remember ? 'route:' + article : 'tab-route:' + tab
          if (msg.value) {
            const value = cleanProgress(msg.value)
            await area.set({ [id]: { article, value } })
            return { remember }
          }
          const saved = (await area.get(id))[id] as { article: string; value: Progress } | undefined
          return { remember, value: cleanProgress(saved?.article === article ? saved.value : undefined) }
        }
        if (msg.action === 'articleNotes') {
          const notes = (await getNotes()).filter((n) => n.url.split('#')[0] === source.split('#')[0])
          return {
            text: articleMarkdown(notes, Array.isArray(msg.order) ? msg.order : []),
            count: notes.length,
          }
        }
        if (['study', 'figure', 'selection', 'peek'].includes(msg.action))
          settings.terms = effectiveTerms(settings.terms, source)
        if (msg.action === 'study') {
          if (!msg.run || typeof msg.text !== 'string' || msg.text.length > 50000)
            throw Error('章节内容过长，请缩小选择范围。')
          await requireModel(settings, key)
          const kind = ['pair', 'question', 'searchTerms', 'compare', 'experiment'].includes(msg.kind)
            ? msg.kind
            : 'summary'
          return read((signal, preview) =>
            explain(kind, msg.text, settings, key, signal, undefined, preview),
          )
        }
        if (msg.action === 'glossary') return effectiveTerms(settings.terms, source)
        if (msg.action === 'bookmark') return bookmark(msg.entry, source)
        if (msg.action === 'crop') {
          if (!sender.tab?.active || !sender.tab.windowId) throw Error('请保持当前页面可见。')
          const id = sender.tab.windowId
          const check = async () => {
            if ((await chrome.tabs.query({ active: true, windowId: id }))[0]?.id !== tab)
              throw Error('当前页面已切换。')
          }
          await check()
          const data = await chrome.tabs.captureVisibleTab(id, { format: 'png' }).catch((e) => {
            const detail = errorText(e)
            if (/activeTab|all_urls|permission/i.test(detail))
              throw Error(
                '图片站点限制了读取。请点击浏览器工具栏中的 Verso 图标，再回来重试，或选择本地图片。',
              )
            if (/quota|MAX_CAPTURE/i.test(detail)) throw Error('截取过于频繁，请稍后重试。')
            throw Error('浏览器无法截取这张图片。可选择本地图片继续。')
          })
          await check()
          const { x, y, w, h } = msg.rect
          if (
            ![x, y, w, h].every((v) => Number.isFinite(v) && v >= 0 && v <= 1) ||
            x + w > 1.001 ||
            y + h > 1.001 ||
            !w ||
            !h
          )
            throw Error('请先把整张图滚动到可视区域内。')
          const bitmap = await createImageBitmap(capturePng(data))
          const canvas = new OffscreenCanvas(Math.ceil(w * bitmap.width), Math.ceil(h * bitmap.height))
          try {
            canvas
              .getContext('2d')!
              .drawImage(bitmap, -Math.floor(x * bitmap.width), -Math.floor(y * bitmap.height))
          } finally {
            bitmap.close()
          }
          const bytes = new Uint8Array(
            await (await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })).arrayBuffer(),
          )
          let str = ''
          for (let i = 0; i < bytes.length; i += 8192)
            str += String.fromCharCode(...bytes.subarray(i, i + 8192))
          return 'data:image/jpeg;base64,' + btoa(str)
        }
        if (msg.action === 'imagePins') return imagePins(source, settings)
        if (msg.action === 'keepImage') {
          if (!settings.cache) return false
          await imagePins(source, settings, msg)
          return true
        }
        if (msg.action === 'imageEdit') return editLine(source, settings, msg)
        if (msg.action === 'figure') {
          if (
            !msg.run ||
            typeof msg.text !== 'string' ||
            msg.text.length > (msg.followup && !msg.ocr ? 20000 : 5000) ||
            typeof msg.image !== 'string' ||
            msg.image.length > 1800000 ||
            !/^data:image\/jpeg;base64,\/9j\/[a-zA-Z0-9+/]+=*$/.test(msg.image)
          )
            throw Error('图片无效，请缩小选区。')
          const epoch = cacheEpoch
          return read(async (signal, preview) => {
            const generate = async () => {
              await requireModel(settings, key)
              signal.throwIfAborted()
              return explain(
                msg.ocr ? 'ocr' : msg.followup ? 'figureQuestion' : 'figure',
                msg.text,
                settings,
                key,
                signal,
                msg.image,
                preview,
              )
            }

            if (!msg.ocr) return generate()
            return recognizeImage(
              source,
              settings,
              msg.image,
              signal,
              msg.cacheOnly ? undefined : async () => (await generate()).text,
              () => epoch === cacheEpoch,
            )
          })
        }
        if (msg.action === 'peek') {
          if (!settings.onDemand) throw Error('按需显译已关闭')
          msg.kind = 'translation'
        } else if (!settings.dictionary && msg.action !== 'addTerm') throw Error('划词词典已关闭')
        if (msg.action === 'selectionInfo') return { auto: settings.contextAI }
        if (msg.action === 'addTerm') {
          const terms = upsert(settings.terms, msg.source, msg.target, msg.mode, msg.range, source)
          await chrome.storage.local.set({ settings: { ...settings, terms } })
          await broadcast({ action: 'glossary' })
          return true
        }
        if (
          !['formula', 'sentence', 'translation', 'concept', 'antecedent'].includes(msg.kind) ||
          typeof msg.text !== 'string' ||
          !msg.text.trim() ||
          msg.text.length > (msg.kind === 'formula' ? 5000 : 3000) ||
          !msg.run
        )
          throw Error('选区无效')
        await requireModel(settings, key)
        return read((signal, preview) =>
          explain(msg.kind, msg.text, settings, key, signal, undefined, preview),
        )
      }
      case 'fixSense':
      case 'sense':
      case 'lookup': {
        if (typeof msg.word !== 'string' || msg.word.length > 80) return null
        const { settings, key } = await config()
        if (!settings.dictionary || settings.rules[site] === 'never') return null
        if (
          !pdf &&
          !allowsHold(settings, site) &&
          settings.rules[site] !== 'auto' &&
          !(await status(tab))?.active
        )
          return null
        const { word, before, after, translated, run } = msg
        if (
          typeof before !== 'string' ||
          typeof after !== 'string' ||
          before.length + after.length > 800
        )
          return null
        settings.terms = effectiveTerms(settings.terms, source)
        const entry = await lookupWord(word, settings.terms)
        if (!entry) return null
        const passage = { before, after }
        const correction =
          'meaning:' +
          (await digest(
            JSON.stringify([
              source.split('#')[0],
              word.toLowerCase(),
              before,
              after,
              String(msg.locationId || '').slice(0, 100),
            ]),
          ))
        if (msg.action === 'fixSense') {
          if (typeof msg.meaning !== 'string' || msg.meaning.length > 240) throw Error('请检查词义')
          if (msg.meaning.trim()) await chrome.storage.local.set({ [correction]: msg.meaning.trim() })
          else await chrome.storage.local.remove(correction)
          return true
        }
        if (msg.action === 'lookup') {
          const saved = (await chrome.storage.local.get(correction))[correction]
          if (typeof saved === 'string' && saved)
            return { ...entry, auto: false, corrected: true, hint: { label: '本段修订', text: saved } }
        }
        const auto =
          (msg.refresh === true || (settings.contextAI && !entry.custom)) &&
          /[\p{L}\p{N}]/u.test(before + after)
        const epoch = cacheEpoch
        const senseKey =
          auto && settings.cache
            ? await digest(
                JSON.stringify([
                  'sense-v5',
                  settings.terms,
                  entry.custom,
                  cacheContext({ ...settings, terms: [], style: '' }, ''),
                  word,
                  before,
                  after,
                ]),
              )
            : ''
        // Recheck after the selection debounce, another tab may have filled the cache.
        const [cached] = senseKey ? await readCache([senseKey]).catch(() => []) : []
        if (msg.action === 'lookup') {
          if (cached) return { ...entry, hint: { label: '本段词义', text: cached }, auto: false }
          const hint = localSense(
            entry,
            passage,
            typeof translated === 'string' ? translated.slice(0, 4000) : '',
            typeof msg.localTitle === 'string' ? msg.localTitle.slice(0, 180) : '',
          )
          return { ...entry, hint, auto: auto && !connectionError(settings, !!key) }
        }
        if (!auto || !run || typeof run !== 'string') return null
        if (cached && !msg.refresh) return cached
        await requireModel(settings, key)
        return read(async (signal, preview) => {
          const sense = await modelSense(
            word,
            passage,
            settings,
            key,
            signal,
            entry.custom === '',
            preview,
          )
          if (senseKey && !signal.aborted && epoch === cacheEpoch)
            await saveCache([[senseKey, sense]]).catch(() => {})
          return sense
        }, 14000)
      }
      case 'hold': {
        const { settings, key } = await config()
        if (
          !sender.documentId ||
          !allowsHold(settings, site) ||
          /\.pdf(?:$|[?#])/i.test(sender.url || '')
        )
          return ''
        if (!(await chrome.permissions.contains({ origins: [pattern(site)] })))
          return '请先允许本站长按翻译'
        const issue = connectionError(settings, !!key)
        if (issue) return issue
        const { mode, appearance, hover, engine, connectionVersion } = settings
        const documentId = sender.documentId
        if (!(await status(tab)))
          await chrome.scripting.executeScript({
            target: { tabId: tab, documentIds: [documentId] },
            files: ['reading-ui.js', 'research.js', 'paired.js', 'actions.js', 'content.js'],
          })
        return chrome.tabs.sendMessage(
          tab,
          {
            action: 'paragraph',
            terms: effectiveTerms(settings.terms, sender.url!),
            site,
            engine,
            connectionVersion,
            display: { mode, appearance, hover },
          },
          { documentId },
        )
      }
      case 'auto':
        return start(tab, true, sender.documentId)
      case 'rank':
        if (!Number.isSafeInteger(msg.job) || ![-1, 0, 1, 2].includes(msg.priority)) return
        for (const [controller, job] of active) {
          if (
            job.tab !== tab ||
            job.run !== msg.run ||
            job.job !== msg.job ||
            !job.ticket ||
            job.ticket.priority === 0
          )
            continue
          if (msg.priority < 0) controller.abort()
          else job.ticket.priority = msg.priority
        }
        return
      case 'cancel':
        return cancel(tab, msg.run)
      case 'batch':
        return batch(tab, site, msg, pdf ? undefined : sender.documentId, source, progress)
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
    case 'history':
      return { remember: settings.remember, rows: withCounts(await visits(), await getNotes()) }
    case 'removeVisit':
      return removeVisit(msg.key)
    case 'openVisit': {
      const row = (await visits()).find((x) => x.key === msg.key)
      if (!row || !/^https?:/.test(row.url)) throw Error('这条记录已移除。')
      const site = siteFor(row.url)
      const resume = settings.remember && (allowsHold(settings, site) || settings.rules[site] === 'auto')
      const fragment =
        !resume && row.quote ? '#:~:text=' + encodeURIComponent(row.quote).replaceAll('-', '%2D') : ''
      return (await chrome.tabs.create({ url: row.url + fragment })).id
    }
    case 'openNote': {
      const n = (await getNotes()).find((n) => n.id === msg.id)
      if (!n || !/^https?:/.test(n.url)) throw Error('未找到网页来源。')
      const site = siteFor(n.url)
      const registered =
        (allowsHold(settings, site) || settings.rules[site] === 'auto') &&
        settings.rules[site] !== 'never'
      if (!registered || (n.photo && !n.photo.place)) {
        if (n.photo) {
          const place = n.photo.place
          const href = place?.fragment
            ? '#' + encodeURIComponent(place.fragment)
            : place && n.photo.caption
              ? '#:~:text=' + encodeURIComponent(n.photo.caption.slice(0, 150)).replaceAll('-', '%2D')
              : ''
          return (await chrome.tabs.create({ url: href ? n.url.split('#')[0] + href : n.url })).id
        }
        const href =
          n.url.split('#')[0] +
          '#:~:text=' +
          encodeURIComponent((n.example || n.word).slice(0, 180)).replaceAll('-', '%2D')
        return (await chrome.tabs.create({ url: href })).id
      }
      const dest = await chrome.tabs.create({ url: 'about:blank', active: false })
      await chrome.storage.session.set({ ['jump' + dest.id]: n.id })
      await chrome.tabs.update(dest.id!, { url: n.url, active: true })
      return dest.id
    }
    case 'desk': {
      const page = await chrome.tabs.get(msg.tab)
      const site = siteFor(page.url)
      if (!site || settings.rules[site] === 'never') throw Error('此页面无法开启研读。')
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: msg.tab },
        files: ['reading-ui.js', 'research.js', 'dictionary.js'],
      })
      return injectDesk(msg.tab, result.documentId)
    }
    case 'setShortcut': {
      const id = msg.id as Shortcut | undefined
      const shortcuts = { ...settings.shortcuts }
      if (id === undefined && msg.value === undefined) {
        for (const k of actions) delete shortcuts[k]
      } else if (id && actions.includes(id)) {
        if (msg.value === undefined) delete shortcuts[id]
        else shortcuts[id] = msg.value
      } else throw Error('快捷键设置无效')
      const native = await browserBindings()
      validate(shortcuts, native)
      await chrome.storage.local.set({ settings: { ...settings, shortcuts } })
      await broadcast({ action: 'shortcuts', shortcuts, native })
      return shortcuts
    }
    case 'metadata':
      return reviseNote(msg.id, msg.change)
    case 'note':
      return changeNote(msg.id, msg.note)
    case 'deleteNote':
      await changeNote(msg.id)
      await broadcast({ action: 'refreshMarks' })
      return true
    case 'info':
      return info
    case 'status':
      return status(msg.tab)
    case 'toggle':
      return toggle(msg.tab)
    case 'retry':
      return send(msg.tab, { action: 'retry' })
    case 'holdSetting':
      return setHold(settings, msg.site, msg.enabled, msg.tab)
    case 'rule':
      return setRule(msg.site, msg.rule, msg.tab)
    case 'clear':
      cacheEpoch++
      await broadcast({ action: 'peekReset' })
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
              'dictionary',
              'contextAI',
              'remember',
              'onDemand',
              'figureGesture',
              'adaptive',
              'typography',
              'speed',
              'speedEffort',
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
        ![next.chatgptAccount, next.chatgptModel, next.effort, next.speedEffort].every(
          (x) => typeof x === 'string',
        )
      )
        throw Error('无效的连接方式')
      if (!['normal', 'fast', 'ultrafast'].includes(next.speed) || typeof next.contextAI !== 'boolean')
        throw Error('设置无效')
      if (typeof next.dictionary !== 'boolean') throw Error('无效的词典设置')
      if (
        !['shift', 'direct'].includes(next.figureGesture) ||
        !validType(next.typography) ||
        [next.remember, next.onDemand, next.adaptive].some((v) => typeof v !== 'boolean')
      )
        throw Error('请检查阅读偏好')
      if (typeof next.hover !== 'boolean') throw Error('无效的悬浮对照设置')
      // Batches read current translation preferences on dispatch. Only a
      // different connection invalidates the tab's existing authorization.
      const changed =
        next.engine !== settings.engine ||
        next.chatgptAccount !== settings.chatgptAccount ||
        next.chatgptModel !== settings.chatgptModel
      if ('terms' in msg.patch) checkTerms(next.terms)
      if (changed) next.connectionVersion++
      await chrome.storage.local.set({ settings: next })
      if (['onDemand', 'remember', 'typography', 'figureGesture'].some((k) => k in msg.patch))
        await broadcast({
          action: 'preferences',
          prefs: {
            ...(await shortcutPrefs(next)),
            figureGesture: next.figureGesture,
            onDemand: next.onDemand,
            remember: next.remember,
            typography: next.typography,
          },
        })
      if (!changed && 'terms' in msg.patch) await broadcast({ action: 'glossary' })
      else if (!changed && ['style', 'effort', 'speed'].some((k) => k in msg.patch))
        await broadcast({ action: 'peekReset' })
      if ('dictionary' in msg.patch || 'contextAI' in msg.patch)
        await broadcast({ action: 'dictionary', enabled: next.dictionary })
      if (changed) {
        await stopReading()
      } else if ('mode' in msg.patch || 'appearance' in msg.patch || 'hover' in msg.patch) {
        const display = {
          ...('mode' in msg.patch && { mode: next.mode }),
          ...('appearance' in msg.patch && { appearance: next.appearance }),
          ...('hover' in msg.patch && { hover: next.hover }),
        }
        const update = { action: 'display', display }
        if (msg.tab) await send(msg.tab, update).catch(() => {})
        else await broadcast(update)
      }
      return (await config()).info
    }
    default:
      throw Error('未知操作')
  }
}
registerStreams(route)

// Settings share a single storage record. Queue read-modify-write operations in
// the worker so rapid changes survive even if the options tab closes immediately.
let writes = Promise.resolve()
chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const write = [
    'position',
    'removeVisit',
    'note',
    'deleteNote',
    'metadata',
    'revision',
    'keepImage',
    'imageEdit',
    'photoNote',
    'paperShelf',
    'readRoute',
    'fixSense',
    'bookmark',
    'save',
    'saveApi',
    'setShortcut',
    'removeKey',
    'rule',
    'addTerm',
    'holdSetting',
  ].includes(msg?.action)
  const request = write ? writes.then(() => route(msg, sender)) : route(msg, sender)
  if (write)
    writes = request.then(
      () => {},
      () => {},
    )
  request.then(
    (data) => respond({ ok: true, data }),
    (e) => respond({ ok: false, error: errorText(e) }),
  )
  return true
})
chrome.commands.onCommand.addListener(async (command, tab) => {
  if ((command !== 'toggle' && command !== 'palette') || !tab?.id) return
  try {
    const { settings } = await config()
    if (!siteFor(tab.url)) return
    if (settings.shortcuts[command] !== undefined) return
    if (command === 'palette') {
      const site = siteFor(tab.url)
      if (!site || settings.rules[site] === 'never' || /\.pdf(?:$|[?#])/i.test(tab.url || '')) return
      const [page] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        files: ['reading-ui.js', 'research.js', 'dictionary.js'],
      })
      await chrome.scripting.executeScript({
        target: { tabId: tab.id, documentIds: [page.documentId!] },
        func: () => globalThis.versoResearch.session.palette(),
      })
      return
    }
    await toggle(tab.id)
  } catch (e) {
    await chrome.action.setBadgeText({ tabId: tab.id, text: '!' })
    await chrome.action.setTitle({ tabId: tab.id, title: errorText(e) })
    const { settings, key } = await config()
    if (command === 'toggle' && connectionError(settings, !!key)) await chrome.runtime.openOptionsPage()
  }
})
chrome.runtime.onInstalled.addListener(() => {
  void syncRules()
})
chrome.runtime.onStartup.addListener(() => {
  void syncRules()
})
chrome.tabs.onRemoved.addListener((tab) => {
  cancel(tab)
  void chrome.storage.session.remove(['pdf-' + tab, 'tab-route:' + tab, 'jump' + tab])
})
chrome.permissions.onRemoved.addListener(async () => {
  const { settings } = await config()
  let changed = false
  for (const site of [...settings.holdSites]) {
    if (!(await chrome.permissions.contains({ origins: holdOrigins(site) }))) {
      settings.holdSites = settings.holdSites.filter((s) => s !== site)
      changed = true
    }
  }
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
