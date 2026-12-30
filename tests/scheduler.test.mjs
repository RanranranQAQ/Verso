import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Scheduler } from '../src/scheduler.ts'
function ticket(priority = 1) {
  const controller = new AbortController()
  return { priority, signal: controller.signal, abort: () => controller.abort() }
}
const noop = () => {}
test('queued work follows live priority and preserves FIFO within the same class', async () => {
  const pool = new Scheduler(1)
  const order = []
  const gate = Promise.withResolvers()
  const run = (name, t) =>
    pool.run(
      t,
      [name],
      async () => {
        order.push(name)
        await gate.promise
        return [name]
      },
      noop,
    )
  const changed = ticket(2),
    cancelled = ticket(0)
  const jobs = [
    run('running', ticket()),
    run('ahead', ticket(2)),
    run('tap', changed),
    run('visible', ticket()),
    run('second', ticket(0)),
  ]
  const lost = run('cancelled', cancelled)
  cancelled.abort()
  await assert.rejects(lost, { name: 'AbortError' })
  changed.priority = 0
  gate.resolve()
  await Promise.all(jobs)
  assert.deepEqual(order, ['running', 'tap', 'second', 'visible', 'ahead'])
})
test('partially overlapping batches only send unique work and remap streaming and final rows', async () => {
  const pool = new Scheduler()
  const gate = Promise.withResolvers()
  const previews = []
  const a = pool.run(
    ticket(),
    ['a', 'b'],
    async (indices, signal, emit) => {
      assert.deepEqual(indices, [0, 1])
      emit(0, 'early A')
      emit(1, 'early B')
      await gate.promise
      return ['A', 'B']
    },
    noop,
  )
  await Promise.resolve()
  const b = pool.run(
    ticket(0),
    ['b', 'c'],
    async (indices, signal, emit) => {
      assert.deepEqual(indices, [1])
      emit(0, 'early C')
      return ['C']
    },
    (i, text) => previews.push([i, text]),
  )
  gate.resolve()
  assert.deepEqual((await a).values, ['A', 'B'])
  const data = await b
  assert.equal(data.shared, 1)
  assert.deepEqual(data.values, ['B', 'C'])
  assert.deepEqual(previews, [
    [0, 'early B'],
    [1, 'early C'],
  ])
})
test('cancelling an owner keeps shared work alive until its last consumer leaves', async () => {
  const pool = new Scheduler(1),
    x = ticket(),
    y = ticket()
  let active
  const first = pool.run(
    x,
    ['word'],
    (_, signal) =>
      new Promise((_, reject) => {
        active = signal
        signal.addEventListener('abort', () => reject(signal.reason))
      }),
    noop,
  )
  const second = pool.run(y, ['word'], () => assert.fail('duplicate'), noop)
  await Promise.resolve()
  x.abort()
  assert(!active.aborted)
  y.abort()
  assert(active.aborted)
  const again = pool.run(ticket(), ['word'], async () => ['different'], noop)
  await Promise.all([
    assert.rejects(first, { name: 'AbortError' }),
    assert.rejects(second, { name: 'AbortError' }),
  ])
  assert.deepEqual((await again).values, ['different'])
})
test('an unrelated failure does not drop successful work or block a retry', async () => {
  const pool = new Scheduler(1)
  const a = pool.run(
    ticket(),
    ['a'],
    async () => {
      throw Error('failed')
    },
    noop,
  )
  const b = pool.run(ticket(), ['b', 'a'], async () => ['B'], noop)
  assert.equal((await a).error.message, 'failed')
  assert.equal((await b).values[0], 'B')
  assert.deepEqual((await pool.run(ticket(), ['a'], async () => ['A'], noop)).values, ['A'])
})
