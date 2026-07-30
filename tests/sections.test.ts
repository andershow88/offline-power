import { test } from 'node:test'
import assert from 'node:assert/strict'
import { migrateSections, type StoredChat } from '../server/store'
import type { Folder } from '../shared/types'

const chat = (over: Partial<StoredChat & { kind?: string }>): StoredChat & { kind?: string } =>
  ({
    id: 'c1',
    title: 't',
    folderId: null,
    createdAt: 1,
    updatedAt: 1,
    documents: [],
    messages: [],
    ...over,
  }) as StoredChat & { kind?: string }

test('pre-section chats split by content: documents → docs, plain talk → chat', () => {
  const withDoc = chat({ documents: [{ id: 'd', name: 'a.pdf', chars: 1, truncated: false, uploadedAt: 1 }] })
  const plain = chat({})
  migrateSections([withDoc, plain], [])
  assert.equal(withDoc.section, 'docs')
  assert.equal(plain.section, 'chat')
})

test('legacy kind:code chats land in code and the kind field is dropped', () => {
  const legacy = chat({ kind: 'code', codeFolder: '/tmp/x' })
  migrateSections([legacy], [])
  assert.equal(legacy.section, 'code')
  assert.equal('kind' in legacy, false)
})

test('an explicit section always wins over content heuristics', () => {
  const c = chat({ section: 'chat', documents: [{ id: 'd', name: 'a.pdf', chars: 1, truncated: false, uploadedAt: 1 }] })
  migrateSections([c], [])
  assert.equal(c.section, 'chat')
})

test('pre-section folders land in docs; sectioned folders stay put', () => {
  const legacy = { id: 'f1', name: 'Alt', createdAt: 1 } as Folder
  const codeF = { id: 'f2', name: 'Neu', createdAt: 1, section: 'code' } as Folder
  migrateSections([], [legacy, codeF])
  assert.equal(legacy.section, 'docs')
  assert.equal(codeF.section, 'code')
})

test('garbage section values are normalized, not kept', () => {
  const c = chat({ section: 'images' as never })
  migrateSections([c], [])
  assert.equal(c.section, 'chat')
})
