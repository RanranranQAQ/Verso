import test from 'node:test'
import assert from 'node:assert/strict'
import {
  messages,
  sortedTerms,
  protector,
  validMarkers,
  parseTranslations,
  translateBatch,
} from '../src/translate.ts'
import { migrateSettings, resolveSettings, styleV012 } from '../src/migrate.ts'
import { defaults, siteFor, batchStyle } from '../src/shared.ts'
import { cacheContext } from '../src/cache.ts'

const fixed = {
  ...defaults,
  engine: 'api',
  apiBase: 'https://example.org/v1',
  apiModel: 'custom-model',
  style: '全局术语保持原文。',
  terms: [...defaults.terms, { source: 'advantage', target: '' }, { source: 'advantages', target: '' }],
}
const protect = protector(sortedTerms(fixed.terms))
test('保留原始词形、忽略大小写、避开单词片段和格式占位符', () => {
  const item = protect({ id: 1, text: '⟦1⟧Advantage⟦/1⟧ disadvantages advantages advantage_fn ⟦C2⟧' })
  assert.equal(item.text, '⟦T0⟧ disadvantages ⟦T1⟧ advantage_fn ⟦C2⟧')
  assert.deepEqual(item.values, ['Advantage', 'advantages'])
})
test('全局术语支持长词优先和特殊符号', () => {
  const terms = [
    { source: 'C++', target: '' },
    { source: 'gradient', target: '梯度' },
    { source: 'Policy Gradient', target: '策略梯度' },
  ]
  const input = protector(sortedTerms(terms))({ id: 0, text: 'C++ policy gradient gradient' })
  assert.deepEqual(input.values, ['C++', '策略梯度', '梯度'])
  assert.deepEqual(parseTranslations('{"translations":[{"id":0,"text":"⟦T1⟧ ⟦T0⟧ ⟦T2⟧"}]}', [input]), [
    { id: 0, text: '策略梯度 C++ 梯度' },
  ])
})
test('标记缺失、重复、交叉、伪造时拒绝渲染', () => {
  const input = '⟦1⟧a⟦/1⟧⟦2⟧b⟦/2⟧⟦C3⟧'
  for (const s of [
    input.slice(0, -4),
    input + '⟦C3⟧',
    input + '⟦9⟧',
    input + '⟦T⟧',
    '⟦2⟧乙⟦/2⟧⟦1⟧甲⟦C3⟧⟦/1⟧',
    '⟦1⟧ ⟦/1⟧⟦2⟧乙⟦/2⟧⟦C3⟧',
    '⟦1⟧⟦2⟧⟦/1⟧⟦/2⟧⟦C3⟧',
  ])
    assert.equal(validMarkers(input, s), false)
  assert.ok(validMarkers(input, '⟦2⟧乙⟦/2⟧⟦1⟧甲⟦/1⟧⟦C3⟧'))
})
test('拒绝空白、重复 ID、非字符串，忽略多余条目', () => {
  const block = protect({ id: 1, text: 'Hello' })
  for (const s of [
    '',
    '  ',
    'null',
    '[]',
    '{"translations":[{"id":1,"text":true}]}',
    '{"translations":[{"id":1,"text":"a"},{"id":1,"text":"b"}]}',
  ]) {
    assert.deepEqual(parseTranslations(s, [block]), [])
  }
})
test('缓存随标题、术语、风格变化，不受显示方式影响', () => {
  const cache = (s = {}, title = 'A') => cacheContext({ ...defaults, ...s }, title)
  assert.equal(cache(), cache({ mode: 'only' }))
  assert.notEqual(cache(), cache({}, 'B'))
  assert.notEqual(cache(), cache({ style: 'formal' }))
  assert.notEqual(cache(), cache({ terms: [] }))
})
test('批量 JSON 仅重试缺失条目，保持术语原文，不发送特定供应商参数', async (t) => {
  const calls = []
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    assert.equal(url, 'https://example.org/v1/chat/completions')
    const body = JSON.parse(init.body)
    assert(body.messages[0].content.includes(fixed.style))
    assert.equal(body.model, 'custom-model')
    assert.equal(body.temperature, undefined)
    assert.equal(body.thinking, undefined)
    assert.equal(body.response_format.type, 'json_object')
    calls.push(JSON.parse(body.messages[1].content).items.map((b) => b.id))
    const translations =
      calls.length === 1
        ? [
            { id: 2, text: '好' },
            { id: 1, text: '优势' },
          ]
        : [{ id: 1, text: '⟦T0⟧' }]
    return Response.json({
      choices: [{ message: { content: JSON.stringify({ translations }) } }],
      usage: { total_tokens: 30 },
    })
  })
  const stats = { requests: 0, tokens: 0 }
  const results = await translateBatch(
    'test',
    [
      { id: 1, text: 'advantage' },
      { id: 2, text: 'Good' },
    ],
    'title',
    fixed,
    new AbortController().signal,
    stats,
  )
  assert.deepEqual(results, [
    { id: 2, text: '好' },
    { id: 1, text: 'advantage' },
  ])
  assert.deepEqual(calls, [[1, 2], [1]])
  assert.deepEqual(stats, {
    requests: 2,
    tokens: 60,
    diagnostics: [{ id: 1, attempt: 1, reason: 'missing-term', action: 'retry' }],
  })
})
test('认证失败不重试，不泄露密钥', async (t) => {
  const mock = t.mock.method(globalThis, 'fetch', async () => new Response('secret', { status: 401 }))
  await assert.rejects(
    translateBatch('secret', [{ id: 1, text: 'Good' }], 'title', fixed, new AbortController().signal, {
      requests: 0,
      tokens: 0,
    }),
    /API Key 无效/,
  )
  assert.equal(mock.mock.calls.length, 1)
})
test('站点规则精确限定协议和主机，拒绝浏览器内置页面', () => {
  assert.equal(siteFor('https://Example.com:8000/abc'), 'https://example.com')
  assert.equal(siteFor('chrome://settings'), '')
  assert.equal(siteFor('file:///abc'), '')
  assert.equal(siteFor('https://chromewebstore.google.com/abc'), '')
})

