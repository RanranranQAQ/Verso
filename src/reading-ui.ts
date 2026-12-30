// Shared by the two closed shadow roots. Page CSS must never style reading controls.
export const surface = `
*,*::before,*::after{box-sizing:border-box}
[hidden]{display:none!important}
button.done{position:relative;color:transparent!important;background:var(--tint)!important}
button.done svg{visibility:hidden}
button[aria-pressed=true] svg{stroke:var(--accent)}
button.done::after{content:"";position:absolute;width:6px;height:11px;top:calc(50% - 7px);left:calc(50% - 3px);color:var(--accent);border:solid;border-width:0 2px 2px 0;transform:rotate(45deg)}
@media(prefers-reduced-motion:no-preference){
button.done::after{animation:checked .22s ease-out}
@keyframes checked{from{opacity:0;scale:.65}}
.progress{color:transparent;background:linear-gradient(105deg,var(--dim) 38%,var(--line),var(--dim) 62%) 100%/240% 100%;background-clip:text;animation:sweep 1.4s linear infinite}
}

section{
 --elevation:0 12px 36px -8px #30182030,0 2px 6px #24171b0d;--paper:#fffefc;--ink:#292526;--dim:#70696a;--line:#ece7e4;--wash:#f6f3f1;--tint:#f9edf0;--accent:#92334d;
 color:var(--ink);background:var(--paper);border:1px solid #42212a20;
 border-radius:17px;box-shadow:var(--elevation);
 font:14px/1.6 -apple-system,BlinkMacSystemFont,"PingFang SC",system-ui,sans-serif;
 text-align:left;direction:ltr;overflow-wrap:anywhere;max-width:calc(100vw - 20px);
 overflow:auto;overscroll-behavior:contain
}
/* Keep the scrollport stable, with the thumb in the card margin. */
@media(forced-colors:none){
 ::-webkit-scrollbar{width:9px;height:9px}
 ::-webkit-scrollbar-track,::-webkit-scrollbar-corner{background:transparent}
 ::-webkit-scrollbar-thumb{background:color-mix(in srgb,var(--dim) 32%,transparent);border:3px solid transparent;background-clip:padding-box;border-radius:99px}
 ::-webkit-scrollbar-thumb:hover{background-color:var(--dim);border-width:2px}
 ::-webkit-scrollbar-button{display:none}
 .rail-wrap>.viewport{scrollbar-width:none}
}
.rail-wrap{position:relative;min-height:0;display:flex;flex-direction:column}
.viewport{min-height:0;scrollbar-width:thin}
.viewport:focus-visible{outline:1px solid var(--accent);outline-offset:-1px;border-radius:6px}
.rail{position:absolute;right:-14px;top:0;width:13px;height:100%;touch-action:none;user-select:none;opacity:0}
.rail i{position:absolute;top:0;left:5px;width:3px;border-radius:10px;margin:0;background:var(--dim);pointer-events:none}
.rail.show,.viewport:focus-visible+.rail{opacity:.45}
.rail:hover,.rail.drag{opacity:.8}
.rail:is(:hover,.drag) i{scale:1.55 1;background:var(--accent)}
@media(forced-colors:active){.rail{display:none}}
@media(prefers-reduced-motion:no-preference){
 .rail{transition:opacity .32s}
 .rail:is(.show,:hover,.drag){transition-duration:.12s}
 .rail i{transition:scale .16s,background .16s}
}
:host([data-dark]) section{--paper:#262427;--ink:#faf6f3;--dim:#c1b9b9;--line:#444042;--wash:#343135;--tint:#482f3a;--accent:#ffb2c7;border-color:#ffffff27;color-scheme:dark}
header,nav,button,[role=group]{display:flex;align-items:center}
button{flex:none;justify-content:center;gap:6px;color:var(--dim);font:550 12.5px/1.35 system-ui;border:0;border-radius:9px;background:none;padding:0 10px;min-height:30px;min-width:30px;cursor:pointer;white-space:nowrap}
button.icon{padding:0}
button:hover{color:var(--ink);background:var(--wash)}
button:disabled{cursor:default}
button:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid var(--accent);outline-offset:1px}
svg{width:17px;height:17px;stroke:currentColor;fill:none;stroke-width:1.7;stroke-linecap:round;stroke-linejoin:round;flex:none}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)}
.prose{font-size:14px;line-height:1.75;color:var(--ink);text-wrap:pretty}
.prose p{margin:0}
.prose p+p{margin-top:9px}
.prose p:first-child:has(+p):not(:has(b)){font-weight:600;font-size:15px}
.prose b{display:block;font:600 12px/1.7 system-ui;color:var(--accent)}
.skeleton{display:grid;gap:12px;padding:6px 0}
.skeleton span{display:block;border-radius:5px;height:10px;background:linear-gradient(100deg,var(--line) 32%,var(--wash) 48%,var(--line) 64%) 100% 0/300% 100%}
.skeleton span:last-child{width:63%}
@media(pointer:coarse){button{min-height:40px;min-width:40px}}
@media(prefers-reduced-motion:no-preference){
 section{transition:opacity .16s,transform .2s cubic-bezier(.2,.8,.25,1)}
 @starting-style{section{opacity:0;transform:translateY(var(--from,-4px)) scale(.985)}}
 section.leaving{opacity:0;transform:translateY(var(--from,-4px)) scale(.99);transition-duration:.11s}
 button{transition:background .14s,color .14s,transform .14s}
 button:active{transform:scale(.96)}
 .prose p,.reveal{animation:reveal .19s ease-out}
 @keyframes reveal{from{opacity:0;transform:translateY(3px)}}
 .skeleton span{animation:sweep 1.35s linear infinite}
 @keyframes sweep{to{background-position:0 0}}
}`

