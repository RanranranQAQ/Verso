import { localKey } from './local-key.ts'
import { geometry, sourceKey, cropScreen, type ImageSource, type Bounds } from './figure-drag.ts'
import type { Photo, PhotoPlace } from './photo-note.ts'

function sample(src: ImageSource, region: Bounds) {
  // A data URL already identifies all encoded bytes. Browser resampling can vary across tabs.
  if (src instanceof HTMLImageElement && src.currentSrc.startsWith('data:')) return ''
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = 24
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.imageSmoothingEnabled = false
  const [x, y, w, h] = region
  const width = src instanceof HTMLImageElement ? src.naturalWidth : src.width
  const height = src instanceof HTMLImageElement ? src.naturalHeight : src.height
  try {
    ctx.drawImage(src, x * width, y * height, w * width, h * height, 0, 0, 24, 24)
    return localKey(ctx.getImageData(0, 0, 24, 24).data.join(','))
  } catch {
    // When the browser does not permit pixel access, match the image URL only.
    return ''
  }
}
const imageKeys = new WeakMap<ImageSource, { source: string; key: string }>()
function identity(src: ImageSource) {
  const source = src instanceof HTMLImageElement ? src.currentSrc || src.src : sourceKey(src)
  const previous = imageKeys.get(src)
  if (previous?.source === source) return previous.key
  const key = localKey(source)
  imageKeys.set(src, { source, key })
  return key
}
export function photoPlace(src: ImageSource, region: Bounds): PhotoPlace {
  const kind = src instanceof HTMLImageElement ? 'img' : 'canvas'
  const slot = Array.from(document.querySelectorAll<ImageSource>(kind)).indexOf(src)
  const fragment = src.id || src.closest('figure[id],.ltx_figure[id]')?.id || ''
  return {
    kind,
    slot,
    identity: identity(src),
    sample: sample(src, region),
    fragment: fragment.length <= 180 ? fragment : '',
  }
}
function highlight(src: ImageSource, region: Bounds) {
  const marker = document.createElement('div')
  marker.dataset.versePhoto = ''
  marker.ariaHidden = 'true'
  marker.style.cssText =
    'all:initial!important;position:fixed!important;box-sizing:border-box!important;pointer-events:none!important;z-index:2147483645!important;box-shadow:inset 0 0 0 2px #96304e,0 0 0 1px #fffd!important;border-radius:4px!important;background:#96304e0c!important'
  const start = performance.now()
  const still = matchMedia('(prefers-reduced-motion:reduce)').matches
  function position() {
    const elapsed = performance.now() - start
    const g = geometry(src)
    if (!src.isConnected || !g || elapsed >= 2600) {
      marker.remove()
      return
    }
    const r = cropScreen(src, region)
    const x = Math.max(r.left, g.area.left),
      y = Math.max(r.top, g.area.top)
    const w = Math.max(0, Math.min(r.right, g.area.right) - x),
      h = Math.max(0, Math.min(r.bottom, g.area.bottom) - y)
    for (const [k, v] of Object.entries({ left: x, top: y, width: w, height: h }))
      marker.style.setProperty(k, v + 'px', 'important')
    marker.style.setProperty(
      'opacity',
      String(!w || !h ? 0 : still ? 1 : Math.min(1, elapsed / 150, (2600 - elapsed) / 350)),
      'important',
    )
    requestAnimationFrame(position)
  }
  document.documentElement.append(marker)
  position()
}
export async function jumpToPhoto(photo: Photo) {
  const { place, region } = photo
  if (!place) return false
  const controller = new AbortController()
  const cancel = () => controller.abort()
  for (const type of ['pointerdown', 'wheel', 'keydown', 'pagehide'])
    window.addEventListener(type, cancel, { once: true, capture: true, signal: controller.signal })
  try {
    const locationKey = location.href
    for (let attempt = 0; attempt < 13; attempt++) {
      if (attempt) await new Promise((r) => setTimeout(r, 240))
      if (controller.signal.aborted || location.href !== locationKey) return true
      const all = Array.from(document.querySelectorAll<ImageSource>(place.kind))
      const matches = (s: ImageSource) => s && identity(s) === place.identity
      const expected = all[place.slot]
      const candidate = matches(expected) ? expected : all.filter(matches)
      const src = Array.isArray(candidate)
        ? candidate.length === 1
          ? candidate[0]
          : undefined
        : candidate
      if (!src || !src.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true })) continue
      if (!geometry(src) && src instanceof HTMLImageElement && src.loading === 'lazy')
        src.scrollIntoView({ block: 'center', behavior: 'instant' })
      if (
        !geometry(src) ||
        (place.sample && sample(src, region) !== place.sample) ||
        (place.kind === 'canvas' && !place.sample)
      )
        continue
      src.scrollIntoView({ block: 'center', behavior: 'instant' })
      const box = cropScreen(src, region)
      if (box.top < 0 || box.bottom > innerHeight)
        scrollBy({ top: box.top + box.height / 2 - innerHeight / 2, behavior: 'instant' })
      highlight(src, region)
      return true
    }
    return false
  } finally {
    controller.abort()
  }
}