test('迁移旧设置时合并要求和术语，优先原先选中的译法，保留网站及阅读设置', () => {
  const old = {
    profile: 'paper',
    mode: 'only',
    cache: false,
    rules: { 'https://example.org': 'auto' },
    style: { ai: '保留缩写', paper: '忠实原文', general: '保留缩写' },
    terms: [
      { scope: 'all', source: 'policy', target: '政策' },
      { scope: 'paper', source: 'Policy', target: '策略' },
      { scope: 'ai', source: 'policy', target: '' },
      { scope: 'ai', source: 'advantage', target: '' },
      { scope: 'general', source: 'API', target: '接口' },
      { scope: 'all', source: 'API', target: '' },
    ],
  }
  const result = migrateSettings(old)
  assert.equal(result.style, defaults.style + '\n保留缩写\n忠实原文')
  assert.deepEqual(result.terms, [
    { source: 'Policy', target: '策略' },
    { source: 'advantage', target: '' },
    { source: 'API', target: '' },
  ])
  assert.equal(result.mode, 'only')
  assert.equal(result.cache, false)
  assert.deepEqual(result.rules, old.rules)
  assert(!('profile' in result))
  assert.equal(migrateSettings(result), undefined)
  assert.equal(migrateSettings(undefined), undefined)
  assert.deepEqual(migrateSettings({ ...old, terms: [] }).terms, [])
})

test('仅替换未修改的旧版默认组合，不改变网站、阅读、缓存或自定义设置', () => {
  const style = `使用自然、简洁的现代汉语，保留原文语气和逻辑关系。
根据上下文选用领域惯用译法，保持术语一致，保留 API 名、变量名、模型名和技术缩写。
准确保留假设、限定条件和证据强度，不夸大结论。保留引用、统计量和实验设置。`
  const pref = { mode: 'only', cache: false, rules: { 'https://example.org': 'auto' } }
  const terms = ['advantage', 'advantages', 'rollout', 'LLM'].map((source) => ({ source, target: '' }))
  const old = { ...defaults, ...pref, style, terms }
  assert.deepEqual(resolveSettings(old), { ...defaults, ...pref })
  assert.equal(old.style, style)
  for (const change of [
    { style: style + '\n特别要求' },
    { terms: [] },
    { terms: terms.slice().reverse() },
    { terms: [{ source: 'advantage', target: '优势值' }, ...terms.slice(1)] },
  ]) {
    const edited = { ...old, ...change }
    assert.deepEqual(resolveSettings(edited), edited)
  }
  assert.deepEqual(resolveSettings(), defaults)
})

