/**
 * Page-aware text chunker for document retrieval. Splits a document given as
 * an array of page texts into overlapping chunks sized in tokens, preferring
 * paragraph and line boundaries, and records for every chunk the page range it
 * spans plus the most recent numbered section heading (e.g. "4.3.2 Power
 * Modes") typical of engineering documents.
 *
 * Pure module: no app imports and no model dependency — the token counter is
 * injected so callers can plug in the real tokenizer or a cheap estimate.
 */

export interface Chunk {
  page: number        // 1-indexed first page the chunk text comes from
  pageEnd: number     // 1-indexed last page (>= page)
  sectionPath: string // last numbered heading seen at or before this chunk, '' if none
  text: string
  tokens: number      // token count per the injected counter
}

export interface ChunkOptions {
  targetTokens?: number   // default 350
  overlapTokens?: number  // default 60
}

const DEFAULT_TARGET_TOKENS = 350
const DEFAULT_OVERLAP_TOKENS = 60

/** Paragraph/line cuts are accepted within ±15 % of the target token count. */
const CUT_WINDOW = 0.15

/** Lines this long or longer are body text, never headings. */
const MAX_HEADING_LENGTH = 100

/** Numbered heading, e.g. "4.3.2 Power Modes", "1 Introduction", "A.2 Battery Interfaces". */
const HEADING_RE = /^(?:[A-Z]\.?)?\d+(?:\.\d+)*\.?\s+\S/

/** Headings must not end like a sentence (a trailing colon is fine). */
const SENTENCE_END_RE = /[.,;!?]$/

interface PageRange {
  start: number
  end: number
}

interface Heading {
  offset: number
  text: string
}

/** Offsets and trimmed text of every numbered heading line in the document. */
function findHeadings(text: string): Heading[] {
  const headings: Heading[] = []
  let lineStart = 0
  while (lineStart <= text.length) {
    let lineEnd = text.indexOf('\n', lineStart)
    if (lineEnd === -1) lineEnd = text.length
    const line = text.slice(lineStart, lineEnd).trim()
    if (line.length > 0 && line.length < MAX_HEADING_LENGTH && HEADING_RE.test(line) && !SENTENCE_END_RE.test(line)) {
      headings.push({ offset: lineStart, text: line })
    }
    if (lineEnd >= text.length) break
    lineStart = lineEnd + 1
  }
  return headings
}

/** 0-indexed page containing `pos` (first page whose end lies beyond it). */
function pageIndexAt(ranges: PageRange[], pos: number): number {
  let lo = 0
  let hi = ranges.length - 1
  while (lo < hi) {
    const mid = (lo + hi) >> 1
    if (ranges[mid].end <= pos) lo = mid + 1
    else hi = mid
  }
  return lo
}

/**
 * Largest end offset in (start, hiCap] whose slice from `start` stays within
 * `maxTokens`, found by binary search over the injected counter. Falls back
 * to start + 1 so a pathological counter can never stall the chunk loop.
 */
function maxSliceEnd(
  text: string,
  start: number,
  maxTokens: number,
  countTokens: (text: string) => number,
  hiCap: number,
): number {
  let lo = start + 1
  let hi = Math.max(lo, hiCap)
  if (countTokens(text.slice(start, hi)) <= maxTokens) return hi
  while (lo < hi) {
    const mid = lo + Math.ceil((hi - lo) / 2)
    if (countTokens(text.slice(start, mid)) <= maxTokens) lo = mid
    else hi = mid - 1
  }
  return lo
}

/**
 * Move an overlap start onto the nearest line start within [lo, hi], or
 * failing that a sentence start, so overlapping chunks begin at readable
 * positions. Returns `candidate` unchanged when no boundary is nearby.
 */
function snapToBoundary(text: string, candidate: number, lo: number, hi: number): number {
  const back = text.lastIndexOf('\n', candidate - 1) + 1
  const fwdNewline = text.indexOf('\n', candidate)
  const fwd = fwdNewline === -1 ? -1 : fwdNewline + 1
  let best = -1
  if (back >= lo && back <= hi) best = back
  if (fwd >= lo && fwd <= hi && (best === -1 || fwd - candidate < candidate - best)) best = fwd
  if (best !== -1) return best
  for (let p = Math.max(lo, 2); p <= hi; p++) {
    if ('.!?'.includes(text[p - 2]) && /\s/.test(text[p - 1])) {
      if (best === -1 || Math.abs(p - candidate) < Math.abs(best - candidate)) best = p
    }
  }
  return best !== -1 ? best : candidate
}

