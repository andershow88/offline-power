import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// isolate DATA_DIR before the module is imported, and pre-write a store file
// so load() has something to read
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-store-'))
process.env.STORE_DIR = tmp
fs.writeFileSync(
  path.join(tmp, 'store.json'),
  JSON.stringify({
    settings: { model: 'qwen3.5-9b.gguf', codeModel: 'qwen3-coder-30b.gguf' },
    folders: [],
    chats: [],
  }),
)

const { load, settings, save, flush, saveHealth, getData } = await import('../server/store')

// ---------- settings round-trip (review M-01) ----------

test('load() preserves BOTH the chat model and the code model', () => {
  load()
  assert.equal(settings().model, 'qwen3.5-9b.gguf')
  assert.equal(settings().codeModel, 'qwen3-coder-30b.gguf', 'a chosen code model must survive a restart')
})

test('a store without codeModel falls back to the default, invalid values are ignored', () => {
  fs.writeFileSync(
    path.join(tmp, 'store.json'),
    JSON.stringify({ settings: { model: 'qwen3.5-9b.gguf', codeModel: 'not-a-gguf' }, folders: [], chats: [] }),
  )
  load()
  assert.equal(settings().codeModel, 'qwen2.5-coder-14b.gguf')
})

// ---------- save health (review M-05) ----------

test('a failed write is surfaced through saveHealth and recovers once writable again', () => {
  getData().settings.model = 'qwen3-14b.gguf'
  // make the data dir read-only so the tmp-file write fails
  fs.chmodSync(tmp, 0o555)
  try {
    save()
    flush()
    assert.equal(saveHealth().ok, false, 'a failed write must be visible')
    assert.ok(saveHealth().error, 'the failure carries a reason')
  } finally {
    fs.chmodSync(tmp, 0o755)
  }
  save()
  flush()
  assert.equal(saveHealth().ok, true, 'a later successful write clears the warning')
  const onDisk = JSON.parse(fs.readFileSync(path.join(tmp, 'store.json'), 'utf8')) as { settings: { model: string } }
  assert.equal(onDisk.settings.model, 'qwen3-14b.gguf', 'the full snapshot lands once the disk is writable')
})

// ---------- model prefs: sanitize + round-trip (AI Library) ----------

test('sanitizeModelPrefs trims aliases, clamps ranks, drops garbage', async () => {
  const { sanitizeModelPrefs } = await import('../server/store')
  const clean = sanitizeModelPrefs({
    chat: {
      'qwen3-14b.gguf': { alias: '  Großes Modell  ', rank: 1.7 },
      'llama3.2-3b.gguf': { rank: 99999 },
      'empty.gguf': { alias: '   ' },
    },
    code: { 'qwen2.5-coder-14b.gguf': { alias: 'Coder' } },
    image: { 'z-image-turbo': { rank: -2 } },
    bogusCategory: { x: { alias: 'nope' } },
  })
  assert.deepEqual(clean, {
    chat: { 'qwen3-14b.gguf': { alias: 'Großes Modell', rank: 2 }, 'llama3.2-3b.gguf': { rank: 9999 } },
    code: { 'qwen2.5-coder-14b.gguf': { alias: 'Coder' } },
    image: { 'z-image-turbo': { rank: -2 } },
  })
  assert.equal(sanitizeModelPrefs('not an object'), undefined)
  assert.equal(sanitizeModelPrefs({ chat: { 'a.gguf': { alias: '' } } }), undefined)
})

test('model prefs survive a store round-trip; malformed prefs never block loading', () => {
  fs.writeFileSync(
    path.join(tmp, 'store.json'),
    JSON.stringify({
      settings: {
        model: 'qwen3-14b.gguf',
        modelPrefs: { chat: { 'qwen3-14b.gguf': { alias: 'Denker', rank: 1 } }, code: 'GARBAGE' },
      },
      folders: [],
      chats: [],
    }),
  )
  load()
  assert.deepEqual(settings().modelPrefs, { chat: { 'qwen3-14b.gguf': { alias: 'Denker', rank: 1 } } })
})
