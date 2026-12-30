import test from 'node:test'
import assert from 'node:assert/strict'
import { answerPoints, retrieve } from '../src/retrieval.ts'
import { recommend, cleanProgress } from '../src/route-data.ts'
const blocks = [
  { id: 1, text: 'The English-to-German model scored 28.4 BLEU.', heading: 'Results' },
  { id: 2, text: 'We trained with 8 P100 GPUs for 12 hours.', heading: 'Hardware' },
  { id: 3, text: 'The success rate dropped by −6.2% on the test set.', heading: 'Results' },
  { id: 4, text: 'Cyclical optimization did not help our model.', heading: 'Discussion' },
]
test('paper search ranks a late answer using plural forms, CJK and saved terms, respects bounds', () => {
  const many = [
    ...Array.from({ length: 300 }, (_, i) => ({
      id: i + 10,
      text: 'The model processing text on GPU is a baseline.',
      heading: 'Model',
    })),
    ...blocks,
  ]
  assert.equal(retrieve(many, '模型训练用了多少 GPU，耗时多久？')[0].id, 2)
  assert.equal(retrieve(many, '英德翻译 BLEU 多少？')[0].id, 1)
  assert.equal(retrieve(many, '环状策略如何？', [{ source: 'Cyclical', target: '环状策略' }])[0].id, 4)
  assert.deepEqual(retrieve(many, 'xyzabcdef'), [])
  assert.equal(
    retrieve([{ id: 1, text: '每轮训练需要两个小时。', heading: '训练' }], '每轮需要多久？').length,
    1,
  )
  const rows = retrieve(many, 'model', [], 6, 92)
  assert(rows.length <= 6 && rows.reduce((n, r) => n + r.text.length, 0) <= 92)
})
test('paper answers require exact submitted evidence, signed values, units and unique claims', () => {
  const line = '3|变化为 −6.2%。|原文|' + blocks[2].text
  const all = [
    line,
    line,
    line.replace('−6.2%', '6.2%'),
    line.replace('−6.2%', '−6.2'),
    line.replace('−6.2%', '−6.3%'),
    line.replace('3|', '1|'),
    line.replace('3|', '22|'),
    line.replace('dropped', 'rose'),
    line.replace('原文', '未说明'),
    '2|需要 8 块 GPU。|推断|' + blocks[1].text,
  ].join('\n')
  assert.deepEqual(
    answerPoints(all, blocks).map((p) => p.proof.kind),
    ['原文', '推断'],
  )
  assert.deepEqual(answerPoints('-', blocks), [])
})
test('route goals reorder chapters without references or duplicate entries, unsupported headings fall back', () => {
  const titles = [
    'A Model Study',
    'Abstract',
    '1 Introduction',
    '2 Architecture',
    '2.1 Local Blocks',
    '3 Training',
    '3.1 Dataset',
    '3.2 Hardware',
    '4 Results',
    '5 Conclusion',
    'References',
  ]
  const ch = titles.map((title, i) => ({ title, depth: i ? (i === 4 ? 3 : 2) : 1 }))
  assert.deepEqual(recommend(ch, 0).steps, [1, 3, 8, 9])
  assert.deepEqual(recommend(ch, 2).steps.slice(0, 4), [6, 3, 5, 7])
  const deep = recommend(ch, 1).steps
  assert(deep.includes(4) && !deep.includes(10) && deep.length === new Set(deep).size)
  const fallback = recommend(
    ['一', '二', '三', '四', '五', '参考文献'].map((title) => ({ title, depth: 2 })),
    0,
  )
  assert(fallback.fallback && fallback.steps.length === 4 && fallback.steps.at(-1) === 4)
})
test('only stable chapter keys and valid route modes survive storage', () => {
  const id = 'a'.repeat(20)
  assert.deepEqual(cleanProgress({ mode: -1, done: [[id, 'title', id, 123], {}, null] }), {
    mode: 0,
    done: [[id], [], []],
  })
})

