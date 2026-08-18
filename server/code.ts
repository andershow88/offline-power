/**
 * Code-folder analysis for the Code section. The user points a chat at a local
 * project folder; per question the folder is scanned (cached briefly), chunked
 * by lines and searched with the existing BM25 machinery — whose identifier-
 * aware tokenizer already splits camelCase/snake_case, exactly what code needs.
 * Everything reads from disk directly; nothing is copied or uploaded.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Bm25Index } from './bm25'
import { parseDocument } from './parse'

/** File types worth reading as code/config/docs. */
const CODE_EXTENSIONS = new Set([
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'vue', 'svelte',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'kts', 'swift', 'm', 'mm',
  'c', 'h', 'cpp', 'hpp', 'cc', 'hh', 'cs', 'php', 'scala', 'lua', 'r', 'jl',
  'sh', 'bash', 'zsh', 'fish', 'ps1', 'bat', 'cmd',
  'sql', 'graphql', 'proto',
  'html', 'css', 'scss', 'sass', 'less',
  'json', 'yaml', 'yml', 'toml', 'ini', 'cfg', 'conf', 'env', 'properties',
  'md', 'markdown', 'txt', 'rst',
  'gradle', 'cmake', 'make', 'mk', 'dockerfile', 'tf', 'csv',
])

/** Extension-less files that are still code/config. */
const CODE_FILENAMES = new Set(['makefile', 'dockerfile', 'rakefile', 'gemfile', 'procfile', 'justfile', 'cmakelists.txt'])

/**
 * Extensions that are certainly binary — skipped without even opening them.
 * Everything else is probed by CONTENT: any readable text file counts as code,
 * no matter how exotic its extension (or none at all).
 */
const BINARY_EXTENSIONS = new Set([
  'png', 'jpg', 'jpeg', 'gif', 'bmp', 'webp', 'ico', 'icns', 'svgz', 'heic', 'tiff', 'psd',
  'mp3', 'wav', 'flac', 'ogg', 'm4a', 'aac', 'mp4', 'mov', 'avi', 'mkv', 'webm',
  'zip', 'tar', 'gz', 'bz2', 'xz', 'zst', '7z', 'rar', 'dmg', 'iso', 'jar', 'war',
  'exe', 'dll', 'so', 'dylib', 'a', 'o', 'obj', 'bin', 'class', 'pyc', 'pyo', 'wasm',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'doc', 'xls', 'ppt', 'pages', 'numbers', 'key',
  'gguf', 'onnx', 'pt', 'pth', 'safetensors', 'ckpt',
  'db', 'sqlite', 'sqlite3', 'realm', 'parquet', 'feather', 'arrow',
  'lock', 'lockb', 'node', 'map',
])

/**
 * Documents inside a project folder that are worth READING AS TEXT: parsed
 * via the document parsers (not the raw-byte reader) and then indexed,
 * previewed and selected exactly like source files.
 */
const OFFICE_EXTENSIONS = new Set(['pdf', 'docx', 'xlsx', 'pptx'])
/** Raw-file cap for office documents (they are compressed; text is capped separately). */
const MAX_OFFICE_FILE_BYTES = 15 * 1024 * 1024
/** Cap on the EXTRACTED text per office file — keeps one giant PDF from eating the index. */
const MAX_OFFICE_TEXT_CHARS = 300 * 1024

/** Is this a document the scanner should parse instead of read? Exported for tests. */
export function isOfficeFile(name: string): boolean {
  const dot = name.lastIndexOf('.')
  return dot > 0 && OFFICE_EXTENSIONS.has(name.slice(dot + 1).toLowerCase())
}

/** Directories that are never part of the user's own source. Exported: the edit pipeline refuses to write into them. */
export const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'dist-electron', 'dist-release', 'build', 'out', 'target',
  'venv', '.venv', 'env', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
  'pods', 'deriveddata', '.next', '.nuxt', '.cache', 'coverage', 'vendor', '.idea', '.vscode', '.gradle',
  'bin', 'obj', '.terraform', 'bower_components',
])

/** Deep enough for any real project layout; symlinks are skipped, so no cycles. */
const MAX_DEPTH = 24
const MAX_FILES = 2000
/** Exported: the edit pipeline enforces the same per-file cap as the scanner. */
export const MAX_FILE_BYTES = 512 * 1024
const MAX_TOTAL_BYTES = 24 * 1024 * 1024
/** Line-based chunking: big enough for a whole function, small enough to cite. */
const CHUNK_LINES = 60
const CHUNK_OVERLAP = 10

export interface CodeFile {
  /** path relative to the project root, always /-separated */
  rel: string
  bytes: number
  lines: number
}

