/**
 * In-memory BM25 keyword index for document retrieval over English spacecraft
 * engineering text, where exact identifiers matter most: requirement IDs
 * (SC-PWR-0123), acronyms (AOCS, TT&C, EPS), part numbers and section
 * references.
 *
 * Identifiers are indexed both whole ('sc-pwr-0123') and as their parts
 * ('sc', 'pwr', '0123'), so exact-ID queries and loose part queries both hit.
 * No stemming, no stopword removal (v1): exactness matters more than recall.
 *
 * Deletion is lazy: `remove` flags the docKey and fixes the live counters;
 * stale postings are skipped at search time and purged if the doc is re-added.
 */

const K1 = 1.2
const B = 0.75

/** Runs of letters, digits, '&' and '-' form raw tokens. */
const RAW_TOKEN = /[\p{L}\p{N}&-]+/gu
/** Leading/trailing hyphens and ampersands carry no meaning. */
const EDGE_TRIM = /^[&-]+|[&-]+$/g
const PURE_DIGITS = /^\p{N}+$/u
const HAS_LETTER = /\p{L}/u
const HAS_DIGIT = /\p{N}/u
/** Identifier parts: letter runs and digit runs (separators fall away). */
const IDENT_PARTS = /\p{L}+|\p{N}+/gu

/** Drop tokens shorter than 2 chars unless they are pure digits. */
function keep(token: string): boolean {
  return token.length >= 2 || PURE_DIGITS.test(token)
}

export function tokenizeForSearch(text: string): string[] {
  const out: string[] = []
  for (const match of text.toLowerCase().matchAll(RAW_TOKEN)) {
    const token = match[0].replace(EDGE_TRIM, '')
    if (!token) continue
    const isIdentifier =
      token.includes('-') || token.includes('&') || (HAS_LETTER.test(token) && HAS_DIGIT.test(token))
    if (!isIdentifier) {
      if (keep(token)) out.push(token)
      continue
    }
    // identifiers are indexed whole AND as their letter/digit parts
    if (keep(token)) out.push(token)
    for (const part of token.match(IDENT_PARTS) ?? []) {
      if (keep(part)) out.push(part)
    }
  }
  return out
}

export interface Bm25Hit {
  docKey: string
  chunkIdx: number
  score: number
}

/** term → docKey → chunkIdx → term frequency */
type Postings = Map<string, Map<string, Map<number, number>>>

export class Bm25Index {
  private postings: Postings = new Map()
  /** docKey → chunkIdx → token count. Live chunks only. */
  private chunkLens = new Map<string, Map<number, number>>()
  /** docKeys whose postings are dead but not yet purged (lazy deletion). */
  private removed = new Set<string>()
  private liveCount = 0
  private totalLen = 0

  /** Number of live (non-removed) chunks. */
  get size(): number {
    return this.liveCount
  }

  add(docKey: string, chunkIdx: number, text: string): void {
    if (this.removed.has(docKey)) this.purge(docKey)
    if (this.chunkLens.get(docKey)?.has(chunkIdx)) this.purge(docKey, chunkIdx)
    const tokens = tokenizeForSearch(text)
    let lens = this.chunkLens.get(docKey)
    if (!lens) {
      lens = new Map()
      this.chunkLens.set(docKey, lens)
    }
    lens.set(chunkIdx, tokens.length)
    this.liveCount += 1
    this.totalLen += tokens.length
    for (const term of tokens) {
      let byDoc = this.postings.get(term)
      if (!byDoc) {
        byDoc = new Map()
        this.postings.set(term, byDoc)
      }
      let byChunk = byDoc.get(docKey)
      if (!byChunk) {
        byChunk = new Map()
        byDoc.set(docKey, byChunk)
      }
      byChunk.set(chunkIdx, (byChunk.get(chunkIdx) ?? 0) + 1)
    }
  }

  /** Mark all chunks of `docKey` dead. Postings stay until re-add purges them. */
  remove(docKey: string): void {
    const lens = this.chunkLens.get(docKey)
    if (!lens) return
    for (const len of lens.values()) {
      this.liveCount -= 1
      this.totalLen -= len
    }
    this.chunkLens.delete(docKey)
    this.removed.add(docKey)
  }

  search(query: string, topK: number): Bm25Hit[] {
    if (topK <= 0 || this.liveCount === 0) return []
    // ignore repeated query terms — plain Okapi without the query-tf component
    const terms = [...new Set(tokenizeForSearch(query))]
    if (terms.length === 0) return []
    const n = this.liveCount
    const avgdl = this.totalLen / n
    const hitsByKey = new Map<string, Bm25Hit>()
    for (const term of terms) {
      const byDoc = this.postings.get(term)
      if (!byDoc) continue
      let df = 0
      for (const [docKey, byChunk] of byDoc) {
        if (!this.removed.has(docKey)) df += byChunk.size
      }
      if (df === 0) continue
      const idf = Math.log(1 + (n - df + 0.5) / (df + 0.5))
      for (const [docKey, byChunk] of byDoc) {
        if (this.removed.has(docKey)) continue
        const lens = this.chunkLens.get(docKey)
        if (!lens) continue
        for (const [chunkIdx, tf] of byChunk) {
          const len = lens.get(chunkIdx)
          if (len === undefined) continue
          const norm = (tf * (K1 + 1)) / (tf + K1 * (1 - B + (B * len) / avgdl))
          const key = `${docKey}\u0000${chunkIdx}`
          const hit = hitsByKey.get(key)
          if (hit) hit.score += idf * norm
          else hitsByKey.set(key, { docKey, chunkIdx, score: idf * norm })
        }
      }
    }
    const hits = [...hitsByKey.values()]
    hits.sort((a, b) => {
      if (a.score !== b.score) return b.score - a.score
      if (a.docKey !== b.docKey) return a.docKey < b.docKey ? -1 : 1
      return a.chunkIdx - b.chunkIdx
    })
    return hits.slice(0, topK)
  }

  /**
   * Eagerly delete stale postings — a whole dead doc (re-add after remove) or
   * a single live chunk (re-add of an existing chunkIdx replaces it).
   */
  private purge(docKey: string, chunkIdx?: number): void {
    for (const [term, byDoc] of this.postings) {
      const byChunk = byDoc.get(docKey)
      if (!byChunk) continue
      if (chunkIdx === undefined) {
        byDoc.delete(docKey)
      } else {
        byChunk.delete(chunkIdx)
        if (byChunk.size === 0) byDoc.delete(docKey)
      }
      if (byDoc.size === 0) this.postings.delete(term)
    }
    if (chunkIdx === undefined) {
      this.removed.delete(docKey)
      return
    }
    // a live chunk was replaced: undo its contribution to the live counters
    const lens = this.chunkLens.get(docKey)
    const len = lens?.get(chunkIdx)
    if (lens && len !== undefined) {
      lens.delete(chunkIdx)
      if (lens.size === 0) this.chunkLens.delete(docKey)
      this.liveCount -= 1
      this.totalLen -= len
    }
  }
}
