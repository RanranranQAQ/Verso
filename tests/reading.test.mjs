import test from 'node:test'
import { literal, maskLiterals } from '../src/inline.ts'
import assert from 'node:assert/strict'
import { localSense, parseSense } from '../src/sense.ts'
import { defaults, presetEffort, effectiveEffort } from '../src/shared.ts'
import { cacheContext } from '../src/cache.ts'
import { resolveSettings } from '../src/migrate.ts'

const bank = { word: 'bank', base: '', definition: 'n. 银行, 河岸' }
test('同段重复选词按所在句子消歧，优先采用已配置术语', () => {
  const first = { before: 'I deposited money at the ', after: '. We rested on the river bank.' }
  const second = { before: 'I deposited money at the bank. We rested on the river ', after: '.' }
  assert.match(localSense(bank, first).text, /银行/)
  assert.match(localSense(bank, second).text, /河岸/)
  assert.equal(localSense({ ...bank, custom: '自定义' }, first, '河岸').text, '自定义')
  assert.equal(localSense(bank, { before: 'The ', after: ' is nearby.' }, '河岸在附近。').text, '河岸')
  assert.equal(localSense(bank, { before: 'The ', after: ' is nearby.' }), undefined)
})
test('技术词义依据段落线索，避免将身份令牌误解为词元', () => {
  const token = { word: 'tokens', base: 'token', definition: '', technical: '词元' }
  assert.equal(localSense(token, { before: 'A language model generates ', after: '.' }).text, '词元')
  assert.match(
    localSense(token, { before: "The login service's access ", after: ' expired.' }).text,
    /令牌/,
  )
  assert.equal(localSense(token, { before: 'A little ', after: ' of appreciation.' }), undefined)
})
test('速度预设仅使用模型声明的档位，手选强度与实际缓存隔离', () => {
  assert.equal(presetEffort('fast', ['low', 'medium', 'none']), 'low')
  assert.equal(presetEffort('ultrafast', ['low', 'medium', 'none']), 'none')
  assert.equal(presetEffort('ultrafast', ['low', 'medium']), 'low')
  assert.equal(presetEffort('ultrafast', ['high']), '')
  const fast = { ...defaults, speed: 'fast', speedEffort: 'low', effort: 'high' }
  assert.equal(effectiveEffort(fast), 'low')
  assert.equal(effectiveEffort({ ...fast, speed: 'normal' }), 'high')
  assert.notEqual(cacheContext(fast, ''), cacheContext({ ...fast, speed: 'normal' }, ''))
  assert.equal(cacheContext(fast, ''), cacheContext({ ...defaults, effort: 'low' }, ''))
  assert.equal(resolveSettings({ effort: 'high' }).contextAI, false)
  assert.equal(resolveSettings({ effort: 'high' }).speed, 'normal')
})
import { definitions } from '../src/definitions.ts'
test('短标题识别 Transformer，折叠并去重其他释义', () => {
  const entry = {
    word: 'Transformer',
    base: '',
    definition: 'n. 变压器, 促使变化的人\n[化] 变压器',
    technical: '基于注意力机制的神经网络架构',
  }
  const title = 'A Visual Guide to Looped Transformers'
  const hint = localSense(entry, { before: 'What is a Looped ', after: '?' })
  assert.equal(hint.text, entry.technical)
  assert.equal(localSense(entry, { before: '', after: '' }, '', title).text, entry.technical)
  const electrical = localSense(entry, { before: 'The voltage of the ', after: ' is high.' }, '', title)
  assert.equal(electrical.text, '变压器')
  assert.deepEqual(
    definitions(entry, hint.text).map((x) => x.text),
    [entry.technical, '变压器、促使变化的人'],
  )
})

test('TeX、Unicode 上下标和反引号代码按原位保护，价格和被转义的美元符号保留', () => {
  const values = [
    '$x=2$',
    '$$a+b\n=c$$',
    '\\(f(x)\\)',
    '\\[a+b\\]',
    '\\begin{align*}a\\\\b\\end{align*}',
    'H₂O',
    'x²',
    '10⁶',
    '`a.b()`',
    '``var x``',
    '¹',
  ]
  const prose = 'Price $5 or $10 and \\$42, evidence¹'
  const text = values.slice(0, -1).join(' plus ') + ' ' + prose
  assert.deepEqual(
    Array.from(text.matchAll(literal), (m) => m[0]),
    values,
  )
  assert.equal(maskLiterals(text).length, text.length)
  assert(maskLiterals(text).includes(prose.slice(0, -1)))
  assert.equal(maskLiterals('Missing $end and `open'), 'Missing $end and `open')
})

test('辨义清理多余标点，拒绝错项、多行和无关输出', () => {
  const parse = (text, id = 1) => parseSense(JSON.stringify({ translations: [{ id, text }] }))
  assert.equal(parse(' “注意力机制。” '), '注意力机制')
  assert.throws(() => parse('银行', 2))
  for (const bad of ['attention', '河岸；银行', '银行\n河岸', '<b>河岸</b>', '例'.repeat(49)])
    assert.throws(() => parse(bad))
})