export interface CodeChunk {
  rel: string
  startLine: number
  endLine: number
  text: string
}

/** Office document found by the sync walk — text extraction happens async in getIndex. */
export interface OfficePending {
  rel: string
  abs: string
  size: number
  mtimeMs: number
}

export interface CodeScan {
  root: string
  files: CodeFile[]
  chunks: CodeChunk[]
  totalBytes: number
  /** true when file/byte caps cut the scan short — surfaced, never silent */
  truncated: boolean
  /** office documents awaiting text extraction (merged into files/chunks by getIndex) */
  officePending: OfficePending[]
}

/** Is this a file with a KNOWN code/config extension? Exported for tests. */
export function isCodeFile(name: string): boolean {
  const lower = name.toLowerCase()
  if (CODE_FILENAMES.has(lower)) return true
  const dot = lower.lastIndexOf('.')
  if (dot <= 0) return false
  return CODE_EXTENSIONS.has(lower.slice(dot + 1))
}

/**
 * Should the scanner even open this file? Known-binary extensions are skipped
 * unread; everything else gets a content probe (NUL byte = binary). This is
 * what lets projects with unusual or missing extensions be recognized.
 * Exported for tests.
 */
export function isWorthReading(name: string): boolean {
  const lower = name.toLowerCase()
  if (CODE_FILENAMES.has(lower) || CODE_EXTENSIONS.has(lower.slice(lower.lastIndexOf('.') + 1))) return true
  const dot = lower.lastIndexOf('.')
  const ext = dot > 0 ? lower.slice(dot + 1) : ''
  return !BINARY_EXTENSIONS.has(ext)
}

/** Split one file into overlapping line-window chunks. Exported for tests. */
export function chunkLines(rel: string, content: string): CodeChunk[] {
  const lines = content.split('\n')
  if (lines.length <= CHUNK_LINES) {
    const text = content.trim()
    return text ? [{ rel, startLine: 1, endLine: lines.length, text: content }] : []
  }
  const chunks: CodeChunk[] = []
  const step = CHUNK_LINES - CHUNK_OVERLAP
  for (let start = 0; start < lines.length; start += step) {
    const end = Math.min(start + CHUNK_LINES, lines.length)
    const text = lines.slice(start, end).join('\n')
    if (text.trim()) chunks.push({ rel, startLine: start + 1, endLine: end, text })
    if (end >= lines.length) break
  }
  return chunks
}

/** A binary NUL in the first KB marks a file the scanner must skip. */
function looksBinary(buf: Buffer): boolean {
  const probe = buf.subarray(0, 1024)
  return probe.includes(0)
}

export function scanFolder(root: string): CodeScan {
  const files: CodeFile[] = []
  const chunks: CodeChunk[] = []
  const officePending: OfficePending[] = []
  let totalBytes = 0
  let truncated = false

  const walk = (dir: string, depth: number): void => {
    if (depth > MAX_DEPTH || files.length >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) {
      truncated = true
      return
    }
    let entries: fs.Dirent[]
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const e of entries) {
      if (files.length >= MAX_FILES || totalBytes >= MAX_TOTAL_BYTES) {
        truncated = true
        return
      }
      if (e.name.startsWith('.') && e.name !== '.env') continue
      const full = path.join(dir, e.name)
      if (e.isSymbolicLink()) continue
      if (e.isDirectory()) {
        if (!IGNORE_DIRS.has(e.name.toLowerCase())) walk(full, depth + 1)
        continue
      }
      if (!e.isFile()) continue
      // office documents are collected for async parsing, never byte-read here
      if (isOfficeFile(e.name)) {
        try {
          const stat = fs.statSync(full)
          if (stat.size > MAX_OFFICE_FILE_BYTES) {
            truncated = true
          } else if (stat.size > 0) {
            const rel = path.relative(root, full).split(path.sep).join('/')
            officePending.push({ rel, abs: full, size: stat.size, mtimeMs: stat.mtimeMs })
          }
        } catch {
          /* unreadable — skip */
        }
        continue
      }
      if (!isWorthReading(e.name)) continue
      let buf: Buffer
      try {
        const stat = fs.statSync(full)
        if (stat.size === 0 || stat.size > MAX_FILE_BYTES) continue
        buf = fs.readFileSync(full)
      } catch {
        continue
      }
      if (looksBinary(buf)) continue
      const content = buf.toString('utf8')
      const rel = path.relative(root, full).split(path.sep).join('/')
      files.push({ rel, bytes: buf.length, lines: content.split('\n').length })
      totalBytes += buf.length
      chunks.push(...chunkLines(rel, content))
    }
  }

  walk(root, 0)
  return { root, files, chunks, totalBytes, truncated, officePending }
}

