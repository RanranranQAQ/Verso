import test from 'node:test'
import assert from 'node:assert/strict'
import { capturePng } from '../src/capture.ts'

test('本地截图解码跨越多个 Base64 分块时仍保留每个字节，且不调用 fetch', async (t) => {
  const network = t.mock.method(globalThis, 'fetch', () => {
    throw Error('unexpected fetch')
  })
  for (const size of [49152, 49153, 200003]) {
    const bytes = Buffer.alloc(size, 0x5a)
    bytes.set([137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13])
    const blob = capturePng('data:image/png;base64,' + bytes.toString('base64'))
    assert.equal(blob.type, 'image/png')
    assert.deepEqual(Buffer.from(await blob.arrayBuffer()), bytes)
  }
  assert.equal(network.mock.callCount(), 0)
})
test('无效截图报错不包含数据地址和图片片段', () => {
  for (const input of [
    'https://example.org/test.png',
    'data:image/png;base64,iVBORw0KGgo$',
    'data:image/png;base64,xxx',
  ]) {
    assert.throws(() => capturePng(input), { message: '截图格式无效，请重试或选择本地图片。' })
  }
})
