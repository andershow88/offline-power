/**
 * Embedded LLM engine built on node-llama-cpp — replaces the external Ollama
 * dependency. Loads .gguf model files from the configured model directories,
 * keeps at most one model in memory, and streams answers with abort support.
 *
 * Concurrency model: `state.busy` marks a generation in flight (long-lived);
 * `withLock` serializes the short critical sections (load, unload, generation
 * setup) so a model is never disposed underneath an active operation.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { ChatHistoryItem, Llama, LlamaChatSession, LlamaContext, LlamaModel } from 'node-llama-cpp'
import { ROOT } from './store'
import { isGenerating } from './imagegen'
import { tr } from './i18n'

// node-llama-cpp is ESM-only (with top-level await), so it must be loaded via a
// dynamic import() — a static import would become require() in the CJS Electron
// bundle and crash with ERR_REQUIRE_ASYNC_MODULE.
type NodeLlamaCpp = typeof import('node-llama-cpp')
let nlcPromise: Promise<NodeLlamaCpp> | null = null
const nlc = (): Promise<NodeLlamaCpp> => (nlcPromise ??= import('node-llama-cpp'))

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export interface LoadedModelInfo {
  name: string
  sizeGb: number
}

/** Context sizes to try, largest first. Trimmed to what the model supports. */
const CONTEXT_SIZES = [40960, 32768, 16384, 8192]

/** Fallback when no model is loaded yet: German PDF text runs ~2.6 chars/token. */
const CHARS_PER_TOKEN_ESTIMATE = 2.2

/** Model search directories, highest priority first. */
export function modelDirs(): string[] {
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

/** Unique .gguf file names across all model directories. */
export function listModels(): string[] {
  const names = new Set<string>()
  for (const dir of modelDirs()) {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.toLowerCase().endsWith('.gguf')) names.add(f)
      }
    } catch {
      /* unreadable dir */
    }
  }
  return [...names].sort()
}

/** Code models live in a `coding/` subfolder — never in the chat dropdown. */
export function listCodeModels(): string[] {
  const names = new Set<string>()
  for (const dir of modelDirs()) {
    try {
      for (const f of fs.readdirSync(path.join(dir, 'coding'))) {
        if (f.toLowerCase().endsWith('.gguf')) names.add(f)
      }
    } catch {
      /* no coding folder here */
    }
  }
  return [...names].sort()
}

/** On-disk size of a model in GB, 0 when it cannot be found. */
export function modelSizeGb(name: string): number {
  const p = resolveModelPath(name)
  if (!p) return 0
  try {
    return fs.statSync(p).size / 1e9
  } catch {
    return 0
  }
}

function resolveModelPath(name: string): string | null {
  if (!name || name.includes('/') || name.includes('..')) return null
  for (const dir of modelDirs()) {
    const p = path.join(dir, name)
    if (fs.existsSync(p)) return p
    // code models live one level down; the name itself stays a bare filename
    const c = path.join(dir, 'coding', name)
    if (fs.existsSync(c)) return c
  }
  return null
}

interface EngineState {
  llama: Llama | null
  model: LlamaModel | null
  context: LlamaContext | null
  session: LlamaChatSession | null
  loadedName: string | null
  loadedSizeGb: number
  contextSize: number
  busy: boolean
}

const state: EngineState = {
  llama: null,
  model: null,
  context: null,
  session: null,
  loadedName: null,
  loadedSizeGb: 0,
  contextSize: 0,
  busy: false,
}

// single async lock serializing load / unload / generation setup
let lock: Promise<void> = Promise.resolve()
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const result = lock.then(fn)
  lock = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

/** True while an answer is being generated — background work should yield. */
export function isBusy(): boolean {
  return state.busy
}

export function loadedModels(): LoadedModelInfo[] {
  return state.model && state.loadedName ? [{ name: state.loadedName, sizeGb: state.loadedSizeGb }] : []
}

/** Negotiated context size of the loaded model, or null when nothing is loaded. */
export function getContextSize(): number | null {
  return state.model ? state.contextSize : null
}

/** Real memory occupancy of the engine, when a backend is initialized. */
export async function engineMemory(): Promise<{
  vramTotal: number
  vramUsed: number
  unified: boolean
} | null> {
  if (!state.llama) return null
  try {
    const v = await state.llama.getVramState()
    return { vramTotal: v.total, vramUsed: v.used, unified: (v.unifiedSize ?? 0) > 0 }
  } catch {
    return null
  }
}

/**
 * Exact token count for the loaded model. Character-based estimates are not
 * good enough here: German and tabular PDF text costs ~2.6 chars/token, so an
 * optimistic estimate silently overflows the context mid-conversation.
 */
export function countTokens(text: string): number {
  if (!text) return 0
  if (!state.model) return Math.ceil(text.length / CHARS_PER_TOKEN_ESTIMATE)
  return state.model.tokenize(text).length
}

