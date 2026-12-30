import { photoPlace } from './photo-anchor.ts'
import type { Evidence } from './evidence-data.ts'
import {
  installFigureDrag,
  dimensions,
  cropScreen,
  sourceKey,
  type Bounds,
  type ImageSource,
  type FigureCrop,
} from './figure-drag.ts'
import { figureRegion, regionStyle } from './figure-region.ts'
import { guide, guideStyle } from './figure-guide.ts'
import type { Exchange } from './figure-map.ts'
import { layer } from './layer.ts'
import { formula } from './inline.ts'
import { rpc, errorText } from './shared.ts'
import { arrange, edges } from './label-layout.ts'
import { regions, lineId } from './regions.ts'
import type { Changes } from './image-memory.ts'
import { originalShortcut, labelEditor } from './image-controls.ts'
import { darkSurface } from './theme.ts'
const { original, notation, neighbors, visible, typeset } = globalThis.versoResearch
const { add, icon, loading, prose, surface, dismiss } = globalThis.versoUI
const styles =
  regionStyle +
  guideStyle +
  `
.art{position:relative;width:fit-content;max-width:100%;margin-inline:auto;touch-action:none;cursor:crosshair;user-select:none;overflow:clip;border-radius:9px}
canvas,.thumbnail{display:block;max-width:100%;max-height:38vh;width:auto;height:auto;margin:auto;border-radius:8px}
.crop{position:absolute;pointer-events:none;box-shadow:0 0 0 100vmax #160f194d,inset 0 0 0 1.5px var(--accent);outline:1px solid #ffffffdc;border-radius:3px}
.crop i{position:absolute;pointer-events:auto;width:18px;height:18px;translate:-50% -50%;display:grid;place-items:center;cursor:nwse-resize}
.crop i::after{content:"";width:8px;height:8px;border:1.5px solid white;border-radius:50%;background:var(--accent);box-shadow:0 1px 3px #0004}
.crop i:nth-child(2n){cursor:nesw-resize}
.crop i:hover::after{scale:1.25}
.art.drawing :is(button,i){visibility:hidden}
.art.drawing{cursor:crosshair}
.art.outside:not(.drawing){cursor:pointer}
.art.collapsed{max-height:0;opacity:0;visibility:hidden}
.art:not(.collapsed){max-height:38vh}
.art.collapsed+.prose{margin-top:0}
@media(prefers-reduced-motion:no-preference){
 .art{transition:max-height var(--expand),opacity var(--fade),visibility 0s}
 .art.collapsed{transition-delay:0s,0s,220ms}
}
.art.compact canvas{max-height:min(26vh,224px)}
.art:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.actions .compare{margin-left:auto}
header:has(.modes){border-bottom:1px solid var(--line);margin-right:0;padding-bottom:9px}
header .modes{margin-right:auto;gap:14px;row-gap:0}
header .modes button{position:relative;padding:0 1px;font-size:14px;background:none}
header .modes button:is(:hover,[aria-pressed=true]){background:none;color:var(--accent)}
header .modes button[aria-pressed=true]{font-weight:650}
header .modes button[aria-pressed]::after{content:"";position:absolute;bottom:-10px;inset-inline:1px;height:2px;border-radius:2px;background:var(--accent);scale:0 1}
header .modes button[aria-pressed=true]::after{scale:1}
header .modes .compare{font-size:12px;margin-left:0}
.inside:has(.modes) .content .prose{padding-top:0;border-top:0}
@media(prefers-reduced-motion:no-preference){
 header .modes button::after{transition:scale .18s ease-out}
}
section.proof .modes{flex-wrap:nowrap;gap:4px}
section.proof .modes button{font-size:13px;padding:0 8px;gap:5px;border-radius:8px;cursor:pointer}
section.proof .modes button:hover{background:var(--wash)}
section.proof .modes button::after{display:none}
section.proof .modes .explain{color:var(--dim);gap:0}
section.proof .modes .explain span{overflow:hidden;max-width:68px;padding-left:5px}
section.proof .modes .explain svg{display:block}
.modes .explain svg{display:none}
section.proof .modes .proof-toggle{color:var(--accent);background:var(--tint);font-weight:600}
.proof-toggle svg{width:14px;height:14px}
.proof-toggle[aria-expanded=true] svg{rotate:180deg}
section.proof .panel-name{display:none}
section.proof header{gap:2px}
section.proof .modes .pending{display:flex;align-items:center;gap:7px;color:var(--dim)}
section.proof .pending::before{content:"";width:12px;height:12px;border-radius:50%;border:1.5px solid var(--line);border-top-color:var(--accent)}
header .photo-save[aria-disabled=true]{opacity:.4;cursor:progress}
header .photo-save.saved{color:var(--accent)}
header .photo-save.saved svg{fill:currentColor;stroke-width:1.2}
@media(prefers-reduced-motion:no-preference){.photo-save.saved svg{animation:checked .21s ease-out}}
section[data-folded] header button.icon{min-width:26px;width:26px}
section[data-folded] header .modes button{padding-inline:5px}
section[data-folded]{width:264px!important;height:44px!important;border-radius:14px;box-shadow:0 4px 16px #24171b14,0 1px 3px #24171b0a}
section[data-folded] .inside{padding:6px 7px}
section[data-folded] header{border-color:transparent}
section[data-folded] .modes .explain span{max-width:0;padding-left:0}
section[data-folded] .resize{display:none}
section[data-folded] .rail-wrap{opacity:0;translate:0 -5px;visibility:hidden}
@media(max-width:360px){
 section.proof .modes .explain span{display:none}
 section.proof .modes button{padding-inline:5px}
}
@media(max-width:265px){
 section.proof .inside{padding-inline:4px}
 section.proof .modes{gap:0}
 section.proof .modes button{padding-inline:3px}
 section.proof .proof-toggle svg{display:none}
}
@media(prefers-reduced-motion:no-preference){
 section.proof,:host([data-docked]) section.proof{transition:height var(--sizing),width var(--sizing),border-radius var(--sizing),box-shadow var(--sizing),opacity var(--fade),transform var(--expand)}
 section.proof{--sizing:var(--expand)}
 section.proof[data-folded]{--sizing:var(--return)}
 section.proof .inside{transition:padding-inline var(--sizing)}
 section.proof header{transition:border-color .18s}
 section.proof .modes .explain span{transition:max-width var(--sizing),padding-left var(--sizing)}
 .proof-toggle svg{transition:rotate var(--sizing)}
 section.proof .rail-wrap{transition:opacity var(--fade) 45ms,translate var(--expand),visibility 0s}
 section[data-folded] .rail-wrap{transition:opacity var(--exit),translate var(--return),visibility 0s 100ms}
 section.proof .pending::before{animation:ocr-spin .8s linear infinite}
 @keyframes ocr-spin{to{rotate:360deg}}
}
:is(.art,.figure-labels) button{position:absolute;min-width:0;min-height:0;padding:0 1px;white-space:normal;background:var(--paper);color:var(--ink);border-radius:3px;line-height:1.1;overflow:hidden;outline:1px solid var(--line)}
:is(.art,.figure-labels) button:is(:hover,.linked,:focus-visible){outline:1.5px solid var(--accent)}
:is(.art,.figure-labels) button.badge{border-radius:20px;background:var(--accent);color:var(--paper);font:600 10px/1 system-ui;padding:0;outline:1px solid var(--paper)}
.figure-labels.original button{visibility:hidden}
.figure-labels input.label-editor{pointer-events:auto;position:absolute;z-index:3;height:28px;padding:2px 6px;font:500 14px system-ui;color:#302528;background:#fffefc;border:1px solid #92334d;outline:2px solid #fffe;box-shadow:0 2px 12px #34151a33;border-radius:6px;text-align:center}
.figure-labels .location{position:absolute;outline:1.5px solid var(--accent);border-radius:2px;background:#96304e15;pointer-events:none;opacity:0}
.figure-labels button.badge:is(:focus-visible,:hover,.linked)+.location{opacity:1}
@media(prefers-reduced-motion:no-preference){
 .figure-labels .location{transition:opacity .14s}
 .figure-labels button.badge{transition:scale .15s,background-color .15s}
 .figure-labels button.badge:is(:hover,.linked){scale:1.08}
}
.figure-labels button:not(.badge,.focus-part){background:var(--fill);color:var(--text);font-weight:550;border-radius:1px;box-shadow:0 0 0 1.3px var(--fill)}
.figure-labels button.unchanged:not(.badge){background:transparent;color:transparent;box-shadow:none}
.figure-labels button:is(:hover,.linked,:focus-visible){outline:1.5px solid var(--accent);z-index:1;box-shadow:0 0 0 2.5px #fffd}
header .modes button[aria-pressed=true]:hover{background:none}
.inside:has(.modes) .regions{margin-top:0;gap:4px 6px}
.content .keep-labels{display:flex;gap:8px;align-items:center;margin:0 0 8px auto;min-height:24px;padding:0 6px;color:var(--dim);font:500 12px system-ui;background:none}
.keep-labels::after{content:"";width:24px;height:15px;border-radius:12px;background:radial-gradient(circle at 7.5px 50%,white 5px,transparent 5.7px) color-mix(in srgb,var(--dim) 40%,transparent)}
.keep-labels[aria-checked=true]::after{background-color:var(--accent);background-position:9px 0}
@media(prefers-reduced-motion:no-preference){.keep-labels::after{transition:background-position .16s,background-color .16s}}
.inside:has(.modes) .regions input{background:transparent;border-color:transparent;border-radius:6px;padding:5px 6px}
.inside:has(.modes) .regions span+input{color:var(--dim)}
.inside:has(.modes) .regions input:is(.linked,:focus,:hover){background:var(--wash);border-color:var(--line);color:var(--ink)}
.inside:has(.modes) .regions input:focus-visible{outline:1px solid var(--accent);outline-offset:-1px}
.panel-name{font:500 12px/1.4 system-ui;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;margin-right:auto}
header:has(.panel-name) strong{flex:none;margin-right:5px}
.content .actions{gap:4px}
.content .actions button{padding:0 9px}
.actions button[aria-pressed=true]{color:var(--accent);background:var(--tint)}
.actions button[aria-pressed=true]:hover{background:var(--tint)}
.actions button.pending{cursor:progress}
.content .prose p{font-size:14px;line-height:1.75}
.content .prose b{margin-bottom:2px}
.content .prose{padding-top:12px;border-top:1px solid var(--line)}
.content>.prose>p:first-child{font-weight:550}
.content .figure-guide .flow-detail p+p{margin-top:0}
.content .flow-thread .prose p{font-weight:400}
.content .prose p+p{margin-top:12px}
.content .regions{align-items:center;grid-template-columns:20px minmax(0,1fr) minmax(0,1fr)}
.regions span{font-size:11px;text-align:center;color:var(--dim);font-variant-numeric:tabular-nums}
.regions .marked{color:var(--accent);font-weight:600}
.regions input:focus{background:var(--paper)}

@media(prefers-reduced-motion:no-preference){
 :is(.art,.figure-labels) button,.regions:not(:empty){animation:reveal .18s ease-out}
 .figure-labels.scanning::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(108deg,transparent 41%,#fff6 48%,#ac688417 52%,transparent 59%) 100% 0/260% 100%;animation:scan 1.75s .25s ease-in-out infinite}
 @keyframes scan{to{background-position:0 0}}
 .figure-labels input.label-editor{animation:reveal .12s ease-out}
 .crop i::after{transition:scale .14s}
 .art canvas{transition:max-height var(--expand)}
}
.regions{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.regions input{font-size:13px;min-width:0;padding:4px 7px}
.regions:empty,.prose:empty{display:none}
.prose math{font-size:18px;overflow:auto}
`
// Sample a small copy once per OCR result, never the original page canvas.
// A median of the border colors avoids picking up most of the printed text.
function labelPalette(canvas: HTMLCanvasElement, region: Bounds) {
  const sample = document.createElement('canvas')
  const [x, y, w, h] = region
  const factor = Math.min(1, 512 / Math.max(canvas.width * w, canvas.height * h))
  const width = (sample.width = Math.max(1, Math.round(canvas.width * w * factor)))
  const height = (sample.height = Math.max(1, Math.round(canvas.height * h * factor)))
  const ctx = sample.getContext('2d')!
  ctx.drawImage(
    canvas,
    x * canvas.width,
    y * canvas.height,
    w * canvas.width,
    h * canvas.height,
    0,
    0,
    width,
    height,
  )
  const data = ctx.getImageData(0, 0, width, height).data
  const palette = (row: ReturnType<typeof regions>[number]) => {
    const samples: number[] = []
    for (const t of [0.05, 0.35, 0.65, 0.95]) {
      for (const [a, b] of [
        [t, 0],
        [t, 1],
        [0, t],
        [1, t],
      ]) {
        const px = Math.min(width - 1, Math.floor(((row.x + row.w * a) * width) / 1000))
        const py = Math.min(height - 1, Math.floor(((row.y + row.h * b) * height) / 1000))
        samples.push(4 * (py * width + px))
      }
    }
    const [r, g, b] = [0, 1, 2].map((c) => samples.map((k) => data[k + c]).sort((a, b) => a - b)[8])
    return [`rgb(${r} ${g} ${b})`, r * 0.299 + g * 0.587 + b * 0.114 > 145 ? '#171619' : 'white']
  }
  ctx.font = '550 100px system-ui'
  const widths = new Map<string, number>()
  return {
    palette,
    cost: edges(data, width, height),
    measure(text: string) {
      if (!widths.has(text)) widths.set(text, ctx.measureText(text).width / 100)
      return widths.get(text)!
    },
  }
}
function copy(src: ImageSource, region = [0, 0, 1, 1]) {
  const [w, h] = dimensions(src)
  const [x, y, a, b] = region
  const factor = Math.min(1, 1800 / Math.max(w * a, h * b))
  const out = document.createElement('canvas')
  out.width = Math.max(1, Math.round(w * a * factor))
  out.height = Math.max(1, Math.round(h * b * factor))
  const ctx = out.getContext('2d')!
  ctx.fillStyle = 'white'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(src, w * x, h * y, w * a, h * b, 0, 0, out.width, out.height)
  return out
}
function readable(src: ImageSource, region?: Bounds) {
  const canvas = copy(src, region)
  canvas.getContext('2d')!.getImageData(0, 0, 1, 1)
  return canvas
}
// A CDN may allow anonymous CORS, even when the page's original <img>
// was loaded without crossorigin. Retry only its actual responsive URL.
async function bitmap(
  src: ImageSource,
  ui: Pick<ReturnType<typeof layer>, 'host' | 'signal'>,
  crop?: FigureCrop,
) {
  const verify = () => {
    if (crop && (!src.isConnected || crop.source !== sourceKey(src)))
      throw Error('图片已更换，请重新框选。')
  }
  verify()
  if (src instanceof HTMLImageElement && !src.naturalWidth) {
    try {
      await src.decode()
    } catch {
      throw Error('网页中的图片尚未加载成功。')
    }
  }
  try {
    return readable(src, crop?.region)
  } catch {
    if (src instanceof HTMLImageElement && /^https?:\/\//i.test(src.currentSrc)) {
      const img = new Image()
      img.crossOrigin = 'anonymous'
      img.referrerPolicy = 'no-referrer'
      const stop = () => img.removeAttribute('src')
      ui.signal.addEventListener('abort', stop, { once: true })
      const timeout = setTimeout(stop, 6500)
      try {
        img.src = src.currentSrc
        await img.decode()
        if (src.currentSrc !== img.src) throw Error()
        return readable(img, crop?.region)
      } catch {
        // Only try a local crop if reloading the same image didn't work.
      } finally {
        clearTimeout(timeout)
        ui.signal.removeEventListener('abort', stop)
      }
    }
  }
  ui.signal.throwIfAborted()
  verify()
  const screen = () => (crop ? cropScreen(src, crop.region) : src.getBoundingClientRect())
  const r = screen()
  if (!src.isConnected || !r.width || !r.height) throw Error('原图已离开页面，请重新选择图片。')
  if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
    throw Error(
      crop
        ? '请让选区完整可见后重试。'
        : '图片站点不允许直接读取。请让整张图进入窗口后重试，或选择本地图片。',
    )
  const restore = () => ui.host.style.removeProperty('visibility')
  try {
    ui.host.style.setProperty('visibility', 'hidden', 'important')
    await new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done())))
    ui.signal.throwIfAborted()
    const image = new Image()
    const width = innerWidth,
      height = innerHeight
    const pos = () => {
      verify()
      const now = screen()
      if (
        !src.isConnected ||
        document.hidden ||
        width !== innerWidth ||
        height !== innerHeight ||
        Math.abs(now.x - r.x) +
          Math.abs(now.y - r.y) +
          Math.abs(now.width - r.width) +
          Math.abs(now.height - r.height) >
          1
      )
        throw Error('图片位置发生了变化。请停下滚动后重试。')
    }
    pos()
    image.src = await rpc<string>({
      action: 'crop',
      rect: { x: r.x / width, y: r.y / height, w: r.width / width, h: r.height / height },
    })
    pos()
    await image.decode()
    return readable(image)
  } finally {
    restore()
  }
}
function jpeg(canvas: HTMLCanvasElement) {
  for (const quality of [0.91, 0.8, 0.65, 0.5]) {
    const image = canvas.toDataURL('image/jpeg', quality)
    if (image.length <= 1800000) return image
  }
  throw Error('请缩小选区后重试。')
}
const whole: Bounds = [0, 0, 1, 1]