/**
 * Split `pages` into overlapping chunks of roughly `targetTokens` tokens.
 * Deterministic: the same input always produces the same chunks.
 */
export function chunkPages(
  pages: string[],
  countTokens: (text: string) => number,
  opts?: ChunkOptions,
): Chunk[] {
  const target = Math.max(1, Math.floor(opts?.targetTokens ?? DEFAULT_TARGET_TOKENS))
  const overlapWanted = Math.max(0, Math.floor(opts?.overlapTokens ?? DEFAULT_OVERLAP_TOKENS))
  // an overlap approaching the target would make consecutive chunks near-duplicates
  const overlap = Math.min(overlapWanted, Math.floor(target / 2))

  // concatenate pages (separated by a blank line), remembering per-page offsets
  const ranges: PageRange[] = []
  const parts: string[] = []
  let cursor = 0
  for (const page of pages) {
    if (parts.length) {
      parts.push('\n\n')
      cursor += 2
    }
    ranges.push({ start: cursor, end: cursor + page.length })
    cursor += page.length
    parts.push(page)
  }
  const text = parts.join('')
  if (!text.trim()) return []

  const len = text.length
  const headings = findHeadings(text)
  const totalTokens = Math.max(1, countTokens(text))
  /** document-average chars per token, used only to bound the binary searches */
  const charsPerToken = Math.max(1, len / totalTokens)
  const maxChunkTokens = Math.ceil(target * (1 + CUT_WINDOW))
  const minChunkTokens = Math.floor(target * (1 - CUT_WINDOW))

  const chunks: Chunk[] = []
  let headingIdx = -1
  let start = 0
  while (start < len) {
    // generous upper bound so the searches never re-tokenize the whole tail
    const hiCap = Math.min(len, start + Math.ceil(maxChunkTokens * charsPerToken * 2) + 64)
    const windowHi = maxSliceEnd(text, start, maxChunkTokens, countTokens, hiCap)
    let end: number
    if (windowHi >= len) {
      end = len // the rest fits into one final chunk
    } else {
      const hardEnd = maxSliceEnd(text, start, target, countTokens, windowHi)
      const windowLo = maxSliceEnd(text, start, minChunkTokens, countTokens, hardEnd)
      const paragraphCut = text.lastIndexOf('\n\n', windowHi)
      const lineCut = text.lastIndexOf('\n', windowHi)
      if (paragraphCut > start && paragraphCut >= windowLo) end = paragraphCut
      else if (lineCut > start && lineCut >= windowLo) end = lineCut
      else end = hardEnd
    }

    // trim the chunk span so page attribution matches the visible text
    let a = start
    while (a < end && /\s/.test(text[a])) a++
    let b = end
    while (b > a && /\s/.test(text[b - 1])) b--
    const emitted = b > a
    if (emitted) {
      const chunkText = text.slice(a, b)
      while (headingIdx + 1 < headings.length && headings[headingIdx + 1].offset <= a) headingIdx++
      chunks.push({
        page: pageIndexAt(ranges, a) + 1,
        pageEnd: pageIndexAt(ranges, b - 1) + 1,
        sectionPath: headingIdx >= 0 ? headings[headingIdx].text : '',
        text: chunkText,
        tokens: countTokens(chunkText),
      })
    }
    if (end >= len || !text.slice(end).trim()) break

    // next chunk starts roughly `overlap` tokens before the cut, snapped to a boundary
    let next = end
    if (overlap > 0 && emitted) {
      const prev = chunks[chunks.length - 1]
      const overlapChars = Math.round(overlap * (prev.text.length / Math.max(1, prev.tokens)))
      const candidate = end - overlapChars
      const window = Math.max(20, Math.min(120, overlapChars))
      const lo = Math.max(start + 1, candidate - window)
      const hi = Math.min(end - 1, candidate + window)
      if (lo <= hi) next = snapToBoundary(text, Math.min(hi, Math.max(lo, candidate)), lo, hi)
    }
    start = Math.min(Math.max(next, start + 1), end)
  }
  return chunks
}
