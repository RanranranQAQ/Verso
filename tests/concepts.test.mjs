import test from 'node:test'
import assert from 'node:assert/strict'
import { expandTerm, definition, related } from '../src/concepts.ts'
test('按原文边界扩词，保留两侧语境', () => {
  assert.deepEqual(expandTerm('Attention', 'We use Multi-head Latent ', ' (MLA).'), {
    word: 'Multi-head Latent Attention',
    before: 'We use ',
    after: ' (MLA).',
  })
  assert.equal(expandTerm('Attention', 'The ', ' is important'), undefined)
  assert.equal(expandTerm('Attention', 'The multi-head, ', ' is important'), undefined)
})
test('只采用与缩写一致的原文全称，保留原句', () => {
  for (const [word, name] of [
    ['MoE', 'Mixture of Experts'],
    ['DSA', 'DeepSeek Sparse Attention'],
    ['MLA', 'Multi-head Latent Attention'],
  ]) {
    const sentence = 'We propose ' + name + ' (' + word + ') today.'
    assert.deepEqual(definition('Background. ' + sentence + ' Later.', word), { term: name, sentence })
    assert.equal(definition('Unrelated (' + word + ').', word), undefined)
    assert.equal(definition(word + ' (' + name + ')', word).term, name)
  }
  assert(related('MoE', '').includes('Top-K'))
})
test('相关概念保留带数字的模型版本', () => {
  assert.deepEqual(
    related('MLA', 'DeepSeek-V2 使用 MLA').filter((s) => s.startsWith('DeepSeek')),
    ['DeepSeek-V2'],
  )
})
