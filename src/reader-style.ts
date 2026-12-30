import { wordStyle } from './word-hover.ts'
import { hoverStyle } from './hover.ts'
export function installStyle() {
  const css = new CSSStyleSheet()
  css.replaceSync(`
    ${hoverStyle}${wordStyle}
    [data-chengyi-result] {
      display:block!important; color:inherit; margin:.48em 0 .15em; font:inherit;
      line-height:1.65; letter-spacing:normal; text-align:start; overflow-wrap:anywhere;
      white-space:normal; text-transform:none; box-sizing:border-box;
    }
    [data-chengyi-result] a[href] { color:color-mix(in srgb,currentColor 65%,#d9537b);text-decoration:underline; }
    [data-chengyi-result][hidden] {display:none!important}
    [data-chengyi-result] :is(sup,sub) { font-size:.75em; line-height:0; }
    [data-chengyi-result] sup { vertical-align:super; }
    [data-chengyi-result] sub { vertical-align:sub; }
    [data-chengyi-result] :is(code,kbd,samp) { white-space:pre-wrap; }
    [data-chengyi-result="line"] {
      border-inline-start:2.5px solid color-mix(in srgb,#c68192 78%,currentColor); padding-inline-start:.78em;
    }
    [data-chengyi-result="tint"] {
      border-radius:.4em; background:color-mix(in srgb, color-mix(in srgb,currentColor 48%,#e25e82) 12%, transparent); padding:.45em .8em;
    }
    [data-chengyi-only] {
      font-size:0!important; letter-spacing:0!important; line-height:0!important;
    }
    [data-chengyi-only] > :not([data-chengyi-result],ul,ol) {display:none!important}
    li[data-chengyi-only] > :is(ul,ol) {font-size:1rem;line-height:normal;letter-spacing:normal}
    li[data-chengyi-only]::marker {font-size:1rem!important}
    [data-chengyi-result="only"] {
      margin:0!important; line-height:var(--cy-line)!important;
      font-size:var(--cy-font)!important; letter-spacing:var(--cy-spacing)!important;
    }
  `)
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, css]
  return () => {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== css)
  }
}
