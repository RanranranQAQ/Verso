import test from 'node:test'
import assert from 'node:assert/strict'
import { formulaData, texBody, definitionOf } from '../src/formula-data.ts'
import { readingTerms } from '../src/study.ts'

test('公式变量、维度、子式与推导保留原 LaTeX，仅说明应用术语', () => {
  const answer = String.raw`说明 Router
@符号|Router|Router 的状态|n × d
@符号|Router|重复|-
@步骤|Router^{2}|A=Router^{2}|计算 Router 的平方
@步骤|\\frac{x}{y}|无效
@符号| |-|- `
  const out = formulaData(readingTerms(answer, 'formula', [{ source: 'Router', target: '路由器' }]))
  assert.deepEqual(out, {
    summary: '说明 路由器',
    variables: [{ tex: 'Router', meaning: '路由器 的状态', shape: 'n × d' }],
    steps: [{ source: 'Router^{2}', tex: 'A=Router^{2}', note: '计算 路由器 的平方' }],
  })
  assert.equal(texBody(String.raw`\[ x^2 \]`), 'x^2')
  assert.equal(texBody('$$x + y$$'), 'x + y')
  assert.equal(formulaData('变量：Q 表示查询').summary, '变量：Q 表示查询')
})
test('首次定义只接受有定义特征的原句，区分大小写、上下标和普通引用', () => {
  for (const text of [
    'Q is the query matrix.',
    'The queries are packed into a matrix Q.',
    'Let Q be a matrix.',
    '设 Q 为查询矩阵。',
    'We denote the query by Q.',
  ])
    assert(definitionOf('Q', text), text)
  for (const text of [
    'We used Q for training.',
    'q is the query.',
    'QA is the task.',
    'Q_i is the query.',
    'Q^T denotes the transpose.',
  ])
    assert.equal(definitionOf('Q', text), '', text)
  assert.equal(definitionOf('d_k', 'First. Keys of dimension d_{k}. More.'), 'Keys of dimension d_k.')
  assert.equal(
    definitionOf('K', 'Q is the query, K represents the keys.'),
    'Q is the query, K represents the keys.',
  )
})
