import { build } from 'esbuild'
import { execFileSync } from 'node:child_process'
import { statSync } from 'node:fs'
import { Resvg } from '@resvg/resvg-js'
import { readFile, writeFile, cp, mkdir, readdir } from 'node:fs/promises'

await mkdir('dist', { recursive: true })
await cp('public', 'dist', { recursive: true })
const svg = await readFile('public/mark.svg')
for (const value of [16, 32, 48, 128]) {
  const icon = new Resvg(svg, { fitTo: { mode: 'width', value } })
  await writeFile('dist/' + value + '.png', icon.render().asPng())
}
const stamp = statSync('dist/dictionary/revision', { throwIfNoEntry: false })
if (!stamp || stamp.mtimeMs < statSync('scripts/dictionary.py').mtimeMs)
  execFileSync('python3', ['scripts/dictionary.py'], { stdio: 'inherit' })
await build({
  entryPoints: [
    'background',
    'desk',
    'paired',
    'reading-ui',
    'research',
    'actions',
    'content',
    'hold',
    'dictionary',
    'popup',
    'options',
    'pdf',
  ].map((name) => 'src/' + name + '.ts'),
  bundle: true,
  outdir: 'dist',
  target: 'chrome120',
  format: 'iife',
  charset: 'utf8',
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
})
// PDF.js lives only on the dedicated reader page. No CDN or tab injection.
const pdfRoot = 'node_modules/pdfjs-dist/'
await mkdir('dist/pdfjs', { recursive: true })
for (const file of ['LICENSE', 'cmaps', 'standard_fonts', 'wasm', 'iccs'])
  await cp(pdfRoot + file, 'dist/pdfjs/' + file, { recursive: true })
for (const file of ['pdf.min.mjs', 'pdf.worker.min.mjs'])
  await cp(pdfRoot + 'legacy/build/' + file, 'dist/pdfjs/' + file)
await cp('node_modules/katex/LICENSE', 'dist/KATEX-LICENSE.txt')
const files = await readdir('dist')
for (const name of files.filter((x) => x.endsWith('.js'))) {
  const size = (await readFile('dist/' + name)).length
  if (name === 'reading-ui.js' && size > 7 * 1024) throw Error('Shared controls exceed 7 KiB')
  if (name === 'actions.js' && size > 22 * 1024) throw Error('Paragraph tools exceed 22 KiB')
  if (name === 'content.js' && size > 24576) throw Error('Content script exceeds 24 KiB')
}
// Keep the combined injection bounded as well as the main reader.
if (statSync('dist/content.js').size + statSync('dist/paired.js').size > 32 * 1024)
  throw Error('Reader, viewport and paired hover exceed 32 KiB')
