const rlTerms =
  '逐处辨义。强化学习中的 actor、critic、advantage、rollout 保留英文。普通词义按上下文译为演员或参与者、评论家或批评者、优势或好处等。rollout 指采样轨迹或模型续写时保留，产品推广或上线时译成中文。'
const mlTerms = '训练语境中 completion 译为生成结果，surrogate objective 译为替代目标。'
const previousGeneral = `像中文作者一样行文，准确、简洁、流畅。拆开长定语，把目的、条件写成分句，少用“的”。避免照搬英文语序。保留反讽和言外之意。
忠实传达否定、因果和证据强度，区分主观判断与事实。保留数字、单位及上下界，区分百分比与百分点。保持术语一致，保留 API、变量、专名和缩写，角色和算法全称用中文。中英文之间留空格。`
export const styleV013 = /* @__PURE__ */ [previousGeneral, rlTerms, mlTerms].join('\n')
const general = `像中文作者那样写，用清楚的主谓关系替代层叠的长定语。保留语气、反讽和言外之意。
先用作者给的定义消解歧义。跨学科借喻若会误导读者，按研究对象的实际类别和用途命名。中英文之间留空格。
准确性优先。译文里的每个数量、程度、时间点和比较关系都必须在原文中有同等精度的依据。不得把主观判断写成事实、把相关写成因果。分清每个动作的主体、手段、方向。
保留否定、证据强度、数字、单位及上下界，区分百分比与百分点。保持术语一致，保留 API、变量、专名和缩写。机器学习文章面向研究者，prefill、on-policy、off-policy 等词按领域语境处理。`
export const DEFAULT_STYLE = /* @__PURE__ */ [general, rlTerms, mlTerms].join('\n')

// A deterministic glossary, independent of scroll order and cache hits. Include
// only entries seen in this batch. These are sense hints, never substitutions.
export const mlContext =
  /\b(?:LLMs?|AI|machine learning|deep learning|neural networks?|language models?|reinforcement learning|RLHF|RL|PPO|GRPO|alignment (?:eval(?:uation)?s?|training|research)|model (?:training|safety|behavior|eval(?:uation)?s?)|reward hacking|policy gradient|fine[- ]?tuning|inference engine)\b/i
const glossary: [RegExp, string][] = [
  [/\btarget models?\b/i, 'target model 目标模型'],
  [/\bmisalign(?:ed|ment)\b/i, 'misalignment 指行为时用“不对齐行为”'],
  [/\breplay(?:s|ing|ed)?\b/i, 'replay 回放'],
  [/\bprefills?\b/i, 'prefill 指已有输入内容时保留英文，指计算阶段时译预填充'],
  [/\b(?:on|off)-policy\b/i, 'on-policy、off-policy 保留英文'],
  [/\breward[- ]hack(?:s|ed)?\b/i, 'reward hack 作动词时表述为“进行 reward hacking”'],
  [/\bmodel organisms?\b/i, 'model organism 在安全研究中译为实验模型'],
  [/\bauditors?\b/i, '自动 auditor 审计模型'],
  [/\bgraders?\b/i, '自动 grader 评分模型'],
  [
    /\b(?:eval(?:uation)?|grader) awareness\b/i,
    'evaluation awareness 评估意识，grader awareness 对评分方式的觉察',
  ],
  [/\bheld[- ]out\b/i, 'held-out 留出'],
  [/\bground truth\b/i, 'ground truth 真实标签或参考答案'],
  [/\b(?:out[- ]of[- ]distribution|in[- ]distribution)\b/i, '区分分布外和分布内'],
]

