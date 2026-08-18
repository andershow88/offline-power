import { test } from 'node:test'
import assert from 'node:assert/strict'
import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import { extractSlideText, logicalPages, parseDocument } from '../server/parse'

// ---------- xlsx (fixtures generated in-test — no binaries in the repo) ----------

async function makeWorkbook(fill: (wb: ExcelJS.Workbook) => void): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  fill(wb)
  return Buffer.from(await wb.xlsx.writeBuffer())
}

test('xlsx: sheets become markdown-table pages; empty sheets are skipped', async () => {
  const buf = await makeWorkbook((wb) => {
    const ws = wb.addWorksheet('Budget 2026')
    ws.addRow(['Posten', 'Betrag €'])
    ws.addRow(['Bürostühle | Ersatz', 1200.5])
    ws.addRow(['Kaffee', 89])
    wb.addWorksheet('Leer')
  })
  const parsed = await parseDocument('budget.xlsx', buf)
  assert.equal(parsed.realPages, false)
  assert.equal(parsed.pageCount, 1) // the empty sheet contributes no page
  const page = parsed.pages[0]
  assert.ok(page.startsWith('Sheet: Budget 2026'))
  assert.ok(page.includes('| Posten | Betrag €'))
  // pipes inside cells must not break the table
  assert.ok(page.includes('Bürostühle \\| Ersatz'))
  assert.ok(page.includes('1200.5') || page.includes('1200,5'))
})

test('xlsx: rows beyond the cap are cut with an explicit truncation line', async () => {
  const buf = await makeWorkbook((wb) => {
    const ws = wb.addWorksheet('Groß')
    ws.addRow(['id', 'wert'])
    for (let i = 0; i < 509; i++) ws.addRow([i, `zeile ${i}`])
  })
  const parsed = await parseDocument('big.xlsx', buf)
  assert.ok(parsed.pages[0].includes('more rows truncated'))
  // 510 data rows total, 500 kept
  assert.ok(parsed.pages[0].includes('10 more rows'))
})

test('xlsx: a damaged file gets a clean 422', async () => {
  await assert.rejects(parseDocument('broken.xlsx', Buffer.from('not a zip')), /could not be read/)
})

// ---------- pptx ----------

function slideXml(paragraphs: string[][]): string {
  const body = paragraphs
    .map((runs) => `<a:p>${runs.map((r) => `<a:r><a:t>${r}</a:t></a:r>`).join('')}</a:p>`)
    .join('')
  return `<?xml version="1.0"?><p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">${body}</p:sld>`
}

async function makePptx(slides: Record<string, string>): Promise<Buffer> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types/>')
  for (const [name, xml] of Object.entries(slides)) zip.file(`ppt/slides/${name}`, xml)
  return zip.generateAsync({ type: 'nodebuffer' })
}

test('pptx: slides become real pages in numeric order (slide10 after slide2)', async () => {
  const buf = await makePptx({
    'slide1.xml': slideXml([['Titelfolie'], ['Untertitel ', 'mit zwei Runs']]),
    'slide2.xml': slideXml([['Zweite Folie']]),
    'slide10.xml': slideXml([['Zehnte Folie']]),
  })
  const parsed = await parseDocument('deck.pptx', buf)
  assert.equal(parsed.realPages, true)
  assert.equal(parsed.pageCount, 3)
  assert.ok(parsed.pages[0].includes('Titelfolie'))
  assert.ok(parsed.pages[0].includes('Untertitel mit zwei Runs')) // runs joined within a paragraph
  assert.ok(parsed.pages[1].includes('Zweite'))
  assert.ok(parsed.pages[2].includes('Zehnte')) // numeric sort, not lexicographic
})

test('pptx: a zip without slides gets a clean 422', async () => {
  const buf = await makePptx({})
  await assert.rejects(parseDocument('empty.pptx', buf), /No slides found/)
})

test('extractSlideText decodes entities and drops empty paragraphs', () => {
  const xml = slideXml([['A &amp; B &lt;C&gt; &#xE4; &#228;'], [''], ['  ']])
  assert.equal(extractSlideText(xml), 'A & B <C> ä ä')
})

// ---------- legacy formats ----------

test('legacy .xls and .ppt are rejected with a save-as hint', async () => {
  await assert.rejects(parseDocument('old.xls', Buffer.from('x')), /save the file as \.xlsx/)
  await assert.rejects(parseDocument('old.ppt', Buffer.from('x')), /save the file as \.pptx/)
})

// ---------- logical pages sanity (existing behavior still holds) ----------

test('logicalPages splits long text near paragraph boundaries', () => {
  const text = Array.from({ length: 40 }, (_, i) => `Absatz ${i} ${'x'.repeat(120)}`).join('\n\n')
  const pages = logicalPages(text)
  assert.ok(pages.length > 1)
  assert.ok(pages.every((p) => p.length > 0))
})

// ---------- ZIP extraction bounds (review M-10) ----------

test('loadZipGuarded rejects archives beyond the entry/size limits, passes normal ones', async () => {
  const { loadZipGuarded } = await import('../server/parse')
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types/>')
  zip.file('ppt/slides/slide1.xml', slideXml([['Hallo Welt, dies ist Inhalt für den Test']]))
  const buf = await zip.generateAsync({ type: 'nodebuffer' })
  // normal limits: fine
  await loadZipGuarded(buf)
  // tiny uncompressed budget: rejected with the safety message
  await assert.rejects(loadZipGuarded(buf, { maxEntries: 5000, maxUncompressedBytes: 10 }), /unusually large/)
  // tiny entry budget: rejected too
  await assert.rejects(loadZipGuarded(buf, { maxEntries: 1, maxUncompressedBytes: 1e9 }), /unusually large/)
})
