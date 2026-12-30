import { definitionOf, formulaData, plainMath, texBody } from './formula-data.ts'
const { add, icon, prose } = globalThis.versoUI
const { visible, notation, flash, typeset } = globalThis.versoResearch

export const formulaStyle = `
.equation [data-variable]{cursor:pointer;transition:none}
.equation .hot-math,.derivation .hot-math{color:var(--accent);background:var(--tint)}
.formula .formula-body{display:grid;gap:11px;min-width:0}
.formula .variable-list{display:flex;gap:5px;flex-wrap:wrap}
.formula .variable-list button{font:16px math;min-width:32px;max-width:100%;overflow:auto;padding:4px 10px;background:var(--wash);color:var(--ink);border:1px solid transparent}
.formula .variable-list button:is(:hover,[aria-pressed=true]){color:var(--accent);background:var(--tint);border-color:color-mix(in srgb,var(--accent) 13%,transparent)}
.formula .variable-panel{font:14px/1.65 system-ui;display:flex;align-items:baseline;flex-wrap:wrap;gap:4px 9px}
.formula .variable-panel .shape{font:13px/1.6 system-ui;color:var(--dim)}
.formula .variable-panel .definition-link{min-height:24px;padding:0 4px;gap:4px;font:500 12px system-ui;color:var(--accent);margin-left:auto}
.definition-link svg{width:14px;height:14px}
.formula .formula-body .origin{font:13px/1.6 Georgia,system-ui;overflow-wrap:anywhere;color:var(--dim);width:100%;user-select:text}
.formula .derivation{border-top:1px solid var(--line);padding:4px 0}
.formula .derivation button{width:100%;gap:9px;padding:7px 5px;justify-content:start;font:14px/1.5 system-ui;white-space:normal;text-align:left;color:var(--ink)}
.formula .derivation button svg{width:14px;height:14px;margin-left:auto;color:var(--dim)}
.formula .derivation button[aria-expanded=true] svg{rotate:180deg}
.formula .derivation button[aria-expanded=true]{color:var(--accent)}
.formula .derivation button span{flex:none;color:var(--dim);font:500 12px ui-monospace,monospace}
.formula .derivation .math-drawer{display:grid;grid-template-rows:1fr;opacity:1}
.formula .derivation .math-drawer[inert]{grid-template-rows:0fr;opacity:0}
.math-drawer>div{min-width:0;min-height:0;overflow:hidden}
.formula .derived{overflow:auto;max-width:100%;margin:3px 0 8px;padding:10px;border-radius:9px;background:var(--wash);font:14px/1.5 ui-monospace,monospace}
.formula .derived math{font-size:17px;display:block math;width:max-content;margin:auto}
@media(prefers-reduced-motion:no-preference){
 .formula .math-drawer{transition:grid-template-rows var(--expand),opacity var(--fade)}
 .formula .variable-panel>*:not(button){animation:reveal .15s ease-out}
 .formula .derivation button svg{transition:rotate .2s}
 .equation :is(mi,mn,mo,mtext),.formula .variable-list button{transition:background-color .13s,color .13s}
}
`
// Match rendered MathML instead of string offsets in TeX. Scripts, roots and
// fractions have structural boundaries so x_i cannot match x^i or x followed by i.
type Atom = { key: string; node?: Element }
function atoms(el: Element) {
  const values: Atom[] = []
  function walk(n: Element) {
    const tag = n.localName
    if (tag === 'annotation' || tag === 'mspace') return
    if (['mi', 'mo', 'mn', 'mtext'].includes(tag)) {
      const value = (n.textContent || '').normalize('NFKC').replace(/[\s\u2061-\u2064]/gu, '')
      if (value) values.push({ key: value, node: n })
      return
    }
    const script = /^m(?:sub|sup|under|over)/.test(tag)
    const special = ['mfrac', 'msqrt', 'mroot'].includes(tag)
    if (special) values.push({ key: '<' + tag + '>', node: n })
    Array.from(n.children).forEach((child, i) => {
      if (i && script) values.push({ key: i === 1 && /sub|under/.test(tag) ? '_' : '^' })
      if (i && tag === 'mfrac') values.push({ key: '<bar>' })
      walk(child)
    })
    if (special || script) values.push({ key: '</' + tag + '>' })
  }
  const m = el.querySelector('math')
  if (m) walk(m)
  return values
}
function matches(source: Atom[], target: Atom[]) {
  const nodes = new Set<Element>()
  if (!target.length) return nodes
  for (let i = 0; i <= source.length - target.length; i++) {
    if (!target.every((atom, j) => atom.key === source[i + j].key)) continue
    for (const atom of source.slice(i, i + target.length)) if (atom.node) nodes.add(atom.node)
  }
  return nodes
}

