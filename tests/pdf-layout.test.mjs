import assert from 'node:assert/strict'
import { test } from 'node:test'
import { layout, protectedLine } from '../src/pdf-layout.ts'
test('跨栏前后分别先左后右，行尾断字符合并', () => {
  const run = (x, y, text, w = 155) => ({ x, y, text, w, h: 10 })
  const rows = [
    run(30, 30, 'The inter-'),
    run(30, 42, 'national study.'),
    run(320, 32, 'This is the first result.'),
    run(320, 55, 'Another result.'),
    run(30, 120, 'The left footer.'),
    run(320, 120, 'The right footer.'),
  ]
  const regions = layout(rows, 600, [{ x: 40, y: 70, w: 510, h: 35 }])
  assert.deepEqual(
    regions.map((r) => r.column),
    [1, 2, 2, 0, 1, 2],
  )
  assert.equal(regions[0].text, 'The international study.')
  assert.equal(regions[3].kind, 'figure')
  assert(layout(rows, 600, [], 'one').every((r) => !r.column))
})
test('行内等式和编号留在本地', () => {
  const line = protectedLine('See Figure 2 and apply F = ma from [12].')
  assert.deepEqual(line.parts, ['Figure 2', 'F = ma', '[12]'])
  assert.equal(line.body, 'See ⟦C1⟧ and apply ⟦C2⟧ from ⟦C3⟧.')
})

test('PDF first mentions use one prefix index across long reads, backward jumps and cancellations', async () => {
  const { PdfTerms } = await import('../src/pdf-terms.ts')
  const terms = new PdfTerms(['Decoder', 'absent'])
  const page = (n) => (n === 5 ? 'The DECODER is here' : 'no match')
  let reads = 0
  const read = async (n) => {
    reads++
    return page(n)
  }
  const seen = (n) => terms.before(n, read, () => true)
  for (let n = 1; n <= 100; n++) {
    assert.equal((await seen(n)).has('decoder'), n > 5)
    terms.record(n, page(n))
  }
  assert.equal(reads, 0)
  assert.deepEqual([...(await seen(4))], [])
  assert.equal((await seen(120)).size, 1)
  assert.equal(reads, 19)
  await seen(119)
  assert.equal(reads, 19)
  let active = true
  const fresh = new PdfTerms(['different'])
  await fresh.before(
    3,
    async () => {
      active = false
      return 'different'
    },
    () => active,
  )
  assert.equal((await fresh.before(3, read, () => true)).size, 0)
  assert.equal(reads, 21)
})