test('论文中的语境义去掉重复标题，不把模型名当作普通名词', async () => {
  const { technicalGloss } = await import('../src/sense.ts')
  const context = { before: 'Our model architecture ', after: ' uses attention vectors.' }
  assert.equal(technicalGloss('Transformer', context, '变换器'), '基于注意力机制的神经网络架构')
  assert.equal(technicalGloss('Transformer', { before: 'grid voltage ', after: '' }, '变压器'), '变压器')
  assert.equal(technicalGloss('keys', context, 'keys：用于匹配的向量'), '用于匹配的向量')
  assert.match(technicalGloss('values', context, '值'), /向量/)
  assert.doesNotMatch(technicalGloss('tokens', context, '词元', true), /词元/)
})
test('图中未提到 token 时，模型补充的术语也遵循当前作用域，不改 OCR 原文', async () => {
  const { readingTerms } = await import('../src/study.ts')
  assert.equal(readingTerms('得到词元概率', 'figure', defaults.terms), '得到 token 概率')
  assert.equal(readingTerms('词元', 'figure', [{ source: 'token', target: '词元' }]), '词元')
  assert.equal(readingTerms('压缩键值缓存', 'concept', defaults.terms), '压缩 KV cache')
  assert.equal(readingTerms('1|2|3|4|词元|词元概率', 'ocr', defaults.terms), '1|2|3|4|词元|token 概率')
})
test('划词单句和按需翻译复用原文术语保护，独立术语无需联网', async () => {
  const { explain } = await import('../src/study.ts')
  for (const word of ['tokens', 'Token', 'tokenizer', 'KV cache']) {
    const answer = await explain('translation', word, defaults, '', new AbortController().signal)
    assert.deepEqual(answer, { text: word, tokens: 0 })
  }
})

test('图片修订按页面、账号、内容和识别行定位，保留换模型后的人工选择', async () => {
  const { editKey } = await import('../src/image-memory.ts')
  const { lineId, regions } = await import('../src/regions.ts')
  const url = 'https://example.org/paper'
  const key = await editKey(url, defaults, 'a')
  assert.equal(await editKey(url + '#fig1', { ...defaults, chatgptModel: 'another' }, 'a'), key)
  assert.notEqual(await editKey(url + '2', defaults, 'a'), key)
  assert.notEqual(await editKey(url, { ...defaults, chatgptAccount: 'other' }, 'a'), key)
  assert.notEqual(await editKey(url, defaults, 'b'), key)
  const [row] = regions('1|2|3|4|Token|词元')
  assert.notEqual(lineId(row), lineId({ ...row, x: 2 }))
  assert.notEqual(lineId(row), lineId({ ...row, source: 'Totem' }))
  assert.equal(lineId(row), lineId({ ...row, translation: 'Token' }))
})

test('识图标签按原文应用术语表，保留指定英文大小写、双语与坐标，不误改长词', async () => {
  const { readingTerms } = await import('../src/study.ts')
  const terms = [
    ...defaults.terms,
    { source: 'Router', target: '路由模块' },
    { source: 'MLA', target: '多头潜在注意力', bilingual: true },
  ]
  const translate = (s) =>
    readingTerms('0|2|30|10|' + s, 'ocr', terms)
      .split('|')
      .slice(4)
  assert.deepEqual(translate('Tokens|标记'), ['Tokens', 'Tokens'])
  assert.deepEqual(translate('Token|标记'), ['Token', 'Token'])
  assert.deepEqual(translate('KV Cache|缓存'), ['KV Cache', 'KV Cache'])
  assert.deepEqual(translate('ROUTER|路由器'), ['ROUTER', '路由模块'])
  assert.deepEqual(translate('MLA|错误'), ['MLA', '多头潜在注意力（MLA）'])
  assert.deepEqual(translate('Router Layer|路由层'), ['Router Layer', '路由层'])
  assert.deepEqual(translate('tokenizer|分词器'), ['tokenizer', 'tokenizer'])
})

test('two highlighted occurrences in one paragraph survive editing, export and independent deletion', async (t) => {
  const { bookmark, changeNote, getNotes, exportNotes } = await import('../src/notebook.ts')
  const previous = globalThis.chrome
  const db = {}
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(db),
        set: async (v) => Object.assign(db, structuredClone(v)),
      },
    },
  }
  t.after(() => {
    if (previous) globalThis.chrome = previous
    else delete globalThis.chrome
  })
  const url = 'https://example.org/doc'
  const common = {
    kind: 'highlight',
    word: 'model',
    example: 'The first model evaluates the second model.',
    meaning: '摘录',
    section: 'A',
  }
  const one = {
    ...common,
    note: '第一条',
    anchor: { prefix: 'The first ', suffix: ' evaluates the second model.', place: 'abc', offset: 10 },
  }
  const two = {
    ...common,
    note: '第二条',
    anchor: { prefix: 'The first model evaluates the second ', suffix: '.', place: 'abc', offset: 37 },
  }
  const a = await bookmark(one, url),
    b = await bookmark(two, url)
  assert.notEqual(a, b)
  assert.equal(await bookmark({ ...one, note: '' }, url), a)
  assert.match(exportNotes(await getNotes(), 'md'), /第一条/)
  assert.equal(await bookmark({ ...one, id: a, note: '修订一' }, url), a)
  assert.equal((await getNotes()).length, 2)
  assert.notEqual(await bookmark({ ...one, section: 'B' }, url), a)
  await changeNote(a)
  assert.equal((await getNotes()).find((n) => n.id === b).note, '第二条')
  await assert.rejects(bookmark({ ...one, id: a }, url), /已变动/)
})
