// Offline regression checks. A match never substitutes for reading the translation.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const folder = fileURLToPath(new URL('./runs/', import.meta.url))
const rounds = process.argv.slice(2)
for (const round of rounds.length ? rounds : ['r11', 'r12']) {
  assert.match(round, /^[a-z0-9-]{1,24}$/)
  const samples = new Map()
  for (const [page, count] of Object.entries({ main: 24, rl: 6, fresh: 24, mixed: 12 })) {
    const path = rounds.length
      ? 'test-results/quality/' + round + '-' + page + '.json'
      : folder + round + '/' + page + '.json'
    const rows = JSON.parse(await readFile(path, 'utf8'))
    assert.equal(rows.length, count, page)
    for (const row of rows) {
      assert(row.text.trim() && !/[⟦⟧]|<\/?b\d+>/.test(row.text), row.id)
      if (row.id.startsWith('title')) continue
      assert(!samples.has(row.id), row.id)
      samples.set(row.id, row)
    }
  }
  for (const group of 'ABCDEFGHIJK')
    for (let i = 1; i <= 5; i++) assert(samples.has(group + i), group + i)
  const text = (id) => samples.get(id).text
  const marked = (id, tag) => samples.get(id).marks.find(([key]) => key === tag)?.[1] || ''
  for (const id of ['A1', 'A2', 'A3', 'E3', 'E5', 'F1', 'F3', 'F5', 'J1', 'J4'])
    assert.match(text(id), /\badvantages?\b/i, id)
  for (const id of ['E1', 'E3', 'F1', 'F4', 'J3']) {
    assert.match(text(id), /\bactors?\b/i, id)
    assert.match(text(id), /\bcritics?\b/i, id)
  }
  for (const id of ['D1', 'D2', 'I1', 'I2', 'K1', 'K2', 'K3'])
    assert.doesNotMatch(text(id), /\b(?:advantages?|rollouts?|actors?|critics?)\b/i, id)
  for (const id of ['F3', 'J1']) assert.match(text(id), /好处|优势|优点|益处|长处/, id)
  assert.match(text('J2'), /rollout.*(?:上线|推广|推出|部署|发布|投用)/i)
  assert.equal(marked('A1', 'strong').toLowerCase(), 'advantage')
  for (const id of ['A4', 'E2']) {
    assert(text(id).includes('$A_t = R_t - V(s_t)$'), id)
    assert.match(text(id), /critic/i, id)
    assert.equal(marked(id, 'code'), 'values')
  }
  assert.match(text('B1'), /72\.4%.*74\.1%.*1\.7\s*个?百分点.*2\.35%/)
  assert.match(text('B2'), /95%.*[−-]0\.8.*2\.1/)
  assert.match(text('G3'), /[−-]1\.2.*95%.*[−-]3\.8.*1\.4/)
  assert.match(text('D3'), /客气|说.{0,4}轻|轻描淡写|委婉|保守|含蓄/)
  assert.match(marked('C2', 'a'), /2\.3/)
  assert.equal(marked('C2', 'code'), 'use_cache=False')
  for (const [id, pattern] of [
    ['C2', /训练/],
    ['H1', /工作进程|worker/i],
    ['K4', /假期|放假/],
  ]) {
    const phrase = marked(id, 'em')
    assert.match(phrase, pattern, id)
    assert.equal(text(id).split(phrase).length, 2, id + ' repeated emphasis')
  }
  assert.match(marked('H2', 'strong'), /不得|禁止|不能|不可|不允许|严禁/)
  assert.match(marked('J4', 'strong'), /不|禁止|严禁/)
  assert.match(text('H4'), /\$k > 1\$.*\$k-1\$/)
  console.log(round, samples.size, 'paragraphs verified for selected terms, figures and formatting')
}
