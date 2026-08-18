/**
 * Image generation via a bundled stable-diffusion.cpp binary — no external
 * service required. The `sd-cli` executable ships with the app (vendor/sdcpp
 * in development, resources/sdcpp when packaged) and the model files live as
 * plain files in an `images/` subfolder of any model directory, exactly like
 * the chat models. Everything runs as a local child process, so the offline
 * guarantee is untouched.
 *
 * One-model rule (user requirement): a generation never runs while the chat
 * model is answering, and the caller unloads the chat model first. The image
 * model lives only inside the short-lived sd-cli process, so its memory is
 * returned to the OS the moment the job ends.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import type { ImageMeta, ImageModelInfo } from '../shared/types'
import { tr } from './i18n'
import { DATA_DIR, ROOT } from './store'

/** Overall cap per generation — a wedged process must not hold the app forever. */
const GENERATION_TIMEOUT_MS = 10 * 60 * 1000

export const IMAGES_DIR = path.join(DATA_DIR, 'images')
const MANIFEST = path.join(IMAGES_DIR, 'manifest.json')

/**
 * Image model sets the app knows how to run. A set is complete when one file
 * per role (diffusion, vae, llm text encoder) sits in a `images/` subfolder of
 * a model directory; the diffusion file identifies the set.
 */
export interface ImageModelSet {
  key: string
  display: string
  estSeconds: number
  /** steps used when the user picks "model default" (0). */
  defaultSteps: number
  diffusion: RegExp
  vae: RegExp
  llm: RegExp
}

export const KNOWN_IMAGE_SETS: ImageModelSet[] = [
  {
    key: 'z-image-turbo',
    display: 'z-image-turbo',
    estSeconds: 90,
    defaultSteps: 8,
    diffusion: /^z[-_]?image.*\.gguf$/i,
    // flux1 ae (ae.sft / ae-f16.gguf) — must not grab the flux2 VAE below
    vae: /^ae[-_.].*(gguf|safetensors|sft)$/i,
    llm: /^qwen3[-_]?4b[-_]?instruct.*\.gguf$/i,
  },
  {
    key: 'flux2-klein',
    display: 'flux2-klein',
    estSeconds: 45,
    defaultSteps: 4,
    diffusion: /^flux[-_.]?2[-_]?klein.*\.gguf$/i,
    vae: /^flux[-_.]?2[-_]?(vae|ae).*(gguf|safetensors|sft)$/i,
    // plain Qwen3-4B — the Instruct-2507 file belongs to z-image-turbo
    llm: /^qwen3[-_]?4b(?![-_]?instruct).*\.gguf$/i,
  },
]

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
  if (generating) throw new Error(tr('An image is already being generated — wait for it to finish.', 'Es wird bereits ein Bild erzeugt — warte, bis es fertig ist.'))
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
  if (input.imageBusy) return { ok: false, reason: tr('An image is already being generated — wait for it to finish.', 'Es wird bereits ein Bild erzeugt — warte, bis es fertig ist.') }
  if (input.chatBusy) return { ok: false, reason: tr('The chat model is answering — try again when it finishes.', 'Das Chat-Modell antwortet gerade — versuch es danach erneut.') }
  return { ok: true }
}

// ---------- backend discovery ----------

/**
 * Same directory list as the chat engine (env MODELS_DIRS, then ROOT/models) —
 * kept local to avoid an import cycle with engine.ts, which imports
 * isGenerating from this module.
 */
function baseModelDirs(): string[] {
  const dirs: string[] = []
  if (process.env.MODELS_DIRS) dirs.push(...process.env.MODELS_DIRS.split(path.delimiter))
  dirs.push(path.join(ROOT, 'models'))
  const seen = new Set<string>()
  return dirs.filter((d) => {
    if (!d || seen.has(d)) return false
    seen.add(d)
    try {
      return fs.statSync(d).isDirectory()
    } catch {
      return false
    }
  })
}

/** Resolved on-disk files of one complete image model set. */
export interface ResolvedSet {
  set: ImageModelSet
  diffusionPath: string
  vaePath: string
  llmPath: string
}

/** Match one set against the files of a single `images/` folder. Exported for tests. */
export function resolveSetInDir(dir: string, set: ImageModelSet): ResolvedSet | null {
  let files: string[]
  try {
    files = fs.readdirSync(dir)
  } catch {
    return null
  }
  const pick = (re: RegExp): string | null => {
    const hit = files.filter((f) => re.test(f)).sort()[0]
    return hit ? path.join(dir, hit) : null
  }
  const diffusionPath = pick(set.diffusion)
  const vaePath = pick(set.vae)
  const llmPath = pick(set.llm)
  if (!diffusionPath || !vaePath || !llmPath) return null
  return { set, diffusionPath, vaePath, llmPath }
}