// Custom instructions are always sent verbatim.
export function batchStyle(style: string, text: string, context = '') {
  if (style !== DEFAULT_STYLE) return style
  if (!/\b(?:actors?|critics?|advantages?|rollouts?)\b/i.test(text))
    style = style.replace('\n' + rlTerms, '')
  if (!/\b(?:completions?|surrogate objectives?)\b/i.test(text))
    style = style.replace('\n' + mlTerms, '')
  if (/[“"‘]|\b(?:understatement|sarcasm|ironic|great|wonderful|love|perfect)\b/i.test(text))
    style += '\n批评措辞太轻时译出“这么说已经很客气了”的意思，反讽式夸赞保留夸赞。'
  if (/\btrain(?:s|ed|ing)?\s+(?:out|away)\b(?![- ]of\b)/i.test(text))
    style +=
      '\n行为塑造中 train out/away X 意为“通过训练消除 X”。并列动作分步写，如“先识别某种习惯，再通过训练纠正它”。'
  if (/\b(?:less |more |not (?:very |as )?)confident (?:about|in)\b/i.test(text))
    style += '\n结合上下文写清把握较小的具体事项，区分能否发现、判断是否准确和事件是否发生。'
  if (/\b(?:partway|partly|somewhere|at some point|part of the way)\b/i.test(text))
    style += '\n进度或时间未给出比例时只写“途中”“中途”或“某个时刻”，不得补成“一半”“过半”或“中点”。'
  if (mlContext.test(context) || mlContext.test(text)) {
    const hints = glossary.filter(([pattern]) => pattern.test(text)).map(([, sense]) => sense)
    if (hints.length) style += '\n仅限对应的机器学习含义，' + hints.join('，') + '。'
  }
  return style
}
export const keepEnglish = ['prompt', 'worker', 'run', 'microbatch', 'detach', 'trainer', 'learner']
export const technicalTerms = ['token', 'tokenizer', 'reward hacking', 'logit', 'logprob', 'KV cache']
export type Engine = 'chatgpt' | 'api'
export const DEFAULT_MODEL = 'gpt-6.3-astra'
export const DEFAULT_EFFORT = 'medium'
export type Model = { id: string; name: string; efforts: string[]; defaultEffort: string }
export type Mode = 'dual' | 'only'
export type Appearance = 'line' | 'plain' | 'tint'
export type Term = { source: string; target: string; scope?: string; bilingual?: boolean }
export type Policy = 'auto' | 'manual' | 'never'
export type Typography = {
  font: 'inherit' | 'serif' | 'sans-serif'
  size: number
  line: number
  opacity: number
  gap: number
}
export type Settings = {
  engine: Engine
  connectionVersion: number
  chatgptModel: string
  effort: string
  speed: 'normal' | 'fast' | 'ultrafast'
  speedEffort: string
  remember: boolean
  onDemand: boolean
  shortcuts: import('./shortcuts.ts').Bindings
  figureGesture: 'shift' | 'direct'
  adaptive: boolean
  typography: Typography
  contextAI: boolean
  apiBase: string
  apiModel: string
  apiKeyId: string
  chatgptAccount: string
  glossaryVersion: number
  mode: Mode
  appearance: Appearance
  hover: boolean
  dictionary: boolean
  style: string
  terms: Term[]
  cache: boolean
  holdSites: string[]
  rules: Record<string, Policy>
}
export const defaults: Settings = /* @__PURE__ */ makeDefaults()
function makeDefaults(): Settings {
  return {
    engine: 'chatgpt',
    connectionVersion: 0,
    chatgptModel: DEFAULT_MODEL,
    effort: DEFAULT_EFFORT,
    speed: 'normal',
    speedEffort: '',
    remember: false,
    onDemand: false,
    figureGesture: 'shift',
    shortcuts: {},
    adaptive: false,
    typography: { font: 'inherit', size: 100, line: 165, opacity: 100, gap: 48 },
    contextAI: false,
    apiBase: '',
    apiModel: '',
    apiKeyId: '',
    chatgptAccount: '',
    glossaryVersion: 1,
    mode: 'dual',
    appearance: 'line',
    hover: false,
    dictionary: true,
    holdSites: [],
    cache: true,
    style: DEFAULT_STYLE,
    terms: [
      ...keepEnglish.map((source) => ({ source, target: '' })),
      { source: 'LLM', target: '' },
      { source: 'Group Relative Policy Optimization', target: '组相对策略优化' },
      ...technicalTerms.map((source) => ({ source, target: '' })),
    ],
    rules: {},
  }
}
export const MAX_CHARS = 8000
export const BATCH_SIZE = 6
export const STREAM_BATCH_SIZE = 10
export type TokenUsage = { input: number; cached: number; output: number; reasoning: number }
export type Block = {
  legacy?: string
  revision?: string
  prior?: string
  id: number
  text: string
  section?: string
  first?: string[]
}
export type ValidationEvent = {
  id: number
  attempt: number
  reason: string
  action: 'repaired' | 'retry' | 'failed'
}
type Counters = {
  lookups?: number
  cacheHits?: number
  estimated?: number
  estimatedInput?: number
  shared?: number
}
export type BatchReply = Counters & {
  cancelled?: boolean
  translations: Block[]
  hits: number
  requests: number
  tokens: number
  usage?: TokenUsage
  diagnostics?: ValidationEvent[]
  cacheMs: number
  modelMs: number
  error?: string
  recoverable?: boolean
}
export type Display = Pick<Settings, 'mode' | 'appearance' | 'hover'>
export type PageState = Counters & {
  busyMs?: number
  single?: boolean
  mode?: Mode
  active: boolean
  error: string
  translated: number
  repaired: number
  retried: number
  hits: number
  requests: number
  tokens: number
  usage?: TokenUsage
  pending: number
  failed: number
  scanned: number
  scanMs: number
  maxScanMs: number
  firstMs: number
  renderMs: number
  peakPending: number
  prepareMs: number
  cacheMs: number
  modelMs: number
}
export function siteFor(url = ''): string {
  try {
    const u = new URL(url)
    if (!['http:', 'https:'].includes(u.protocol) || u.hostname === 'chromewebstore.google.com')
      return ''
    return u.protocol + '//' + u.hostname
  } catch {
    return ''
  }
}
export function errorText(e: unknown) {
  return e instanceof Error ? e.message : '发生未知错误，请重试'
}
export async function rpc<T = void>(message: object): Promise<T> {
  const result = await chrome.runtime.sendMessage(message)
  if (!result?.ok) throw Error(result?.error || '扩展已更新，请刷新网页')
  if (result.data?.settings && typeof result.data.settings.style !== 'string') {
    throw Error('请在 chrome://extensions/ 中重新加载 Verso，再刷新当前页面。')
  }
  return result.data
}
export type PublicInfo = { settings: Settings; key: 'local' | 'session' | 'none' }

export function needsLogin(s: Settings) {
  return s.engine === 'chatgpt' && !s.chatgptAccount
}
export function connectionError(s: Settings, hasKey: boolean) {
  if (needsLogin(s)) return '请在模型连接中登录 ChatGPT。'
  if (s.engine === 'api' && !hasKey) return '请在模型连接中配置 API 地址和 API Key。'
  if (!(s.engine === 'api' ? s.apiModel : s.chatgptModel)) return '请在模型连接中选择翻译模型。'
  return ''
}
export function presetEffort(speed: Settings['speed'], levels: string[]) {
  const choices =
    speed === 'ultrafast'
      ? ['ultrafast', 'none', 'minimal', 'fast', 'low']
      : speed === 'fast'
        ? ['fast', 'low', 'minimal', 'none']
        : []
  return choices.find((level) => levels.includes(level)) || ''
}
export function effectiveEffort(s: Settings) {
  return (s.speed !== 'normal' && s.speedEffort) || s.effort
}
export function modelName(s: Settings) {
  if (s.engine === 'api') return s.apiModel
  return s.chatgptModel === DEFAULT_MODEL ? 'GPT-6.3-Astra' : s.chatgptModel
}