// ---------- office text extraction (cached per file) ----------

/**
 * Break the rare kilometer-long extracted line (PDFs love those) into
 * chunkable pieces near the target width, preferring spaces. Exported for tests.
 */
export function wrapLongLines(text: string, width = 300): string {
  return text
    .split('\n')
    .map((line) => {
      if (line.length <= width * 1.5) return line
      const out: string[] = []
      let rest = line
      while (rest.length > width * 1.5) {
        let cut = rest.lastIndexOf(' ', width)
        if (cut < width / 2) cut = width
        out.push(rest.slice(0, cut))
        rest = rest.slice(cut).trimStart()
      }
      if (rest) out.push(rest)
      return out.join('\n')
    })
    .join('\n')
}

/** Extraction results keyed by absolute path; a changed mtime/size re-parses. */
const officeCache = new Map<string, { mtimeMs: number; size: number; text: string | null }>()

/**
 * Extracted text of one office document, with page/sheet/slide labels so the
 * preview and the model share the same orientation. null = unparseable
 * (cached too — a broken file must not be re-parsed on every 15 s rescan).
 */
async function officeText(o: OfficePending): Promise<string | null> {
  const hit = officeCache.get(o.abs)
  if (hit && hit.mtimeMs === o.mtimeMs && hit.size === o.size) return hit.text
  let text: string | null = null
  try {
    const buf = fs.readFileSync(o.abs)
    const parsed = await parseDocument(path.basename(o.rel), buf)
    const label = parsed.realPages ? 'p.' : 'part'
    let joined = parsed.pages
      .map((p, i) => `[${label} ${i + 1}]\n${p}`)
      .join('\n\n')
    joined = wrapLongLines(joined)
    if (joined.length > MAX_OFFICE_TEXT_CHARS) joined = `${joined.slice(0, MAX_OFFICE_TEXT_CHARS)}\n… (truncated)`
    text = joined.trim() ? joined : null
  } catch {
    text = null
  }
  officeCache.set(o.abs, { mtimeMs: o.mtimeMs, size: o.size, text })
  if (officeCache.size > 60) officeCache.delete(officeCache.keys().next().value!)
  return text
}

// ---------- cached index per folder ----------

interface CachedIndex {
  scan: CodeScan
  index: Bm25Index
  /** extracted text per office rel — served by fileContent for previews */
  officeTexts: Map<string, string>
  builtAt: number
}

const CACHE_TTL_MS = 15_000
const cache = new Map<string, CachedIndex>()

async function getIndex(root: string): Promise<CachedIndex> {
  const hit = cache.get(root)
  if (hit && Date.now() - hit.builtAt < CACHE_TTL_MS) return hit
  const scan = scanFolder(root)
  // merge office documents: their EXTRACTED text becomes the file's content —
  // bytes/lines/chunks/preview all agree on the same representation
  const officeTexts = new Map<string, string>()
  for (const o of scan.officePending) {
    if (scan.files.length >= MAX_FILES || scan.totalBytes >= MAX_TOTAL_BYTES) {
      scan.truncated = true
      break
    }
    const text = await officeText(o)
    if (!text) continue
    officeTexts.set(o.rel, text)
    scan.files.push({ rel: o.rel, bytes: text.length, lines: text.split('\n').length })
    scan.totalBytes += text.length
    scan.chunks.push(...chunkLines(o.rel, text))
  }
  const index = new Bm25Index()
  // one synthetic doc, chunkIdx = position in scan.chunks — hits map straight back
  scan.chunks.forEach((c, i) => index.add('code', i, `${c.rel}\n${c.text}`))
  const built = { scan, index, officeTexts, builtAt: Date.now() }
  cache.set(root, built)
  // the cache holds full file contents — never let dead folders accumulate
  if (cache.size > 4) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].builtAt - b[1].builtAt)[0]
    if (oldest[0] !== root) cache.delete(oldest[0])
  }
  return built
}

/**
 * Drop a folder's cached scan — called after the edit pipeline writes files so
 * the very next question (or tree refresh) sees the new content, not a 15 s
 * stale snapshot.
 */
export function invalidateFolder(root: string): void {
  cache.delete(root)
}

/** Flat file list for the project explorer — exactly what the scan (and thus the model) can see. */
export async function listFiles(root: string): Promise<{ files: CodeFile[]; truncated: boolean }> {
  const { scan } = await getIndex(root)
  return { files: scan.files, truncated: scan.truncated }
}

/**
 * Content of one scanned file for the read-only preview. Whitelist, not path
 * math: only rels present in the current scan are served — the scan already
 * excluded symlinks, binaries and everything outside the root. Office
 * documents return their extracted text: exactly what the model sees.
 */
