import { test } from 'node:test'
import assert from 'node:assert/strict'
import { memoryStatus, parseVmStat } from '../server/metrics'

const GB = 1e9

test('vm_stat parsing sums free+inactive+speculative+purgeable pages', () => {
  const sample = [
    'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
    'Pages free:                              100000.',
    'Pages active:                            500000.',
    'Pages inactive:                          200000.',
    'Pages speculative:                        50000.',
    'Pages purgeable:                          25000.',
    'Pages wired down:                        150000.',
  ].join('\n')
  const avail = parseVmStat(sample, 16384)
  assert.equal(avail, (100000 + 200000 + 50000 + 25000) * 16384)
})

test('vm_stat parse returns null on garbage', () => {
  assert.equal(parseVmStat('not vm_stat output', 16384), null)
})

test('7 GB available on a 24 GB machine is HEALTHY, not critical', () => {
  const s = memoryStatus(24 * GB, 7 * GB)
  assert.equal(s.status, 'healthy')
})

test('critical only when genuinely at risk (absolute < 1.5 GB)', () => {
  assert.equal(memoryStatus(24 * GB, 1.2 * GB).status, 'critical')
  // 4 GB available is only 6 % of a 64 GB machine — but operationally fine: attention, not critical
  assert.equal(memoryStatus(64 * GB, 4 * GB).status, 'attention')
  assert.equal(memoryStatus(24 * GB, 1.6 * GB).status, 'attention')
})

test('attention band between 1.5 and 4 GB', () => {
  const s = memoryStatus(24 * GB, 3 * GB)
  assert.equal(s.status, 'attention')
  assert.ok(s.recommendation.length > 10)
})

test('every status carries threshold + explanation + recommendation', () => {
  for (const avail of [0.5 * GB, 3 * GB, 10 * GB]) {
    const s = memoryStatus(24 * GB, avail)
    assert.ok(s.threshold.includes('GB'))
    assert.ok(s.explanation.length > 10)
    assert.ok(s.recommendation.length > 5)
  }
})
