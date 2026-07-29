/**
 * Reproduces the server's exact per-question pattern (setChatHistory + prompt,
 * every turn) to check whether the document's KV cache survives between
 * questions — the difference between a 1-second and a 5-minute follow-up.
 *
 * Usage: npx tsx scripts/bench-apppattern.ts
 */
import fs from 'node:fs'
import { type ChatHistoryItem, LlamaChatSession, getLlama } from 'node-llama-cpp'

const MODEL = 'models/qwen3-14b.gguf'
const DOC_TOKENS = 12000

async function main() {
  const llama = await getLlama()
  const model = await llama.loadModel({ modelPath: MODEL })
  const all = model.tokenize(fs.readFileSync('/tmp/big.txt', 'utf8'))
  const docText = model.detokenize(all.slice(0, DOC_TOKENS))
  const system = `You are a document assistant.\n\n<document>\n${docText}\n</document>`

  const context = await model.createContext({ contextSize: 40960, flashAttention: true })
  const sequence = context.getSequence()
  const session = new LlamaChatSession({ contextSequence: sequence })

  const turns: { q: string; a: string }[] = []

  for (const [i, question] of ['Antworte mit OK', 'Antworte mit JA', 'Antworte mit HALLO'].entries()) {
    // exactly what server/engine.ts does: rebuild history, then prompt
    const history: ChatHistoryItem[] = [{ type: 'system', text: system }]
    for (const t of turns) {
      history.push({ type: 'user', text: t.q })
      history.push({ type: 'model', response: [t.a] })
    }
    session.setChatHistory(history)

    const start = Date.now()
    const answer = await session.prompt(question + ' /no_think', { temperature: 0, maxTokens: 16 })
    const secs = (Date.now() - start) / 1000
    console.log(
      `question ${i + 1}: ${secs.toFixed(1).padStart(6)}s   ${
        i === 0 ? '(first — reads the document)' : secs < 5 ? '<- CACHE REUSED' : '<- RE-READ THE WHOLE DOCUMENT'
      }`,
    )
    // the server stores the question WITHOUT the ' /no_think' suffix it sent
    turns.push({ q: question, a: answer })
  }

  session.dispose()
  sequence.dispose()
  await context.dispose()
  await model.dispose()
}

void main()
