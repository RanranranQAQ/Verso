import test from 'node:test'
import assert from 'node:assert/strict'
import { mappedReading, figureQuestion } from '../src/figure-map.ts'
test('图表路径在重复区域上保留回环，按同一步骤联动并行分支，剔除越界和损坏的区域', () => {
  const rows = [
    '输入输出配对。',
    '@区域|1|20|100|120|100|输入|读取内容',
    '@区域|1|20|100|120|100|输入|重复',
    '@区域|2|20|300|150|100|分支 A|局部',
    '@区域|2|250|300|150|100|分支 B|全局',
    '@区域|3|90|500|180|100|合并|合并结果',
    '@区域|4|20|100|120|100|输入|返回输入',
    '@区域|5|800|800|260|100|越界|错误',
    '@区域|6||0|50|5|空值|错误',
    '@区域|2|0|0|10|30|无正文',
  ]
  const { summary, steps, modules } = mappedReading(rows.join('\n'))
  assert.equal(summary, rows[0])
  assert.deepEqual(steps, [1, 2, 3, 4])
  assert.deepEqual(
    modules.map((m) => m.label),
    ['输入', '分支 A', '分支 B', '合并', '输入'],
  )
  assert.deepEqual(mappedReading('单独的说明'), { summary: '单独的说明', steps: [], modules: [] })
})
test('图表追问仅保留当前上下文和最近完整问答', () => {
  const turns = Array.from({ length: 12 }, (_, i) => ({ question: String(i), answer: 'a'.repeat(1000) }))
  const msg = JSON.parse(
    figureQuestion('{"caption":"图1","cropped":true}', '本图', turns, '为何？', '合并'),
  )
  assert.deepEqual(msg.previous, turns.slice(-5))
  assert.equal(msg.focus, '合并')
  assert.equal(msg.figure.cropped, true)
  assert.equal(msg.question, '为何？')
})
