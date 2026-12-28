import test from 'node:test'
import assert from 'node:assert/strict'
import { align } from '../src/align.ts'
import { cacheContext } from '../src/cache.ts'
import { resolveSettings } from '../src/migrate.ts'

function pairs(a, b, ...links) {
  let x = 0,
    y = 0
  return align(a, b, ...links).map(([i, j]) => {
    const pair = [a.slice(x, i).trim(), b.slice(y, j).trim()]
    x = i
    y = j
    return pair
  })
}

test('悬浮对照默认关闭，开启不影响译文缓存', () => {
  const settings = resolveSettings({ mode: 'dual', engine: 'chatgpt' })
  assert.equal(settings.hover, false)
  assert.equal(cacheContext(settings, 'page'), cacheContext({ ...settings, hover: true }, 'page'))
})
test('数字锚点定位中间拆句，两端的一对一关系不受影响', () => {
  const a =
    'We start with 12 trials. Model 3 reads the prompt and then writes a completion. Model 7 judges the output.'
  const b = '我们先做 12 次试验。模型 3 读取 prompt。然后生成一段回复。模型 7 评判输出。'
  assert.deepEqual(pairs(a, b), [
    ['We start with 12 trials.', '我们先做 12 次试验。'],
    ['Model 3 reads the prompt and then writes a completion.', '模型 3 读取 prompt。然后生成一段回复。'],
    ['Model 7 judges the output.', '模型 7 评判输出。'],
  ])
})
test('合句、链接和重排术语保留为完整组', () => {
  assert.deepEqual(
    pairs(
      'Save the prompt. Run the trainer. Inspect 50 outputs.',
      '保存 prompt 并运行 trainer。检查 50 个输出。',
    )[0],
    ['Save the prompt. Run the trainer.', '保存 prompt 并运行 trainer。'],
  )
  assert.deepEqual(
    pairs('Apple wins. Berry loses. Coco waits.', 'Berry 失败。Apple 获胜。Coco 在等。')[0],
    ['Apple wins. Berry loses.', 'Berry 失败。Apple 获胜。'],
  )
  assert.equal(
    pairs(
      'Red. Blue.',
      '蓝色。红色。',
      [
        [0, 'a'],
        [5, 'b'],
      ],
      [
        [0, 'b'],
        [3, 'a'],
      ],
    ).length,
    1,
  )
})
test('保留小数和缩写，成对括号保持在正确一侧', () => {
  const a = 'Dr. Smith scored 0.75. The trial failed.'
  const b = '史密斯博士得分 0.75。（最终）试验失败。'
  assert.deepEqual(pairs(a, b), [
    ['Dr. Smith scored 0.75.', '史密斯博士得分 0.75。'],
    ['The trial failed.', '（最终）试验失败。'],
  ])
})
test('相近的切分代价不强行对齐，超长段落限制对齐工作量', () => {
  assert.equal(pairs('Start. Finish.', '甲乙。丙丁。戊己。').length, 1)
  assert.equal(pairs('First. Second.', '只有一句。').length, 1)
  assert.equal(pairs('Hello. '.repeat(80), '你好。'.repeat(80)).length, 1)
})

test('源码缩进不影响对齐，括号内的小写标签跟随后一句', () => {
  const a =
    'We replay a real session. The model sees the first 50 tokens and continues the conversation. A second model scores the response.'
  const b =
    '我们回放一段真实会话。模型只能看到前 50 个 token。接下来，它会继续对话。另一个模型负责给回答打分。'
  const raw = pairs(' '.repeat(35) + a, b.replace(' token', ' '.repeat(25) + 'token'))
  assert.equal(raw.length, 3)
  assert.equal(raw[1][0], 'The model sees the first 50 tokens and continues the conversation.')
  const caption = pairs(
    'There are 2 charts. (a) Sales rose by 10%. (b) Costs rose by 3%.',
    '有 2 张图。（a）销售增长 10%。（b）成本增长 3%。',
  )
  assert.deepEqual(caption[1], ['(a) Sales rose by 10%.', '（a）销售增长 10%。'])
})
