import mammoth from 'mammoth'
import { extractText, getDocumentProxy } from 'unpdf'
import { SUPPORTED_EXTENSIONS } from '../shared/types'
import { HttpError } from './errors'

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
        throw new HttpError(422, 'This PDF is password-protected — remove the password and upload it again.')
      }
      throw new HttpError(422, 'This PDF could not be read — the file may be damaged or not a real PDF.')
    }
    try {
      const { text, totalPages } = await extractText(pdf, { mergePages: false })
      // per-page extraction: unpdf returns string[] with mergePages: false
      const pages = (text as unknown as string[]).map(cleanText)
      const joined = pages.filter((p) => p.length > 0).join('\n\n')
      return { pages, text: joined, pageCount: totalPages, realPages: true }
    } catch {
      throw new HttpError(422, 'Text extraction failed for this PDF — the file may be damaged.')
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
      throw new HttpError(422, 'This DOCX file could not be read — it may be damaged.')
    }
    return fromWholeText(value)
  }

  if (ext === 'doc') {
    throw new HttpError(415, 'Legacy .doc files are not supported — please save the file as .docx or PDF and try again.')
  }

  if (TEXT_EXTENSIONS.includes(ext)) {
    return fromWholeText(buf.toString('utf8'))
  }

  throw new HttpError(415, `Unsupported file type ".${ext}". Supported: ${SUPPORTED_EXTENSIONS.join(', ').toUpperCase()}.`)
}
