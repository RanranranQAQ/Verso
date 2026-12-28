import {
  DEFAULT_STYLE,
  styleV013,
  defaults,
  keepEnglish,
  technicalTerms,
  type Settings,
  type Term,
} from './shared.ts'

type Legacy = Partial<Omit<Settings, 'terms' | 'style'>> & {
  profile?: string
  style?: Record<string, string>
  terms?: (Term & { scope?: string })[]
}

// Run once before any settings reads. Keep the original settings in local
// storage in case two legacy rules specify different translations.
export function migrateSettings(value: unknown): Settings | undefined {
  if (!value || typeof value !== 'object') return
  const old = value as Legacy
  if (!old.profile && (!old.style || typeof old.style !== 'object')) return
  const { profile = 'ai', style = {}, terms: previousTerms, ...other } = old
  const terms: NonNullable<Legacy['terms']> = previousTerms ?? defaults.terms
  const instructions = new Set([
    DEFAULT_STYLE,
    ...Object.values(style)
      .map((s) => s.trim())
      .filter(Boolean),
  ])
  const chosen = new Map<string, Term>()
  const rank = (scope?: string) => (scope === profile ? 2 : !scope || scope === 'all' ? 1 : 0)
  const priorities = new Map<string, number>()
  for (const { source, target, scope } of terms) {
    const key = source.trim().toLowerCase()
    if (!key || (priorities.get(key) ?? -1) >= rank(scope)) continue
    chosen.set(key, { source: source.trim(), target })
    priorities.set(key, rank(scope))
  }
  return {
    ...defaults,
    ...other,
    style: [...instructions].join('\n'),
    terms: [...chosen.values()],
  }
}

// Only recognize an untouched v0.1.1 preset. User-edited rules always win.
const previousStyle = `使用自然、简洁的现代汉语，保留原文语气和逻辑关系。
根据上下文选用领域惯用译法，保持术语一致，保留 API 名、变量名、模型名和技术缩写。
准确保留假设、限定条件和证据强度，不夸大结论。保留引用、统计量和实验设置。`
export const styleV012 = `用自然凝练的中文，按意思重组句子，操作步骤先交代条件再写动作，避免重复。保留语气和言外之意。区分两种反讽。批评某个词掩盖了问题的严重性时，要说出“这样说太轻了”或“这么说已经很客气了”的意思，不按字面译比喻。用赞美表达不满时，保留表面的夸赞。
准确保留数字、单位、否定、边界条件、因果和证据强度。严格大于用“超过”，包含等号用“至少”。区分百分比和百分点。保持术语一致，保留 API 名、变量名、模型名和缩写，算法全称等用通行中文。中英文之间留空格。
逐处辨析多义词，即使在同一段内也可能换义。强化学习中的 actor、critic、advantage、rollout 保留英文。普通词义必须译成中文，如演员或参与者、评论家或批评者、优势或好处。rollout 只有指轨迹采样才保留，产品或平台则译为上线、推广或部署。
训练语境中优先用以下译法。prompt 提示词，completion 生成结果，worker 工作进程，learner 学习器，run 训练任务，microbatch 微批次，detach 从计算图中分离，trainer 训练器，surrogate objective 替代目标。`
type Stored = Omit<Partial<Settings>, 'engine'> & {
  engine?: Settings['engine'] | 'astra' | 'flash'
  astraConnection?: string
}
export function resolveSettings(value?: Stored): Settings {
  if (!value) return { ...defaults, rules: {} }
  const { engine, astraConnection, ...rest } = value
  const settings: Settings = {
    ...defaults,
    ...rest,
    engine: engine === 'api' || engine === 'flash' ? 'api' : 'chatgpt',
  }
  // Do not turn a dormant subscription into an active connection during a CLI upgrade.
  if (astraConnection === 'cli') settings.chatgptAccount = ''
  if (engine === 'flash') settings.apiBase = 'https://api.deepseek.com'
  // v0.2 stored the selected engine even with custom style. Do this only on
  // upgrade so later removals and explicit translations remain authoritative.
  if (
    !value.glossaryVersion &&
    value.terms &&
    (value.engine || value.style === DEFAULT_STYLE || value.style === styleV013)
  ) {
    const known = new Set(value.terms.map((t) => t.source.trim().toLowerCase()))
    const additions = technicalTerms
      .filter((t) => !known.has(t.toLowerCase()))
      .slice(0, Math.max(0, 500 - value.terms.length))
    settings.terms = [...value.terms, ...additions.map((source) => ({ source, target: '' }))]
  }
  if (settings.style === styleV013) settings.style = DEFAULT_STYLE
  if (settings.style === styleV012) {
    const defined = new Set(settings.terms.map((t) => t.source.trim().toLowerCase()))
    const added = keepEnglish
      .filter((source) => !defined.has(source))
      .map((source) => ({ source, target: '' }))
    return { ...settings, style: DEFAULT_STYLE, terms: [...added, ...settings.terms] }
  }
  const formerTerms = ['advantage', 'advantages', 'rollout', 'LLM']
  if (
    settings.style === previousStyle &&
    settings.terms.length === formerTerms.length &&
    settings.terms.every((t, i) => t.source === formerTerms[i] && t.target === '')
  ) {
    return { ...settings, style: DEFAULT_STYLE, terms: defaults.terms }
  }
  return settings
}
