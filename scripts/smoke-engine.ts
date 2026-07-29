/** Quick engine smoke test: load the first available model, stream one answer, unload. */
import { chatStream, listModels, loadedModels, unloadAll } from '../server/engine'

const models = listModels()
console.log('models found:', models)
if (models.length === 0) {
  console.error('No .gguf models found — run scripts/import-from-ollama.ts first.')
  process.exit(1)
}

const ac = new AbortController()
const messages = [
  { role: 'system' as const, content: 'You are a test assistant. Answer very briefly.' },
  { role: 'user' as const, content: 'Reply with exactly: ENGINE OK. Then state the sum of 2+3.' },
]

const t0 = Date.now()
let out = ''
for await (const ev of chatStream(models[0], messages, ac.signal)) {
  if (!ev.delta) continue
  out += ev.delta
  process.stdout.write(ev.delta)
}
const secs = ((Date.now() - t0) / 1000).toFixed(1)
console.log(`\n---`)
console.log(`answer chars: ${out.length} | contains <think>: ${out.includes('<think>')} | took ${secs}s`)
console.log('loaded:', loadedModels())
await unloadAll()
console.log('after unload:', loadedModels())
