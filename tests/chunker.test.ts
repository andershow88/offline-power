import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chunkPages } from '../server/chunker'
import type { Chunk } from '../server/chunker'

/** Cheap deterministic token counter: ~4 characters per token. */
const countTokens = (t: string): number => Math.ceil(t.length / 4)

const TARGET = 350
const MAX_TOKENS = Math.ceil(TARGET * 1.2)

/** Paragraphs of ~255 chars, each ending in the marker word PARA_END. */
function makeParagraphs(count: number, tag = 'Paragraph'): string {
  const filler = 'lorem ipsum dolor sit amet consectetur adipiscing elit sed do eiusmod tempor '.repeat(3)
  const paragraphs: string[] = []
  for (let i = 1; i <= count; i++) paragraphs.push(`${tag} ${i} ${filler}PARA_END.`)
  return paragraphs.join('\n\n')
}

function assertWellFormed(chunks: Chunk[]): void {
  for (const c of chunks) {
    assert.ok(c.text.trim().length > 0, 'chunk text must not be empty')
    assert.ok(c.tokens > 0, 'chunk token count must be positive')
    assert.ok(c.page >= 1)
    assert.ok(c.pageEnd >= c.page)
  }
}

test('empty pages array yields no chunks', () => {
  assert.deepEqual(chunkPages([], countTokens), [])
})

test('whitespace-only pages yield no chunks', () => {
  assert.deepEqual(chunkPages([' ', '\n\n', '\t'], countTokens), [])
})

test('one short page yields exactly one chunk', () => {
  const chunks = chunkPages(['Hello world engineering doc.'], countTokens)
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].page, 1)
  assert.equal(chunks[0].pageEnd, 1)
  assert.equal(chunks[0].text, 'Hello world engineering doc.')
  assert.equal(chunks[0].sectionPath, '')
  assert.equal(chunks[0].tokens, countTokens('Hello world engineering doc.'))
})

test('long page splits into bounded chunks with overlap', () => {
  const page = makeParagraphs(32) // ~8200 chars ≈ 2050 tokens
  const chunks = chunkPages([page], countTokens)
  assert.ok(chunks.length > 1, 'expected multiple chunks')
  assertWellFormed(chunks)
  for (const c of chunks) {
    assert.ok(c.tokens <= MAX_TOKENS, `chunk of ${c.tokens} tokens exceeds ${MAX_TOKENS}`)
  }
  for (let i = 1; i < chunks.length; i++) {
    const head = chunks[i].text.slice(0, 30)
    assert.ok(chunks[i - 1].text.includes(head), `chunk ${i} does not overlap chunk ${i - 1}`)
  }
})

test('cuts fall on paragraph boundaries when one is near the target', () => {
  const chunks = chunkPages([makeParagraphs(12)], countTokens)
  assert.ok(chunks.length >= 2, 'expected multiple chunks')
  for (let i = 0; i < chunks.length - 1; i++) {
    assert.ok(chunks[i].text.endsWith('PARA_END.'), `chunk ${i} was not cut at a paragraph break`)
  }
})

test('chunks record the page range they span', () => {
  const page1 = 'alpha bravo '.repeat(90).slice(0, 1000) // no newlines, no sentence ends
  const page2 = 'charlie delta '.repeat(90).slice(0, 1200)
  const chunks = chunkPages([page1, page2], countTokens)
  assert.equal(chunks.length, 2)
  assert.equal(chunks[0].page, 1, 'first chunk starts on page 1')
  assert.equal(chunks[0].pageEnd, 2, 'first chunk crosses into page 2')
  assert.equal(chunks[1].page, 2, 'second chunk lies fully inside page 2')
  assert.equal(chunks[1].pageEnd, 2)
  assertWellFormed(chunks)
})

test('chunks carry the most recent numbered heading', () => {
  const intro = 'This document describes the spacecraft power subsystem in general terms. '.repeat(3)
  const page1 = `${intro.trim()}\n\n4.3.2 Power Modes\n\n${makeParagraphs(8, 'Power mode detail')}`
  const page2 = `5 Operations\n\n${makeParagraphs(8, 'Operations detail')}`
  const chunks = chunkPages([page1, page2], countTokens)
  assert.ok(chunks.length >= 3, 'expected several chunks')
  assert.equal(chunks[0].sectionPath, '', 'text before any heading has no sectionPath')
  assert.ok(
    chunks.some((c) => c.sectionPath === '4.3.2 Power Modes'),
    'a chunk after the first heading carries it',
  )
  assert.equal(chunks[chunks.length - 1].sectionPath, '5 Operations', 'later heading replaces the earlier one')
  const switched = chunks.findIndex((c) => c.sectionPath === '5 Operations')
  for (let i = switched; i < chunks.length; i++) {
    assert.equal(chunks[i].sectionPath, '5 Operations')
  }
})

test('appendix-style headings like "A.2 Battery Interfaces" are detected', () => {
  const chunks = chunkPages(['A.2 Battery Interfaces\nThe battery bus connects here.'], countTokens)
  assert.equal(chunks.length, 1)
  assert.equal(chunks[0].sectionPath, 'A.2 Battery Interfaces')
})

test('no chunk is empty and all token counts are positive', () => {
  const corpus = [
    chunkPages([makeParagraphs(32)], countTokens),
    chunkPages(['4.3.2 Power Modes\n\n' + makeParagraphs(10), makeParagraphs(10, 'Second page')], countTokens),
    chunkPages(['x'], countTokens),
  ]
  for (const chunks of corpus) assertWellFormed(chunks)
})

test('deterministic: same input produces the same output', () => {
  const pages = [makeParagraphs(10), '5 Operations\n\n' + makeParagraphs(10, 'Ops')]
  assert.deepEqual(chunkPages(pages, countTokens), chunkPages(pages, countTokens))
})
