/**
 * Document library — the retrieval layer's storage.
 *
 * Extracted text lives here as per-document sidecar files, NOT inside
 * store.json (which previously held every byte of every document and was
 * rewritten whole on each message):
 *
 *   DATA_DIR/library/
 *     manifest.json            docId → metadata; written LAST (commit point)
 *     <docId>/pages.json       cleaned text per page
 *     <docId>/chunks.jsonl     one chunk per line, page + section provenance
 *
 * Crash recovery: sidecars are fsynced before the manifest rename, and any
 * document whose manifest entry is missing or incomplete is simply dropped at
 * startup — the chat keeps its reference and the file can be re-uploaded.
 * Duplicate uploads dedup on the SHA-256 of the extracted text.
 */
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { Bm25Index } from './bm25'
import { type Chunk, chunkPages } from './chunker'
import { embedQuery, embedTexts, embedderAvailable, embedderId } from './embedder'
import { DATA_DIR } from './store'

export interface LibraryDoc {
  name: string
  textSha256: string
  pageCount: number
  realPages: boolean
  totalTokens: number
  chunkCount: number
  indexedAt: number
  /** semantic vectors, present once the background embedding of this doc finished */
  embedderId?: string
  dims?: number
  vectorCount?: number
}

export interface Passage {
  docId: string
  doc: string
  section: string
  page: number
  pageEnd: number
  text: string
  score: number
}

const LIB_DIR = path.join(DATA_DIR, 'library')
const MANIFEST = path.join(LIB_DIR, 'manifest.json')

const manifest = new Map<string, LibraryDoc>()
const chunksByDoc = new Map<string, Chunk[]>()
const bm25 = new Bm25Index()
/** flat unit-normalized vectors, chunkCount × dims per document */
const vectorsByDoc = new Map<string, Float32Array>()

function sha256(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex')
}

