import test from 'node:test'
import assert from 'node:assert/strict'
import { parseStructure, refers, resolvePair, verifyReference } from '../src/language-data.ts'
import { readingTerms } from '../src/study.ts'

test('明确两项对比才在本地处理 former / latter', () => {
  const sentence = 'We compare sparse attention and dense attention.'
  for (const s of ['it', 'This method', 'the former', 'these approaches', 'Its']) assert(refers(s))
  assert(!refers('item'))
  assert(!refers('initial'))
  assert.equal(resolvePair('the former', [sentence]).target, 'sparse attention')
  assert.equal(resolvePair('latter', ['Earlier. ' + sentence]).target, 'dense attention')
  for (const t of [
    'We compare A and B and C.',
    'We compare A and B on ImageNet.',
    'We compare A and A.',
    'We compare A and B. Then we train C.',
  ])
    assert(!resolvePair('former', [t]))
})
test('前文与摘录逐字匹配，拒绝编造、多个匹配、子词或缺少理由', () => {
  const q = 'We propose a sparse decoder.'
  const row = '1|sparse decoder|' + q + '|decoder 承接上文。'
  const sources = ['Earlier', q]
  assert.equal(verifyReference(row, sources).target, 'sparse decoder')
  for (const r of [
    '-',
    row.replace('1', '0'),
    row.replace('sparse', 'Sparse'),
    row.replace('sparse decoder', 'code'),
    row + '|extra',
    row.split('|').slice(0, 3).join('|'),
  ])
    assert(!verifyReference(r, sources))
  assert(!verifyReference(row, ['Earlier', q + ' ' + q]))
  const edited = readingTerms(row, 'antecedent', [{ source: 'decoder', target: '解码器' }])
  assert.equal(verifyReference(edited, sources).target, 'sparse decoder')
  assert.match(edited, /解码器/)
})
test('主干、从句与修饰短语只用连续原文定位，排除重复与改写', () => {
  const source = 'When a model trains, the model changes its weights rapidly.'
  const raw =
    '@主干|the model changes its weights|model 是主语。\n@修饰|rapidly|说明变化速度。\n@从句|When a model trains|时间条件。\n@修饰|model|出现两次。\n@主干|he model|不完整。\n@修饰|slowly|虚构。\n@逻辑|训练期间的变化。'
  const parsed = parseStructure(
    readingTerms(raw, 'sentence', [{ source: 'model', target: '模型' }]),
    source,
  )
  assert.deepEqual(
    parsed.parts.map((x) => x.role),
    ['主干', '修饰', '从句'],
  )
  assert.equal(parsed.parts[0].at, source.indexOf('the model'))
  assert.equal(parsed.logic, '训练期间的变化。')
  assert.match(parsed.parts[0].why, /模型/)
})
