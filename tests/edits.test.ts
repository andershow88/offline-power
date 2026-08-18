import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

// isolate DATA_DIR before server modules are imported (store reads env at load time)
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-edits-'))
process.env.STORE_DIR = tmp

const { parseEditBlocks } = await import('../shared/edits')
const { applyProposedEdits, replaceOnce, resolveInRoot, revertBackup, BACKUPS_DIR } = await import('../server/edits')

// ---------- parseEditBlocks ----------

test('a clean edit block with surrounding prose parses', () => {
  const text = [
    'I would change the validation like this:',
    '',
    '```edit src/auth.ts',
    '<<<<<<< SEARCH',
    'return password.length >= 12',
    '=======',
    'return password.length >= 16',
    '>>>>>>> REPLACE',
    '```',
    '',
    'That tightens the minimum length.',
  ].join('\n')
  const edits = parseEditBlocks(text)
  assert.equal(edits.length, 1)
  assert.deepEqual(edits[0], {
    kind: 'edit',
    rel: 'src/auth.ts',
    search: 'return password.length >= 12',
    replace: 'return password.length >= 16',
  })
})

test('create blocks capture the whole body; quoted paths are cleaned', () => {
  const text = ['```create "src/new file.ts"', 'export const a = 1', '', 'export const b = 2', '```'].join('\n')
  const edits = parseEditBlocks(text)
  assert.equal(edits.length, 1)
  assert.equal(edits[0].kind, 'create')
  assert.equal(edits[0].rel, 'src/new file.ts')
  assert.equal(edits[0].content, 'export const a = 1\n\nexport const b = 2')
})

test('multiple blocks parse in order; ordinary code fences are ignored', () => {
  const text = [
    '```ts',
    'const example = true',
    '```',
    '```edit a.ts',
    '<<<<<<< SEARCH',
    'x',
    '=======',
    'y',
    '>>>>>>> REPLACE',
    '```',
    '```create b.ts',
    'content',
    '```',
  ].join('\n')
  const edits = parseEditBlocks(text)
  assert.deepEqual(
    edits.map((e) => [e.kind, e.rel]),
    [
      ['edit', 'a.ts'],
      ['create', 'b.ts'],
    ],
  )
})

test('malformed blocks are skipped, never guessed at', () => {
  // missing REPLACE marker
  const broken1 = ['```edit a.ts', '<<<<<<< SEARCH', 'x', '=======', 'y', '```'].join('\n')
  assert.equal(parseEditBlocks(broken1).length, 0)
  // markers in the wrong order
  const broken2 = ['```edit a.ts', '=======', 'x', '<<<<<<< SEARCH', 'y', '>>>>>>> REPLACE', '```'].join('\n')
  assert.equal(parseEditBlocks(broken2).length, 0)
  // unclosed fence
  const broken3 = ['```edit a.ts', '<<<<<<< SEARCH', 'x', '=======', 'y', '>>>>>>> REPLACE'].join('\n')
  assert.equal(parseEditBlocks(broken3).length, 0)
  // empty SEARCH could never match exactly once
  const broken4 = ['```edit a.ts', '<<<<<<< SEARCH', '', '=======', 'y', '>>>>>>> REPLACE', '```'].join('\n')
  assert.equal(parseEditBlocks(broken4).length, 0)
  // plain text has no edits
  assert.equal(parseEditBlocks('just an answer with no blocks').length, 0)
})

// ---------- replaceOnce ----------

test('replaceOnce: exact single match replaces; multiple matches refuse', () => {
  const one = replaceOnce('a\nNEEDLE\nb', 'NEEDLE', 'X')
  assert.ok(one.ok && one.next === 'a\nX\nb')
  const many = replaceOnce('NEEDLE\nNEEDLE', 'NEEDLE', 'X')
  assert.ok(!many.ok && /more than once/.test(many.reason))
  const none = replaceOnce('abc', 'NEEDLE', 'X')
  assert.ok(!none.ok && /not found/.test(none.reason))
})

test('replaceOnce: whitespace-drifted match still lands, exactly once', () => {
  const content = 'function a() {\n    return 1\n}\n'
  const drifted = replaceOnce(content, 'function a() {\n  return 1\n}', 'function a() {\n  return 2\n}')
  assert.ok(drifted.ok)
  assert.ok(drifted.ok && drifted.next.includes('return 2'))
})

// ---------- resolveInRoot ----------

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-editroot-'))
fs.mkdirSync(path.join(root, 'src'))
fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const x = 1\nconst y = 2\n')

test('resolveInRoot allows project paths, refuses escapes and forbidden dirs', () => {
  assert.ok(resolveInRoot(root, 'src/a.ts')?.endsWith('src/a.ts'))
  assert.ok(resolveInRoot(root, 'src/brand-new.ts')) // may not exist yet
  assert.equal(resolveInRoot(root, '../outside.ts'), null)
  assert.equal(resolveInRoot(root, '/etc/passwd'), null)
  assert.equal(resolveInRoot(root, 'src/../../outside.ts'), null)
  assert.equal(resolveInRoot(root, '.git/hooks/pre-commit'), null)
  assert.equal(resolveInRoot(root, 'node_modules/pkg/index.js'), null)
  assert.equal(resolveInRoot(root, 'src\\a.ts'), null)
  assert.equal(resolveInRoot(root, ''), null)
})