// Keep the committed crop and its results intact until a valid drag ends.
function selection(art: HTMLElement, change: (rect: Bounds) => void) {
  const mask = add(art, 'div', '', 'crop')
  mask.hidden = true
  const corners = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  const handles = corners.map(([x, y]) => {
    const handle = add(mask, 'i')
    handle.style.left = 100 * x + '%'
    handle.style.top = 100 * y + '%'
    return handle
  })
  let current = whole
  function paint(rect: Bounds) {
    mask.hidden = rect === whole
    const [x, y, w, h] = rect
    mask.style.cssText = `left:${100 * x}%;top:${100 * y}%;width:${100 * w}%;height:${100 * h}%`
  }
  function commit(rect: Bounds) {
    if (rect[2] === 1 && rect[3] === 1) rect = whole
    if (rect.every((v, i) => Math.abs(v - current[i]) < 0.0001)) return paint(current)
    paint(rect)
    current = rect
    art.classList.remove('outside')
    change(rect)
  }
  const outside = (x: number, y: number) => {
    const [l, t, w, h] = current
    return x < l || y < t || x > l + w || y > t + h
  }
  art.tabIndex = 0
  art.ariaLabel = '拖动框选，点击框外或按 Home 返回整图，点击图片切换大小'
  art.onkeydown = (e) => {
    if (e.target !== art) return
    if (e.key === 'Home') commit(whole)
    else if (e.key === 'Enter') art.classList.toggle('compact')
    else return
    e.preventDefault()
  }
  art.onpointermove = (e) => {
    if (e.buttons || current === whole) return
    const r = art.getBoundingClientRect()
    art.classList.toggle(
      'outside',
      outside((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height),
    )
  }
  art.onpointerdown = (e) => {
    if (e.button || !e.isPrimary || art.onpointerup) return
    const id = e.pointerId
    const target = e.target as HTMLElement
    const handle = handles.indexOf(target)
    const wasHidden = mask.hidden
    const r = art.getBoundingClientRect()
    const bound = (n: number) => Math.max(0, Math.min(n, 1))
    const point = (ev: PointerEvent) => [
      bound((ev.clientX - r.left) / r.width),
      bound((ev.clientY - r.top) / r.height),
    ]
    const [startX, startY] = point(e)
    const [l, t, w, h] = current
    const x = handle < 0 ? startX : l + (1 - corners[handle][0]) * w
    const y = handle < 0 ? startY : t + (1 - corners[handle][1]) * h
    let moved = false
    art.setPointerCapture(id)
    const draw = (ev: PointerEvent): Bounds | undefined => {
      if (ev.pointerId !== id) return
      if (!moved && Math.hypot(ev.clientX - e.clientX, ev.clientY - e.clientY) < 5) return
      moved = true
      art.classList.add('drawing')
      const [a, b] = point(ev)
      const rect: Bounds = [Math.min(a, x), Math.min(b, y), Math.abs(x - a), Math.abs(y - b)]
      paint(rect)
      return rect
    }
    const finish = (ev: PointerEvent) => {
      if (ev.pointerId !== id) return
      const release = ev.type === 'pointerup'
      const rect = release && draw(ev)
      art.removeEventListener('pointermove', draw)
      art.onpointerup = art.onpointercancel = art.onlostpointercapture = null
      art.classList.remove('drawing')
      paint(current)
      mask.hidden = wasHidden
      if (!release) return
      if (rect && rect[2] * r.width >= 7 && rect[3] * r.height >= 7) commit(rect)
      else if (!moved && handle < 0) {
        if (target instanceof HTMLButtonElement) target.click()
        else if (outside(startX, startY)) commit(whole)
        else art.classList.toggle('compact')
      }
    }
    art.addEventListener('pointermove', draw)
    art.onpointerup = art.onpointercancel = art.onlostpointercapture = finish
  }
  return { mask, commit }
}

type ImageReply = { evidence?: Evidence; text: string; fingerprint: string; edits: Changes }
type RestoredImage = { reply: ImageReply; canvas: HTMLCanvasElement }
const openFigures = new WeakSet<ImageSource>()
const keptFigures = new WeakMap<ImageSource, { reveal: () => void; close: () => void }>()
// No cross-origin retries, screenshots or inference on a page visit. Only
// inspect slots explicitly saved on this page, after the image is loaded.
async function restoreFigures(signal: AbortSignal) {
  const pins = await rpc<{ slot: number; fingerprint: string }[]>({ action: 'imagePins' })
  if (!pins?.length || signal.aborted) return
  const pending = new Map<Element, () => void>()
  const near = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue
        near.unobserve(entry.target)
        pending.get(entry.target)?.()
        pending.delete(entry.target)
      }
      if (!pending.size) near.disconnect()
    },
    { rootMargin: '240px' },
  )
  signal.addEventListener('abort', () => near.disconnect(), { once: true })
  for (const { slot, fingerprint } of pins) {
    if (signal.aborted) break
    const img = document.images[slot]
    if (!img || openFigures.has(img)) continue
    const restore = async () => {
      const source = sourceKey(img)
      if (signal.aborted || openFigures.has(img) || !img.isConnected || !img.naturalWidth) return
      const canvas = readable(img)
      const reply = await rpc<ImageReply | null>({
        action: 'figure',
        run: crypto.getRandomValues(new Uint32Array(4)).join('-'),
        cacheOnly: true,
        ocr: true,
        text: '识别选区',
        image: jpeg(copy(canvas)),
      })
      if (
        !reply ||
        reply.fingerprint !== fingerprint ||
        signal.aborted ||
        !img.isConnected ||
        openFigures.has(img) ||
        source !== sourceKey(img)
      )
        return
      await inspect(img, 'translate', undefined, { reply, canvas })
    }
    const attempt = () => void restore().catch(() => {})
    pending.set(img, () => {
      if (img.complete) attempt()
      else img.addEventListener('load', attempt, { once: true, signal })
    })
    near.observe(img)
  }
}
export async function inspect(
  src: ImageSource,
  mode: 'preview' | 'read' | 'translate' = 'preview',
  crop?: FigureCrop,
  restored?: RestoredImage,
) {
  keptFigures.get(src)?.close()
  const autoRead = mode !== 'preview'
  let recognize = mode === 'translate'
  const web = src.isConnected
  const fig = src.closest('figure,.ltx_figure') || src
  const caption = fig.querySelector('figcaption,.ltx_caption')
  const siblings = [...fig.querySelectorAll('img,canvas')].filter((el) => el === src || visible(el))
  const panel = src.previousElementSibling
  const label = panel?.matches('p,.ltx_caption,figcaption') && visible(panel) ? original(panel, 80) : ''
  const context = {
    caption: caption ? notation(caption, 600).replace(/^[:：]\s*/, '') : '',
    ...(siblings.length > 1 && {
      panel: { index: siblings.indexOf(src) + 1, count: siblings.length, label },
    }),
    alt: src instanceof HTMLImageElement ? src.alt.slice(0, 240) : '',
    ...(src.isConnected ? neighbors(fig, true) : {}),
  }
  const preferLeft = crop && crop.screen.left > innerWidth - crop.screen.right
  const ui = layer(
    '图表解读',
    src.isConnected ? src : document.body,
    styles,
    undefined,
    456,
    true,
    preferLeft,
  )
  const { body } = ui
  if (restored) ui.box.hidden = true
  let keep = !!restored
  function reveal() {
    keptFigures.delete(src)
    ui.box.hidden = false
    ui.fit()
  }
  function minimize() {
    ui.box.hidden = true
    keptFigures.set(src, { reveal, close: ui.close })
  }
  if (siblings.length > 1 && label) {
    const sub = add(ui.header, 'span', label, 'panel-name')
    ui.title.after(sub)
  }
  // Keep the mode switch in place when the source crop changes.
  const preview = add(ui.header, 'button', '', 'icon image-preview')
  preview.hidden = true
  icon(preview, 'crop')
  ui.header.insertBefore(preview, ui.dock?.pin || ui.exit)
  const save = add(ui.header, 'button', '', 'icon photo-save')
  const initialPage = location.href.split('#')[0]
  icon(save, 'star')
  ui.header.insertBefore(save, ui.dock?.pin || ui.exit)
  const controls = document.createElement('div')
  controls.className = 'actions'
  const explain = add(controls, 'button', '解读图表')
  const ocr = add(controls, 'button', '识图翻译')
  const compare = add(controls, 'button', '查看原图', 'compare')
  const proof = add(controls, 'button', '校对', 'proof-toggle')
  proof.hidden = true
  icon(proof, 'down')
  if (web) {
    openFigures.add(src)
    ui.signal.addEventListener(
      'abort',
      () => {
        openFigures.delete(src)
        keptFigures.delete(src)
      },
      { once: true },
    )
    explain.className = 'explain'
    explain.ariaLabel = explain.title = '解读图表'
    explain.replaceChildren()
    icon(explain, 'sparkle')
    add(explain, 'span', '解读图表')
    ui.title.hidden = true
    controls.classList.add('modes')
    ui.title.after(controls)
    explain.ariaPressed = String(!recognize)
    ocr.ariaPressed = String(recognize)
  } else explain.prepend(icon(explain, 'sparkle'))
  // The same dialog and inputs stay mounted; folding only clips the scroll
  // area and takes it out of keyboard navigation. No new OCR request is sent.
  let proofOffset = 0
  function setProofView(state: 'reading' | 'pending' | 'toolbar' | 'editing') {
    if (!web) return
    const editing = state === 'editing'
    const folded = state === 'toolbar' || state === 'pending'
    const ready = editing || state === 'toolbar'
    const wasOpen = proof.ariaExpanded === 'true'
    if (state === 'pending' || state === 'reading') proofOffset = 0
    else if (wasOpen && folded) proofOffset = body.scrollTop
    ui.box.classList.toggle('proof', state !== 'reading')
    ui.box.toggleAttribute('data-folded', folded)
    body.parentElement!.inert = folded
    ocr.hidden = ready
    proof.hidden = !ready
    proof.ariaExpanded = String(editing)
    proof.title = editing ? '收起校对' : '展开校对'
    compare.hidden = !ready
    if (ui.dock?.active) ui.dock.place()
    else ui.fit()
    if (editing && !wasOpen) body.scrollTop = proofOffset
  }
  proof.onclick = () => setProofView(proof.ariaExpanded === 'true' ? 'toolbar' : 'editing')
  window.addEventListener(
    'keydown',
    (e) => {
      if (
        globalThis.versoResearch.ownsEscape(e, ui.host) &&
        !ui.box.parentNode?.querySelector('.label-editor') &&
        proof.ariaExpanded === 'true' &&
        (e.target === ui.host || !ui.dock?.active) &&
        !ui.box.previousElementSibling?.classList.contains('editing')
      ) {
        e.stopImmediatePropagation()
        setProofView('toolbar')
        proof.focus({ preventScroll: true })
      }
    },
    { capture: true, signal: ui.signal },
  )
  let view: AbortController | undefined
  ui.signal.addEventListener('abort', () => view?.abort(), { once: true })
  const sourceLabels =
    crop &&
    figureRegion(src, crop, ui.box, ui.signal, (next) => {
      ui.avoid(next.screen)
      void display(next)
    })
  await display(crop)

  async function display(crop?: FigureCrop) {
    if (ui.signal.aborted) return
    view?.abort()
    if (web) ui.avoid(crop?.screen ?? src.getBoundingClientRect())
    view = new AbortController()
    const { signal } = view
    save.hidden = true
    save.onclick = null
    preview.hidden = true
    preview.onclick = null
    controls.inert = true
    compare.hidden = true
    compare.onclick = explain.onclick = ocr.onclick = null
    loading(body, 1)
    if (recognize) setProofView('pending')
    let canvas
    try {
      canvas = restored?.canvas ?? (await bitmap(src, { host: ui.host, signal }, crop))
    } catch (e) {
      if (signal.aborted) return
      setProofView('reading')
      prose(body, e instanceof DOMException ? '这张图片无法解码，请尝试本地图片。' : errorText(e))
      const actions = add(body, 'div', '', 'actions')
      add(actions, 'button', '重试', 'primary').onclick = () => {
        void display(crop)
      }
      const local = add(actions, 'button', '选择本地图片')
      const file = add(actions, 'input')
      file.type = 'file'
      file.accept = 'image/png,image/jpeg,image/webp,image/avif'
      file.hidden = true
      local.onclick = () => file.click()
      file.onchange = async () => {
        const selected = file.files?.[0]
        if (!selected || signal.aborted) return
        const url = URL.createObjectURL(selected)
        try {
          const img = new Image()
          img.src = url
          await img.decode()
          const c = readable(img)
          if (!signal.aborted) {
            ui.close()
            void inspect(c)
          }
        } catch {
          local.textContent = '换一张图片'
        } finally {
          URL.revokeObjectURL(url)
        }
      }
      add(body, 'small', '仅在此处预览，点击解读或翻译后才发送图片。')
      return
    }
    if (signal.aborted) return
    body.replaceChildren()
    body.ariaBusy = 'false'
    const source = sourceKey(src)
    const art = document.createElement('div')
    art.className = 'art'
    art.append(canvas)
    let expanded = !web
    function previewImage(show: boolean) {
      art.classList.toggle('collapsed', !show)
      art.inert = !show
      preview.ariaExpanded = String(show)
      preview.title = preview.ariaLabel = show ? '收起原图' : '展开原图并框选'
    }
    preview.onclick = () => {
      expanded = art.inert
      previewImage(expanded)
      if (expanded) body.scrollTop = 0
    }
    previewImage(!web)
    if (!crop) body.append(art)
    if (!web) body.append(controls)
    controls.inert = false
    const answer = add(body, 'div', '', 'prose')
    answer.ariaLive = 'polite'
    const retain = add(body, 'button', '关闭后保留译文', 'keep-labels')
    retain.hidden = true
    retain.title = '保留在当前图片上。开启本地缓存后，重新阅读时会尝试恢复。'
    retain.role = 'switch'
    retain.ariaChecked = String(keep)
    const rows = add(body, 'div', '', 'regions')
    rows.id = 'ocr-rows'
    proof.setAttribute('aria-controls', rows.id)
    type Result = {
      reading?: string
      evidence?: Evidence
      jpeg?: string
      draft?: string
      exchanges?: Exchange[]
      saved?: boolean
      revision?: number
      partial?: boolean
      recognition?: ReturnType<typeof regions>
      fingerprint?: string
      original?: ReturnType<typeof regions>
    }
    const full: Result = {}
    let result = full
    function currentImage() {
      if (web && (!src.isConnected || sourceKey(src) !== source)) throw Error('图片已更换，请重新解读。')
      return (result.jpeg ??= jpeg(copy(canvas!, region)))
    }
    let saving: Result | undefined
    function dirty() {
      result.revision = (result.revision || 0) + 1
      result.saved = false
      syncSave()
    }
    function noteCaption() {
      const text = context.caption || context.alt || label
      const prefix =
        caption instanceof HTMLElement && visible(caption)
          ? caption.innerText
              .match(/^\s*(?:Fig(?:ure)?\.?|Table|图|表)\s*\d+(?:\.\d+)*[a-z]?/i)?.[0]
              ?.trim()
          : ''
      if (!prefix || text.startsWith(prefix)) return text
      return prefix + (/^[.:：]/.test(text) ? '' : ' ') + text
    }
    function syncSave() {
      save.hidden = false
      save.ariaDisabled = String(!!saving || !!run || !!timer)
      save.classList.toggle('saved', !!result.saved)
      save.title = save.ariaLabel = result.saved ? '更新图片笔记' : '收藏图片笔记'
    }
    save.onclick = async () => {
      if (signal.aborted || saving || run || timer) return
      const target = result
      const revision = target.revision
      let success = false
      saving = target
      syncSave()
      try {
        if (initialPage !== location.href.split('#')[0]) throw Error('页面已切换，请重新打开图片。')
        const image = currentImage()
        const bounds = crop?.region ?? region
        const entry = {
          title: document.title,
          section: web ? globalThis.versoResearch.section(src) : '',
          reading: target.reading,
          exchanges: target.exchanges,
          recognition: target.recognition,
          photo: {
            region: bounds,
            caption: noteCaption(),
            place: web ? photoPlace(src, bounds) : undefined,
          },
        }
        await rpc({ action: 'photoNote', image, entry })
        success = true
        target.saved = revision === target.revision
      } catch (e) {
        if (!signal.aborted && target === result) {
          if (recognize && web && result.recognition) setProofView('editing')
          let note = body.querySelector('small.photo-error')
          if (!note) note = add(body, 'small', '', 'photo-error')
          note.role = 'alert'
          note.textContent = errorText(e)
          note.scrollIntoView({ block: 'nearest' })
        }
      } finally {
        saving = undefined
        if (!signal.aborted) {
          if (success && target === result) body.querySelector('.photo-error')?.remove()
          syncSave()
        }
      }
    }
    let region = whole
    let started = autoRead
    let pinObserver: ResizeObserver | undefined
    let overlay: AbortController | undefined
    let pins: HTMLElement = art
    let run = ''
    let timer = 0
    let showing = false
    let controlsRun: AbortController | undefined
    function cancel() {
      window.clearTimeout(timer)
      timer = 0
      if (run) void rpc({ action: 'cancel', run }).catch(() => {})
      run = ''
      ui.behavior.onDismiss = ui.close
      retain.hidden = true
      retain.onclick = null
      controlsRun?.abort()
      pins.classList.remove('scanning')
      pinObserver?.disconnect()
      pins.querySelectorAll('button,.location').forEach((b) => b.remove())
      overlay?.abort()
      overlay = undefined
      compare.onclick = null
    }
    signal.addEventListener('abort', cancel, { once: true })
    const { mask, commit } = selection(art, (rect) => {
      region = rect
      result = rect === whole ? full : {}
      if (started) request(recognize, true)
      else syncSave()
    })
    function request(next: boolean, changed = false) {
      if (signal.aborted || (!changed && next === recognize && (run || showing || timer))) return
      started = true
      cancel()
      save.ariaDisabled = 'true'
      save.classList.toggle('saved', !!result.saved)
      body.querySelector('.photo-error')?.remove()
      showing = false
      recognize = next
      if (web) {
        preview.hidden = recognize || !!crop
        if (recognize || crop) art.remove()
        else if (!art.isConnected) answer.before(art)
        body.scrollTop = 0
        if (recognize) {
          ui.avoid(cropScreen(src, crop?.region ?? region))
          // A Shift-drag keeps its original frame for the card's lifetime.
          // A crop made in the full-image preview only needs one during OCR.
          if (sourceLabels) pins = sourceLabels
          else {
            overlay = new AbortController()
            pins = figureRegion(
              src,
              { source, region },
              ui.box,
              overlay.signal,
              region === whole ? undefined : (next) => commit(next.region),
            )
          }
        }
      }
      rows.replaceChildren()
      answer.replaceChildren()
      compare.hidden = true
      mask.hidden = region === whole
      explain.ariaPressed = String(!recognize)
      ocr.ariaPressed = String(recognize)
      const cached = recognize ? result.recognition : result.reading
      const current = recognize ? ocr : explain
      for (const b of [explain, ocr]) b.classList.toggle('pending', !cached && b === current)
      if (!cached) loading(answer, 2)
      if (web && recognize && !cached) pins.classList.add('scanning')
      setProofView(recognize ? 'pending' : 'reading')
      // Coalesce quick redraws without delaying the initial whole-figure request.
      if (changed && !cached && region !== whole) timer = window.setTimeout(render, 180)
      else void render()
    }
    async function render() {
      if (timer && art.classList.contains('drawing')) {
        timer = window.setTimeout(render, 100)
        return
      }
      timer = 0
      const id = (run = crypto.getRandomValues(new Uint32Array(4)).join('-'))
      const [x, y, w, h] = web ? whole : region
      const position = (pin: HTMLElement, rect: ReturnType<typeof arrange>[number]) => {
        const width = pins.clientWidth,
          height = pins.clientHeight
        Object.assign(pin.style, {
          left: width * x + rect.x + 'px',
          top: height * y + rect.y + 'px',
          width: rect.w + 'px',
          height: rect.h + 'px',
          fontSize: Math.max(rect.font, 1) + 'px',
          writingMode: rect.vertical ? 'vertical-rl' : 'horizontal-tb',
          whiteSpace: rect.wrap ? 'normal' : 'nowrap',
          overflowWrap: 'anywhere',
        })
      }
      const provisional: HTMLButtonElement[] = []
      let colors: ReturnType<typeof labelPalette> | undefined
      const previewText = globalThis.versoResearch.live(answer, () => run === id)
      function progress(text: string) {
        if (run !== id || signal.aborted || (web && (!src.isConnected || sourceKey(src) !== source)))
          return
        if (!recognize) return previewText(text)
        const values = regions(text)
        if (!values.length || !pins.clientWidth || !pins.clientHeight) return
        colors ??= labelPalette(canvas!, region)
        const { palette, cost, measure } = colors
        const layout = arrange(values, pins.clientWidth * w, pins.clientHeight * h, measure, cost, web)
        for (const [i, rect] of layout.entries()) {
          if (!provisional[i]) {
            const pin = add(pins, 'button', '', 'draft-label')
            pin.inert = true
            pin.style.pointerEvents = 'none'
            provisional.push(pin)
            if (web) {
              const [fill, color] = palette(values[i])
              pin.style.setProperty('--fill', fill)
              pin.style.setProperty('--text', color)
            }
          }
          const pin = provisional[i]
          pin.classList.toggle('badge', rect.badge)
          pin.classList.toggle('unchanged', rect.unchanged)
          if (pin.textContent !== rect.text) pin.textContent = rect.text
          position(pin, rect)
        }
      }
      try {
        if (recognize ? !result.recognition : !result.reading) {
          const reply =
            restored?.reply ??
            (await globalThis.versoResearch.stream<ImageReply>(
              {
                action: 'figure',
                run: id,
                image: currentImage(),
                ocr: recognize,
                text: recognize
                  ? '识别选区'
                  : JSON.stringify({ ...context, cropped: !!crop || region !== whole }),
              },
              progress,
            ))
          if (run !== id) return
          for (const pin of provisional) pin.remove()
          dirty()
          if (recognize) {
            const values = regions(reply.text)
            if (!values.length) throw Error('没有识别到可定位的文字，请放大后重新框选。')
            result.fingerprint = reply.fingerprint
            result.partial = values.length < reply.text.split(/\r?\n/).filter((s) => s.trim()).length
            result.original = values
            result.recognition = values.map((line) => ({ ...line, ...reply.edits?.[lineId(line)] }))
          } else {
            result.reading = reply.text
            result.evidence = reply.evidence
          }
        }
        if (!recognize) {
          controlsRun = new AbortController()
          const lifetime = controlsRun.signal
          guide(
            answer,
            result,
            JSON.stringify({ ...context, cropped: !!crop || region !== whole }),
            currentImage,
            lifetime,
            (parent, proof) =>
              globalThis.versoResearch.evidence(parent, src, proof, {
                object: '原图',
                caption: context.caption || context.alt,
                excerpts: [context.caption, context.previous || '', context.next || ''],
                valid: () => sourceKey(src) === source,
              }),
            web
              ? () => sourceLabels || figureRegion(src, { source, region }, ui.box, lifetime)
              : undefined,
          )

          if (web && !crop) {
            const mapped = !!answer.querySelector('.flow-bar')
            preview.hidden = !mapped && region === whole
            previewImage(expanded || region !== whole || !mapped)
          }
          showing = true
          return
        }
        controlsRun = new AbortController()
        const lifetime = controlsRun.signal
        const editLabel = web ? labelEditor(pins, lifetime) : undefined
        const { fingerprint, original: baseline } = result
        const values = result.recognition!
        answer.replaceChildren()
        if (result.partial) add(answer, 'small', '部分文字超出限制或格式不完整，可缩小选区后重试。')
        answer.ariaBusy = 'false'
        const { palette, cost, measure } = colors ?? labelPalette(canvas!, region)
        const items: { pin: HTMLButtonElement; index: HTMLElement }[] = []
        const redrawAll = () => {
          if (lifetime.aborted || pins.querySelector('button[hidden]')) return
          const width = pins.clientWidth,
            height = pins.clientHeight
          if (!width || !height) return
          const layout = arrange(values, width * w, height * h, measure, cost, web)
          for (const [i, rect] of layout.entries()) {
            const { pin, index } = items[i],
              row = values[i]
            pin.classList.toggle('badge', rect.badge)
            pin.classList.toggle('unchanged', rect.unchanged)
            index.classList.toggle('marked', rect.badge)
            if (pin.textContent !== rect.text) pin.textContent = rect.text
            pin.ariaLabel = i + 1 + ' · ' + row.source + ' · ' + row.translation
            position(pin, rect)
          }
        }
        for (const [i, row] of values.entries()) {
          const pin = add(pins, 'button')
          if (provisional[i]) pin.style.animation = 'none'
          if (web) {
            const [fill, text] = palette(row)
            pin.style.setProperty('--fill', fill)
            pin.style.setProperty('--text', text)
            const location = add(pins, 'span', '', 'location')
            Object.assign(location.style, {
              left: row.x / 10 + '%',
              top: row.y / 10 + '%',
              width: row.w / 10 + '%',
              height: row.h / 10 + '%',
            })
          }
          pin.title = row.source
          const index = add(rows, 'span', String(i + 1))
          const a = add(rows, 'input'),
            b = add(rows, 'input')
          items.push({ pin, index })
          pin.onpointerenter = () => {
            for (const f of [a, b]) f.classList.add('linked')
          }
          pin.onpointerleave = () => {
            for (const f of [a, b]) f.classList.remove('linked')
          }
          for (const field of [a, b]) {
            field.onfocus = () => pin.classList.add('linked')
            field.onblur = () => pin.classList.remove('linked')
          }
          a.ariaLabel = '修正原文'
          b.ariaLabel = '修正译文'
          a.value = row.source
          b.value = row.translation
          a.maxLength = b.maxLength = 2048
          // Keep the identifier tied to the unmodified OCR line across edits.
          const raw = baseline![i]
          const line = lineId(raw)
          function persist(field: 'source' | 'translation') {
            dirty()
            if (!fingerprint) return
            const value = raw[field] === row[field] ? null : row[field]
            void rpc({ action: 'imageEdit', fingerprint, line, field, value }).catch(() => {
              if (lifetime.aborted) return
              answer.textContent = '修订未保存，请检查本机存储空间'
              if (web) {
                reveal()
                setProofView('editing')
              }
            })
          }
          a.addEventListener('blur', () => {
            a.value = row.source
          })
          b.addEventListener('blur', () => {
            b.value = row.translation
          })
          a.oninput = () => {
            if (!a.value.trim()) return
            pin.title = row.source = a.value
            persist('source')
            redrawAll()
          }
          b.oninput = () => {
            if (!b.value.trim()) return
            row.translation = b.value
            persist('translation')
            redrawAll()
          }
          pin.onclick = (e) => {
            if (editLabel && (e.detail || !e.isTrusted)) editLabel(pin, b, locate)
            else locate()
          }
          function locate() {
            if (ui.box.hidden) reveal()
            if (web) setProofView('editing')
            a.focus({ preventScroll: true })
            const pos = a.getBoundingClientRect(),
              view = body.getBoundingClientRect()
            if (pos.top < view.top || pos.bottom > view.bottom)
              body.scrollTop += pos.top - view.top - (view.height - pos.height) / 2
            a.select()
          }
        }
        pinObserver = new ResizeObserver(redrawAll)
        pinObserver.observe(pins)
        redrawAll()
        showing = true
        compare.hidden = false
        setProofView(result.partial ? 'editing' : 'toolbar')
        if (web) originalShortcut(lifetime, ui.host, compare, pins)
        if (web && !crop && region === whole && src instanceof HTMLImageElement && fingerprint) {
          retain.hidden = false
          retain.ariaChecked = String(keep)
          retain.onclick = async () => {
            if (retain.disabled) return
            retain.disabled = true
            const slot = Array.from(document.images).indexOf(src)
            const next = !keep
            keep = next
            retain.ariaChecked = String(next)
            try {
              const saved = await rpc<boolean>({ action: 'keepImage', slot, fingerprint, keep: next })
              if (!saved && next) retain.title = '仅保留在本次页面，未开启本地缓存'
            } catch (e) {
              if (!lifetime.aborted) {
                keep = !next
                retain.ariaChecked = String(keep)
                reveal()
                setProofView('editing')
                answer.textContent = errorText(e)
              }
            } finally {
              retain.disabled = false
            }
          }
          ui.behavior.onDismiss = () => {
            if (!keep || !src.isConnected || sourceKey(src) !== source) return ui.close()
            if (compare.textContent === '查看译文') compare.click()
            setProofView('toolbar')
            minimize()
          }
          if (restored) {
            restored = undefined
            minimize()
          }
        }
        compare.textContent = '查看原图'
        compare.onclick = () => {
          const hide = compare.textContent === '查看原图'
          pins.querySelectorAll('button').forEach((b) => (b.hidden = hide))
          mask.hidden = hide || region === whole
          if (!hide) redrawAll()
          compare.textContent = hide ? '查看译文' : '查看原图'
        }
      } catch (e) {
        if (run === id) {
          for (const pin of provisional) pin.remove()
          if (!recognize) result.reading = undefined
          setProofView('reading')
          prose(answer, errorText(e))
          add(answer, 'button', '重试', 'primary').onclick = () => request(recognize)
        }
      } finally {
        if (run === id) {
          pins.classList.remove('scanning')
          run = ''
          explain.classList.remove('pending')
          ocr.classList.remove('pending')
          syncSave()
        }
      }
    }
    explain.onclick = () => request(false)
    ocr.onclick = () => request(true)
    syncSave()
    if (autoRead) request(recognize)
    else add(answer, 'small', '可先框选，点击解读或翻译后发送图片。')
    if (!crop && !recognize) explain.focus({ preventScroll: true })
  }
}
export function media() {
  const restoring = new AbortController()
  void restoreFigures(restoring.signal).catch(() => {})
  let popup: ReturnType<typeof layer> | undefined, trigger: Element | undefined
  let timer = 0,
    hide = 0
  let badge: HTMLElement | undefined, active: Element | undefined
  function close() {
    clearTimeout(timer)
    clearTimeout(hide)
    popup?.close()
    popup = undefined
    trigger = undefined
    if (badge) dismiss(badge, (badge as HTMLElement & { box: HTMLElement }).box)
    badge = active = undefined
  }
  function eligible(src: ImageSource) {
    const r = src.getBoundingClientRect()
    return r.width >= 110 && r.height >= 62 && visible(src)
  }
  const resetGesture = installFigureDrag(
    eligible,
    () => {
      const old = badge
      close()
      old?.remove()
    },
    (src, crop) => void inspect(src, 'read', crop),
  )
  function highlight(src: ImageSource) {
    if (active === src || (openFigures.has(src) && !keptFigures.has(src)) || !eligible(src)) return
    const r = src.getBoundingClientRect()
    close()
    active = src
    const top = Math.max(6, Math.min(r.top + 8, r.bottom - 68, innerHeight - 74))
    const host = (badge = document.createElement('div'))
    host.style.cssText = `all:initial!important;position:fixed!important;top:${top}px!important;left:${Math.min(innerWidth - 42, r.right - 42)}px!important;z-index:2147483646!important`
    host.dataset.verseFigure = ''
    host.translate = false
    host.toggleAttribute('data-dark', darkSurface(src))
    const root = host.attachShadow({ mode: 'closed' })
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(
      surface +
        `
      section{padding:1px;overflow:clip;border-radius:17px;box-shadow:0 3px 12px #24171b12,0 1px 3px #24171b0a}
      button.icon{position:relative;width:30px;height:31px;min-height:0;min-width:0;border-radius:14px;color:var(--accent)}
      button+button::before{content:"";position:absolute;top:0;width:15px;height:1px;background:var(--line)}
      section:hover button::before{opacity:0}
      button:hover{color:var(--accent);background:var(--tint)}
      @media(prefers-reduced-motion:no-preference){button svg{transition:scale .16s}button:hover svg{scale:1.1}button::before{transition:opacity .16s}}
    `,
    )
    root.adoptedStyleSheets = [sheet]
    const box = add(root, 'section')
    Object.assign(host, { box })
    for (const [mode, glyph, label, title] of [
      ['read', 'sparkle', '解读图表', '解读整图'],
      ['translate', 'translate', '识图翻译', '翻译整图'],
    ] as const) {
      const b = add(box, 'button', '', 'icon')
      icon(b, glyph)
      b.ariaLabel = label
      b.title = title
      b.onclick = (e) => {
        if (!e.isTrusted) return
        close()
        host.remove()
        const kept = keptFigures.get(src)
        if (kept && mode === 'translate') kept.reveal()
        else void inspect(src, mode)
      }
    }
    document.documentElement.append(host)
  }
  function preview(link: HTMLAnchorElement) {
    if (trigger === link) return
    close()
    let id = ''
    try {
      if (link.href.split('#')[0] !== location.href.split('#')[0]) return
      id = decodeURIComponent(link.hash.slice(1))
    } catch {
      return
    }
    const target = document.getElementById(id)
    if (
      !target ||
      !/(?:\[\s*\d|fig|tab|eq|引用|图|表|公式|\(?\d+\)?|ref|cite)/i.test(link.innerText + ' ' + id)
    )
      return
    trigger = link
    timer = window.setTimeout(() => {
      const fig = target.closest('figure,.ltx_figure,.ltx_equation,li,[role=doc-biblioentry]') || target
      const math = fig.matches(formula) ? fig : fig.querySelector(formula)
      const img = fig.matches('img,canvas') ? fig : fig.querySelector('img,canvas')
      const text = original(fig, 720)
      if (!img && !math && !text) return
      const ui = (popup = layer(
        link.innerText.slice(0, 56) || '引用预览',
        link,
        styles,
        link.getBoundingClientRect(),
        352,
        false,
      ))
      if (
        img instanceof HTMLCanvasElement ||
        (img instanceof HTMLImageElement && img.complete && img.naturalWidth)
      )
        ui.body.append(copy(img))
      if (math) {
        const tex =
          math.querySelector('annotation[encoding*="tex" i]')?.textContent ||
          math.getAttribute('data-tex') ||
          math.getAttribute('alttext') ||
          math.textContent ||
          ''
        const eq = add(ui.body, 'div', tex, 'prose')
        void typeset(eq, tex)
      }
      if (text) add(ui.body, 'div', text, 'prose')
      ui.signal.addEventListener('abort', () => {
        trigger = undefined
      })
    }, 230)
  }
  function enter(e: Event) {
    if (!chrome.runtime.id || (e instanceof PointerEvent && e.buttons)) return
    const el = e.target
    if (!(el instanceof Element)) return
    clearTimeout(hide)
    if (el === badge || el === popup?.host) return
    const link = el.closest('a[href*="#"]')
    if (el instanceof HTMLImageElement || el instanceof HTMLCanvasElement) {
      highlight(el)
      return
    }
    if (link instanceof HTMLAnchorElement && link.hash) {
      preview(link)
      return
    }
    if (trigger || badge) hide = window.setTimeout(close, 140)
  }
  document.addEventListener('pointerover', enter, true)
  // The pointer can still be inside the image after an Escape or a scroll,
  // so the next movement may arrive without a fresh pointerover.
  document.addEventListener(
    'pointermove',
    (e) => {
      if (badge || e.buttons || e.shiftKey || e.pointerType !== 'mouse' || !chrome.runtime.id) return
      const el = e.target
      if (el instanceof HTMLImageElement || el instanceof HTMLCanvasElement) highlight(el)
    },
    { capture: true, passive: true },
  )
  document.addEventListener('focusin', enter, true)
  document.addEventListener(
    'focusout',
    (e) => {
      if (trigger === e.target) hide = window.setTimeout(close, 140)
    },
    true,
  )
  document.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Escape') close()
    },
    true,
  )
  document.addEventListener(
    'scroll',
    () => {
      if (badge || trigger) close()
    },
    { passive: true },
  )
  chrome.runtime.onMessage.addListener((msg) => {
    if (msg.action === 'preferences') resetGesture()
    if (msg.action === 'disableHold' || msg.action === 'stop') {
      restoring.abort()
      resetGesture()
      close()
    }
  })
}
