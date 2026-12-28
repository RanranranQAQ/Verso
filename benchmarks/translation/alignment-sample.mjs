// Use the local, unmodified public HTML snapshot. Load no site resources, run
// no site scripts, and expose only selected text with safe inline formatting.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
export async function alignmentSample() {
  const html = await readFile('test-results/samples/alignment.html', 'utf8')
  const browser = await chromium.launch({ channel: 'chromium' })
  try {
    const page = await browser.newPage({ javaScriptEnabled: false })
    await page.route('**/*', (route) => route.abort())
    await page.setContent(html)
    return await page.evaluate(() => {
      const rows = Array.from(document.querySelectorAll('p,li,figcaption'))
      const items = [
        'Our most realistic evaluations',
        'Figure 2.',
        'Prefill behavior bias.',
        'Off-policy bias.',
        'In most of our audits',
        'On the other hand, automated auditing',
        'As part of our alignment training',
        'However, this evidence is only correlational',
        'Evaluation awareness.',
        'Overfitting.',
      ]
      function inline(node, dest) {
        for (const child of node.childNodes) {
          if (child.nodeType === Node.TEXT_NODE) {
            dest.append(child.textContent)
            continue
          }
          if (child.nodeType !== Node.ELEMENT_NODE || child.matches('ul,ol,d-footnote,script,style,svg'))
            continue
          const tag = child.localName
          if (!['em', 'strong', 'i', 'b', 'a', 'span'].includes(tag))
            throw Error('Check sample element ' + tag)
          const out = document.createElement(tag)
          if (tag === 'a') {
            out.setAttribute('href', '#reference')
            if (child.getAttribute('role') === 'button') out.setAttribute('role', 'button')
          }
          inline(child, out)
          dest.append(out)
        }
      }
      const box = document.createElement('article')
      const title = document.createElement('title')
      title.textContent = document.title
      for (const [i, prefix] of items.entries()) {
        const source = rows.find((e) => e.textContent.trim().replace(/\s+/g, ' ').startsWith(prefix))
        if (!source) throw Error('Missing article sample ' + (i + 1))
        const target = document.createElement('p')
        target.id = 'E' + (i + 1)
        inline(source, target)
        box.append(target)
      }
      return title.outerHTML + box.outerHTML
    })
  } finally {
    await browser.close()
  }
}