test('默认设置只在明确的强化学习搭配里保护 advantage，显式术语优先', () => {
  const mark = protector(defaults.terms, { title: 'Policy optimization with GRPO' })
  const input = {
    id: 1,
    text: 'An advantage of PPO is that it uses estimated advantages. A negative ⟦1⟧advantage⟦/1⟧ may occur.',
  }
  const out = mark(input)
  assert.deepEqual(out.values, ['advantages', 'advantage'])
  assert.equal(
    out.text,
    'An advantage of PPO is that it uses estimated ⟦T0⟧. A negative ⟦T1⟧ may occur.',
  )
  assert.deepEqual(
    mark({
      id: 2,
      text: 'Compare the relative advantages of two policies and their advantage functions.',
    }).values,
    ['advantage'],
  )
  assert.deepEqual(
    protector([], { title: 'Business' })({ id: 2, text: 'The rollout gives us a relative advantage.' })
      .values,
    [],
  )
  assert.deepEqual(protector([])(input).values, [])
  const custom = protector(
    sortedTerms([
      { source: 'estimated advantages', target: '估计值' },
      { source: 'advantage', target: '优势值' },
    ]),
    { title: 'GRPO' },
  )
  assert.deepEqual(custom(input).values, ['优势值', '估计值', '优势值'])
})
test('默认要求按需携带术语示例，自定义全局要求逐字保留', () => {
  const custom = defaults.style + '\n不使用半角符号'
  assert.equal(batchStyle(custom, 'News'), custom)
  assert.equal(batchStyle(defaults.style, 'Actors using completions.'), defaults.style)
  assert(!batchStyle(defaults.style, 'A theatre critic.').includes('microbatch'))
  assert(!batchStyle(defaults.style, 'Process the document.').includes('critic'))
  const plain = messages([protect({ id: 1, text: 'A short sentence.' })], custom, '')
  assert(plain[0].content.includes(custom))
  assert(!plain[0].content.includes('<b1>'))
})
test('链接和强调可整体移位，代码或术语不可移出原父节点，字面标签保持原样', () => {
  const input = protect({ id: 7, text: 'See ⟦1⟧⟦C2⟧⟦/1⟧ ⟦3⟧before use⟦/3⟧.' })
  const sent = JSON.parse(messages([input], '', '')[1].content).items[0]
  assert.equal(sent.text, 'See ⟦C2⟧ <b3>before use</b3>.')
  const decode = (text, i = input) =>
    parseTranslations(JSON.stringify({ translations: [{ id: 7, text }] }), [i])
  assert.deepEqual(decode('<b3>使用前</b3>请查阅⟦C2⟧。'), [
    { id: 7, text: '⟦3⟧使用前⟦/3⟧请查阅⟦1⟧⟦C2⟧⟦/1⟧。' },
  ])
  assert.deepEqual(decode('<b3>⟦C2⟧</b3>请查阅使用前。'), [])
  assert.deepEqual(decode('<b3> </b3>使用前请查阅⟦C2⟧。'), [])
  assert(!validMarkers('⟦1⟧⟦T0⟧⟦/1⟧', '⟦T0⟧⟦1⟧译文⟦/1⟧'))
  assert(!validMarkers('⟦1⟧x⟦/1⟧⟦2⟧y⟦/2⟧', '⟦1⟧⟦2⟧译文⟦/2⟧⟦/1⟧'))
  const literal = protect({ id: 7, text: 'Use <b1> within ⟦1⟧this section⟦/1⟧' })
  assert.equal(JSON.parse(messages([literal], '', '')[1].content).items[0].text, literal.text)
  assert.equal(decode('在⟦1⟧本节⟦/1⟧内使用 <b1>', literal)[0].text, '在⟦1⟧本节⟦/1⟧内使用 <b1>')
})

test('短语的指定译法跨页一致，单个术语和代码的外层格式在本地还原', () => {
  const input = protector(sortedTerms(defaults.terms))({
    id: 9,
    text: 'Use ⟦1⟧Group Relative Policy Optimization⟦/1⟧ in ⟦2⟧⟦C3⟧⟦/2⟧.',
  })
  assert.equal(input.text, 'Use ⟦T0⟧ in ⟦C3⟧.')
  const result = parseTranslations(
    JSON.stringify({ translations: [{ id: 9, text: '在 ⟦C3⟧ 中使用⟦T0⟧。' }] }),
    [input],
  )
  assert.deepEqual(result, [{ id: 9, text: '在 ⟦2⟧⟦C3⟧⟦/2⟧ 中使用⟦1⟧组相对策略优化⟦/1⟧。' }])
  assert.deepEqual(parseTranslations('{"translations":[{"id":9,"text":"⟦T0⟧"}]}', [input]), [])
})