/** Cut `text` down to at most `maxTokens`, on a real token boundary. */
export function truncateToTokens(text: string, maxTokens: number): string {
  if (maxTokens <= 0) return ''
  if (!state.model) return text.slice(0, Math.floor(maxTokens * CHARS_PER_TOKEN_ESTIMATE))
  const tokens = state.model.tokenize(text)
  if (tokens.length <= maxTokens) return text
  return state.model.detokenize(tokens.slice(0, maxTokens))
}

async function disposeLoaded(): Promise<void> {
  try {
    state.session?.dispose()
  } catch {
    /* already disposed */
  }
  state.session = null
  try {
    await state.context?.dispose()
  } catch {
    /* already disposed */
  }
  state.context = null
  try {
    await state.model?.dispose()
  } catch {
    /* already disposed */
  }
  state.model = null
  state.loadedName = null
  state.loadedSizeGb = 0
  state.contextSize = 0
}

/** Load `name` if it isn't loaded already. Must be called inside the lock. */
async function loadLocked(name: string): Promise<void> {
  if (state.model && state.loadedName === name) return
  // validate the requested model BEFORE disposing the working one
  const modelPath = resolveModelPath(name)
  if (!modelPath) {
    throw new Error(tr(`Model file "${name}" not found — put a .gguf file into the models folder.`, `Die Modelldatei "${name}" wurde nicht gefunden — lege eine .gguf-Datei in den models-Ordner.`))
  }
  await disposeLoaded()
  const { getLlama } = await nlc()
  // build: 'never' — the prebuilt binary must load; never fall back to
  // downloading build sources. This app stays offline, loudly.
  state.llama ??= await getLlama({ build: 'never' })
  const model = await state.llama.loadModel({ modelPath })
  let context: LlamaContext | null = null
  let chosenSize = 0
  let lastError: unknown = null
  const trained = model.trainContextSize || CONTEXT_SIZES[0]
  const sizes = CONTEXT_SIZES.filter((s) => s <= trained)
  for (const contextSize of sizes.length ? sizes : [CONTEXT_SIZES[CONTEXT_SIZES.length - 1]]) {
    try {
      context = await model.createContext({ contextSize, flashAttention: true })
      chosenSize = contextSize
      break
    } catch (e) {
      lastError = e
    }
  }
  if (!context) {
    await model.dispose().catch(() => {})
    throw lastError instanceof Error ? lastError : new Error('Could not create a model context (not enough memory?)')
  }
  state.model = model
  state.context = context
  state.loadedName = name
  state.loadedSizeGb = Math.round((fs.statSync(modelPath).size / 1e9) * 10) / 10
  state.contextSize = chosenSize
}

/**
 * Make sure `name` is loaded. Fails fast when a different model is mid-answer.
 * Called by the ask route before building the prompt, so load errors surface
 * as clean HTTP errors and the document budget can match the real context.
 */
export function ensureReady(name: string): Promise<void> {
  return withLock(async () => {
    // one-model rule, re-checked INSIDE the lock: a route-level gate passed
    // before an await can be stale by the time the lock is acquired
    if (isGenerating()) throw new Error(tr('An image is being generated — try again when it finishes.', 'Gerade wird ein Bild erzeugt — versuch es danach erneut.'))
    if (state.busy) {
      if (state.loadedName === name) return
      throw new Error(tr('The model is busy answering — try again when it finishes.', 'Das Modell beantwortet gerade eine Frage — versuch es danach erneut.'))
    }
    await loadLocked(name)
  })
}

export async function unloadAll(): Promise<void> {
  if (state.busy) throw new Error(tr('Cannot unload while the model is generating an answer.', 'Freigeben ist nicht möglich, während das Modell eine Antwort erzeugt.'))
  await withLock(async () => {
    if (state.busy) throw new Error(tr('Cannot unload while the model is generating an answer.', 'Freigeben ist nicht möglich, während das Modell eine Antwort erzeugt.'))
    await disposeLoaded()
  })
}

/** Preload the model into memory so the first real question answers fast. */
export function warmup(name: string): void {
  void withLock(async () => {
    // checked inside the lock: a warmup queued behind an unload must not pull
    // the chat model back in while an image is being generated
    if (state.busy || isGenerating()) return
    await loadLocked(name)
  }).catch(() => {})
}

/**
 * Streaming filter that removes <think>…</think> reasoning blocks, even when
 * the tags are split across chunks.
 */