export const shapes = {
  crop: 'M6 3v15h15M3 6h15v15',
  play: 'M7 4l12 8-12 8Z',
  pause: 'M8 5v14m8-14v14',
  marker: 'm6 12 9-9 6 6-9 9zM8 14l-5 5h6l2-2M3 22h17',
  send: 'M12 20V4m-7 7 7-7 7 7',
  layers: 'm2 8 10-5 10 5-10 5zM2 12l10 5 10-5M2 16l10 5 10-5',
  pin: 'm15 3 6 6-3 1-4 5v4l-9-9h4l5-4zM9 15l-6 6',
  edit: 'm4 16 12-12 4 4-12 12H4zM14 6l4 4',

  book: 'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
  translate: 'M2 5h12M8 2v3m4 0c-1 5-4 9-10 12m3-8q2 4 6 6m1 6 5-12 5 12m-8-4h6',
  sparkle: 'M10 4Q11 12 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4ZM19 2v6m-3-3h6',
  redo: 'M4 5v5h5M4 10a8 8 0 1 1 1 7',
  copy: 'M10 9h9q2 0 2 2v8q0 2-2 2h-9q-2 0-2-2v-8q0-2 2-2ZM15 5q0-2-2-2H5q-2 0-2 2v9q0 2 2 2',
  hide: 'M3 9q9 11 18 0M6 12l-2 3m6-1-1 4m5-4 1 4m3-6 2 3',
  close: 'M6 6l12 12M18 6 6 18',
  check: 'M4 12l5 5L20 6',
  back: 'M10 5l-7 7 7 7M4 12h17',
  down: 'M6 9l6 6 6-6',
  term: 'M14 21H6a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h12v10M3 18a3 3 0 0 1 3-3h7M8 7h5M18 15v7m-3.5-3.5h7',
  star: 'M12 3l2.8 5.6 6.2.9-4.5 4.4 1.1 6.1-5.6-2.9L6.4 20l1.1-6.1L3 9.5l6.2-.9z',
  voice: 'M11 4 5 9H2v6h3l6 5zM15 9q3 3 0 6M18 5q7 7 0 14',
}
export function icon(parent: Node, name: keyof typeof shapes) {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', shapes[name])
  svg.append(path)
  parent.appendChild(svg)
  return svg
}
export function add<K extends keyof HTMLElementTagNameMap>(
  parent: Node,
  tag: K,
  text = '',
  className = '',
) {
  const el = document.createElement(tag)
  if (el instanceof HTMLButtonElement) el.type = 'button'
  if (text) el.textContent = text
  if (className) el.className = className
  parent.appendChild(el)
  return el
}
export function loading(el: HTMLElement, lines = 3) {
  el.replaceChildren()
  el.ariaBusy = 'true'
  const group = add(el, 'div', '', 'skeleton')
  group.ariaLabel = '加载中'
  group.role = 'status'
  for (let i = 0; i < lines; i++) add(group, 'span')
}
export function prose(el: HTMLElement, text: string) {
  globalThis.versoResearch.prose(el, text)
}
export function dismiss(host: HTMLElement, box: HTMLElement) {
  if (!host.isConnected || host.inert) return
  host.inert = true
  host.style.setProperty('pointer-events', 'none', 'important')
  box.classList.add('leaving')
  const transitions = box.getAnimations()
  if (document.hidden || !transitions.length) host.remove()
  else
    void Promise.allSettled(transitions.map((a) => a.finished)).then(() => {
      if (host.inert) host.remove()
    })
}

// MV3 content scripts run in one isolated world. Load these shared helpers
// before either surface so the page gets a single copy of the CSS and icons.
const controls = { add, icon, loading, prose, dismiss, surface }
declare global {
  var versoUI: typeof controls
}
globalThis.versoUI = controls