test('条件短语和代码同批翻译，缺失、复制英文、纯标点或伪造标记时拒收', () => {
  const input = protect({ id: 4, text: 'Read ⟦C1⟧ ⟦2⟧only after installation⟦/2⟧.' })
  const body = (retry) => JSON.parse(messages([input], defaults.style, '', retry)[1].content).items[0]
  assert.deepEqual(body(false), {
    id: 4,
    text: 'Read ⟦C1⟧ ⟦F2⟧.',
    phrases: { F2: 'only after installation' },
  })
  assert.deepEqual(body(true), { id: 4, text: 'Read ⟦C1⟧ <b2>only after installation</b2>.' })
  const decode = (value, text = '⟦F2⟧才阅读 ⟦C1⟧。') =>
    parseTranslations(JSON.stringify({ translations: [{ id: 4, text, phrases: { F2: value } }] }), [
      input,
    ])
  const expected = [{ id: 4, text: '⟦2⟧仅在安装后⟦/2⟧才阅读 ⟦C1⟧。' }]
  assert.deepEqual(decode('仅在安装后'), expected)
  assert.deepEqual(decode('仅在安装后', '仅在安装后才阅读 ⟦C1⟧ ⟦F2⟧。'), expected)
  assert.deepEqual(decode('仅在安装后', '仅在安装后阅读。⟦F2⟧才阅读 ⟦C1⟧。'), [
    { id: 4, text: '仅在安装后阅读。⟦2⟧仅在安装后⟦/2⟧才阅读 ⟦C1⟧。' },
  ])
  assert.deepEqual(decode(undefined, '<b2>仅在安装后</b2>才阅读 ⟦C1⟧。'), expected)
  for (const x of ['。', '', undefined, 3, '⟦C1⟧', 'Only after installation'])
    assert.deepEqual(decode(x), [])
  assert.deepEqual(decode(undefined, '<b2>。</b2>阅读 ⟦C1⟧。'), [])
})