/** Write + fsync a file so it is durable before the manifest commit references it. */
function writeDurable(file: string, content: string): void {
  const fd = fs.openSync(file, 'w', 0o600)
  try {
    fs.writeSync(fd, content)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function saveManifest(): void {
  fs.mkdirSync(LIB_DIR, { recursive: true, mode: 0o700 })
  const tmp = `${MANIFEST}.${process.pid}.tmp`
  writeDurable(tmp, JSON.stringify(Object.fromEntries(manifest), null, 2))
  fs.renameSync(tmp, MANIFEST)
}

function indexChunks(docId: string, chunks: Chunk[]): void {
  chunksByDoc.set(docId, chunks)
  chunks.forEach((c, i) => bm25.add(docId, i, `${c.sectionPath}\n${c.text}`))
}

/** Load the manifest and all committed chunk files; drop anything inconsistent. */
export function initLibrary(): void {
  let raw: Record<string, LibraryDoc>
  try {
    raw = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) as Record<string, LibraryDoc>
  } catch {
    return // no library yet (or unreadable manifest — docs re-ingest via re-upload)
  }
  for (const [docId, meta] of Object.entries(raw)) {
    try {
      const lines = fs.readFileSync(path.join(LIB_DIR, docId, 'chunks.jsonl'), 'utf8').split('\n').filter(Boolean)
      if (lines.length !== meta.chunkCount) throw new Error('chunk count mismatch')
      const chunks = lines.map((l) => JSON.parse(l) as Chunk)
      manifest.set(docId, meta)
      indexChunks(docId, chunks)
      loadVectors(docId, meta)
    } catch (e) {
      console.error(`[library] dropping inconsistent doc ${docId} (${meta?.name}):`, e)
    }
  }
}

/** Load a doc's vectors when they exist, match the active embedder, and pass the size check. */
function loadVectors(docId: string, meta: LibraryDoc): void {
  if (!meta.vectorCount || !meta.dims || meta.embedderId !== embedderId()) return
  try {
    const buf = fs.readFileSync(path.join(LIB_DIR, docId, 'vectors.f32'))
    if (buf.length !== meta.vectorCount * meta.dims * 4) throw new Error('vector file size mismatch')
    vectorsByDoc.set(docId, new Float32Array(buf.buffer, buf.byteOffset, buf.length / 4))
  } catch (e) {
    console.error(`[library] vectors for ${meta.name} are invalid, will re-embed:`, e)
    delete meta.embedderId
    delete meta.vectorCount
  }
}

// ---------- background embedding queue ----------

let embedChain: Promise<void> = Promise.resolve()

/**
 * Embedding failures per document. After MAX_EMBED_ATTEMPTS a document stops
 * being re-queued and is surfaced as failed instead of showing "indexing…"
 * forever (review L-09). retryEmbeds() resets the counters.
 */
const embedAttempts = new Map<string, number>()
const MAX_EMBED_ATTEMPTS = 3

/** Queue a document for semantic embedding; failures only cost hybrid search for that doc. */
function enqueueEmbed(docId: string): void {
  if (!embedderAvailable()) return
  if ((embedAttempts.get(docId) ?? 0) >= MAX_EMBED_ATTEMPTS) return
  embedChain = embedChain.then(async () => {
    const meta = manifest.get(docId)
    const chunks = chunksByDoc.get(docId)
    if (!meta || !chunks || vectorsByDoc.has(docId)) return
    const t0 = Date.now()
    const vecs = await embedTexts(chunks.map((c) => `${c.sectionPath}\n${c.text}`))
    // the embed can take minutes — the doc may have been deleted (or replaced)
    // meanwhile; writing now would resurrect its directory with unremovable files
    if (manifest.get(docId) !== meta || chunksByDoc.get(docId) !== chunks) return
    const dims = vecs[0]?.length ?? 0
    if (!dims) return
    const flat = new Float32Array(chunks.length * dims)
    vecs.forEach((v, i) => flat.set(v, i * dims))
    const dir = path.join(LIB_DIR, docId)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const fd = fs.openSync(path.join(dir, 'vectors.f32'), 'w', 0o600)
    try {
      fs.writeSync(fd, Buffer.from(flat.buffer, 0, flat.byteLength))
      fs.fsyncSync(fd)
    } finally {
      fs.closeSync(fd)
    }
    meta.embedderId = embedderId()
    meta.dims = dims
    meta.vectorCount = chunks.length
    saveManifest()
    vectorsByDoc.set(docId, flat)
    embedAttempts.delete(docId)
    console.log(`[library] embedded ${meta.name}: ${chunks.length} chunks in ${((Date.now() - t0) / 1000).toFixed(1)}s`)
  }).catch((e) => {
    embedAttempts.set(docId, (embedAttempts.get(docId) ?? 0) + 1)
    console.error(`[library] embedding failed for ${docId} (attempt ${embedAttempts.get(docId)}):`, e)
  })
}

/** Kick off embedding for every indexed document that has no vectors yet. */
export function startEmbedding(): void {
  for (const [docId] of manifest) {
    if (!vectorsByDoc.has(docId)) enqueueEmbed(docId)
  }
}

/** Documents still waiting for semantic vectors (drives the "indexing…" indicator). */
export function pendingEmbeds(): number {
  if (!embedderAvailable()) return 0 // nothing will ever embed — don't show "indexing…" forever
  let n = 0
  for (const [docId] of manifest) {
    if (!vectorsByDoc.has(docId) && (embedAttempts.get(docId) ?? 0) < MAX_EMBED_ATTEMPTS) n++
  }
  return n
}

/** Documents whose embedding gave up after repeated failures — keyword search still works for them. */
export function failedEmbeds(): number {
  let n = 0
  for (const [docId] of manifest) {
    if (!vectorsByDoc.has(docId) && (embedAttempts.get(docId) ?? 0) >= MAX_EMBED_ATTEMPTS) n++
  }
  return n
}

/** Reset the failure counters and try again (Library panel's Retry). */
export function retryEmbeds(): void {
  embedAttempts.clear()
  startEmbedding()
}

export interface DocSummary {
  docId: string
  name: string
  pageCount: number
  chunkCount: number
  totalTokens: number
  embedded: boolean
  indexedAt: number
  bytes: number
}

function docBytes(docId: string): number {
  let total = 0
  try {
    for (const f of fs.readdirSync(path.join(LIB_DIR, docId))) {
      total += fs.statSync(path.join(LIB_DIR, docId, f)).size
    }
  } catch {
    /* dir gone */
  }
  return total
}

export function listDocs(): DocSummary[] {
  return [...manifest.entries()].map(([docId, m]) => ({
    docId,
    name: m.name,
    pageCount: m.pageCount,
    chunkCount: m.chunkCount,
    totalTokens: m.totalTokens,
    embedded: vectorsByDoc.has(docId),
    indexedAt: m.indexedAt,
    bytes: docBytes(docId),
  }))
}

/** Library entries no chat references any more — deletable leftovers. */
export function listOrphans(referenced: Set<string>): DocSummary[] {
  return listDocs().filter((d) => !referenced.has(d.docId))
}

/** Remove the given docs IF still unreferenced (re-checked here). Returns bytes freed. */
export function removeOrphans(docIds: string[], referenced: Set<string>): number {
  let freed = 0
  for (const docId of docIds) {
    if (referenced.has(docId) || !manifest.has(docId)) continue
    freed += docBytes(docId)
    removeDocIfUnreferenced(docId, false)
  }
  return freed
}

/** Delete stale atomic-write leftovers from crashed runs. Safe: our pid is new. */
export function sweepTempFiles(): number {
  let removed = 0
  for (const dir of [DATA_DIR, LIB_DIR]) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.endsWith('.tmp')) {
          fs.rmSync(path.join(dir, f), { force: true })
          removed++
        }
      }
    } catch {
      /* dir absent */
    }
  }
  return removed
}

