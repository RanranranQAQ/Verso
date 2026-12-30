import { termPattern } from './terms.ts'

// One index per document and bilingual source list. Keep first-page numbers,
// not extracted document text. Backward jumps use the same index.
export class PdfTerms {
  readonly pattern: RegExp | null
  private first = new Map<string, number>()
  private through = 0
  private total: number
  constructor(sources: string[]) {
    this.pattern = termPattern(sources)
    this.total = new Set(sources.map((s) => s.toLowerCase())).size
  }
  record(page: number, text: string) {
    if (!this.pattern || page !== this.through + 1) return
    for (const m of text.matchAll(this.pattern)) {
      const source = m[0].toLowerCase()
      if (!this.first.has(source)) this.first.set(source, page)
    }
    this.through = page
  }
  async before(page: number, read: (page: number) => Promise<string>, current: () => boolean) {
    while (this.through < page - 1 && this.first.size < this.total && current()) {
      const n = this.through + 1
      const text = await read(n)
      if (!current()) break
      this.record(n, text)
    }
    return new Set([...this.first].filter(([, n]) => n < page).map(([s]) => s))
  }
}