test('七个保留词按原词形恢复，复数、显式覆盖及词界互不干扰', () => {
  const terms = ['prompt', 'worker', 'run', 'microbatch', 'detach', 'trainer', 'learner']
  const forms = [
    ...terms,
    'Prompts',
    'WORKERS',
    'runs',
    'microbatches',
    'detaches',
    'Trainers',
    'learners',
  ]
  assert.deepEqual(
    protector(defaults.terms)({
      id: 1,
      text: forms.join(' ') + ' runtime rerun prompt_id detached retrainer',
    }).values,
    forms,
  )
  const custom = [
    ...defaults.terms,
    { source: 'workers', target: '进程' },
    { source: 'batch workers', target: '批处理进程' },
  ]
  assert.deepEqual(protector(custom)({ id: 1, text: 'worker Workers batch workers' }).values, [
    'worker',
    '进程',
    '批处理进程',
  ])
  assert.deepEqual(
    protector([{ source: 'worker', target: '进程' }])({ id: 1, text: 'workers' }).values,
    [],
  )
  assert.deepEqual(
    protector(defaults.terms.filter((t) => t.source !== 'run'))({ id: 1, text: 'run runs' }).values,
    [],
  )
  assert.doesNotMatch(defaults.style, /工作进程|提示词|训练器|学习器|从计算图中分离|微批次|训练任务/)
})
test('0.1.2 默认要求迁移后保留用户词条和网站规则，删除的词不会重新加入', () => {
  const existing = {
    style: styleV012,
    terms: [
      { source: 'Worker', target: '进程' },
      { source: 'lab', target: '实验室' },
    ],
    mode: 'only',
    rules: { 'https://example.com': 'never' },
  }
  const migrated = resolveSettings(existing)
  assert.equal(migrated.terms.length, 8)
  assert.deepEqual(migrated.terms.slice(-2), existing.terms)
  assert.equal(migrated.style, defaults.style)
  assert.equal(migrated.mode, existing.mode)
  assert.deepEqual(migrated.rules, existing.rules)
  assert.deepEqual(resolveSettings({ ...migrated, terms: [] }).terms, [])
  const custom = { ...existing, style: styleV012 + '\n用户的要求' }
  assert.deepEqual(resolveSettings(custom), { ...defaults, ...custom })
})
test('仅传命中的领域用词和方向提示，保留跨领域词义', () => {
  const forML = (t) => batchStyle(defaults.style, t, 'Machine learning in practice')
  assert.match(forML('Prefill and replay'), /prefill.*预填充/)
  assert.match(forML('Prefill and replay'), /replay 回放/)
  assert.doesNotMatch(forML('Prefill and replay'), /审计模型|实验模型/)
  assert.doesNotMatch(
    batchStyle(defaults.style, 'The auditor compared model organisms.', 'A guide to ecology'),
    /审计模型|实验模型/,
  )
  assert.match(forML('Training away unsafe habits.'), /通过训练消除/)
  assert.doesNotMatch(forML('We train a policy.'), /通过训练消除/)
  assert.doesNotMatch(batchStyle(defaults.style, 'I took a train out of town.'), /通过训练消除/)
  assert.equal(batchStyle('自定义', 'training away harmful behavior', 'AI'), '自定义')
})
test('同一章节每批只传一次，混合章节保留对应关系', () => {
  const send = (...sections) =>
    JSON.parse(
      messages(
        sections.map((section, id) => protect({ id, section, text: 'Word' })),
        defaults.style,
        'Title',
      )[1].content,
    )
  const common = send('One', 'One')
  assert.equal(common.section, 'One')
  assert(common.items.every((i) => !i.section))
  const mixed = send('One', 'Two', undefined)
  assert.deepEqual(
    mixed.items.map((i) => i.section),
    ['One', 'Two', undefined],
  )
  assert.equal(mixed.section, undefined)
})
test('纯术语标签在本地还原，包括格式，不发请求', async (t) => {
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected API request'))
  const stats = { requests: 0, tokens: 0 }
  const labels = await translateBatch(
    'test',
    [
      { id: 2, text: '⟦1⟧Workers⟦/1⟧' },
      { id: 3, text: 'Group Relative Policy Optimization' },
    ],
    '',
    defaults,
    new AbortController().signal,
    stats,
  )
  assert.deepEqual(labels, [
    { id: 2, text: '⟦1⟧Workers⟦/1⟧' },
    { id: 3, text: '组相对策略优化' },
  ])
  assert.deepEqual(stats, { requests: 0, tokens: 0 })
})
test('恢复行内术语的中英文间距，不改自定义排版', () => {
  const item = protector(defaults.terms)({
    id: 6,
    text: 'The ⟦1⟧target⟦/1⟧ sends a ⟦2⟧prompt⟦/2⟧ to the worker.',
  })
  const raw = JSON.stringify({ translations: [{ id: 6, text: '被测的 <b1>模型</b1>发送⟦T0⟧给⟦T1⟧。' }] })
  assert.equal(parseTranslations(raw, [item])[0].text, '被测的⟦1⟧模型⟦/1⟧发送 ⟦2⟧prompt⟦/2⟧ 给 worker。')
  assert.equal(
    parseTranslations(raw, [item], false)[0].text,
    '被测的 ⟦1⟧模型⟦/1⟧发送⟦2⟧prompt⟦/2⟧给worker。',
  )
})

test('同段内区分对话前缀和推理计算阶段，术语不依赖分批顺序', () => {
  const title = 'LLM chat systems'
  const protect = protector(defaults.terms, { title })
  const block = {
    id: 1,
    text: 'A prefill contains previous messages. Chunked prefill lowers latency. We sample from several prefills.',
  }
  assert.deepEqual(protect(block).values, ['prefill', 'prefills'])
  assert.deepEqual(protect({ id: 2, text: 'Compare prefill latency and decode speed.' }).values, [])
  assert.deepEqual(
    protector([], { title: 'Web forms' })({ id: 2, text: 'Use prefill for this form.' }).values,
    [],
  )
  assert.deepEqual(
    protector([{ source: 'prefill', target: '前缀' }], { title })({
      id: 3,
      text: 'A prefill contains previous messages.',
    }).values,
    ['前缀'],
  )
  assert.deepEqual(protector([])(block).values, [])
})

test('技术词、连字符、复数和链接按原样保留，显式译法优先', () => {
  const list = [
    'token',
    'tokens',
    'Tokenizer',
    'tokenizers',
    'reward hacking',
    'reward-hacking',
    'Logits',
    'logprob',
    'log-probs',
    'KV cache',
    'KV-caches',
  ]
  const mark = protector(defaults.terms)
  assert.deepEqual(
    mark({ id: 8, text: list.join(', ') + ', token_id tokenize tokenization' }).values,
    list,
  )
  const inp = mark({ id: 1, text: 'Prevent ⟦1⟧reward hacking⟦/1⟧ using token counts.' })
  const raw = JSON.stringify({ translations: [{ id: 1, text: '按⟦T1⟧数量防止⟦T0⟧。' }] })
  assert.equal(parseTranslations(raw, [inp])[0].text, '按 token 数量防止 ⟦1⟧reward hacking⟦/1⟧。')
  assert.deepEqual(
    protector([
      ...defaults.terms,
      { source: 'tokens', target: '自定复数' },
      { source: 'input token', target: '输入单位' },
    ])({ id: 1, text: 'input token tokens' }).values,
    ['输入单位', '自定复数'],
  )
})