export function formulaCopy(button: HTMLButtonElement, tex: string) {
  button.onclick = async () => {
    try {
      await navigator.clipboard.writeText(texBody(tex))
      flash(button, 'copy', '已复制 LaTeX')
      button.ariaLabel = '已复制 LaTeX'
      window.setTimeout(() => (button.ariaLabel = '复制 LaTeX'), 1200)
    } catch {
      button.title = button.ariaLabel = '无法复制，请允许访问剪贴板后重试'
    }
  }
}
function findDefinition(anchor: Element, name: string, cache: WeakMap<Element, string>) {
  const token = plainMath(name).replace(/^\\/, '').split(/[_^]/)[0]
  const root = anchor.closest('article,main,[role=main]') || document.body
  for (const p of root.querySelectorAll('p,blockquote,li,dd,figcaption')) {
    if (
      p.closest('nav,aside,footer,[hidden],[inert],form,[data-chengyi-result]') ||
      p.matches('li:has(p),blockquote:has(p)')
    )
      continue
    if (
      token &&
      !p.textContent?.normalize('NFKC').includes(token) &&
      !p.querySelector('math,[data-tex],.katex,mjx-container')
    )
      continue
    if (!visible(p)) continue
    const text = cache.get(p) ?? notation(p, 2500)
    cache.set(p, text)
    const quote = definitionOf(name, text)
    if (quote) return { p, quote }
  }
}

// Reserve the same layout as the interactive inspector. Each symbol is
// typeset once it is complete. Only the final guide binds actions to the source.
export function formulaPreview(body: HTMLElement) {
  const guide = document.createElement('div')
  guide.className = 'formula-body'
  guide.inert = true
  const intro = add(guide, 'div')
  const keys = add(guide, 'div', '', 'variable-list')
  const hint = add(guide, 'div', '', 'variable-panel')
  const steps = add(guide, 'div', '', 'derivation')
  const { ink, fade } = globalThis.versoResearch
  return (text: string) => {
    const data = formulaData(text)
    if (!data.summary && !data.variables.length && !data.steps.length) return
    if (guide.parentElement !== body) body.replaceChildren(guide)
    intro.hidden = !data.summary
    if (data.summary) ink(intro, data.summary)
    keys.hidden = hint.hidden = !data.variables.length
    steps.hidden = !data.steps.length
    for (const v of data.variables.slice(keys.childElementCount)) {
      const key = add(keys, 'button', v.tex)
      void typeset(key, v.tex).then(() => fade(key))
    }
    if (data.variables.length && !hint.childElementCount) {
      const v = data.variables[0]
      add(hint, 'span', v.meaning)
      if (v.shape) add(hint, 'span', v.shape, 'shape')
      fade(hint)
    }
    for (const step of data.steps.slice(steps.childElementCount)) {
      const button = add(steps, 'button')
      add(button, 'span', String(steps.childElementCount).padStart(2, '0'))
      button.append(step.note)
      icon(button, 'down')
      fade(button)
    }
  }
}