export async function fileContent(root: string, rel: string): Promise<string | null> {
  const { scan, officeTexts } = await getIndex(root)
  const office = officeTexts.get(rel)
  if (office !== undefined) return office
  if (!scan.files.some((f) => f.rel === rel)) return null
  try {
    const stat = fs.statSync(path.join(root, rel))
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null
    return fs.readFileSync(path.join(root, rel), 'utf8')
  } catch {
    return null
  }
}

/** The subset of `rels` that still exists in the current scan (files get renamed outside the app). */
export async function filterExisting(root: string, rels: string[]): Promise<string[]> {
  const { scan } = await getIndex(root)
  const known = new Set(scan.files.map((f) => f.rel))
  return rels.filter((r) => known.has(r))
}

/** Every chunk of the given files, in scan order — the inline path for a small selection. */
export async function chunksForFiles(root: string, rels: string[]): Promise<CodeChunk[]> {
  const { scan } = await getIndex(root)
  const wanted = new Set(rels)
  return scan.chunks.filter((c) => wanted.has(c.rel))
}

/** Overview stats for the folder chip / hero. */
export async function folderSummary(
  root: string,
): Promise<{ files: number; lines: number; bytes: number; truncated: boolean }> {
  const { scan } = await getIndex(root)
  return {
    files: scan.files.length,
    lines: scan.files.reduce((n, f) => n + f.lines, 0),
    bytes: scan.totalBytes,
    truncated: scan.truncated,
  }
}

/** Compact file tree for prompt grounding — capped, largest dirs first. */
export async function fileTree(root: string, maxEntries = 80): Promise<string> {
  const { scan } = await getIndex(root)
  const rels = scan.files.map((f) => f.rel)
  const shown = rels.slice(0, maxEntries)
  const rest = rels.length - shown.length
  return shown.join('\n') + (rest > 0 ? `\n… and ${rest} more files` : '')
}

/** Top matching code chunks for a question, optionally restricted to selected files. */
export async function searchCode(root: string, query: string, topK: number, onlyRels?: Set<string>): Promise<CodeChunk[]> {
  const { scan, index } = await getIndex(root)
  const out: CodeChunk[] = []
  const seen = new Set<number>()
  // a rel filter thins the result stream, so cast a proportionally wider net
  const fetchK = onlyRels ? topK * 8 : topK * 2
  for (const hit of index.search(query, fetchK)) {
    const i = hit.chunkIdx
    if (seen.has(i) || !scan.chunks[i]) continue
    if (onlyRels && !onlyRels.has(scan.chunks[i].rel)) continue
    seen.add(i)
    out.push(scan.chunks[i])
    if (out.length >= topK) break
  }
  return out
}

/** Everything, for small projects that fit the prompt whole. */
export async function allChunksSmall(
  root: string,
  countTokens: (t: string) => number,
  maxTokens: number,
): Promise<CodeChunk[] | null> {
  const { scan } = await getIndex(root)
  let total = 0
  for (const c of scan.chunks) {
    total += countTokens(c.text)
    if (total > maxTokens) return null
  }
  return scan.chunks
}

// ---------- folder browser (for the picker dialog) ----------

export interface BrowseResult {
  path: string
  parent: string | null
  home: string
  dirs: string[]
  /** quick signal whether this folder looks like a code project */
  hasCode: boolean
}

/** List subdirectories of `p` (or $HOME when empty) for the folder picker. */
export function browseFolders(p: string): BrowseResult {
  const home = os.homedir()
  let target = p ? path.resolve(p) : home
  let stat: fs.Stats
  try {
    stat = fs.statSync(target)
    if (!stat.isDirectory()) target = path.dirname(target)
  } catch {
    target = home
  }
  let dirs: string[] = []
  let hasCode = false
  try {
    const entries = fs.readdirSync(target, { withFileTypes: true })
    dirs = entries
      .filter((e) => e.isDirectory() && !e.name.startsWith('.') && !IGNORE_DIRS.has(e.name.toLowerCase()))
      .map((e) => e.name)
      .sort((a, b) => a.localeCompare(b))
    hasCode = entries.some((e) => e.isFile() && isCodeFile(e.name))
  } catch {
    /* unreadable — empty listing */
  }
  const parent = path.dirname(target)
  return { path: target, parent: parent !== target ? parent : null, home, dirs, hasCode }
}

/** Validate a chat's chosen folder: must exist and be a directory. */
export function isValidFolder(p: string): boolean {
  try {
    return !!p && path.isAbsolute(p) && fs.statSync(p).isDirectory()
  } catch {
    return false
  }
}
