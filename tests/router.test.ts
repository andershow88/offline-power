import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideRoute, isComparison } from '../server/router'

const docNames = ['nasa_systems_engineering_handbook_0.pdf', 'ConOps_Rev_B.pdf']
const withDocs = { hasDocs: true, hasHistory: true, docNames }
const noHistory = { hasDocs: true, hasHistory: false, docNames }

test('no documents → chat, never retrieval', () => {
  const d = decideRoute({ question: 'What does the document say about power?', hasDocs: false, hasHistory: false, docNames: [] })
  assert.equal(d.route, 'chat')
  assert.equal(d.reason, 'no-documents')
})

test('plain question in a doc chat defaults to retrieval', () => {
  const d = decideRoute({ question: 'What is a Technical Performance Measure?', ...noHistory })
  assert.equal(d.route, 'retrieve')
})

test('document nouns force retrieval', () => {
  for (const q of [
    'Summarize the document',
    'What does page 12 say?',
    'Quote section 4.3.2',
    'Search the manual for launch mass',
    'According to the handbook, what are TPMs?',
  ]) {
    assert.equal(decideRoute({ question: q, ...withDocs }).route, 'retrieve', q)
  }
})

test('mentioning an attached document by name forces retrieval', () => {
  const d = decideRoute({ question: 'what does nasa_systems_engineering say about margins', ...withDocs })
  assert.equal(d.route, 'retrieve')
  assert.equal(d.reason, 'doc-reference')
})

test('follow-up writing tasks skip retrieval', () => {
  for (const q of [
    'Write an email based on that answer',
    'Summarize your last answer in three bullets',
    'Make it shorter',
    'Rewrite this in a formal tone',
    'Turn that into an action list',
    'Translate your previous response to German',
  ]) {
    const d = decideRoute({ question: q, ...withDocs })
    assert.equal(d.route, 'chat', q)
    assert.equal(d.reason, 'follow-up-task', q)
  }
})

test('transform verbs with a document noun still retrieve', () => {
  const d = decideRoute({ question: 'Summarize the document in five bullets', ...withDocs })
  assert.equal(d.route, 'retrieve')
})

test('explicit ignore wins over everything', () => {
  const d = decideRoute({ question: 'Ignoring the documents, what is a good subject line?', ...withDocs })
  assert.equal(d.route, 'chat')
  assert.equal(d.reason, 'explicit-ignore')
})

test('first message in a doc chat with a transform verb retrieves (no history to transform)', () => {
  const d = decideRoute({ question: 'Create a summary', ...noHistory })
  assert.equal(d.route, 'retrieve')
})

test('deterministic', () => {
  const q = { question: 'Write an email about that', ...withDocs }
  assert.deepEqual(decideRoute(q), decideRoute(q))
})

// regressions from the adversarial review: bare "without/skip/forget" inside a
// spec question must NOT suppress retrieval
test('review: ignore-words inside document questions still retrieve', () => {
  for (const q of [
    'According to the manual, can the pump run without coolant?',
    'Can I skip step 3 according to the installation guide?',
    'I forget, what does section 3 say about grounding?',
  ]) {
    assert.equal(decideRoute({ question: q, ...withDocs }).route, 'retrieve', q)
  }
})

test('review: targeted ignore phrasings still work', () => {
  for (const q of ['Without the documents, what would you suggest?', "Don't search the files, just chat"]) {
    assert.equal(decideRoute({ question: q, ...withDocs }).route, 'chat', q)
  }
})

// H-02: naming a document restricts the search to it
test('review H-02: named document is returned as the search target', () => {
  const d = decideRoute({ question: 'What does nasa_systems_engineering say about margins?', ...withDocs })
  assert.equal(d.route, 'retrieve')
  assert.deepEqual(d.matchedDocs, ['nasa_systems_engineering_handbook_0.pdf'])
})

test('review H-02: unnamed doc questions target nothing specific', () => {
  const d = decideRoute({ question: 'What are the power margins?', ...withDocs })
  assert.deepEqual(d.matchedDocs, [])
})

test('review H-02: comparison detection', () => {
  assert.ok(isComparison('Compare the two reports'))
  assert.ok(isComparison('What are the differences between them?'))
  assert.ok(!isComparison('What is the launch mass?'))
})

// M-01: smalltalk in a document chat stays normal conversation
test('review M-01: smalltalk routes to chat despite attached docs', () => {
  for (const q of ['How are you?', 'Tell me a joke', 'What is 2 + 2?', 'Who are you?', 'Thanks!']) {
    const d = decideRoute({ question: q, ...withDocs })
    assert.equal(d.route, 'chat', q)
    assert.equal(d.reason, 'smalltalk', q)
  }
})

test('review M-01: doc-flavored phrasings still retrieve', () => {
  for (const q of ['How are the requirements structured in the document?', 'What does the manual say about jokes?']) {
    assert.equal(decideRoute({ question: q, ...withDocs }).route, 'retrieve', q)
  }
})

// regression: bare imperatives ask for document content — they must retrieve
test('review: imperative document requests retrieve despite history', () => {
  for (const q of [
    'List the operating temperature limits',
    'Summarize the safety requirements for battery storage',
    'Translate the warranty terms into German',
  ]) {
    assert.equal(decideRoute({ question: q, ...withDocs }).route, 'retrieve', q)
  }
})

test('Chat section forces chat even with documents attached (mode-chat)', () => {
  const d = decideRoute({ question: 'Summarize the document on page 3', ...withDocs, forceChat: true })
  assert.equal(d.route, 'chat')
  assert.equal(d.reason, 'mode-chat')
  assert.deepEqual(d.matchedDocs, [])
})

test('forceChat false behaves exactly like before', () => {
  const d = decideRoute({ question: 'Summarize the document', ...withDocs, forceChat: false })
  assert.equal(d.route, 'retrieve')
})


// ---------- German comparison detection (review M-09) ----------

test('isComparison recognizes German comparison wording', async () => {
  const { isComparison } = await import('../server/router')
  for (const q of [
    'Vergleiche die Dokumente — was sind die wichtigsten Unterschiede?',
    'Worin unterscheiden sich die beiden Verträge?',
    'Was ist der Unterschied bei den Wartungskosten?',
    'Mach eine Gegenüberstellung der Angebote',
    'compare the two reports',
  ]) {
    assert.equal(isComparison(q), true, q)
  }
  for (const q of ['Fasse das Dokument zusammen', 'What is the warranty period?']) {
    assert.equal(isComparison(q), false, q)
  }
})
