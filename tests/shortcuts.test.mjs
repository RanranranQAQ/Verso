import test from 'node:test'
import assert from 'node:assert/strict'
import { keysFor, conflict, normalizeNative, validate } from '../src/shortcuts.ts'
const native = { toggle: '⌥A', palette: '⇧⌥V' }
test('option input uses physical key, independent of OS glyphs and keyboard layout', () => {
  assert.equal(keysFor({ code: 'KeyA', altKey: true, key: 'å' }), 'Alt+A')
  assert.equal(
    keysFor({ code: 'Digit7', ctrlKey: true, altKey: true, shiftKey: true }),
    'Ctrl+Alt+Shift+7',
  )
  assert.equal(keysFor({ code: 'Space', metaKey: true }), '')
  for (const str of ['⌥⇧V', 'Shift+Alt+V', 'Option + Shift + V'])
    assert.equal(normalizeNative(str), 'Alt+Shift+V')
  assert.equal(normalizeNative('⌃⌘7'), 'Ctrl+Meta+7')
})
test('shortcuts reject duplicates, global collisions, unmodified input, invalid key names and platform accelerators', () => {
  for (const key of [
    'Alt+A',
    'Alt+Shift+V',
    'Ctrl+L',
    'Meta+W',
    'Q',
    'Shift+V',
    'Alt+Alt+V',
    'Alt+Space',
    'Alt+',
    'Alt+Shift+K',
  ])
    assert.ok(conflict('summary', key, { desk: 'Alt+Shift+K' }, native), key)
  assert.doesNotThrow(() =>
    validate({ desk: 'Alt+Q', mode: 'Ctrl+Alt+7', toggle: '', original: '' }, native),
  )
  for (const value of [
    [],
    null,
    42,
    { toggle: null },
    { evil: 'Alt+R' },
    { summary: 'Alt+Q', mode: 'Alt+Q' },
  ])
    assert.throws(() => validate(value, native))
})