/** All complete image model sets across every models/images folder. */
function resolveSets(): ResolvedSet[] {
  const out: ResolvedSet[] = []
  for (const set of KNOWN_IMAGE_SETS) {
    for (const base of baseModelDirs()) {
      const found = resolveSetInDir(path.join(base, 'images'), set)
      if (found) {
        out.push(found)
        break // first directory wins, same priority rule as the chat engine
      }
    }
  }
  return out
}

/** Locate the bundled sd-cli binary; null when this build ships without one. */
export function sdBinaryPath(): string | null {
  const exe = process.platform === 'win32' ? 'sd-cli.exe' : 'sd-cli'
  const platformDir = `${process.platform}-${process.arch}`
  const candidates: string[] = []
  if (process.env.SDCPP_DIR) {
    candidates.push(path.join(process.env.SDCPP_DIR, platformDir, exe), path.join(process.env.SDCPP_DIR, exe))
  }
  candidates.push(path.join(ROOT, 'vendor', 'sdcpp', platformDir, exe))
  for (const c of candidates) {
    try {
      fs.accessSync(c, fs.constants.X_OK)
      return c
    } catch {
      /* next candidate */
    }
  }
  return null
}

export interface BackendStatus {
  available: boolean
  running: boolean
  models: ImageModelInfo[]
}

/**
 * Detect the bundled generator and its model files. Absence is a normal,
 * quiet state — the UI then shows how to enable the feature, not an error.
 */
export async function probeBackend(): Promise<BackendStatus> {
  if (!sdBinaryPath()) return { available: false, running: isGenerating(), models: [] }
  const models = resolveSets()
    .map((r): ImageModelInfo => {
      let sizeGb: number | undefined
      try {
        sizeGb = Math.round((fs.statSync(r.diffusionPath).size / 1e9) * 10) / 10
      } catch {
        /* size stays unknown */
      }
      return { tag: r.set.key, display: r.set.display, sizeGb, estSeconds: r.set.estSeconds }
    })
    .sort((a, b) => a.display.localeCompare(b.display))
  return { available: models.length > 0, running: isGenerating(), models }
}

// ---------- progress parsing (pure, tested) ----------

/**
 * Extract the latest sampling progress from a chunk of sd-cli terminal output.
 * The progress bar is redrawn with carriage returns and looks like
 * `|==========>       | 3/8 - 2.51s/it`; verbose logs also contain unrelated
 * `x/y` fragments (paths, fractions), so only bar-shaped lines count.
 * Returns the last (most recent) match, or null when the chunk has none.
 */
export function parseSdProgress(text: string): { step: number; total: number } | null {
  const re = /\|[=>\s.-]*\|\s*(\d+)\/(\d+)/g
  let last: { step: number; total: number } | null = null
  for (const m of text.matchAll(re)) {
    const step = Number(m[1])
    const total = Number(m[2])
    if (total > 0) last = { step: Math.min(step, total), total }
  }
  return last
}

