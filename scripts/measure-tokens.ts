import fs from 'node:fs'
import { getLlama } from 'node-llama-cpp'

async function main() {
  const llama = await getLlama()
  const model = await llama.loadModel({ modelPath: 'models/qwen3-14b.gguf' })
  const text = fs.readFileSync('/tmp/sample_doc.txt', 'utf8')
  const tok = model.tokenize(text)

  console.log('trainContextSize   :', model.trainContextSize.toLocaleString())
  console.log('document chars     :', text.length.toLocaleString())
  console.log('document tokens    :', tok.length.toLocaleString())
  console.log('CHARS PER TOKEN    :', (text.length / tok.length).toFixed(2), ' <-- code assumed 3.20')

  const budget = 85196 // what docCharBudget() allows at a 32768 context
  const used = model.tokenize(text.slice(0, budget)).length
  console.log('')
  console.log(`budget ${budget.toLocaleString()} chars  ->`, used.toLocaleString(), 'tokens')
  console.log('requested context  :', (32768).toLocaleString(), 'tokens')
  console.log('OVERFLOW           :', (used - 32768).toLocaleString(), 'tokens before any Q&A')

  // what the budget SHOULD be for this text at various contexts
  const ratio = text.length / tok.length
  for (const ctx of [32768, 40960]) {
    const reserve = 2048 + 1024 // answer + system boilerplate
    const safeTokens = ctx - reserve
    console.log(
      `  ctx ${ctx.toLocaleString()} -> room for ~${safeTokens.toLocaleString()} doc tokens = ~${Math.floor(safeTokens * ratio).toLocaleString()} chars of THIS document`,
    )
  }
  await model.dispose()
}

void main()
