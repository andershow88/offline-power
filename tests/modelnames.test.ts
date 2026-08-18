import { test } from 'node:test'
import assert from 'node:assert/strict'
import { modelAlias, modelLabel, setModelPrefs, sortModelsByRank, stripGguf } from '../src/lib/modelNames'

test('modelLabel: alias wins, technical name (without .gguf) is the fallback', () => {
  setModelPrefs({ chat: { 'qwen3-14b.gguf': { alias: 'Der Gründliche' } } })
  assert.equal(modelLabel('chat', 'qwen3-14b.gguf'), 'Der Gründliche')
  assert.equal(modelLabel('chat', 'llama3.2-3b.gguf'), 'llama3.2-3b')
  // categories stay separate: a chat alias never leaks into code
  assert.equal(modelLabel('code', 'qwen3-14b.gguf'), 'qwen3-14b')
  // mixed contexts (in-memory line) may check several pools
  assert.equal(modelLabel(['code', 'chat'], 'qwen3-14b.gguf'), 'Der Gründliche')
  // explicit fallback (image models show their display name)
  assert.equal(modelLabel('image', 'z-image-turbo', 'z-image-turbo'), 'z-image-turbo')
})

test('whitespace-only aliases do not count; technical id is never modified', () => {
  setModelPrefs({ chat: { 'a.gguf': { alias: '   ' } } })
  assert.equal(modelAlias('chat', 'a.gguf'), undefined)
  assert.equal(modelLabel('chat', 'a.gguf'), 'a')
  assert.equal(stripGguf('Name.GGUF'), 'Name')
})

test('sortModelsByRank: lower first, unranked keep the existing order after ranked ones', () => {
  setModelPrefs({
    chat: { 'c.gguf': { rank: 1 }, 'a.gguf': { rank: 5 }, 'd.gguf': { rank: 1 } },
  })
  // c and d share rank 1 → their delivered order decides (c before d here)
  assert.deepEqual(sortModelsByRank('chat', ['a.gguf', 'b.gguf', 'c.gguf', 'd.gguf', 'e.gguf']), [
    'c.gguf',
    'd.gguf',
    'a.gguf',
    'b.gguf',
    'e.gguf',
  ])
  setModelPrefs(undefined)
  assert.deepEqual(sortModelsByRank('chat', ['b.gguf', 'a.gguf']), ['b.gguf', 'a.gguf'])
})
