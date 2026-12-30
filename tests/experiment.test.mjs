import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  metricText,
  difference,
  direction,
  expandRows,
  exportGrid,
  ranks,
  score,
} from '../src/experiment-data.ts'

test('表格的方向、并列名次与缺失值，混合单位不比较', () => {
  assert.equal(direction('BLEU · EN-FR'), 'high')
  assert.equal(direction('PPL (dev)'), 'low')
  assert.equal(direction('WSJ 23 F1'), 'high')
  assert.equal(direction('Accuracy error ↓'), 'low')
  assert.equal(direction('Accuracy / Latency'), 'unknown')
  assert.equal(direction('Params'), 'unknown')
  const values = ['20.0%', '19.8%', '20%', '—', '18.2%'].map(score)
  assert.deepEqual(ranks(values, 'high'), [1, 2, 1, 0, 0])
  assert.deepEqual(ranks(values, 'low'), [0, 2, 0, 0, 1])
  assert.deepEqual(ranks(values, 'unknown'), [0, 0, 0, 0, 0])
  assert.deepEqual(ranks([score('20%'), score('0.4')], 'high'), [0, 0])
  assert.deepEqual(ranks(['2', '2', '2'].map(score), 'high'), [1, 1, 1])
})
test('差异以第二行减第一行，百分比用百分点，科学记数法与波动范围取中心值', () => {
  assert.deepEqual(difference(score('90.0 ± 0.5%'), score('91.2%'), 'high'), {
    label: '+1.2 个百分点',
    trend: '提升',
  })
  assert.deepEqual(difference(score('0.7'), score('0.2'), 'low'), { label: '-0.5', trend: '提升' })
  assert.deepEqual(difference(score('4.4'), score('6.1'), 'unknown'), { label: '+1.7', trend: '' })
  assert.equal(difference(score('10ms'), score('3s'), 'low'), undefined)
  assert.equal(score(String.raw`1.5\cdot 10^{20}`).value, 1.5e20)
  assert.equal(metricText(String.raw`1.5\cdot 10^{20}`), '1.5 × 10²⁰')
  assert.equal(metricText('1.5 × 10^-3'), '1.5 × 10⁻³')
  assert.equal(score('1,200.05†').value, 1200.05)
  assert.equal(score('−3.5%').value, -3.5)
  for (const s of ['—', '0.5–0.9', '1.2.3', '1,00', 'n/a', '>32', '3e500'])
    assert.equal(score(s), undefined)
})
test('表头合并、表格导出、逗号与换行转义、CSV 公式防护', () => {
  const cell = (value, rows = 1, cols = 1) => ({ value, rows, cols })
  const grid = expandRows([
    [cell('Method', 2), cell('BLEU', 1, 2)],
    [cell('DE'), cell('FR')],
    [cell('A'), cell('1'), cell('2')],
  ])
  assert.deepEqual(grid, [
    ['Method', 'BLEU', 'BLEU'],
    ['Method', 'DE', 'FR'],
    ['A', '1', '2'],
  ])
  assert.throws(() => expandRows([[cell('A', 1, 5000)]]))
  const fields = [
    ['name', 'A|B'],
    ['=1+1', 'a,"b"'],
    ['@cmd', '-1.5'],
    ['<script>', 'a\nb'],
  ]
  assert.equal(
    exportGrid(fields, 'csv').slice(1),
    '"name","A|B"\r\n"\'=1+1","a,""b"""\r\n"\'@cmd","-1.5"\r\n"<script>","a\nb"',
  )
  assert.match(exportGrid(fields, 'md'), /A\\\|B/)
  assert.match(exportGrid(fields, 'md'), /&lt;script&gt;/)
})
