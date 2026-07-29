/**
 * Does a larger prompt batch speed up reading a document?
 * node-llama-cpp defaults batchSize to 512.
 *
 * Usage: npx tsx scripts/bench-batch.ts
 */
import fs from 'node:fs'
import { LlamaChatSession, getLlama } from 'node-llama-cpp'

const DOC_TOKENS = 12000

async function main() {
  const llama = await getLlama()
  const model = await llama.loadModel({ modelPath: 'models/qwen3-14b.gguf' })
  const all = model.tokenize(fs.readFileSync('/tmp/big.txt', 'utf8'))
  const system = `You are a document assistant.\n\n<document>\n${model.detokenize(all.slice(0, DOC_TOKENS))}\n</document>`

  for (const batchSize of [512, 2048, 4096]) {
    try {
      const context = await model.createContext({ contextSize: 40960, batchSize, flashAttention: true })
      const sequence = context.getSequence()
      const session = new LlamaChatSession({ contextSequence: sequence })
      session.setChatHistory([{ type: 'system', text: system }])

      const start = Date.now()
      await session.prompt('Antworte mit OK', { temperature: 0, maxTokens: 8, budgets: { thoughtTokens: 0 } })
      const secs = (Date.now() - start) / 1000

      console.log(
        `batchSize ${String(batchSize).padStart(5)} | ${secs.toFixed(1).padStart(6)}s for ${DOC_TOKENS.toLocaleString()} tokens ` +
          `(~${Math.round(DOC_TOKENS / secs)} tok/s)`,
      )
      session.dispose()
      sequence.dispose()
      await context.dispose()
    } catch (e) {
      console.log(`batchSize ${String(batchSize).padStart(5)} | FAILED: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  await model.dispose()
}

void main()
