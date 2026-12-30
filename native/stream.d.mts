export function translationStream(
  emit: (item: { id: number; text: string }) => void,
  draft?: (item: { id: number; text: string }) => void,
): (delta: string) => void
