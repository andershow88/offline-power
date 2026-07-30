/**
 * Image generation via a locally installed Ollama (macOS-only feature).
 *
 * The app itself stays self-contained: nothing is bundled, nothing is ever
 * downloaded. When Ollama is running on 127.0.0.1 with an image model pulled,
 * the Images section lights up; otherwise it explains how to enable it. All
 * traffic is loopback-only, so the offline guarantee is untouched.
 *
 * One-model rule (user requirement): a generation never runs while the chat
 * model is answering, and the caller unloads the chat model first. The image
 * model is evicted right after every job (`keep_alive: 0`), so chat and image
 * never sit in memory together.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ImageMeta, ImageModelInfo } from '../shared/types'
import { DATA_DIR } from './store'

const OLLAMA = 'http://127.0.0.1:11434'
/** Overall cap per generation — a wedged runner must not hold the app forever. */
const GENERATION_TIMEOUT_MS = 10 * 60 * 1000
const PROBE_TIMEOUT_MS = 1500

export const IMAGES_DIR = path.join(DATA_DIR, 'images')
const MANIFEST = path.join(IMAGES_DIR, 'manifest.json')

/** Image models the app knows how to present. Keyed by tag base name. */
const KNOWN_IMAGE_MODELS: Record<string, { display: string; estSeconds: number }> = {
  'x/z-image-turbo': { display: 'z-image-turbo', estSeconds: 60 },
  'x/flux2-klein': { display: 'flux2-klein', estSeconds: 30 },
}

export const ALLOWED_DIMENSIONS = [512, 640, 768, 896, 1024, 1152, 1280]
export const MAX_STEPS = 24
export const MAX_PROMPT_CHARS = 2000

// ---------- gating ----------

let generating = false

/** True while an image is being generated — chat and background work yield. */
export function isGenerating(): boolean {
  return generating
}

/**
 * Take the generation slot SYNCHRONOUSLY — before any await — so no other
 * request can slip between the gate check and the actual generation (the
 * review-confirmed TOCTOU). Returns the release function; releasing twice
 * is safe. The caller holds the slot across unloadAll() and generateImage().
 */
export function reserveGeneration(): () => void {
  if (generating) throw new Error('An image is already being generated — wait for it to finish.')
  generating = true
  let released = false
  return () => {
    if (!released) {
      released = true
      generating = false
    }
  }
}

/**
 * The one-model rule as a pure decision, exported for tests: image jobs and
 * chat answers exclude each other (the ~1 GB embedder is exempt by design).
 */
export function canStartGeneration(input: { chatBusy: boolean; imageBusy: boolean }): {
  ok: boolean
  reason?: string
} {
  if (input.imageBusy) return { ok: false, reason: 'An image is already being generated — wait for it to finish.' }
  if (input.chatBusy) return { ok: false, reason: 'The chat model is answering — try again when it finishes.' }
  return { ok: true }
}

// ---------- backend probe ----------

async function fetchJson(url: string, timeoutMs: number): Promise<unknown> {
  const ac = new AbortController()
  const t = setTimeout(() => ac.abort(), timeoutMs)
  try {
    const r = await fetch(url, { signal: ac.signal })
    if (!r.ok) throw new Error(`HTTP ${r.status}`)
    return await r.json()
  } finally {
    clearTimeout(t)
  }
}

export interface BackendStatus {
  available: boolean
  running: boolean
  models: ImageModelInfo[]
}

/**
 * Detect a local Ollama with image models. Absence is a normal, quiet state —
 * the UI then shows how to enable the feature instead of an error.
 */
export async function probeBackend(): Promise<BackendStatus> {
  try {
    await fetchJson(`${OLLAMA}/api/version`, PROBE_TIMEOUT_MS)
  } catch {
    return { available: false, running: isGenerating(), models: [] }
  }
  let models: ImageModelInfo[] = []
  try {
    const tags = (await fetchJson(`${OLLAMA}/api/tags`, PROBE_TIMEOUT_MS)) as {
      models?: Array<{ name?: string; size?: number }>
    }
    models = (tags.models ?? [])
      .filter((m): m is { name: string; size?: number } => typeof m.name === 'string')
      .map((m): ImageModelInfo | null => {
        const base = m.name.split(':')[0]
        const variant = m.name.includes(':') ? m.name.split(':')[1] : 'latest'
        const known = KNOWN_IMAGE_MODELS[base]
        if (!known) return null
        return {
          tag: m.name,
          display: variant && variant !== 'latest' ? `${known.display}-${variant}` : known.display,
          sizeGb: m.size ? Math.round((m.size / 1e9) * 10) / 10 : undefined,
          estSeconds: known.estSeconds,
        }
      })
      .filter((m): m is ImageModelInfo => m !== null)
      .sort((a, b) => a.display.localeCompare(b.display))
  } catch {
    /* tags unreadable — treat as no image models */
  }
  return { available: models.length > 0, running: isGenerating(), models }
}

