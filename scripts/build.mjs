import { build } from 'esbuild'
import { Resvg } from '@resvg/resvg-js'
import { readFile, writeFile, cp, mkdir, readdir } from 'node:fs/promises'

await mkdir('dist', { recursive: true })
await cp('public', 'dist', { recursive: true })
const svg = await readFile('public/mark.svg')
for (const value of [16, 32, 48, 128]) {
  const icon = new Resvg(svg, { fitTo: { mode: 'width', value } })
  await writeFile('dist/' + value + '.png', icon.render().asPng())
}
await build({
  entryPoints: ['background', 'content', 'popup', 'options'].map((name) => 'src/' + name + '.ts'),
  bundle: true,
  outdir: 'dist',
  target: 'chrome120',
  format: 'iife',
  minify: true,
  legalComments: 'none',
  logLevel: 'info',
})
const files = await readdir('dist')
for (const name of files.filter((x) => x.endsWith('.js'))) {
  const size = (await readFile('dist/' + name)).length
  if (name === 'content.js' && size > 24576) throw Error('Content script exceeds 24 KiB')
}
