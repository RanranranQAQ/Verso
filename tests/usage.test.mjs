import assert from 'node:assert/strict'
import test from 'node:test'
import { duration, estimateText, hitRate, tokenLabel } from '../src/usage.ts'
import { countBatch } from '../src/reader-jobs.ts'
import { translateBatch } from '../src/translate.ts'
import { defaults } from '../src/shared.ts'
test('cache rate excludes edits and unavailable lookups, duration units are explicit', () => {
  assert.equal(hitRate({ hits: 6, lookups: 10, cacheHits: 4 }), '40%')
  assert.equal(hitRate({ lookups: 0 }), '—')
  assert.equal(hitRate({ lookups: 3, cacheHits: 0 }), '0%')
  assert.equal(duration(384), '384 ms')
  assert.equal(duration(1320), '1.32 s')
  assert.equal(duration(123500), '2 分 3 秒')
})
test('service totals and character estimates remain separate across mixed replies', async () => {
  const s = { hits: 0, tokens: 0, requests: 0, cacheMs: 0, modelMs: 0 }
  const text = 'Hello world'
  const content = JSON.stringify({ translations: [{ id: 1, text: '你好世界' }] })
  for (const reply of [
    { content, tokens: 0 },
    { content, tokens: 0, usage: { input: 100, output: 11, cached: 45, reasoning: 2 } },
    { content, tokens: 64 },
  ]) {
    const stats = { hits: 0, tokens: 0, requests: 0, cacheMs: 5, modelMs: 34 }
    await translateBatch(
      '',
      [{ id: 1, text }],
      'Title',
      defaults,
      new AbortController().signal,
      stats,
      undefined,
      async () => reply,
    )
    countBatch(s, stats)
  }
  assert.equal(s.tokens, 175)
  assert.equal(s.usage.input, 100)
  assert.equal(s.requests, 3)
  assert(s.estimatedInput > 0)
  assert.equal(s.estimated - s.estimatedInput, estimateText(content))
  assert.match(tokenLabel(s), /^175 tokens.*估算/)
  assert.equal(s.cacheMs, 15)
})
