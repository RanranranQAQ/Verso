import { test } from 'node:test'
import assert from 'node:assert/strict'
import { upsert, effectiveTerms, candidates, checkTerms, termPattern } from '../src/terms.ts'
import { protector } from '../src/translate.ts'
import { refinedSettings } from '../src/study.ts'
const url = 'https://example.com/docs/abc?chapter=2#page'
test('文章 > 网站 > 全局，保留原形、译名和首次双语', () => {
  const a = upsert([], 'Vision', '视觉', 'translate', 'global', url)
  const b = upsert(a, 'vision', '', 'keep', 'site', url)
  const c = upsert(b, 'Vision', '视野', 'both', 'article', url)
  assert.equal(effectiveTerms(c, 'https://another.org/docs/abc')[0].target, '视觉')
  assert.equal(effectiveTerms(c, 'https://example.com/docs/abc')[0].target, '')
  const terms = effectiveTerms(c, url.replace('page', 'footnote'))
  assert.deepEqual(terms, [{ source: 'Vision', target: '视野', bilingual: true }])
  const p = protector(terms)
  assert.deepEqual(p({ id: 2, text: 'Vision and vision' }).values, ['视野', '视野'])
  assert.deepEqual(p({ id: 1, text: 'Vision and vision', first: ['vision'] }).values, [
    '视野（Vision）',
    '视野',
  ])
  assert.throws(() => checkTerms(c.concat(c)))
  assert.throws(() => upsert(a, 'X', '', 'both', 'global', url))
  assert.deepEqual('C++ and C++17'.match(termPattern(['C++'])), ['C++'])
})
test('按段落所用术语区分缓存，避免无关改动失效', () => {
  const b = { id: 7, text: 'The current vision is clear.' }
  const t = { source: 'vision', target: '视野' }
  assert.deepEqual(
    protector([t])(b).hints,
    protector([t, { source: 'transformer', target: '变压器' }])(b).hints,
  )
  assert.notDeepEqual(protector([t])(b).hints, protector([{ ...t, target: '视觉' }])(b).hints)
})
test('候选项保留高频词和复合术语', () => {
  assert.deepEqual(candidates('GPU GPU GPU deep learning and deep learning. LLM'), [
    { word: 'GPU', n: 3 },
    { word: 'deep learning', n: 2 },
  ])
})
test('精译不降低原本较高的推理强度', () => {
  assert.equal(
    refinedSettings({ effort: 'xhigh', speed: 'normal' }, ['low', 'high', 'xhigh']).effort,
    'xhigh',
  )
})