export interface IngestResult {
  docId: string
  existed: boolean
  pageCount: number
  totalTokens: number
  chunkCount: number
}

/** Ingest parsed pages: dedup by content hash, chunk, persist, index. */
export function ingestText(
  name: string,
  pages: string[],
  realPages: boolean,
  countTokens: (text: string) => number,
): IngestResult {
  const text = pages.join('\n\n')
  const hash = sha256(text)
  for (const [docId, meta] of manifest) {
    if (meta.textSha256 === hash) {
      return { docId, existed: true, pageCount: meta.pageCount, totalTokens: meta.totalTokens, chunkCount: meta.chunkCount }
    }
  }

  const docId = hash.slice(0, 16)
  const chunks = chunkPages(pages, countTokens)
  const totalTokens = chunks.reduce((n, c) => n + c.tokens, 0)
  const dir = path.join(LIB_DIR, docId)
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeDurable(path.join(dir, 'pages.json'), JSON.stringify(pages))
  writeDurable(path.join(dir, 'chunks.jsonl'), chunks.map((c) => JSON.stringify(c)).join('\n'))

  const meta: LibraryDoc = {
    name,
    textSha256: hash,
    pageCount: pages.length,
    realPages,
    totalTokens,
    chunkCount: chunks.length,
    indexedAt: Date.now(),
  }
  manifest.set(docId, meta)
  saveManifest() // commit point — everything above is disposable until this succeeds
  indexChunks(docId, chunks)
  enqueueEmbed(docId) // semantic vectors arrive in the background; BM25 works immediately
  return { docId, existed: false, pageCount: pages.length, totalTokens, chunkCount: chunks.length }
}

export function docInfo(docId: string): LibraryDoc | undefined {
  return manifest.get(docId)
}

/** Full page texts, for the small-document inline path. */
export function docPages(docId: string): string[] {
  try {
    return JSON.parse(fs.readFileSync(path.join(LIB_DIR, docId, 'pages.json'), 'utf8')) as string[]
  } catch {
    return []
  }
}