test('只在原层级恢复唯一的完整术语，保留外层链接，不误修代码、标识符、歧义或自定义译法', () => {
  const source = protect({ id: 7, text: 'Use ⟦2⟧the worker⟦/2⟧ to read ⟦C3⟧.' })
  const decode = (text, input = source) =>
    parseTranslations(JSON.stringify({ translations: [{ id: 7, text }] }), [input])
  assert.deepEqual(
    decode('使用<b2>这个 worker</b2>读取 ⟦C3⟧。'),
    decode('使用<b2>这个⟦T0⟧</b2>读取 ⟦C3⟧。'),
  )
  const wrapped = protect({ id: 7, text: 'Use ⟦2⟧worker⟦/2⟧ now.' })
  assert.deepEqual(decode('现在使用 worker。', wrapped), [{ id: 7, text: '现在使用 ⟦2⟧worker⟦/2⟧。' }])
  for (const bad of [
    '使用<b2>这个</b2> worker 读取 ⟦C3⟧。',
    '使用<b2>这个 worker worker</b2>读取 ⟦C3⟧。',
    '使用<b2>这个 worker_id</b2>读取 ⟦C3⟧。',
    '使用<b2>这个 https://example.org/worker</b2>读取 ⟦C3⟧。',
    '使用<b2>这个 worker</b2>读取 ⟦C4⟧。',
    '使用<b2>这个 worker</b2>读取 ⟦C3⟧ ⟦C3⟧。',
    '使用<b2>这个 worker</b2>读取 ⟦T9⟧ ⟦C3⟧。',
    '使用<b2>这个 worker</b2>读取。',
    '使用<b2>这个⟦T0⟧⟦T0⟧</b2>读取 ⟦C3⟧。',
  ])
    assert.deepEqual(decode(bad), [], bad)
  const custom = protector([{ source: 'worker', target: 'agent' }])({ id: 7, text: 'Use worker.' })
  assert.deepEqual(decode('使用 agent。', custom), [])
})

test('只有原文另有对应动词且额外标记在正文中，才展开重复的链接内术语', () => {
  const local = protector([{ source: 'load testing', target: '' }])
  const linked = 'A ⟦1⟧load testing method⟦/1⟧'
  const decode = (text, source = linked + ' lets us load test the service.') =>
    parseTranslations(JSON.stringify({ translations: [{ id: 5, text }] }), [
      local({ id: 5, text: source }),
    ])
  const valid = '一种<b1>⟦T0⟧ 方法</b1>可以用于 load testing。'
  const twice = valid.replace('load testing', '⟦T0⟧')
  assert.equal(decode(valid).length, 1)
  assert.deepEqual(decode(twice), decode(valid))
  assert.deepEqual(decode(twice.replace('用于 ⟦T0⟧', '用于⟦T0⟧')), decode(valid))
  assert.deepEqual(decode(twice + '还有 load testing。'), [])
  assert.deepEqual(decode(twice, linked + ' alone.'), [])
  assert.deepEqual(decode(twice.replace('⟦T0⟧', '其他')), [])
  assert.deepEqual(decode(twice + '⟦T0⟧'), [])
})

test('按段区分缺失、编号异常和标记错误，诊断不包含正文', () => {
  const inputs = [1, 2, 3, 4].map((id) => protect({ id, text: 'PRIVATE paragraph' }))
  const events = []
  const decode = (translations) =>
    parseTranslations(JSON.stringify({ translations }), inputs, true, (id, reason) =>
      events.push({ id, reason }),
    )
  const output = decode([
    { id: 11, text: 'PRIVATE' },
    { id: 2, text: '重复' },
    { id: 2, text: '重复' },
    { id: 3, text: '<b1>伪造格式</b1>' },
    { id: 4, text: '通过' },
  ])
  assert.deepEqual(output, [{ id: 4, text: '通过' }])
  assert.deepEqual(events, [
    { id: 1, reason: 'missing-id-with-extra' },
    { id: 2, reason: 'duplicate-id' },
    { id: 3, reason: 'unexpected-marker' },
  ])
})
