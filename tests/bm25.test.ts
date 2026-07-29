import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Bm25Index, tokenizeForSearch } from '../server/bm25'

test('tokenizeForSearch indexes identifiers whole and as parts', () => {
  const tokens = tokenizeForSearch('SC-PWR-0123')
  for (const expected of ['sc-pwr-0123', 'sc', 'pwr', '0123']) {
    assert.ok(tokens.includes(expected), `missing token ${expected} in ${JSON.stringify(tokens)}`)
  }
})

test('tokenizeForSearch keeps ampersand identifiers whole', () => {
  const tokens = tokenizeForSearch('TT&C link budget')
  assert.ok(tokens.includes('tt&c'))
  assert.ok(tokens.includes('tt'))
  assert.ok(tokens.includes('link'))
  assert.ok(tokens.includes('budget'))
})

test('tokenizeForSearch splits plain prose sanely', () => {
  const tokens = tokenizeForSearch('The power subsystem shall provide 28 V.')
  assert.deepEqual(tokens, ['the', 'power', 'subsystem', 'shall', 'provide', '28'])
})

test('tokenizeForSearch drops short junk but keeps digit runs', () => {
  const tokens = tokenizeForSearch('a b, 5 (see 42) ok')
  assert.deepEqual(tokens, ['5', 'see', '42', 'ok'])
})

test('tokenizeForSearch treats unicode letters as letters', () => {
  const tokens = tokenizeForSearch('Solargenerator-Überprüfung')
  assert.ok(tokens.includes('solargenerator-überprüfung'))
  assert.ok(tokens.includes('überprüfung'))
})

const prose = [
  'the thermal control subsystem maintains component temperatures within limits',
  'solar array output degrades over the mission lifetime due to radiation',
  'the propulsion module provides delta v for orbit maintenance',
  'telemetry frames are downlinked during ground station passes',
  'the onboard computer schedules payload operations autonomously',
  'requirement SC-THM-0007 covers radiator sizing margins',
  'battery cells are balanced by the power conditioning unit',
  'structural loads during launch drive the panel thickness',
]

test('exact identifier query ranks its chunk first among prose', () => {
  const index = new Bm25Index()
  prose.forEach((text, i) => index.add('handbook', i, text))
  index.add('reqs', 4, 'requirement SC-PWR-0123 limits battery depth of discharge')
  const hits = index.search('SC-PWR-0123', 5)
  assert.ok(hits.length > 0)
  assert.equal(hits[0].docKey, 'reqs')
  assert.equal(hits[0].chunkIdx, 4)
})

test('chunk containing both query terms outranks single-term chunks', () => {
  const index = new Bm25Index()
  index.add('doc', 0, 'battery discharge behaviour during eclipse')
  index.add('doc', 1, 'battery cell balancing hardware description')
  index.add('doc', 2, 'valve discharge test procedure summary')
  index.add('doc', 3, 'thruster alignment measurement campaign results')
  const hits = index.search('battery discharge', 4)
  assert.equal(hits[0].chunkIdx, 0)
})

test('rare term outranks common term', () => {
  const index = new Bm25Index()
  index.add('doc', 0, 'aocs momentum management strategy')
  for (let i = 1; i <= 8; i++) {
    index.add('doc', i, `power distribution harness note ${i}`)
  }
  const hits = index.search('aocs power', 9)
  assert.equal(hits[0].chunkIdx, 0)
  assert.ok(hits[0].score > hits[1].score)
})

test('remove drops a document from results and size', () => {
  const index = new Bm25Index()
  index.add('old', 0, 'reaction wheel friction data')
  index.add('old', 1, 'reaction wheel bearing temperature')
  index.add('new', 0, 'reaction wheel commissioning report')
  assert.equal(index.size, 3)
  index.remove('old')
  assert.equal(index.size, 1)
  const hits = index.search('reaction wheel', 10)
  assert.deepEqual(
    hits.map((h) => h.docKey),
    ['new'],
  )
})

test('topK limits the result count', () => {
  const index = new Bm25Index()
  for (let i = 0; i < 5; i++) index.add('doc', i, `antenna gain pattern ${i}`)
  assert.equal(index.search('antenna', 3).length, 3)
  assert.equal(index.search('antenna', 10).length, 5)
})

test('empty query returns no hits', () => {
  const index = new Bm25Index()
  index.add('doc', 0, 'downlink margin analysis')
  assert.deepEqual(index.search('', 5), [])
  assert.deepEqual(index.search('  ., !', 5), [])
})

test('search on an empty index returns no hits', () => {
  const index = new Bm25Index()
  assert.deepEqual(index.search('power', 5), [])
})

test('search is deterministic with a stable tie-break', () => {
  const index = new Bm25Index()
  // identical chunks inserted out of (docKey, chunkIdx) order
  index.add('b-doc', 1, 'telemetry frame format')
  index.add('a-doc', 0, 'telemetry frame format')
  index.add('b-doc', 0, 'telemetry frame format')
  const first = index.search('telemetry', 10)
  const second = index.search('telemetry', 10)
  assert.deepEqual(first, second)
  assert.deepEqual(
    first.map((h) => [h.docKey, h.chunkIdx]),
    [
      ['a-doc', 0],
      ['b-doc', 0],
      ['b-doc', 1],
    ],
  )
})
