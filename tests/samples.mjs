// Optional, local-only sample DOM checks. Supply static copies as described in README.
import { chromium } from 'playwright'
import { readFile } from 'node:fs/promises'
import assert from 'node:assert/strict'
const browser = await chromium.launch({ channel: 'chromium' })
try {
  for (const [name, target] of [
    ['github', 'article.markdown-body p'],
    ['abstract', 'blockquote.abstract'],
    ['paper', 'article.ltx_document .ltx_abstract p'],
  ]) {
    const page = await browser.newPage({ viewport: { width: 1200, height: 900 } })
    const data = await readFile('test-results/samples/' + name + '.html', 'utf8')
    await page.route('**/*', (route) =>
      route.request().url() === 'https://fixture.test/'
        ? route.fulfill({
            contentType: 'text/html; charset=utf-8',
            body: data,
            headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'" },
          })
        : route.abort(),
    )
    await page.goto('https://fixture.test/')
    const targetEl = page
      .locator(target)
      .filter({ hasText: /[a-z]{4} [a-z]{3}/ })
      .first()
    await targetEl.scrollIntoViewIfNeeded({ timeout: 3000 })
    await page.evaluate(() => {
      window.requests = []
      window.chrome = {
        runtime: {
          onMessage: {
            addListener(fn) {
              window.receive = fn
            },
          },
          async sendMessage(m) {
            if (m.action !== 'batch') return { ok: true }
            window.requests.push(m.blocks)
            return {
              ok: true,
              data: { translations: m.blocks, requests: 1, tokens: 0, hits: 0, modelMs: 0, cacheMs: 0 },
            }
          },
        },
      }
    })
    // Execute the compiled content script in a passive DOM snapshot.
    await page.evaluate(await readFile('dist/paired.js', 'utf8'))
    await page.evaluate(await readFile('dist/reading-ui.js', 'utf8'))
    await page.evaluate(await readFile('dist/research.js', 'utf8'))
    await page.evaluate(await readFile('dist/actions.js', 'utf8'))
    await page.evaluate(await readFile('dist/content.js', 'utf8'))
    await page.evaluate(() =>
      window.receive({ action: 'start', display: { mode: 'dual', appearance: 'line' } }, null, () => {}),
    )
    await page.waitForTimeout(450)
    const stats = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[data-chengyi-result]')]
      return {
        blocks: els.length,
        outside: els.filter(
          (el) => !el.closest('article.markdown-body,article.ltx_document,h1.title,blockquote.abstract'),
        ).length,
        code: els.filter((el) => el.closest('pre,code,nav,math,.ltx_authors,.ltx_bibliography')).length,
        requests: window.requests.length,
        bytes: JSON.stringify(window.requests).length,
      }
    })
    console.log(name, stats)
    assert(await targetEl.locator('[data-chengyi-result]').count(), 'No translation for ' + name)
    assert.equal(stats.code, 0)
    assert.equal(stats.outside, 0)
    await page.close()
  }
} finally {
  await browser.close()
}
