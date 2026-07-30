import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aggregateRange, type DayStats } from '../server/stats'

const day = (questions: number, perDoc: Record<string, number> = {}, over: Partial<DayStats> = {}): DayStats => ({
  questions,
  retrievals: over.retrievals ?? questions,
  chatOnly: over.chatOnly ?? 0,
  errors: over.errors ?? 0,
  ttftMsSum: over.ttftMsSum ?? questions * 5000,
  totalMsSum: over.totalMsSum ?? questions * 15000,
  perDoc,
})

const sample: Record<string, DayStats> = {
  '2026-07-20': day(4, { 'a.pdf': 4 }),
  '2026-07-25': day(6, { 'a.pdf': 2, 'b.pdf': 4 }),
  '2026-07-27': day(10, { 'b.pdf': 10 }, { errors: 1, chatOnly: 3, retrievals: 7 }),
}

test('all-time aggregate sums everything', () => {
  const a = aggregateRange(sample)
  assert.equal(a.questions, 20)
  assert.equal(a.errors, 1)
  assert.equal(a.avgTtftMs, 5000)
  assert.equal(a.daily.length, 3)
})

test('date range filters inclusively', () => {
  const a = aggregateRange(sample, '2026-07-25', '2026-07-27')
  assert.equal(a.questions, 16)
  assert.deepEqual(a.daily.map((d) => d.day), ['2026-07-25', '2026-07-27'])
})

test('from-only and to-only ranges work', () => {
  assert.equal(aggregateRange(sample, '2026-07-26').questions, 10)
  assert.equal(aggregateRange(sample, undefined, '2026-07-20').questions, 4)
})

test('per-document counts merge across days and sort by usage', () => {
  const a = aggregateRange(sample)
  assert.deepEqual(a.perDoc[0], { name: 'b.pdf', questions: 14 })
  assert.deepEqual(a.perDoc[1], { name: 'a.pdf', questions: 6 })
})

test('empty range yields zeros, no division by zero', () => {
  const a = aggregateRange(sample, '2030-01-01')
  assert.equal(a.questions, 0)
  assert.equal(a.avgTtftMs, 0)
  assert.deepEqual(a.perDoc, [])
})

test('image counters aggregate and average; days without them count as zero', () => {
  const withImages: Record<string, DayStats> = {
    '2026-07-20': day(4), // pre-images day: fields absent
    '2026-07-28': { ...day(2), images: 3, imageMsSum: 180_000 },
    '2026-07-30': { ...day(1), images: 1, imageMsSum: 40_000 },
  }
  const a = aggregateRange(withImages)
  assert.equal(a.images, 4)
  assert.equal(a.avgImageMs, 55_000)
  const empty = aggregateRange(withImages, '2026-07-19', '2026-07-21')
  assert.equal(empty.images, 0)
  assert.equal(empty.avgImageMs, 0)
})
