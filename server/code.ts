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
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'pages', 'numbers', 'key',
  'gguf', 'onnx', 'pt', 'pth', 'safetensors', 'ckpt',
  'db', 'sqlite', 'sqlite3', 'realm', 'parquet', 'feather', 'arrow',
  'lock', 'lockb', 'node', 'map',
])

/** Directories that are never part of the user's own source. */
const IGNORE_DIRS = new Set([
  'node_modules', '.git', '.svn', '.hg', 'dist', 'dist-electron', 'dist-release', 'build', 'out', 'target',
  'venv', '.venv', 'env', '__pycache__', '.pytest_cache', '.mypy_cache', '.ruff_cache',
  'pods', 'deriveddata', '.next', '.nuxt', '.cache', 'coverage', 'vendor', '.idea', '.vscode', '.gradle',
  'bin', 'obj', '.terraform', 'bower_components',
])

/** Deep enough for any real project layout; symlinks are skipped, so no cycles. */
const MAX_DEPTH = 24
const MAX_FILES = 2000
const MAX_FILE_BYTES = 512 * 1024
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

export interface CodeScan {
  root: string
  files: CodeFile[]
  chunks: CodeChunk[]
  totalBytes: number
  /** true when file/byte caps cut the scan short — surfaced, never silent */
  truncated: boolean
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
      if (!e.isFile() || !isWorthReading(e.name)) continue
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
  return { root, files, chunks, totalBytes, truncated }
}

// ---------- cached index per folder ----------

interface CachedIndex {
  scan: CodeScan
  index: Bm25Index
  builtAt: number
}

const CACHE_TTL_MS = 15_000
const cache = new Map<string, CachedIndex>()

function getIndex(root: string): CachedIndex {
  const hit = cache.get(root)
  if (hit && Date.now() - hit.builtAt < CACHE_TTL_MS) return hit
  const scan = scanFolder(root)
  const index = new Bm25Index()
  // one synthetic doc, chunkIdx = position in scan.chunks — hits map straight back
  scan.chunks.forEach((c, i) => index.add('code', i, `${c.rel}\n${c.text}`))
  const built = { scan, index, builtAt: Date.now() }
  cache.set(root, built)
  // the cache holds full file contents — never let dead folders accumulate
  if (cache.size > 4) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].builtAt - b[1].builtAt)[0]
    if (oldest[0] !== root) cache.delete(oldest[0])
  }
  return built
}

/** Overview stats for the folder chip / hero. */
export function folderSummary(root: string): { files: number; lines: number; bytes: number; truncated: boolean } {
  const { scan } = getIndex(root)
  return {
    files: scan.files.length,
    lines: scan.files.reduce((n, f) => n + f.lines, 0),
    bytes: scan.totalBytes,
    truncated: scan.truncated,
  }
}

/** Compact file tree for prompt grounding — capped, largest dirs first. */
export function fileTree(root: string, maxEntries = 80): string {
  const { scan } = getIndex(root)
  const rels = scan.files.map((f) => f.rel)
  const shown = rels.slice(0, maxEntries)
  const rest = rels.length - shown.length
  return shown.join('\n') + (rest > 0 ? `\n… and ${rest} more files` : '')
}

/** Top matching code chunks for a question. */
export function searchCode(root: string, query: string, topK: number): CodeChunk[] {
  const { scan, index } = getIndex(root)
  const out: CodeChunk[] = []
  const seen = new Set<number>()
  for (const hit of index.search(query, topK * 2)) {
    const i = hit.chunkIdx
    if (seen.has(i) || !scan.chunks[i]) continue
    seen.add(i)
    out.push(scan.chunks[i])
    if (out.length >= topK) break
  }
  return out
}

/** Everything, for small projects that fit the prompt whole. */
export function allChunksSmall(root: string, countTokens: (t: string) => number, maxTokens: number): CodeChunk[] | null {
  const { scan } = getIndex(root)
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
