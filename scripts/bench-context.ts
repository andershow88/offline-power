/**
 * Measures how fast the model reads a document (prefill) and writes an answer,
 * so document-size limits can be derived instead of guessed.
 *
 * Usage: npx tsx scripts/bench-context.ts
 */
import fs from 'node:fs'
import { LlamaChatSession, getLlama } from 'node-llama-cpp'

const MODEL = 'models/qwen3-14b.gguf'
const SOURCE = '/tmp/big.txt'

function fmt(n: number): string {
  return n.toLocaleString('en-US')
}

async function main() {
  const llama = await getLlama()
  const t0 = Date.now()
  const model = await llama.loadModel({ modelPath: MODEL })
  console.log(`model load: ${((Date.now() - t0) / 1000).toFixed(1)}s`)

  const full = fs.readFileSync(SOURCE, 'utf8')
  const allTokens = model.tokenize(full)
  console.log(`source document: ${fmt(full.length)} chars = ${fmt(allTokens.length)} tokens\n`)

  // Build a system prompt of a target token size from the real document
  const makeSystem = (tokens: number) =>
    `You are a document assistant.\n\n<document>\n${model.detokenize(allTokens.slice(0, tokens))}\n</document>`

  // One context for the whole run: a second 40,960-token context does not fit in
  // 24 GB alongside the model, and each sequence must be released explicitly.
  const context = await model.createContext({ contextSize: 40960, flashAttention: true })
  console.log(`context: ${fmt(context.contextSize)} tokens\n`)

  for (const docTokens of [4000, 12000, 24000, allTokens.length]) {
    const sequence = context.getSequence()
    const session = new LlamaChatSession({ contextSequence: sequence })
    session.setChatHistory([{ type: 'system', text: makeSystem(docTokens) }])

    const q = 'Antworte mit genau einem Wort: OK'

    const s1 = Date.now()
    const a1 = await session.prompt(q + ' /no_think', { temperature: 0, maxTokens: 24 })
    const d1 = (Date.now() - s1) / 1000

    const s2 = Date.now()
    await session.prompt('Und noch einmal: antworte mit OK /no_think', { temperature: 0, maxTokens: 24 })
    const d2 = (Date.now() - s2) / 1000

    console.log(
      `doc ${fmt(docTokens).padStart(6)} tokens | 1st question ${d1.toFixed(1).padStart(6)}s  ` +
        `(~${Math.round(docTokens / d1)} tok/s prefill) | follow-up ${d2.toFixed(1).padStart(6)}s` +
        `  ${d2 < d1 / 2 ? '<- cache reused' : '<- NO cache reuse'}   reply=${JSON.stringify(a1.slice(0, 20))}`,
    )
    session.dispose()
    sequence.dispose()
  }

  await context.dispose()
  await model.dispose()
}

void main()