// ---------- NDJSON line parsing (pure, tested) ----------

export type GenerateLine =
  | { kind: 'image'; b64: string }
  | { kind: 'progress'; step: number; total: number }
  | { kind: 'error'; message: string }
  | { kind: 'tick' }

/**
 * One line of Ollama's streaming /api/generate response for image models.
 * The final line carries the PNG as base64 in `image`; intermediate lines are
 * progress events whose exact shape is experimental — every plausible field
 * pair is accepted, anything else counts as a plain heartbeat.
 */
export function parseGenerateLine(line: string): GenerateLine {
  let obj: Record<string, unknown>
  try {
    obj = JSON.parse(line) as Record<string, unknown>
  } catch {
    return { kind: 'tick' }
  }
  if (typeof obj.error === 'string') return { kind: 'error', message: obj.error }
  if (typeof obj.image === 'string' && obj.image.length > 0) return { kind: 'image', b64: obj.image }
  const pairs: Array<[unknown, unknown]> = [
    [obj.step, obj.steps],
    [obj.step, obj.total],
    [obj.completed, obj.total],
  ]
  for (const [a, b] of pairs) {
    if (typeof a === 'number' && typeof b === 'number' && b > 0) {
      return { kind: 'progress', step: Math.min(a, b), total: b }
    }
  }
  if (typeof obj.progress === 'number') {
    const pct = obj.progress <= 1 ? obj.progress * 100 : obj.progress
    return { kind: 'progress', step: Math.max(0, Math.min(100, Math.round(pct))), total: 100 }
  }
  return { kind: 'tick' }
}

// ---------- PNG metadata (pure, tested) ----------

const CRC_TABLE = (() => {
  const t = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    t[n] = c >>> 0
  }
  return t
})()

export function crc32(buf: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

/**
 * Insert an iTXt chunk (UTF-8 safe) right after IHDR so exported images carry
 * their own prompt. Returns the input unchanged if it is not a valid PNG.
 */
export function pngWithText(png: Buffer, keyword: string, value: string): Buffer {
  if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE)) return png
  // IHDR is always the first chunk: 8 sig + 4 len + 4 type + 13 data + 4 crc = 33
  const ihdrEnd = 8 + 4 + 4 + png.readUInt32BE(8) + 4
  const data = Buffer.concat([
    Buffer.from(keyword, 'latin1'),
    Buffer.from([0, 0, 0]), // null sep, compression flag 0, compression method 0
    Buffer.from([0]), // empty language tag + null
    Buffer.from([0]), // empty translated keyword + null
    Buffer.from(value, 'utf8'),
  ])
  const chunk = Buffer.alloc(4 + 4 + data.length + 4)
  chunk.writeUInt32BE(data.length, 0)
  chunk.write('iTXt', 4, 'latin1')
  data.copy(chunk, 8)
  chunk.writeUInt32BE(crc32(chunk.subarray(4, 8 + data.length)), 8 + data.length)
  return Buffer.concat([png.subarray(0, ihdrEnd), chunk, png.subarray(ihdrEnd)])
}

// ---------- manifest ----------

let manifestCache: ImageMeta[] | null = null

function loadManifest(): ImageMeta[] {
  if (manifestCache) return manifestCache
  try {
    const parsed = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) as ImageMeta[]
    manifestCache = Array.isArray(parsed) ? parsed : []
  } catch {
    manifestCache = []
  }
  return manifestCache
}

function saveManifest(): void {
  fs.mkdirSync(IMAGES_DIR, { recursive: true, mode: 0o700 })
  const tmp = `${MANIFEST}.${process.pid}.tmp`
  fs.writeFileSync(tmp, JSON.stringify(manifestCache ?? [], null, 1), { mode: 0o600 })
  fs.renameSync(tmp, MANIFEST)
}

/** All generated images, newest first. */
export function listImages(): ImageMeta[] {
  return [...loadManifest()].sort((a, b) => b.createdAt - a.createdAt)
}

export function imageFilePath(id: string): string | null {
  const entry = loadManifest().find((m) => m.id === id)
  if (!entry) return null
  return path.join(IMAGES_DIR, entry.file)
}

