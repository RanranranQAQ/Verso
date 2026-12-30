import test from 'node:test'
import assert from 'node:assert/strict'
import { discover, findTerm } from '../src/domain-terms.ts'
test('首次展开与每次出现分开计数，保留原大小写和用户规则', () => {
  const text = [
    'MLA improves inference.',
    'We compare Multi-head Latent Attention (MLA) with a new method. MLA is efficient.',
    'MLA and Mixture of Experts (MoE) both reduce latency.',
  ]
  const terms = discover(text, [{ source: 'MoE', target: '混合专家', bilingual: true }])
  const find = (name) => terms.find((t) => t.name === name)
  assert.equal(find('MLA').places.length, 4)
  assert.equal(find('MLA').meaning, 'Multi-head Latent Attention')
  assert.equal(find('MLA').definition.block, 1)
  assert.equal(find('MLA').target, '')
  assert.equal(find('Multi-head Latent Attention').target, '多头潜在注意力')
  assert.equal(find('MoE').existing.bilingual, true)
  assert.deepEqual(findTerm(text, 'mla'), find('MLA').places)
})
test('缩写有多个展开时须人工选择，识别文内中文、其他领域技术短语以及自定词', () => {
  const hits = discover(
    [
      'Support Vector Machine (SVM) first.',
      'State Variable Model (SVM) next.',
      'We measure lattice temperature. The lattice temperature increases.',
      'Another example for SuperFlux（超通量）. A+x and A+x.',
    ],
    [{ source: 'A+x', target: '自定义' }],
  )
  const get = (name) => hits.find((t) => t.name === name)
  assert.equal(get('SVM').conflict, true)
  assert.equal(get('SuperFlux').target, '超通量')
  assert.equal(get('lattice temperature').places.length, 2)
  assert.equal(get('A+x').places.length, 2)
  assert(!get('measure lattice temperature'))
})
test('全文后部的定义和频次不受前十二个术语限制', () => {
  const blocks = Array.from({ length: 45 }, (_, i) => 'We tested NMT' + i + ' and NMT' + i + '.')
  const hits = discover([...blocks, 'Deep Neural Network (DNN) includes several layers.'], [])
  assert.equal(hits.find((t) => t.name === 'DNN').meaning, 'Deep Neural Network')
  assert.equal(hits.find((t) => t.name === 'NMT44').places.length, 2)
})

test('同段两次定义按出现位置匹配，避免只作为长词前缀的碎片', () => {
  const hits = discover(
    [
      'Support Vector Machine (SVM) and State Variable Model (SVM). Multi-head Attention and Multi-head Attention.',
    ],
    [],
  )
  assert.equal(hits.find((t) => t.name === 'SVM').conflict, true)
  assert(!hits.some((t) => t.name === 'Multi-head'))
  assert(hits.some((t) => t.name === 'Multi-head Attention'))
})
