import assert from 'node:assert/strict'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { writeFile } from 'node:fs/promises'
export async function pdfSuite(context, base, worker) {
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.TimesRoman)
  const a = doc.addPage([600, 800])
  function draw(s, x, y, size = 12) {
    a.drawText(s, { x, y: 800 - y, size, font })
  }
  draw('A simple model for visual reasoning', 160, 48, 19)
  for (const [x, name] of [
    [40, 'Left'],
    [320, 'Right'],
  ]) {
    draw(name + ' first paragraph about models.', x, 90)
    draw(name + ' second paragraph about data.', x, 114)
  }
  const image = await doc.embedPng(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  )
  a.drawImage(image, { x: 60, y: 592, width: 480, height: 65 })
  a.drawRectangle({ x: 60, y: 592, width: 480, height: 65, color: rgb(0.77, 0.86, 0.9) })
  for (let j = 0; j < 10; j++)
    a.drawRectangle({
      x: 82 + j * 46,
      y: 596,
      width: 18,
      height: 12 + j * 4,
      color: rgb(0.23, 0.38, 0.55),
    })
  draw('Figure 1. Overview of experimental results across multiple evaluation sets.', 120, 232)
  for (const [x, name] of [
    [40, 'Left'],
    [320, 'Right'],
  ]) {
    draw(name + ' after the diagram.', x, 269)
    draw(name + ' ending with another sample.', x, 297)
  }
  draw('E = mc2', 280, 330, 15)
  a.drawRectangle({
    x: 60,
    y: 380,
    width: 480,
    height: 60,
    borderWidth: 1,
    borderColor: rgb(0.2, 0.2, 0.2),
  })
  for (const [x, t] of [
    [80, 'Score'],
    [220, '45'],
    [340, '23'],
    [485, '81'],
  ]) {
    draw(t, x, 384)
    draw(t, x, 406)
  }
  for (let i = 0; i < 12; i++)
    draw(
      'An additional paragraph about the effect of the model on learning behavior and generalization ' +
        i +
        '.',
      45,
      465 + i * 24,
    )
  const b = doc.addPage([600, 800])
  b.drawText('A new page with a single paragraph.', { x: 40, y: 690, size: 16, font })
  const c = doc.addPage([600, 800])
  c.drawImage(image, { x: 50, y: 50, width: 500, height: 700 })
  const bytes = Buffer.from(await doc.save())
  await writeFile('test-results/two-columns.pdf', bytes)
  const page = await context.newPage()
  page.on('console', (m) => {
    if (['error', 'warning'].includes(m.type())) console.log('PDF', m.text().slice(0, 200))
  })
  try {
    await page.goto(base + '/pdf.html')
    const start = await worker.evaluate(() => globalThis.calls.length)
    await page
      .locator('#file')
      .setInputFiles({ name: 'Study.pdf', mimeType: 'application/pdf', buffer: bytes })
    await page.locator('.pair').first().waitFor({ timeout: 6000 })
    const parts = await page
      .locator('#rows > *')
      .evaluateAll((els) => els.map((el) => el.querySelector('p')?.textContent || el.className))
    assert.deepEqual(
      parts.slice(0, 12).map((s) => s.split(' ').slice(0, 2).join(' ')),
      [
        'A simple',
        'Left first',
        'Left second',
        'Right first',
        'Right second',
        'figure',
        'Figure 1.',
        'Left after',
        'Left ending',
        'Right after',
        'Right ending',
        'math',
      ],
      JSON.stringify(parts),
    )
    assert(parts.includes('table'), JSON.stringify(parts))
    assert.equal(await worker.evaluate(() => globalThis.calls.length), start)
    await page.locator('#translate').click()
    await page.locator('.translated').filter({ hasText: '视觉推理' }).first().waitFor()
    await page.locator('.pair').nth(3).locator('.translated').filter({ hasText: '右栏第一段' }).waitFor()
    assert(
      !(await worker.evaluate((start) => JSON.stringify(globalThis.calls.slice(start)), start)).includes(
        'mc2',
      ),
    )
    await page.screenshot({ path: 'test-results/pdf.png' })
    const current = page.locator('.pair').nth(2)
    await current.locator('p').dblclick({ position: { x: 34, y: 27 } })
    const card = page.locator('[data-verse-dictionary]')
    await card.waitFor()
    const top = await current.evaluate((n) => n.getBoundingClientRect().top)
    await page.keyboard.press('Escape')
    await card.waitFor({ state: 'detached' })
    assert.equal(await current.evaluate((n) => n.getBoundingClientRect().top), top)
    await current.hover()
    await current.locator('button').click()
    await current.locator('aside').filter({ hasText: '段落解释示例' }).waitFor()
    await current.locator('button').click()
    const math = page.locator('figure.math')
    await math.scrollIntoViewIfNeeded()
    await math.locator('button').click()
    await math.locator('aside').filter({ hasText: '变量示例' }).waitFor()
    await math.locator('button').click()
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight))
    const last = page.locator('.pair').last()
    await last.locator('.translated').filter({ hasText: '译文' }).waitFor()
    assert(
      await last.evaluate(
        (el) =>
          Math.abs(
            el.querySelector('p').getBoundingClientRect().top -
              el.querySelector('.translated').getBoundingClientRect().top,
          ) < 1,
      ),
    )
    await page.locator('#original').click()
    await page.locator('#facsimile canvas').waitFor()
    await page.locator('#original').click()
    await page.locator('#next').click()
    await page.locator('#rows p').filter({ hasText: 'A new page' }).waitFor()
    await page.locator('#next').click()
    await page.locator('#message').filter({ hasText: '扫描件' }).waitFor()
    await page.locator('#prev').click()
    await page.locator('#rows p').filter({ hasText: 'A new page' }).waitFor()
    assert(await page.locator('#paper').isVisible())
    console.log(
      'PASS actual PDF rendering, bilingual pairs, column order, chart/table/math, lookup, explanations and scans',
    )
  } catch (e) {
    console.log('PDF message', await page.locator('#message').textContent())
    throw e
  } finally {
    await page.close()
  }
}
