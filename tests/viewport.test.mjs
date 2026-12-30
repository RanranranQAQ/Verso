import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Viewport } from '../src/viewport.ts'
function setup(t) {
  let time = 0,
    scheduled,
    listener,
    resumes = 0
  const prev = ['window', 'scrollY', 'innerHeight'].map((k) =>
    Object.getOwnPropertyDescriptor(globalThis, k),
  )
  t.mock.method(performance, 'now', () => time)
  globalThis.scrollY = 0
  globalThis.innerHeight = 900
  globalThis.window = {
    setTimeout(fn) {
      scheduled = fn
      return 0
    },
    clearTimeout() {
      scheduled = null
    },
    addEventListener(_, fn) {
      listener = fn
    },
    removeEventListener() {
      listener = null
    },
  }
  const view = new Viewport(() => resumes++)
  t.after(() => {
    view.stop()
    ;['window', 'scrollY', 'innerHeight'].forEach((k, i) =>
      prev[i] ? Object.defineProperty(globalThis, k, prev[i]) : delete globalThis[k],
    )
  })
  return {
    view,
    move(y, ms) {
      time += ms
      globalThis.scrollY = y
      listener()
    },
    idle() {
      time += 130
      scheduled()
    },
    count: () => resumes,
  }
}
test('lookahead predicts travel, ignores invalid samples, smooths spikes, and respects the observer', (t) => {
  const { view: v, move, idle } = setup(t)
  assert.equal(v.priority(905, 1000), 1)
  assert.equal(v.priority(1181, 1290), Infinity)
  v.sample(100)
  move(50, 100)
  assert.equal(v.priority(1300, 1350), Infinity)
  v.sample(0)
  v.sample(NaN)
  assert.equal(v.priority(1300, 1350), Infinity)
  v.sample(50000)
  assert.equal(v.priority(1300, 1350), 1)
  assert.equal(v.priority(1500, 1550), Infinity)
  move(260, 100)
  assert.equal(v.priority(1500, 1550), 1)
  assert.equal(v.priority(1621, 1700), Infinity)
  assert.equal(v.priority(-180, -110), 2)
  assert.equal(v.priority(-300, -160), Infinity)
  move(200, 100)
  assert.equal(v.priority(-500, -440), 1)
  assert.equal(v.priority(1100, 1190), Infinity)
  idle()
  assert.equal(v.priority(-500, -440), Infinity)
})
test('small residual motion after a jump cannot trigger intermediate chapters', (t) => {
  const { view: v, move, idle, count } = setup(t)
  move(3000, 80)
  move(3006, 30)
  move(3014, 60)
  assert(v.fast)
  assert.equal(count(), 0)
  idle()
  assert(!v.fast)
  assert.equal(count(), 1)
  assert.equal(v.priority(0, 300), 0)
})
