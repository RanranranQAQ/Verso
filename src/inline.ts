// The reader, sentence aligner and dictionary must agree on which text is prose.
export const formula =
  'math,mjx-container,.MathJax,.MathJax_SVG,.MathJax_CHTML,.katex,.katex-display,.ltx_Math,[role=math],span.math,.math.display,.MathJax_Display,.MathJax_SVG_Display,.math-inline,.math-display,.tex-math,.mwe-math-element,[data-math],[data-tex]'
export const code = 'code,kbd,samp,.hljs,.inline-code,[role=code],.token-line'
export const note =
  'sup,sub,[role=doc-noteref],.footnote-ref,.footnote-reference,.footnote-anchor,a[data-footnote-ref],a[href^="#fn-"],a[href^="#footnote-"],a[href^="#cite_note"]'
export const fixed = [formula, code, note].join(',')

// Match explicit delimiters only. A price followed by another price is prose.
// Keep offsets stable for DOM Range and paragraph-context extraction.
export const literal =
  /\b(?:Figures?|Figs?\.?|Tables?|Algorithms?|Equations?|Eqs?\.?)\s+\(?\d+(?:\.\d+)*[a-z]?\)?|\[\d+(?:[–, -]+\d+)*\]|(?<!\\)(?:\$\$[\s\S]+?\$\$|\$(?![\s$])(?:\\\$|[^$\n])+?(?<![\s\\])\$(?!\d)|\\\([\s\S]*?\\\)|\\\[[\s\S]*?\\\]|\\begin\{((?:equation|align|gather|multline|eqnarray|displaymath|math)\*?)\}[\s\S]*?\\end\{\1\}|(?<!`)(`{1,3})(?!`)[^`\n]+?\2(?!`))|[⟦⟧]|(?:\b(?:[a-z]|[A-Z]{1,3}|\d+))?[⁰¹²³⁴-⁹₀-₉]+(?:[A-Z]\b)?/g

export function maskLiterals(text: string) {
  return text.replace(literal, (s) => '\uFFFC'.repeat(s.length))
}
