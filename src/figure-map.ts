import type { Evidence } from './evidence-data.ts'
// Module coordinates refer exclusively to the pixels that accompanied this reply.
// Equal step numbers are branches. A loop can revisit the same box in a later step.
export type Module = {
  step: number
  x: number
  y: number
  w: number
  h: number
  label: string
  detail: string
}
export function mappedReading(raw: string) {
  const modules: Module[] = []
  const lines: string[] = []
  for (const s of raw.split(/\r?\n/)) {
    const line = s.trim()
    if (!/^@(?:区域|region\b)/i.test(line)) {
      lines.push(s)
      continue
    }
    const fields = line.split('|').map((v) => v.trim())
    if (fields.length !== 8 || modules.length >= 16) continue
    const [step, x, y, w, h] = fields.slice(1, 6).map((v) => (v === '' ? NaN : Number(v)))
    const [, , , , , , label, detail] = fields
    if (
      ![step, x, y, w, h].every(Number.isFinite) ||
      step < 1 ||
      step > 32 ||
      !Number.isInteger(step) ||
      x < 0 ||
      y < 0 ||
      w < 3 ||
      h < 3 ||
      x + w > 1000 ||
      y + h > 1000 ||
      !label ||
      label.length > 56 ||
      !detail ||
      detail.length > 300
    )
      continue
    if (modules.some((m) => m.step === step && m.label === label && m.x === x && m.y === y)) continue
    modules.push({ step, x, y, w, h, label, detail })
  }
  modules.sort((a, b) => a.step - b.step)
  const summary = lines.join('\n').trim()
  return {
    summary: summary || modules[0]?.detail || '',
    modules,
    steps: [...new Set(modules.map((m) => m.step))],
  }
}

export type Exchange = { question: string; answer: string; evidence?: Evidence }
export function figureQuestion(
  context: string,
  reading: string,
  turns: Exchange[],
  question: string,
  focus?: string,
) {
  // Keep recent turns intact. Never pick up answers from another source or crop.
  const previous: Exchange[] = []
  let remaining = 5200
  for (const turn of turns.slice(-6).reverse()) {
    remaining -= turn.question.length + turn.answer.length
    if (remaining < 0) break
    previous.unshift({ question: turn.question, answer: turn.answer })
  }
  return JSON.stringify({
    figure: JSON.parse(context),
    reading: reading.slice(0, 2200),
    previous,
    focus,
    question,
  })
}
