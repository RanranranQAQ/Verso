import test from 'node:test'
import assert from 'node:assert/strict'
import { wordPairs, wordRules, wordsToLookUp } from '../src/word-match.ts'
import { shortGlosses } from '../src/lexicon.ts'
const pairs = (a, b, terms = [], dict) =>
  wordPairs(a, b, wordRules(terms), dict).map((p) => [a.slice(p.a, p.b), b.slice(p.c, p.d)])
test('词级双向对照匹配完整短语、跨行缩进、词形和乱序译文', () => {
  assert.deepEqual(
    pairs('The neural   network reduces latency by 3.5%.', '延迟降低了 3.5％，得益于神经网络。'),
    [
      ['neural   network', '神经网络'],
      ['reduces', '降低'],
      ['latency', '延迟'],
      ['3.5%', '3.5％'],
    ],
  )
  assert.deepEqual(pairs('Multi-head Latent Attention is efficient.', '多头潜在注意力很高效。'), [
    ['Multi-head Latent Attention', '多头潜在注意力'],
  ])
  assert.deepEqual(
    pairs('🌱 Models use 50 tokens.', '🌱 模型使用 50 个 token。', [{ source: 'token', target: '' }]),
    [
      ['Models', '模型'],
      ['50', '50'],
      ['tokens', 'token'],
    ],
  )
})
test('避免重复、嵌套冲突、数字截断与符号不符；尊重术语表双语和保留模式', () => {
  for (const [a, b] of [
    ['model model', '模型'],
    ['Model', '模型和模型'],
    ['method', '方法和方法'],
    ['pretraining', '训练'],
    ['3.5', '13.5'],
    ['7%', '17%'],
    ['7', '7%'],
    ['3', '-3'],
    ['-3', '3'],
    ['ab', 'abc'],
  ])
    assert.deepEqual(pairs(a, b), [], a)
  assert.deepEqual(
    pairs('The gate is open.', '路由门（gate）已开启。', [
      { source: 'gate', target: '路由门', bilingual: true },
    ]),
    [['gate', '路由门（gate）']],
  )
  assert.deepEqual(pairs('Training cost', '训练成本', [{ source: 'training cost', target: '' }]), [])
  assert.deepEqual(
    pairs('Loss reduction', '损失', [
      { source: 'loss', target: '损失' },
      { source: 'reduction', target: '损失' },
    ]),
    [],
  )
  assert.deepEqual(
    pairs(
      'The bank was near the river.',
      '河岸和银行都在附近。',
      [],
      new Map([['bank', ['银行', '河岸']]]),
    ),
    [],
  )
})
test('离线词典只保留独立中文释义，不匹配语法说明或单字', () => {
  assert.deepEqual(shortGlosses('n. 母体, 矩阵\n[计] 矩阵\nv. 测量（复数）；测，含有…'), [
    '母体',
    '矩阵',
    '测量',
  ])
  assert.deepEqual(wordsToLookUp('the temperature and temperature \uFFFC or 23 and latency'), [
    'temperature',
  ])
})
