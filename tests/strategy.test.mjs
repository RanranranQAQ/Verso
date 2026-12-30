import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults, effectiveEffort } from '../src/shared.ts'
import { adaptive, complex } from '../src/strategy.ts'
test('自动分档尊重模型档位并保留原始速度', () => {
  const saved = { ...defaults, speed: 'fast', speedEffort: 'low' }
  for (const [text, expected] of [
    ['A short sentence.', 'minimal'],
    ['Proof of convergence.', 'high'],
    ['a'.repeat(280), 'high'],
  ]) {
    const result = adaptive(saved, complex(text), ['minimal', 'low', 'high'])
    assert.equal(effectiveEffort(result), expected)
  }
  assert.equal(saved.speed, 'fast')
  assert.equal(effectiveEffort(saved), 'low')
})
