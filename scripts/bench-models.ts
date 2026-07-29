/**
 * Compares model files on the document workload that matters here:
 * how much context fits in memory, and how fast the model reads a document.
 *
 * Usage: npx tsx scripts/bench-models.ts [model.gguf ...]
 */
import fs from 'node:fs'
import path from 'node:path'
import { LlamaChatSession, getLlama } from 'node-llama-cpp'

const DOC_TOKENS = 12000
const CANDIDATE_CONTEXTS = [40960, 32768, 24576, 16384]
const CANDIDATE_BATCHES = [2048, 512]

async function main() {
  const files = process.argv.slice(2)
  const models = files.length ? files : fs.readdirSync('models').filter((f) => f.endsWith('.gguf'))
  const llama = await getLlama()
  const raw = fs.readFileSync('/tmp/big.txt', 'utf8')

  for (const file of models) {
    const modelPath = path.join('models', file)
    const sizeGb = (fs.statSync(modelPath).size / 1e9).toFixed(1)
    const model = await llama.loadModel({ modelPath })
    const all = model.tokenize(raw)
    const system = `You are a document assistant.\n\n<document>\n${model.detokenize(all.slice(0, DOC_TOKENS))}\n</document>`

    // largest context that actually fits alongside the weights
    let best: { ctx: number; batch: number } | null = null
    outer: for (const ctx of CANDIDATE_CONTEXTS) {
      for (const batch of CANDIDATE_BATCHES) {
        try {
          const probe = await model.createContext({ contextSize: ctx, batchSize: batch, flashAttention: true })
          await probe.dispose()
          best = { ctx, batch }
          break outer
        } catch {
          /* too big — try the next combination */
        }
      }
    }

    if (!best) {
      console.log(`${file}: no usable context fits`)
      await model.dispose()
      continue
    }

    const context = await model.createContext({
      contextSize: best.ctx,
      batchSize: best.batch,
      flashAttention: true,
    })
    const sequence = context.getSequence()
    const session = new LlamaChatSession({ contextSequence: sequence })
    session.setChatHistory([{ type: 'system', text: system }])

    const t0 = Date.now()
    await session.prompt('Antworte mit OK', { temperature: 0, maxTokens: 8, budgets: { thoughtTokens: 0 } })
    const first = (Date.now() - t0) / 1000

    const t1 = Date.now()
    await session.prompt('Und jetzt antworte mit JA', { temperature: 0, maxTokens: 8, budgets: { thoughtTokens: 0 } })
    const follow = (Date.now() - t1) / 1000

    // how much document text that context can actually hold
    const usable = best.ctx - 4096 - 512 - Math.floor(best.ctx * 0.15)
    console.log(
      `${file.padEnd(18)} ${sizeGb.padStart(4)} GB | train ${String(model.trainContextSize).padStart(7)} | ` +
        `usable ctx ${String(best.ctx).padStart(6)} (batch ${String(best.batch).padStart(4)}) | ` +
        `read ${DOC_TOKENS.toLocaleString()} tok in ${first.toFixed(1).padStart(6)}s (${String(Math.round(DOC_TOKENS / first)).padStart(4)} tok/s) | ` +
        `follow-up ${follow.toFixed(1)}s | doc capacity ${usable.toLocaleString()} tok ` +
        `≈ ${Math.floor(usable / 1887)} dense / ${Math.floor(usable / 1079)} normal pages`,
    )

    session.dispose()
    sequence.dispose()
    await context.dispose()
    await model.dispose()
  }
}

void main()