export async function formulaGuide(
  strip: HTMLElement,
  body: HTMLElement,
  anchor: Element,
  answer: string,
  hold: (on: boolean) => void,
) {
  const { variables, steps, summary } = formulaData(answer)
  if (!variables.length && !steps.length) {
    if (!summary) throw Error('未收到有效的公式解读，请重试')
    prose(body, summary)
    return summary
  }
  const guide = document.createElement('div')
  guide.className = 'formula-body'
  const intro = add(guide, 'div')
  intro.hidden = !summary
  if (summary) prose(intro, summary)
  const source = atoms(strip)
  const symbols = add(guide, 'div', '', 'variable-list')
  symbols.role = 'group'
  symbols.ariaLabel = '公式符号'
  const panel = add(guide, 'div', '', 'variable-panel')
  const description = add(panel, 'span')
  const shape = add(panel, 'span', '', 'shape')
  const jump = add(panel, 'button', '', 'definition-link')
  const origin = add(panel, 'span', '', 'origin')
  symbols.hidden = panel.hidden = !variables.length
  origin.hidden = jump.hidden = true
  let home: (() => void) | undefined
  let active = -1,
    painted = new Set<Element>()
  const paint = (nodes: Set<Element>) => {
    for (const n of painted) if (!nodes.has(n)) n.classList.remove('hot-math')
    for (const n of nodes) n.classList.add('hot-math')
    painted = nodes
  }
  const ready: Promise<unknown>[] = []
  const cache = new WeakMap<Element, string>()
  const keys = variables.map((v, i) => {
    const b = add(symbols, 'button', v.tex)
    b.ariaLabel = v.tex + ' · ' + v.meaning
    b.ariaPressed = 'false'
    b.onpointerenter = b.onfocus = () => select(i)
    b.onclick = () => {
      select(i)
      if (!jump.hidden && !home) jump.click()
    }
    const item = {
      b,
      v,
      size: 0,
      hits: new Set<Element>(),
      definition: undefined as ReturnType<typeof findDefinition>,
      checked: false,
    }
    ready.push(
      typeset(b, v.tex).then(() => {
        const tree = atoms(b)
        item.size = tree.length
        item.hits = matches(source, tree)
      }),
    )
    return item
  })
  function select(i: number) {
    if (home || !keys[i]) return
    const item = keys[i]
    paint(item.hits)
    if (i === active) return
    active = i
    keys.forEach(({ b }, j) => (b.ariaPressed = String(i === j)))
    description.textContent = item.v.meaning
    shape.textContent = item.v.shape
    shape.hidden = !item.v.shape
    if (!item.checked || item.definition?.p.isConnected === false) {
      item.definition = findDefinition(anchor, item.v.tex, cache)
      item.checked = true
    }
    const def = item.definition
    jump.hidden = !def
    if (!def) return
    function link(back: boolean) {
      jump.textContent = back ? '返回原处' : '首次定义'
      jump.title = back ? '返回阅读位置' : def!.quote
      icon(jump, back ? 'back' : 'send')
    }
    link(false)
    jump.onclick = () => {
      if (home) {
        home()
        home = undefined
        origin.hidden = true
        link(false)
        setTimeout(() => {
          if (!home && strip.isConnected) hold(false)
        }, 100)
        return
      }
      if (!def.p.isConnected) {
        jump.hidden = true
        return
      }
      hold(true)
      const positions: [Element, number, number][] = []
      for (let n: Element | null = def.p.parentElement; n; n = n.parentElement)
        if (n.scrollHeight > n.clientHeight || n.scrollWidth > n.clientWidth)
          positions.push([n, n.scrollLeft, n.scrollTop])
      const x = scrollX,
        y = scrollY
      home = () => {
        for (const [n, left, top] of positions) n.scrollTo({ left, top, behavior: 'instant' })
        scrollTo({ left: x, top: y, behavior: 'instant' })
      }
      origin.textContent = def.quote
      origin.hidden = false
      link(true)
      def.p.scrollIntoView({ block: 'center', behavior: 'instant' })
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      def.p.animate(
        [{ backgroundColor: '#dcaf5470' }, { backgroundColor: reduce ? '#dcaf5470' : '#dcaf5400' }],
        { duration: reduce ? 800 : 1700 },
      )
    }
  }
  const derivation = add(guide, 'div', '', 'derivation')
  derivation.hidden = !steps.length
  const rows = steps.map((s, i) => {
    const button = add(derivation, 'button')
    add(button, 'span', String(i + 1).padStart(2, '0'))
    button.append(s.note)
    icon(button, 'down')
    const drawer = add(derivation, 'div', '', 'math-drawer')
    drawer.inert = true
    drawer.id = 'step-' + i
    button.setAttribute('aria-controls', drawer.id)
    button.ariaExpanded = 'false'
    const eq = add(add(drawer, 'div'), 'div', s.tex, 'derived')
    const row = { button, drawer, hits: new Set<Element>() }
    ready.push(typeset(eq, s.tex))
    if (s.source) {
      const match = document.createElement('div')
      ready.push(typeset(match, s.source).then(() => (row.hits = matches(source, atoms(match)))))
    }
    button.onpointerenter = button.onfocus = () => paint(row.hits)
    button.onpointerleave = button.onblur = () =>
      paint(rows.find((r) => !r.drawer.inert)?.hits || keys[active]?.hits || new Set())
    button.onclick = () => {
      const expand = drawer.inert
      for (const r of rows) {
        const open = r === row && expand
        r.drawer.inert = !open
        r.button.ariaExpanded = String(open)
      }
      paint(expand ? row.hits : keys[active]?.hits || new Set())
      const scroll = body.parentElement!
      const reveal = () => {
        if (drawer.inert || !drawer.isConnected) return
        const bottom = drawer.getBoundingClientRect().bottom - scroll.getBoundingClientRect().bottom
        if (bottom > 0) scroll.scrollTop += bottom + 3
      }
      if (expand) globalThis.versoResearch.settled(drawer, reveal)
    }
    return row
  })
  await Promise.all(ready)
  if (!strip.isConnected) return summary
  // Longer symbols own their subscript as well as the base letter.
  for (const { hits } of [...keys].sort((a, b) => a.size - b.size)) {
    const index = keys.findIndex((k) => k.hits === hits)
    for (const node of hits) {
      node.setAttribute('data-variable', String(index))
    }
  }
  const symbol = (e: Event) => {
    if (!(e.target instanceof Element)) return
    const at = e.target.closest('[data-variable]')?.getAttribute('data-variable') ?? null
    if (at === null) return
    select(Number(at))
    if (e.type === 'click' && !jump.hidden && !home) jump.click()
  }
  strip.addEventListener('pointerover', symbol)
  strip.addEventListener('click', symbol)
  const existing = body.querySelector<HTMLElement>(':scope>.formula-body[inert]>div')
  if (existing && summary) {
    prose(existing, summary)
    intro.replaceWith(existing)
  }
  body.replaceChildren(guide)
  select(0)
  return [
    summary,
    ...variables.map((v) => [v.tex, v.meaning, v.shape].filter(Boolean).join(' · ')),
    ...steps.map((s) => s.note + ' ' + s.tex),
  ]
    .filter(Boolean)
    .join('\n')
}