import { comparison, samplePaper, validatePaper } from '../src/paper-pair.ts'
import { neighbors } from '../src/term-edges.ts'
test('comparisons have independent evidence namespaces and only accept exact facts', () => {
  const a = blocks.slice(0, 1),
    b = [{ ...blocks[1], id: 1 }]
  const reply = [
    'A|训练方法|1|训练方法|原文|' + b[0].text,
    'B|训练方法|1|用了 8 块 GPU|原文|' + b[0].text,
    'B|局限性|1|猜测|推断|' + b[0].text,
    'A|实验结果|1|得分 28.4|原文|' + a[0].text,
  ].join('\n')
  const result = comparison(reply, a, b)
  assert.equal(result.a.filter(Boolean).length, 1)
  assert.equal(result.b.filter(Boolean).length, 1)
  assert.equal(result.b[1].block, b[0])
  assert.equal(result.a[3].block, a[0])
})
test('paper snapshots bound size, strip DOM and fragments and reject untrusted URLs', () => {
  const many = Array.from({ length: 140 }, (_, i) => ({
    ...blocks[i % 4],
    id: i + 1,
    node: {},
    text: blocks[i % 4].text.repeat(17),
  }))
  const picked = samplePaper(many)
  assert(picked.length <= 20 && picked.reduce((n, b) => n + b.text.length, 0) <= 10500)
  assert(picked.some((p) => p.heading === 'Hardware') && picked.some((p) => p.heading === 'Results'))
  const saved = validatePaper('https://example.org/article#chapter', 'v', 'Title', picked)
  assert.equal(saved.url, 'https://example.org/article')
  assert(!('node' in saved.blocks[0]))
  for (const url of ['javascript:alert(1)', 'file:///tmp/x', 'https://x:y@example.org'])
    assert.throws(() => validatePaper(url, 'v', 'Title', blocks))
  assert.throws(() => validatePaper(saved.url, 'v', 'T', [...blocks, blocks[0]]))
})
test('relationship map excludes nested terms, prioritizes shared sentences, uses actual occurrences', () => {
  const corpus = [
    'MLA reduces cache costs. Compare MHA.',
    'Both MLA and GQA are variants.',
    'Another MQA.',
  ]
  const items = ['MLA', 'MHA', 'GQA', 'MQA', 'LA'].map((name) => ({
    name,
    weight: 5,
    places: corpus.flatMap((text, block) =>
      text.includes(name) ? [{ block, at: text.indexOf(name) }] : [],
    ),
  }))
  const relates = neighbors(items[0], items, corpus)
  assert.deepEqual(
    relates.map((r) => r.term.name),
    ['GQA', 'MHA'],
  )
  assert.deepEqual(
    relates.map((r) => r.matches[0].same),
    [true, false],
  )
})

test('paper shelf shares only titles before selection, updates versions and removes saved text', async (t) => {
  const { paperShelf } = await import('../src/paper-shelf.ts')
  const saved = {}
  const original = globalThis.chrome
  t.after(() => {
    if (original) globalThis.chrome = original
    else delete globalThis.chrome
  })
  globalThis.chrome = {
    storage: {
      local: {
        get: async () => structuredClone(saved),
        set: async (v) => Object.assign(saved, structuredClone(v)),
      },
    },
  }
  const a = 'https://paper.example/a',
    b = 'https://paper.example/b'
  const { current } = await paperShelf(a, { op: 'add', title: 'Paper A', blocks })
  assert.deepEqual((await paperShelf(b, { op: 'list' })).papers, [{ id: current, title: 'Paper A' }])
  await assert.rejects(paperShelf(a + '#fragment', { op: 'read', id: current }))
  assert.deepEqual((await paperShelf(b, { op: 'read', id: current })).blocks, blocks)
  await paperShelf(a + '#new', { op: 'add', title: 'Revised', blocks: blocks.slice(0, 1) })
  assert.equal((await paperShelf(b, { op: 'list' })).papers.length, 1)
  assert.equal((await paperShelf(b, { op: 'read', id: current })).blocks.length, 1)
  await paperShelf(b, { op: 'remove', id: current })
  assert.deepEqual(saved.paperShelf, [])
  await assert.rejects(paperShelf(b, { op: 'read', id: current }))
})
