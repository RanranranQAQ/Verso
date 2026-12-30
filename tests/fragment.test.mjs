import { readingTerms } from '../src/study.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { fragmentAt, selectedFragment, patchFragment } from '../src/fragment.ts'
test('按所选位置更新重复译文，完整保留前后修订与空白', () => {
  const old = '原词  和 原词  保持'
  const selection = fragmentAt(old, old, 6, 10)
  assert.equal(selection.start, 6)
  assert.equal(
    patchFragment('Original and original', old, selection, '新词').result,
    '原词  和 新词  保持',
  )
  assert.equal(patchFragment('', old.replaceAll('原词', '别处'), selection, '新词'), undefined)
})
test('跨标签选区必须平衡；内嵌对象不准按相似文字猜位置', () => {
  const text = '前文⟦1⟧核心⟦/1⟧结果'
  const inner = fragmentAt(text, '前文核心结果', 2, 4)
  assert.equal(inner.text, '核心')
  const part = fragmentAt(text, '前文核心结果', 2, 6)
  assert.equal(part.text, '⟦1⟧核心⟦/1⟧结果')
  assert.equal(patchFragment(text, text, part, '⟦1⟧主要⟦/1⟧结论').result, '前文⟦1⟧主要⟦/1⟧结论')
  assert.equal(selectedFragment(text, 3, 7), undefined)
  assert.equal(fragmentAt('⟦C1⟧示例', '示例示例', 0, 2), undefined)
  assert(!fragmentAt(text, '前文核心结果', 1, 3))
})
test('拒绝公式或标记丢失、额外解释、整句回填和空选区', () => {
  const t = '这是已修订的前文。关于⟦C1⟧的解释。保留此处。'
  const part = selectedFragment(t, t.indexOf('关于'), t.indexOf('。保留'))
  for (const invalid of ['关于的解释', '说明⟦C2⟧', '译文：⟦C1⟧是', '⟦C1⟧', '新的解释⟦C1⟧\n这是说明', t])
    assert(!patchFragment(t, t, part, invalid))
  assert.equal(
    patchFragment(t, t, part, '⟦C1⟧的含义').result,
    '这是已修订的前文。⟦C1⟧的含义。保留此处。',
  )
  assert(!selectedFragment(t, 1, 1))
})

test('禁止把相邻短语重复接回，沿用本段术语并保留格式编号', () => {
  const item = fragmentAt('手动修改', '手动修改', 0, 2)
  assert(!patchFragment('manual change', '手动修改', item, '人工修改'))
  assert.equal(
    readingTerms('⟦1⟧词元⟦/1⟧', 'fragment', [{ source: 'token', target: '' }]),
    '⟦1⟧token⟦/1⟧',
  )
})
