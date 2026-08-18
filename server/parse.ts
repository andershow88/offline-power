import ExcelJS from 'exceljs'
import JSZip from 'jszip'
import mammoth from 'mammoth'
import { extractText, getDocumentProxy } from 'unpdf'
import { SUPPORTED_EXTENSIONS } from '../shared/types'
import { HttpError } from './errors'
import { tr } from './i18n'

export interface ParsedDocument {
  /** Cleaned text per page, 1-indexed by position. Non-paginated formats get logical pages. */
  pages: string[]
  /** Whole-document text (pages joined) — kept for token counting and legacy paths. */
  text: string
  /** Real page count for PDFs; logical page count otherwise. */
  pageCount: number
  /** True when pageCount reflects the file's real pagination (PDF), not a synthetic split. */
  realPages: boolean
}

const TEXT_EXTENSIONS = ['txt', 'md', 'markdown', 'csv', 'json', 'log']

/** Non-paginated formats are split into ~3,000-char logical pages so citations degrade to sections. */
const LOGICAL_PAGE_CHARS = 3000

function cleanText(text: string): string {
  return text
    .replace(/\0/g, '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Split plain text into logical pages on paragraph boundaries near the target size. */
export function logicalPages(text: string): string[] {
  if (text.length <= LOGICAL_PAGE_CHARS) return text ? [text] : []
  const pages: string[] = []
  let rest = text
  while (rest.length > LOGICAL_PAGE_CHARS) {
    // prefer a paragraph break in the back half of the window, then a line break
    const window = rest.slice(0, LOGICAL_PAGE_CHARS)
    let cut = window.lastIndexOf('\n\n', LOGICAL_PAGE_CHARS)
    if (cut < LOGICAL_PAGE_CHARS / 2) cut = window.lastIndexOf('\n')
    if (cut < LOGICAL_PAGE_CHARS / 2) cut = LOGICAL_PAGE_CHARS
    pages.push(rest.slice(0, cut).trim())
    rest = rest.slice(cut).trim()
  }
  if (rest) pages.push(rest)
  return pages.filter((p) => p.length > 0)
}

function fromWholeText(raw: string): ParsedDocument {
  const text = cleanText(raw)
  const pages = logicalPages(text)
  return { pages, text, pageCount: pages.length, realPages: false }
}

// Spreadsheets become markdown tables — the model reads those reliably, and
// "turn this Excel into an HTML page" is then a straight table transformation.
// Caps confirmed by the user: anything beyond gets an explicit truncation line.
const MAX_XLSX_ROWS = 500
const MAX_XLSX_COLS = 40

/** One markdown cell: pipes and newlines would break the table syntax. */
function cellText(value: string): string {
  return value.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ').trim()
}

/** Bounds for ZIP-container formats (xlsx/pptx) — a 30 MB upload may expand enormously (review M-10). */
export interface ZipLimits {
  maxEntries: number
  maxUncompressedBytes: number
}
const ZIP_LIMITS: ZipLimits = { maxEntries: 5000, maxUncompressedBytes: 300 * 1024 * 1024 }

/**
 * Load a ZIP container and refuse pathological archives BEFORE any expensive
 * extraction: too many entries, or a declared uncompressed size far beyond
 * what a legitimate office document needs. Exported for tests (with limits).
 */
export async function loadZipGuarded(buf: Buffer, limits: ZipLimits = ZIP_LIMITS): Promise<JSZip> {
  const zip = await JSZip.loadAsync(buf)
  const entries = Object.values(zip.files).filter((e) => !e.dir)
  const tooBig = () =>
    new HttpError(
      422,
      tr(
        'This document expands to an unusually large size and was rejected for safety — split or simplify it.',
        'Dieses Dokument entpackt sich zu einer ungewöhnlich großen Datenmenge und wurde zur Sicherheit abgelehnt — teile oder vereinfache es.',
      ),
    )
  if (entries.length > limits.maxEntries) throw tooBig()
  let total = 0
  for (const e of entries) {
    // jszip keeps the declared uncompressed size on its internal data object;
    // absent (older/streamed entries) the guard simply skips that entry
    const size = (e as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0
    if (size > 0) total += size
    if (total > limits.maxUncompressedBytes) throw tooBig()
  }
  return zip
}

async function parseXlsx(buf: Buffer): Promise<ParsedDocument> {
  // the container check runs first — exceljs would otherwise inflate the whole
  // workbook into memory before any row/column cap can apply
  try {
    await loadZipGuarded(buf)
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw new HttpError(422, tr('This Excel file could not be read — it may be damaged or not a real .xlsx file.', 'Diese Excel-Datei konnte nicht gelesen werden — sie ist womöglich beschädigt oder keine echte .xlsx-Datei.'))
  }
  const wb = new ExcelJS.Workbook()
  try {
    await wb.xlsx.load(buf as unknown as ArrayBuffer)
  } catch {
    throw new HttpError(422, tr('This Excel file could not be read — it may be damaged or not a real .xlsx file.', 'Diese Excel-Datei konnte nicht gelesen werden — sie ist womöglich beschädigt oder keine echte .xlsx-Datei.'))
  }
  // one logical page per sheet: citations read "[file, part N]" = sheet N
  const pages: string[] = []
  for (const ws of wb.worksheets) {
    const colCount = Math.min(ws.actualColumnCount || 0, MAX_XLSX_COLS)
    const rows: string[][] = []
    let skippedRows = 0
    ws.eachRow({ includeEmpty: false }, (row) => {
      if (rows.length >= MAX_XLSX_ROWS) {
        skippedRows++
        return
      }
      const cells: string[] = []
      for (let c = 1; c <= colCount; c++) {
        let text = ''
        try {
          text = row.getCell(c).text ?? ''
        } catch {
          /* unreadable cell stays empty */
        }
        cells.push(cellText(text))
      }
      rows.push(cells)
    })
    if (rows.length === 0) continue
    const width = Math.max(...rows.map((r) => r.length))
    const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '')
    const lines = [
      `Sheet: ${ws.name}`,
      '',
      `| ${pad(rows[0]).join(' | ')} |`,
      `| ${Array.from({ length: width }, () => '---').join(' | ')} |`,
      ...rows.slice(1).map((r) => `| ${pad(r).join(' | ')} |`),
    ]
    if (skippedRows > 0) lines.push('', `… ${skippedRows.toLocaleString('en-US')} more rows truncated`)
    if ((ws.actualColumnCount || 0) > MAX_XLSX_COLS) {
      lines.push('', `… ${(ws.actualColumnCount || 0) - MAX_XLSX_COLS} more columns truncated`)
    }
    pages.push(cleanText(lines.join('\n')))
  }
  const text = pages.join('\n\n')
  return { pages, text, pageCount: pages.length, realPages: false }
}

/**
 * Text runs of one slide's XML: paragraphs (</a:p>) become lines, runs
 * (<a:t>) are joined within a paragraph. Exported for tests.
 */
export function extractSlideText(xml: string): string {
  const decode = (s: string) =>
    s
      .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
      .replace(/&#([0-9]+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&')
  const paragraphs: string[] = []
  for (const para of xml.split('</a:p>')) {
    const runs = [...para.matchAll(/<a:t[^>]*>([\s\S]*?)<\/a:t>/g)].map((m) => decode(m[1]))
    const line = runs.join('').trim()
    if (line) paragraphs.push(line)
  }
  return paragraphs.join('\n')
}

async function parsePptx(buf: Buffer): Promise<ParsedDocument> {
  let zip: JSZip
  try {
    zip = await loadZipGuarded(buf)
  } catch (e) {
    if (e instanceof HttpError) throw e
    throw new HttpError(422, tr('This PowerPoint file could not be read — it may be damaged or not a real .pptx file.', 'Diese PowerPoint-Datei konnte nicht gelesen werden — sie ist womöglich beschädigt oder keine echte .pptx-Datei.'))
  }
  // slides are real pagination: "[deck.pptx, p. 3]" means slide 3
  const slideNames = Object.keys(zip.files)
    .filter((n) => /^ppt\/slides\/slide[0-9]+\.xml$/.test(n))
    .sort((a, b) => Number(a.match(/[0-9]+/)![0]) - Number(b.match(/[0-9]+/)![0]))
    // pathological decks are cut, never silently ballooned (review M-10)
    .slice(0, 500)
  if (slideNames.length === 0) {
    throw new HttpError(422, tr('No slides found in this PowerPoint file.', 'Keine Folien in dieser PowerPoint-Datei gefunden.'))
  }
  const pages: string[] = []
  for (const name of slideNames) {
    const xml = await zip.files[name].async('string')
    pages.push(cleanText(extractSlideText(xml)))
  }
  const text = pages.filter((p) => p.length > 0).join('\n\n')
  return { pages, text, pageCount: pages.length, realPages: true }
}

export async function parseDocument(filename: string, buf: Buffer): Promise<ParsedDocument> {
  const ext = filename.toLowerCase().split('.').pop() ?? ''

  if (ext === 'pdf') {
    // the proxy is caller-owned: without destroy() each upload leaks PDF.js workers
    let pdf
    try {
      pdf = await getDocumentProxy(new Uint8Array(buf))
    } catch (e) {
      // PDF.js throws typed exceptions with a name but no HTTP status — map the
      // common ones to clean 4xx errors instead of a raw 500
      const name = (e as { name?: string })?.name ?? ''
      if (name === 'PasswordException') {
        throw new HttpError(422, tr('This PDF is password-protected — remove the password and upload it again.', 'Dieses PDF ist passwortgeschützt — entferne das Passwort und lade es erneut hoch.'))
      }
      throw new HttpError(422, tr('This PDF could not be read — the file may be damaged or not a real PDF.', 'Dieses PDF konnte nicht gelesen werden — die Datei ist womöglich beschädigt oder kein echtes PDF.'))
    }
    try {
      const { text, totalPages } = await extractText(pdf, { mergePages: false })
      // per-page extraction: unpdf returns string[] with mergePages: false
      const pages = (text as unknown as string[]).map(cleanText)
      const joined = pages.filter((p) => p.length > 0).join('\n\n')
      return { pages, text: joined, pageCount: totalPages, realPages: true }
    } catch {
      throw new HttpError(422, tr('Text extraction failed for this PDF — the file may be damaged.', 'Die Textextraktion ist bei diesem PDF fehlgeschlagen — die Datei ist womöglich beschädigt.'))
    } finally {
      // the proxy itself has no destroy() in this pdf.js build — tearing down the
      // loading task is what releases the worker and its buffers
      await pdf.loadingTask?.destroy().catch(() => {})
    }
  }

  if (ext === 'docx') {
    let value: string
    try {
      value = (await mammoth.extractRawText({ buffer: buf })).value
    } catch {
      throw new HttpError(422, tr('This DOCX file could not be read — it may be damaged.', 'Diese DOCX-Datei konnte nicht gelesen werden — sie ist womöglich beschädigt.'))
    }
    return fromWholeText(value)
  }

  if (ext === 'xlsx') return parseXlsx(buf)
  if (ext === 'pptx') return parsePptx(buf)

  if (ext === 'doc') {
    throw new HttpError(415, tr('Legacy .doc files are not supported — please save the file as .docx or PDF and try again.', 'Alte .doc-Dateien werden nicht unterstützt — bitte als .docx oder PDF speichern und erneut versuchen.'))
  }
  if (ext === 'xls') {
    throw new HttpError(415, tr('Legacy .xls files are not supported — please save the file as .xlsx and try again.', 'Alte .xls-Dateien werden nicht unterstützt — bitte als .xlsx speichern und erneut versuchen.'))
  }
  if (ext === 'ppt') {
    throw new HttpError(415, tr('Legacy .ppt files are not supported — please save the file as .pptx and try again.', 'Alte .ppt-Dateien werden nicht unterstützt — bitte als .pptx speichern und erneut versuchen.'))
  }

  if (TEXT_EXTENSIONS.includes(ext)) {
    return fromWholeText(buf.toString('utf8'))
  }

  throw new HttpError(415, tr(`Unsupported file type ".${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(', ').toUpperCase()}.`, `Nicht unterstützter Dateityp ".${ext}". Unterstützt: ${SUPPORTED_EXTENSIONS.join(', ').toUpperCase()}.`))
}
