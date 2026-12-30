import test from 'node:test'
import assert from 'node:assert/strict'
import { exactQuote, summaryPoint, extractEvidence } from '../src/evidence-data.ts'
import { readingTerms } from '../src/study.ts'
test('引文只允许版式空白变化，保留否定、大小写、符号和单位', () => {
  assert.equal(exactQuote('12 percent loss', '-12 percent loss'), '')
  assert.equal(exactQuote('The cost is 2', 'The cost is 2.78'), '')
  const text = 'The new model does not improve BLEU by 2.5 points.'
  assert.equal(exactQuote('does not  improve\nBLEU', text), 'does not improve BLEU')
  for (const s of [
    'The new model improves BLEU',
    'improve bleu',
    'mprove BLEU',
    'improve BLE',
    'by 2.6 points',
    'by 2.5 percent',
    'The [略] model',
    '2.5',
  ])
    assert.equal(exactQuote(s, text), '')
})
test('摘要保留引文原词，模型术语修正只改要点，非法编号不会指定跳转', () => {
  const raw = '2|Router 减少开销|推断|The Router is sparse.'
  assert.deepEqual(
    summaryPoint(readingTerms(raw, 'summary', [{ source: 'Router', target: '路由器' }])),
    { id: 2, claim: '路由器 减少开销', evidence: { kind: '推断', quote: 'The Router is sparse.' } },
  )
  for (const s of ['0|abc', '-1|abc', '1.0|abc', '1e3|abc', '1| ', '#link|abc'])
    assert.equal(summaryPoint(s), undefined)
  assert.equal(summaryPoint('1|旧版').evidence, undefined)
  assert.equal(summaryPoint('1|推测|未说明|伪引文').evidence.quote, '')
})
test('图表和公式的依据与回答分开，未识别的标记不能提供来源', () => {
  const body = '这是推断。\n@区域|1|0|1|2|3|A|描述'
  assert.deepEqual(extractEvidence(body + '\n@依据|推断|The columns A | B'), {
    text: body,
    evidence: { kind: '推断', quote: 'The columns A | B' },
  })
  assert.deepEqual(extractEvidence('示例\n@依据|https://example.org/|x'), {
    text: '示例',
    evidence: undefined,
  })
})
