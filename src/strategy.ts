import { presetEffort, type Settings } from './shared.ts'
export function complex(text: string) {
  return (
    /(?:\b(?:proof|lemma|theorem|derivation|corollary|asymptotic|contradiction|gradient|Jacobian|eigenvalues?|differentiating|convergence)\b|[∑≥≤≈∂∫∀∃]|⟦C\d+⟧.*⟦C\d+⟧)/i.test(
      text,
    ) ||
    text
      .split(/[.!?]/)
      .some((t) => t.length > 260 || (t.length > 170 && (t.match(/[,;:]/g) || []).length >= 3))
  )
}
export function adaptive(s: Settings, high: boolean, levels: string[]) {
  const effort = high
    ? ['high', 'medium', 'xhigh', 'max'].find((v) => levels.includes(v))
    : presetEffort('ultrafast', levels)
  return { ...s, effort: effort || s.effort, speed: 'normal' as const }
}
