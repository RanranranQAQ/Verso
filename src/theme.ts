// The article may be in night mode even when the OS and the extension are not.
export function darkSurface(element: Element | null) {
  for (let el = element; el; el = el.parentElement) {
    const color = getComputedStyle(el).backgroundColor
    if (!color.startsWith('rgb')) continue
    const [r, g, b, a = 1] = color.match(/[\d.]+/g)!.map(Number)
    if (a > 0.55) return 0.213 * r + 0.715 * g + 0.072 * b < 140
  }
  // Transparent roots use the browser canvas color.
  const scheme = getComputedStyle(document.documentElement).colorScheme
  return (
    scheme.startsWith('dark') ||
    (scheme.includes('dark') && matchMedia('(prefers-color-scheme: dark)').matches)
  )
}