function createThinkFilter() {
  let buf = ''
  let inThink = false

  const partialSuffixLen = (s: string, tag: string): number => {
    const max = Math.min(s.length, tag.length - 1)
    for (let k = max; k > 0; k--) {
      if (s.endsWith(tag.slice(0, k))) return k
    }
    return 0
  }

  return {
    feed(chunk: string): string {
      buf += chunk
      let out = ''
      for (;;) {
        if (inThink) {
          const end = buf.indexOf('</think>')
          if (end === -1) {
            if (buf.length > 100_000) buf = buf.slice(-8) // runaway guard, keep possible partial tag
            return out
          }
          buf = buf.slice(end + '</think>'.length)
          inThink = false
        } else {
          const start = buf.indexOf('<think>')
          if (start === -1) {
            const keep = partialSuffixLen(buf, '<think>')
            out += buf.slice(0, buf.length - keep)
            buf = buf.slice(buf.length - keep)
            return out
          }
          out += buf.slice(0, start)
          buf = buf.slice(start + '<think>'.length)
          inThink = true
        }
      }
    },
    flush(): string {
      const rest = inThink ? '' : buf
      buf = ''
      inThink = false
      return rest
    },
  }
}

function toChatHistory(system: string, prior: ChatMessage[]): ChatHistoryItem[] {
  const items: ChatHistoryItem[] = [{ type: 'system', text: system }]
  for (const m of prior) {
    if (m.role === 'user') items.push({ type: 'user', text: m.content })
    else if (m.role === 'assistant') items.push({ type: 'model', response: [m.content] })
  }
  return items
}

export interface StreamEvent {
  /** answer text */
  delta?: string
  /** model reasoning, streamed separately so the UI can show/collapse it */
  thought?: string
}

export interface ChatStreamOptions {
  /** 0 disables reasoning entirely — for micro-tasks that must answer directly */
  thoughtTokens?: number
  maxTokens?: number
  temperature?: number
}

export async function* chatStream(
  modelName: string,
  messages: ChatMessage[],
  signal: AbortSignal,
  opts: ChatStreamOptions = {},
): AsyncGenerator<StreamEvent> {
  if (state.busy) throw new Error(tr('The model is already answering another question — try again in a moment.', 'Das Modell beantwortet bereits eine andere Frage — versuch es gleich erneut.'))
  state.busy = true
  try {
    const system = messages.find((m) => m.role === 'system')?.content ?? ''
    const turns = messages.filter((m) => m.role !== 'system')
    const last = turns[turns.length - 1]
    if (!last || last.role !== 'user') throw new Error('Internal error: expected a user question')
    const prior = turns.slice(0, -1)

    // atomic setup: right model loaded + session primed; busy=true keeps every
    // other lock section (warmup/unload/ensureReady) from disposing it afterwards
    const session = await withLock(async () => {
      // the last line of defense for the one-model rule: without this, an ask
      // that passed its route gate before the image job reserved the slot would
      // silently RELOAD the chat model mid-generation (review finding)
      if (isGenerating()) throw new Error(tr('An image is being generated — try again when it finishes.', 'Gerade wird ein Bild erzeugt — versuch es danach erneut.'))
      await loadLocked(modelName)
      if (!state.session) {
        const { LlamaChatSession } = await nlc()
        state.session = new LlamaChatSession({ contextSequence: state.context!.getSequence() })
      }
      return state.session
    })
    session.setChatHistory(toChatHistory(system, prior))

    const filter = createThinkFilter()
    const queue: StreamEvent[] = []
    let done = false
    let error: unknown = null
    let wake: (() => void) | null = null
    const notify = () => {
      wake?.()
      wake = null
    }

    // Reasoning is allowed but bounded, and streamed as its own channel: the UI
    // shows it live in a collapsible block and keeps only the answer prominent.
    const promptDone = session
      .prompt(last.content, {
        signal,
        budgets: { thoughtTokens: opts.thoughtTokens ?? 1024 }, // enough for grounded QA; bounds worst-case wait
        maxTokens: opts.maxTokens ?? 4096, // generous answer cap — a runaway can no longer fill the context
        temperature: opts.temperature ?? 0.3,
        onResponseChunk: (chunk) => {
          if (chunk.type === 'segment') {
            // thought/comment segments — never part of the answer
            if (chunk.text) queue.push({ thought: chunk.text })
          } else if (chunk.text) {
            // safety net: strip literal <think> tags a model may emit untyped
            const clean = filter.feed(chunk.text)
            if (clean) queue.push({ delta: clean })
          }
          notify()
        },
      })
      .then(() => {
        const tail = filter.flush()
        if (tail) queue.push({ delta: tail })
        done = true
        notify()
      })
      .catch((e: unknown) => {
        error = e
        done = true
        notify()
      })

    while (true) {
      while (queue.length) yield queue.shift()!
      if (done) break
      await new Promise<void>((resolve) => {
        wake = resolve
        // A chunk — or the completion itself — can land between the checks above
        // and this assignment. Without re-checking here that wake-up is lost and
        // the generator waits forever, hanging the request and wedging the engine.
        if (done || queue.length) {
          wake = null
          resolve()
        }
      })
    }
    await promptDone
    if (error) throw error
  } finally {
    state.busy = false
  }
}