test('resolveInRoot refuses paths through a symlink that leaves the project', () => {
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-outside-'))
  fs.symlinkSync(outside, path.join(root, 'link'))
  assert.equal(resolveInRoot(root, 'link/escape.ts'), null)
})

// ---------- apply + revert roundtrip ----------

test('apply edits + create, then revert restores the original state', () => {
  const before = fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8')
  const { backupId, results } = applyProposedEdits(root, 'chat-1', [
    { kind: 'edit', rel: 'src/a.ts', search: 'const x = 1', replace: 'const x = 42' },
    { kind: 'create', rel: 'src/fresh.ts', content: 'export const fresh = true\n' },
  ])
  assert.deepEqual(
    results.map((r) => r.status),
    ['applied', 'applied'],
  )
  assert.ok(fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8').includes('const x = 42'))
  assert.ok(fs.existsSync(path.join(root, 'src', 'fresh.ts')))
  // backup captured the original
  assert.ok(fs.existsSync(path.join(BACKUPS_DIR, 'chat-1', backupId, 'src', 'a.ts')))

  const outcome = revertBackup('chat-1', backupId)
  assert.equal(outcome.restored, 2)
  assert.equal(fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8'), before)
  assert.equal(fs.existsSync(path.join(root, 'src', 'fresh.ts')), false)
})

test('per-edit failure: stale search fails that edit, the rest still applies', () => {
  const { results } = applyProposedEdits(root, 'chat-1', [
    { kind: 'edit', rel: 'src/a.ts', search: 'this text is not in the file', replace: 'x' },
    { kind: 'edit', rel: 'src/a.ts', search: 'const y = 2', replace: 'const y = 3' },
    { kind: 'edit', rel: '../escape.ts', search: 'a', replace: 'b' },
  ])
  assert.equal(results[0].status, 'failed')
  assert.match(results[0].reason ?? '', /not found/)
  assert.equal(results[1].status, 'applied')
  assert.equal(results[2].status, 'failed')
  assert.match(results[2].reason ?? '', /outside the project/)
  assert.ok(fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8').includes('const y = 3'))
})

test('create refuses to overwrite unless explicitly allowed', () => {
  const refused = applyProposedEdits(root, 'chat-1', [{ kind: 'create', rel: 'src/a.ts', content: 'clobber' }])
  assert.equal(refused.results[0].status, 'failed')
  assert.match(refused.results[0].reason ?? '', /already exists/)
  const allowed = applyProposedEdits(root, 'chat-1', [{ kind: 'create', rel: 'src/a.ts', content: 'clobber' }], new Set([0]))
  assert.equal(allowed.results[0].status, 'applied')
  // restore for any later assertions
  revertBackup('chat-1', allowed.backupId)
  assert.ok(fs.readFileSync(path.join(root, 'src', 'a.ts'), 'utf8').includes('const y'))
})

test('revert refuses unknown or foreign backups', () => {
  assert.throws(() => revertBackup('chat-1', '0'), /no longer exists/)
  assert.throws(() => revertBackup('chat-1', '../../../etc'), /Unknown backup/)
  assert.throws(() => revertBackup('other-chat', 'x'), /Unknown backup/)
})

// ---------- executable-bit preservation (review M-03) ----------

test('editing a 0755 script keeps content AND the executable bit; revert restores both', () => {
  const script = path.join(root, 'src', 'run.sh')
  fs.writeFileSync(script, '#!/bin/sh\necho old\n', { mode: 0o755 })
  const { backupId, results } = applyProposedEdits(root, 'chat-mode', [
    { kind: 'edit', rel: 'src/run.sh', search: 'echo old', replace: 'echo new' },
  ])
  assert.equal(results[0].status, 'applied')
  assert.ok(fs.readFileSync(script, 'utf8').includes('echo new'))
  assert.equal(fs.statSync(script).mode & 0o111, 0o111, 'executable bit must survive the edit')

  revertBackup('chat-mode', backupId)
  assert.ok(fs.readFileSync(script, 'utf8').includes('echo old'))
  assert.equal(fs.statSync(script).mode & 0o111, 0o111, 'executable bit must survive the revert')
  fs.rmSync(script)
})

test('overwrite-create keeps the previous file mode', () => {
  const script = path.join(root, 'src', 'tool.sh')
  fs.writeFileSync(script, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const { results } = applyProposedEdits(
    root,
    'chat-mode',
    [{ kind: 'create', rel: 'src/tool.sh', content: '#!/bin/sh\nexit 1\n' }],
    new Set([0]),
  )
  assert.equal(results[0].status, 'applied')
  assert.equal(fs.statSync(script).mode & 0o111, 0o111)
  fs.rmSync(script)
})

// ---------- backup lifecycle (review M-04) ----------

test('removeChatBackups deletes the chat backup tree and refuses path-like ids', async () => {
  const { removeChatBackups } = await import('../server/edits')
  applyProposedEdits(root, 'chat-gone', [{ kind: 'edit', rel: 'src/a.ts', search: 'const x = 1', replace: 'const x = 2' }])
  const dir = path.join(BACKUPS_DIR, 'chat-gone')
  assert.ok(fs.existsSync(dir))
  removeChatBackups('chat-gone')
  assert.equal(fs.existsSync(dir), false)
  // restore the fixture file content for any later assertions
  fs.writeFileSync(path.join(root, 'src', 'a.ts'), 'const x = 1\nconst y = 2\n')
  // a malicious id must not delete outside the backups dir
  removeChatBackups('../outside')
  assert.ok(fs.existsSync(BACKUPS_DIR))
})