const RRF_K = 60
const CANDIDATES = 50

/** BM25 hits restricted to the allowed documents, as ranked keys. */
function keywordRanking(query: string, allowed: Set<string>): string[] {
  const keys: string[] = []
  for (const h of bm25.search(query, Math.max(CANDIDATES * 8, 64))) {
    if (!allowed.has(h.docKey)) continue
    keys.push(`${h.docKey}:${h.chunkIdx}`)
    if (keys.length >= CANDIDATES) break
  }
  return keys
}

/** Cosine top-N over the allowed documents' vectors (unit vectors ⇒ dot product). */
function vectorRanking(qvec: Float32Array, allowed: Set<string>): string[] {
  const scored: { key: string; score: number }[] = []
  for (const docId of allowed) {
    const flat = vectorsByDoc.get(docId)
    const dims = manifest.get(docId)?.dims
    if (!flat || !dims) continue
    for (let c = 0; c * dims < flat.length; c++) {
      let dot = 0
      const off = c * dims
      for (let i = 0; i < dims; i++) dot += qvec[i] * flat[off + i]
      scored.push({ key: `${docId}:${c}`, score: dot })
    }
  }
  scored.sort((a, b) => b.score - a.score || (a.key < b.key ? -1 : 1))
  return scored.slice(0, CANDIDATES).map((s) => s.key)
}

/**
 * Hybrid search restricted to the given documents: BM25 (exact terms,
 * identifiers) + semantic vectors (paraphrase), fused with reciprocal-rank
 * fusion. Falls back to BM25 alone while vectors are still being computed.
 */
export async function searchPassages(
  query: string,
  docIds: string[],
  topK: number,
  queryVec?: Float32Array | null,
): Promise<Passage[]> {
  const allowed = new Set(docIds)
  if (!allowed.size || bm25.size === 0) return []

  const rankings: string[][] = [keywordRanking(query, allowed)]
  if ([...allowed].some((d) => vectorsByDoc.has(d))) {
    try {
      // a caller running several searches for ONE question passes the vector in,
      // so the query is embedded once instead of once per document (review P-01)
      rankings.push(vectorRanking(queryVec ?? (await embedQuery(query)), allowed))
    } catch (e) {
      console.error('[library] vector search unavailable, using keyword search only:', e)
    }
  }

  const fused = new Map<string, number>()
  for (const ranking of rankings) {
    ranking.forEach((key, rank) => fused.set(key, (fused.get(key) ?? 0) + 1 / (RRF_K + rank + 1)))
  }

  const out: Passage[] = []
  for (const [key, score] of [...fused.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))) {
    const sep = key.lastIndexOf(':')
    const docId = key.slice(0, sep)
    const chunk = chunksByDoc.get(docId)?.[Number(key.slice(sep + 1))]
    const meta = manifest.get(docId)
    if (!chunk || !meta) continue
    out.push({
      docId,
      doc: meta.name,
      section: chunk.sectionPath,
      page: chunk.page,
      pageEnd: chunk.pageEnd,
      text: chunk.text,
      score,
    })
    if (out.length >= topK) break
  }
  return out
}

/** Embed the query once for reuse across several searchPassages calls; null when semantics are unavailable. */
export async function queryVector(query: string): Promise<Float32Array | null> {
  if (!embedderAvailable()) return null
  try {
    return await embedQuery(query)
  } catch {
    return null
  }
}

/** Remove a document's index and sidecars once nothing references it. */
export function removeDocIfUnreferenced(docId: string, stillReferenced: boolean): void {
  if (stillReferenced || !manifest.has(docId)) return
  manifest.delete(docId)
  chunksByDoc.delete(docId)
  vectorsByDoc.delete(docId)
  bm25.remove(docId)
  saveManifest()
  fs.rmSync(path.join(LIB_DIR, docId), { recursive: true, force: true })
}