export function deleteImage(id: string): boolean {
  const all = loadManifest()
  const entry = all.find((m) => m.id === id)
  if (!entry) return false
  try {
    fs.rmSync(path.join(IMAGES_DIR, entry.file), { force: true })
  } catch {
    /* file already gone */
  }
  manifestCache = all.filter((m) => m.id !== id)
  saveManifest()
  return true
}

export function imagesCount(): number {
  return loadManifest().length
}

// ---------- generation ----------

export interface GenerateOptions {
  model: string
  prompt: string
  width: number
  height: number
  /** 0 = model default */
  steps: number
  seed: number
}

export interface GenerateProgress {
  step: number
  total: number
}

/** Best-effort: tell Ollama to evict the model now (used on abort/error paths). */
function evictModel(model: string): void {
  fetch(`${OLLAMA}/api/generate`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ model, prompt: '', keep_alive: 0 }),
  }).catch(() => {})
}

/**
 * Run one generation against Ollama and persist the result. The caller holds
 * the generation slot (reserveGeneration) and has unloaded the chat model.
 */
export async function generateImage(
  opts: GenerateOptions,
  signal: AbortSignal,
  onProgress: (p: GenerateProgress) => void,
): Promise<ImageMeta> {
  if (!generating) throw new Error('Internal error: generation slot was not reserved.')
  if (signal.aborted) throw new Error('The generation was cancelled before it started.')
  const t0 = Date.now()
  {
    const ac = new AbortController()
    let timedOut = false
    const timeout = setTimeout(() => {
      timedOut = true
      ac.abort()
    }, GENERATION_TIMEOUT_MS)
    const onAbort = () => ac.abort()
    signal.addEventListener('abort', onAbort)
    try {
      const body: Record<string, unknown> = {
        model: opts.model,
        prompt: opts.prompt,
        width: opts.width,
        height: opts.height,
        seed: opts.seed,
        stream: true,
        keep_alive: 0, // evict the ~12 GB image model right after the job
      }
      if (opts.steps > 0) body.steps = opts.steps
      const r = await fetch(`${OLLAMA}/api/generate`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal: ac.signal,
      })
      if (!r.ok || !r.body) {
        let message = `Image backend error (HTTP ${r.status})`
        try {
          message = ((await r.json()) as { error?: string }).error ?? message
        } catch {
          /* non-JSON error body */
        }
        throw new Error(message)
      }
      const reader = r.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      let b64: string | null = null
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i: number
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (!line) continue
          const ev = parseGenerateLine(line)
          if (ev.kind === 'error') throw new Error(ev.message)
          if (ev.kind === 'image') b64 = ev.b64
          if (ev.kind === 'progress') onProgress({ step: ev.step, total: ev.total })
        }
      }
      if (buf.trim()) {
        const ev = parseGenerateLine(buf.trim())
        if (ev.kind === 'error') throw new Error(ev.message)
        if (ev.kind === 'image') b64 = ev.b64
      }
      if (!b64) throw new Error('The image backend finished without returning an image.')

      const png = pngWithText(
        Buffer.from(b64, 'base64'),
        'prompt',
        JSON.stringify({ prompt: opts.prompt, model: opts.model, seed: opts.seed, steps: opts.steps }),
      )
      const id = `img-${Date.now()}-${Math.floor(Math.random() * 1e6)
        .toString(36)
        .padStart(4, '0')}`
      const month = new Date().toISOString().slice(0, 7)
      const rel = path.join(month, `${id}.png`)
      const abs = path.join(IMAGES_DIR, rel)
      fs.mkdirSync(path.dirname(abs), { recursive: true, mode: 0o700 })
      const tmp = `${abs}.tmp`
      fs.writeFileSync(tmp, png, { mode: 0o600 })
      fs.renameSync(tmp, abs)

      const meta: ImageMeta = {
        id,
        file: rel,
        prompt: opts.prompt,
        model: opts.model,
        width: opts.width,
        height: opts.height,
        steps: opts.steps,
        seed: opts.seed,
        bytes: png.length,
        durationMs: Date.now() - t0,
        createdAt: Date.now(),
      }
      const all = loadManifest()
      all.push(meta)
      manifestCache = all
      saveManifest()
      return meta
    } catch (e) {
      // an interrupted job may leave the ~12 GB model resident (keep_alive only
      // applies to completed requests) — ask for eviction, best-effort
      if (ac.signal.aborted) evictModel(opts.model)
      if (timedOut) {
        throw new Error(
          'The image backend did not respond within 10 minutes — Ollama may be stuck. Restart Ollama and try again.',
        )
      }
      throw e
    } finally {
      clearTimeout(timeout)
      signal.removeEventListener('abort', onAbort)
    }
  }
}
