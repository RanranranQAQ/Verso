import test from 'node:test'
import assert from 'node:assert/strict'
import { inspect, applyCheck } from '../src/checks.ts'
const terms = [
  { source: 'token', target: '' },
  { source: 'Transformer', target: '变换器' },
]
test('容忍重排、常见单位、千位、数字精度、等价标点、公式和格式标记', () => {
  for (const [source, target] of [
    [
      'Training takes 1,200 ms at 4 GHz with 0.30% dropout.',
      '频率为 4 吉赫兹，使用 0.3％ dropout，训练需 1200 毫秒。',
    ],
    ['See ⟦1⟧Title⟦/1⟧ and ⟦C8⟧. We use $x=13$ and `k=12`.', '请参见 ⟦C8⟧ 和 ⟦1⟧标题⟦/1⟧。'],
    ['Not only fast but accurate.', '速度快且准确。'],
    ['We never update tokens.', '我们从不更新 tokens。'],
    ['Latency is .25 seconds, and the change is -3%.', '变化为 −3%，耗时 0.25 秒。'],
  ])
    assert.deepEqual(inspect(source, target, terms), [])
})
test('数字、单位、否定与术语分别核对，采纳只影响唯一出错的译文位置', () => {
  const a = 'We did not change ⟦1⟧32⟦/1⟧ tokens in 2 ms.',
    b = '我们在 2 秒内更改了 ⟦1⟧23⟦/1⟧ 个词元。'
  const issues = inspect(a, b, terms)
  assert.deepEqual(
    issues.map((x) => x.kind),
    ['单位', '数字', '否定', '术语'],
  )
  assert.equal(applyCheck(a, b, issues[1]), b.replace('23', '32'))
  assert.equal(applyCheck(a, b, issues[0]), b.replace('2 秒', '2 ms '))
  assert.equal(applyCheck(a, b, issues[2]), undefined)
  assert.equal(applyCheck(a, b, issues[3]), b.replace('词元', ' tokens'))
  assert.equal(applyCheck(a, '已改过了。', issues[1]), undefined)
  assert.equal(applyCheck(a, b + '⟦C9⟧', issues[1]), undefined)
})
test('多处差异不猜测对应顺序，保留负号、百分号和显式术语规则', () => {
  for (const [a, b] of [
    ['We use 6 and 7.', '使用 3 和 4。'],
    ['The token.', '词元与词元。'],
    ['We use 4 GB.', '我们使用较大内存。'],
  ]) {
    const [item] = inspect(a, b, terms)
    assert(item)
    assert.equal(applyCheck(a, b, item), undefined)
  }
  assert.equal(inspect('An increase of 7%.', '提高 7。', [])[0].kind, '单位')
  assert.equal(inspect('A shift of -7%.', '移动 7%。', [])[0].kind, '数字')
  assert.equal(
    inspect('Transformer architecture.', '使用 Transformer 架构。', terms)[0].expected,
    '变换器',
  )
  assert.equal(
    inspect('We use tokens.', '使用词元。', [...terms, { source: 'tokens', target: '词元' }]).length,
    0,
  )
  assert.equal(inspect('It helps.', '它没有帮助。', [])[0].kind, '否定')
})