/** The most informative line of a failed run's output, for the error message. */
export function lastErrorLine(output: string): string {
  const lines = output
    .split(/[\r\n]+/)
    .map((l) => l.trim())
    .filter(Boolean)
  const err = [...lines].reverse().find((l) => /error/i.test(l))
  return err ?? lines[lines.length - 1] ?? 'The image generator failed without output.'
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

/**
 * Resolve a manifest `file` value inside IMAGES_DIR, or null. Generated
 * entries are always safe; this guards a hand-edited or corrupted manifest
 * against traversal and absolute paths (review L-02).
 */
export function safeImagePath(rel: string): string | null {
  if (!rel || path.isAbsolute(rel) || rel.includes('\\') || rel.split('/').some((s) => !s || s === '.' || s === '..')) {
    return null
  }
  const abs = path.resolve(IMAGES_DIR, rel)
  if (!(abs + path.sep).startsWith(path.resolve(IMAGES_DIR) + path.sep) || !abs.endsWith('.png')) return null
  return abs
}

export function imageFilePath(id: string): string | null {
  const entry = loadManifest().find((m) => m.id === id)
  if (!entry) return null
  return safeImagePath(entry.file)
}

/**
 * Delete an image. A missing file counts as deleted; any OTHER filesystem
 * error is thrown and the manifest entry is kept, so the gallery never claims
 * a deletion that did not happen (review M-07).
 */
export function deleteImage(id: string): boolean {
  const all = loadManifest()
  const entry = all.find((m) => m.id === id)
  if (!entry) return false
  const abs = safeImagePath(entry.file)
  if (abs) {
    try {
      fs.rmSync(abs, { force: true }) // force: a missing file is a successful absence
    } catch (e) {
      throw new Error(
        tr('The image file could not be deleted', 'Die Bilddatei konnte nicht gelöscht werden') +
          `: ${e instanceof Error ? e.message : String(e)}`,
      )
    }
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

/** Run the sd-cli process and resolve with its combined output. */
function runSdCli(
  bin: string,
  args: string[],
  signal: AbortSignal,
  onOutput: (chunk: string) => void,
): Promise<{ code: number | null; output: string }> {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let output = ''
    const capture = (chunk: Buffer): void => {
      const text = chunk.toString('utf8')
      // keep a bounded tail — the verbose log of a long run is otherwise unbounded
      output = (output + text).slice(-16384)
      onOutput(text)
    }
    child.stdout.on('data', capture)
    child.stderr.on('data', capture)
    let killTimer: ReturnType<typeof setTimeout> | null = null
    const onAbort = (): void => {
      child.kill('SIGTERM')
      // a busy Metal/GPU loop may ignore SIGTERM — escalate once
      killTimer = setTimeout(() => child.kill('SIGKILL'), 3000)
    }
    signal.addEventListener('abort', onAbort)
    child.on('error', (e) => {
      signal.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      reject(e)
    })
    child.on('close', (code) => {
      signal.removeEventListener('abort', onAbort)
      if (killTimer) clearTimeout(killTimer)
      resolve({ code, output })
    })
  })
}

/**
 * Run one generation with the bundled sd-cli and persist the result. The
 * caller holds the generation slot (reserveGeneration) and has unloaded the
 * chat model.
 */
export async function generateImage(
  opts: GenerateOptions,
  signal: AbortSignal,
  onProgress: (p: GenerateProgress) => void,
): Promise<ImageMeta> {
  if (!generating) throw new Error('Internal error: generation slot was not reserved.')
  if (signal.aborted) throw new Error(tr('The generation was cancelled before it started.', 'Die Generierung wurde abgebrochen, bevor sie begann.'))
  const bin = sdBinaryPath()
  if (!bin) throw new Error(tr('The image generator binary is missing from this installation.', 'Das Bild-Generator-Programm fehlt in dieser Installation.'))
  const resolved = resolveSets().find((r) => r.set.key === opts.model)
  if (!resolved) throw new Error(tr(`Image model "${opts.model}" is not available — check the models/images folder.`, `Das Bildmodell "${opts.model}" ist nicht verfügbar — prüfe den Ordner models/images.`))

  const t0 = Date.now()
  const ac = new AbortController()
  let timedOut = false
  const timeout = setTimeout(() => {
    timedOut = true
    ac.abort()
  }, GENERATION_TIMEOUT_MS)
  const onAbort = (): void => ac.abort()
  signal.addEventListener('abort', onAbort)

  const id = `img-${Date.now()}-${Math.floor(Math.random() * 1e6)
    .toString(36)
    .padStart(4, '0')}`
  const month = new Date().toISOString().slice(0, 7)
  const rel = path.join(month, `${id}.png`)
  const abs = path.join(IMAGES_DIR, rel)
  const raw = `${abs}.raw.png`
  fs.mkdirSync(path.dirname(abs), { recursive: true, mode: 0o700 })

  try {
    const steps = opts.steps > 0 ? opts.steps : resolved.set.defaultSteps
    const args = [
      '--diffusion-model', resolved.diffusionPath,
      '--vae', resolved.vaePath,
      '--llm', resolved.llmPath,
      '-p', opts.prompt,
      '--cfg-scale', '1.0',
      '-W', String(opts.width),
      '-H', String(opts.height),
      '--steps', String(steps),
      '-s', String(opts.seed),
      '--diffusion-fa',
      '-o', raw,
    ]
    const { code, output } = await runSdCli(bin, args, ac.signal, (chunk) => {
      const p = parseSdProgress(chunk)
      if (p) onProgress(p)
    })
    if (ac.signal.aborted) {
      if (timedOut) {
        throw new Error(
          tr('The image generator did not finish within 10 minutes — it may be stuck. Try smaller dimensions or fewer steps.', 'Der Bild-Generator wurde nicht innerhalb von 10 Minuten fertig — er hängt womöglich. Versuch kleinere Maße oder weniger Schritte.'),
        )
      }
      throw new Error(tr('The generation was cancelled.', 'Die Generierung wurde abgebrochen.'))
    }
    if (code !== 0 || !fs.existsSync(raw)) {
      throw new Error(tr('Image generation failed','Die Bilderzeugung ist fehlgeschlagen') + `: ${lastErrorLine(output)}`)
    }

    const png = pngWithText(
      fs.readFileSync(raw),
      'prompt',
      JSON.stringify({ prompt: opts.prompt, model: opts.model, seed: opts.seed, steps: opts.steps }),
    )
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
  } finally {
    clearTimeout(timeout)
    signal.removeEventListener('abort', onAbort)
    try {
      fs.rmSync(raw, { force: true })
    } catch {
      /* nothing to clean */
    }
  }
}
