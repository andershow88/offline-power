/**
 * Embedding engine — a small always-resident model (Qwen3-Embedding-0.6B,
 * ~640 MB) that turns text into vectors for semantic search. Lives in
 * `<models dir>/embeddings/` so it never shows up in the chat-model dropdown.
 *
 * Loaded lazily on first use; measured on this machine: load 0.7 s,
 * ~5,700 tok/s batch embedding, ~45 ms per query.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Llama, LlamaEmbeddingContext, LlamaModel } from 'node-llama-cpp'
import { isBusy, modelDirs } from './engine'
import { isGenerating } from './imagegen'

// same lazy ESM import trick as engine.ts — static import breaks the CJS bundle
type NodeLlamaCpp = typeof import('node-llama-cpp')
let nlcPromise: Promise<NodeLlamaCpp> | null = null
const nlc = (): Promise<NodeLlamaCpp> => (nlcPromise ??= import('node-llama-cpp'))

const state: {
  llama: Llama | null
  model: LlamaModel | null
  ctx: LlamaEmbeddingContext | null
  id: string
  dims: number
} = { llama: null, model: null, ctx: null, id: '', dims: 0 }

/** First .gguf found in an `embeddings/` subfolder of any model directory. */
export function findEmbedderPath(): string | null {
  for (const dir of modelDirs()) {
    const sub = path.join(dir, 'embeddings')
    try {
      const file = fs.readdirSync(sub).find((f) => f.toLowerCase().endsWith('.gguf'))
      if (file) return path.join(sub, file)
    } catch {
      /* no embeddings folder here */
    }
  }
  return null
}

export function embedderAvailable(): boolean {
  return state.ctx !== null || findEmbedderPath() !== null
}

/** Identity of the loaded (or would-be-loaded) embedder — stored per document so
 *  vectors from a different model are never mixed into one search. */
export function embedderId(): string {
  if (state.id) return state.id
  const p = findEmbedderPath()
  return p ? path.basename(p) : ''
}

let loading: Promise<void> | null = null
async function ensureLoaded(): Promise<void> {
  if (state.ctx) return
  loading ??= (async () => {
    const modelPath = findEmbedderPath()
    if (!modelPath) throw new Error('No embedding model found (models/embeddings/*.gguf)')
    const { getLlama } = await nlc()
    // same offline guarantee as engine.ts: never download, fail loudly
    state.llama ??= await getLlama({ build: 'never' })
    state.model = await state.llama.loadModel({ modelPath })
    state.ctx = await state.model.createEmbeddingContext({ contextSize: 2048, batchSize: 2048 })
    state.id = path.basename(modelPath)
    state.dims = state.model.embeddingVectorSize
    console.log(`[embedder] loaded ${state.id} (${state.dims} dims)`)
  })()
  try {
    await loading
  } finally {
    if (!state.ctx) {
      // failed after the model loaded (e.g. context allocation) — free the
      // model before allowing a retry, or each retry leaks ~640 MB native memory
      const partial = state.model
      state.model = null
      if (partial) await partial.dispose().catch(() => {})
      loading = null
    }
  }
}

export function embedderDims(): number {
  return state.dims
}

function normalized(vec: readonly number[]): Float32Array {
  const out = new Float32Array(vec.length)
  let norm = 0
  for (const v of vec) norm += v * v
  norm = Math.sqrt(norm) || 1
  for (let i = 0; i < vec.length; i++) out[i] = vec[i] / norm
  return out
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * Embed many texts; unit-normalized so cosine similarity is a plain dot product.
 * Background indexing must never slow a user's question down: between batches
 * this yields whenever the chat model is generating, and resumes afterwards.
 */
export async function embedTexts(texts: string[]): Promise<Float32Array[]> {
  await ensureLoaded()
  const out: Float32Array[] = []
  const BATCH = 16 // small batches: a user question never waits more than ~1s for the yield
  for (let i = 0; i < texts.length; i += BATCH) {
    // an answer is streaming or an image is rendering — the GPU is theirs
    while (isBusy() || isGenerating()) await sleep(1000)
    const part = await Promise.all(texts.slice(i, i + BATCH).map((t) => state.ctx!.getEmbeddingFor(t)))
    for (const e of part) out.push(normalized(e.vector))
  }
  return out
}

export async function embedQuery(text: string): Promise<Float32Array> {
  await ensureLoaded()
  const e = await state.ctx!.getEmbeddingFor(text)
  return normalized(e.vector)
}
