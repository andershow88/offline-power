import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { browseFolders, chunkLines, isCodeFile, isValidFolder, scanFolder, searchCode } from '../server/code'

// ---------- fixture project ----------

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'odp-code-'))
fs.mkdirSync(path.join(root, 'src'), { recursive: true })
fs.mkdirSync(path.join(root, 'node_modules', 'evil'), { recursive: true })
fs.mkdirSync(path.join(root, '.git'), { recursive: true })

fs.writeFileSync(
  path.join(root, 'src', 'auth.ts'),
  [
    'export function validatePassword(password: string): boolean {',
    '  return password.length >= 12',
    '}',
    '',
    'export function hashPassword(password: string): string {',
    "  return 'hashed:' + password",
    '}',
  ].join('\n'),
)
fs.writeFileSync(
  path.join(root, 'src', 'server.ts'),
  ['import { validatePassword } from "./auth"', '', 'export function startServer(port: number) {', '  return port', '}'].join('\n'),
)
fs.writeFileSync(path.join(root, 'README.md'), '# Fixture project\nHandles login and sessions.')
fs.writeFileSync(path.join(root, 'node_modules', 'evil', 'index.js'), 'export const shouldNeverAppear = 1')
fs.writeFileSync(path.join(root, '.git', 'config.ini'), '[core]')
fs.writeFileSync(path.join(root, 'photo.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 1, 2, 3]))
fs.writeFileSync(path.join(root, 'binary.ts'), Buffer.concat([Buffer.from('const x = "'), Buffer.from([0, 1, 2]), Buffer.from('"')]))

// ---------- isCodeFile ----------

test('isCodeFile accepts code/config/docs and rejects the rest', () => {
  for (const good of ['a.ts', 'b.py', 'Makefile', 'Dockerfile', 'x.yml', 'notes.md', 'query.sql']) {
    assert.equal(isCodeFile(good), true, good)
  }
  for (const bad of ['photo.png', 'video.mp4', 'archive.zip', 'model.gguf', 'noextension']) {
    assert.equal(isCodeFile(bad), false, bad)
  }
})

// ---------- chunkLines ----------

test('small files become one chunk with correct line numbers', () => {
  const chunks = chunkLines('a.ts', 'line1\nline2\nline3')
  assert.equal(chunks.length, 1)
  assert.deepEqual([chunks[0].startLine, chunks[0].endLine], [1, 3])
})

test('large files split into overlapping windows covering every line', () => {
  const lines = Array.from({ length: 175 }, (_, i) => `const v${i} = ${i}`)
  const chunks = chunkLines('big.ts', lines.join('\n'))
  assert.ok(chunks.length >= 3)
  assert.equal(chunks[0].startLine, 1)
  assert.equal(chunks[chunks.length - 1].endLine, 175)
  // consecutive chunks overlap so nothing falls through a boundary
  for (let i = 1; i < chunks.length; i++) {
    assert.ok(chunks[i].startLine < chunks[i - 1].endLine, `chunk ${i} must overlap its predecessor`)
  }
})

test('whitespace-only content yields no chunks', () => {
  assert.deepEqual(chunkLines('e.ts', '  \n \n'), [])
})

// ---------- scanFolder ----------

test('scan finds source files and skips node_modules, dot-dirs and binaries', () => {
  const scan = scanFolder(root)
  const rels = scan.files.map((f) => f.rel)
  assert.ok(rels.includes('src/auth.ts'))
  assert.ok(rels.includes('src/server.ts'))
  assert.ok(rels.includes('README.md'))
  assert.equal(rels.some((r) => r.includes('node_modules')), false)
  assert.equal(rels.some((r) => r.includes('.git')), false)
  assert.equal(rels.includes('photo.png'), false)
  assert.equal(rels.includes('binary.ts'), false, 'NUL-containing file must be skipped')
  assert.equal(scan.truncated, false)
})

// ---------- searchCode ----------

test('identifier search finds the defining chunk with file and line labels', () => {
  // hashPassword exists ONLY in auth.ts — the hit must be that file
  const hits = searchCode(root, 'where is hashPassword implemented?', 3)
  assert.ok(hits.length >= 1)
  assert.equal(hits[0].rel, 'src/auth.ts')
  assert.equal(hits[0].startLine, 1)
  assert.ok(hits[0].text.includes('hashPassword'))
  // a cross-file identifier still surfaces both its definition and its usage
  const both = searchCode(root, 'validatePassword', 3).map((h) => h.rel)
  assert.ok(both.includes('src/auth.ts'))
  assert.ok(both.includes('src/server.ts'))
})

// ---------- browse / validate ----------

test('browseFolders lists subdirectories, hides ignored dirs, flags code presence', () => {
  const r = browseFolders(root)
  assert.equal(r.path, path.resolve(root))
  assert.deepEqual(r.dirs, ['src']) // node_modules and .git are hidden
  assert.equal(r.hasCode, true) // README.md counts as readable project text
})

test('browseFolders of src flags hasCode and falls back to home on nonsense', () => {
  const r = browseFolders(path.join(root, 'src'))
  assert.equal(r.hasCode, true)
  const fallback = browseFolders('/definitely/not/existing/path-12345')
  assert.equal(fallback.path, os.homedir())
})

test('isValidFolder accepts directories, rejects files and relative paths', () => {
  assert.equal(isValidFolder(root), true)
  assert.equal(isValidFolder(path.join(root, 'README.md')), false)
  assert.equal(isValidFolder('relative/path'), false)
  assert.equal(isValidFolder(''), false)
})
