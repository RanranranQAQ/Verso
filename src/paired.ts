import * as viewport from './viewport.ts'
// Injected immediately before the reader in the same extension isolated world.
import { PairedHover } from './hover.ts'

// Share the same formula, footnote and code recognizers between hover and extraction.
import * as dom from './dom.ts'
const readerDOM = dom
declare global {
  var versoDOM: typeof readerDOM
  var versoViewport: typeof viewport
  var versoPaired: typeof PairedHover
}
globalThis.versoPaired = PairedHover
globalThis.versoViewport = viewport
globalThis.versoDOM = readerDOM
