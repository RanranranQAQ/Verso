import { digest } from './cache.ts'
import { validatePaper, type SavedPaper, type Shelf } from './paper-pair.ts'
const storageKey = 'paperShelf'
export async function paperShelf(source: string, msg: any): Promise<Shelf | SavedPaper> {
  const current = await digest(source.split('#')[0])
  const saved = (await chrome.storage.local.get(storageKey))[storageKey] as SavedPaper[] | undefined
  let papers = saved || []
  if (msg.op === 'read') {
    const found = papers.find((p) => p.id === msg.id && p.id !== current)
    if (!found) throw Error('这篇论文已移除，请重新选择。')
    return validatePaper(found.url, found.id, found.title, found.blocks)
  }
  if (msg.op === 'add' || msg.op === 'remove') {
    if (msg.op === 'add') {
      const paper = validatePaper(source, current, msg.title, msg.blocks)
      papers = [paper, ...papers.filter((p) => p.id !== current)]
      if (papers.length > 8) throw Error('对比列表已满，请先移除一篇。')
    } else papers = papers.filter((p) => p.id !== msg.id)
    await chrome.storage.local.set({ [storageKey]: papers })
  }
  return { current, papers: papers.map(({ id, title }) => ({ id, title })) }
}
