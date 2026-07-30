import { app } from './index'
import { flush } from './store'
import { flushStats } from './stats'

const PORT = Number(process.env.PORT) || 5175

const server = app.listen(PORT, '127.0.0.1', () => {
  console.log(`\n  📄 BüttiMind - Local AI Studio → http://localhost:${PORT}\n`)
})

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is already in use — the app is probably already running at http://localhost:${PORT}`)
    process.exit(1)
  }
  throw e
})

for (const sig of ['SIGINT', 'SIGTERM'] as const) {
  process.on(sig, () => {
    flush()
    flushStats()
    process.exit(0)
  })
}
