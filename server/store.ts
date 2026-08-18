import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import type { Chat, DocMeta, Folder, Message, ModelPrefs, Section, Settings } from '../shared/types'

/**
 * `text` only exists on legacy entries from before the retrieval layer; the
 * startup migration moves it into the library and sets `docId` instead.
 */
export type StoredDoc = DocMeta & { text?: string; docId?: string }

export interface StoredChat extends Omit<Chat, 'documents'> {
  documents: StoredDoc[]
}

interface StoreData {
  settings: Settings
  folders: Folder[]
  chats: StoredChat[]
}

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
// In the packaged Electron app, STORE_DIR points at the per-user data directory.
export const DATA_DIR = process.env.STORE_DIR ? path.resolve(process.env.STORE_DIR) : path.join(ROOT, 'data')
const FILE = path.join(DATA_DIR, 'store.json')

// Default for FRESH installs only — an existing store's saved model choice wins.
// Smallest capable model, so the app works on 8 GB Windows machines out of the box.
const DEFAULT_MODEL = 'qwen3-1.7b-param.gguf'
// Code section default: the smaller of the two coder models (models/coding/).
const DEFAULT_CODE_MODEL = 'qwen2.5-coder-14b.gguf'

let data: StoreData = { settings: { model: DEFAULT_MODEL, codeModel: DEFAULT_CODE_MODEL }, folders: [], chats: [] }

export function load(): void {
  if (!fs.existsSync(FILE)) return

  let text: string
  try {
    text = fs.readFileSync(FILE, 'utf8')
  } catch (e) {
    // The file may be fine and merely unreadable right now (permissions, locks).
    // Leave it exactly as it is — AND refuse to save, otherwise the next write
    // would replace a possibly-healthy library with this empty session.
    readFailed = true
    console.error('[store] could not open store.json — running read-only on an empty library, the file was left untouched:', e)
    return
  }

  let raw: Partial<StoreData>
  try {
    raw = JSON.parse(text) as Partial<StoreData>
  } catch (e) {
    // Damaged content is the ONLY case that gets quarantined: set it aside so the
    // next save cannot overwrite it and it stays recoverable by hand. Anything
    // after this point must not rename the file — a migration bug would otherwise
    // move a healthy library aside on every single launch.
    let quarantined = ''
    try {
      quarantined = `${FILE}.corrupt-${new Date().toISOString().replace(/[:.]/g, '-')}`
      fs.renameSync(FILE, quarantined)
    } catch {
      quarantined = ''
    }
    console.error(
      `[store] store.json is damaged, starting with an empty library.${
        quarantined ? ` The damaged file was kept as ${quarantined} — its readable part can be recovered.` : ''
      }`,
      e,
    )
    return
  }

  const chats = (Array.isArray(raw.chats) ? raw.chats : []) as unknown as Array<
    StoredChat & { document?: (Omit<StoredDoc, 'id'> & { id?: string }) | null }
  >
  // migrate the old single-document shape (chat.document) to chat.documents[]
  for (const c of chats) {
    if (!Array.isArray(c.documents)) c.documents = []
    if (c.document) {
      c.documents.push({ ...c.document, id: c.document.id ?? randomUUID() } as StoredDoc)
    }
    delete c.document
  }
  const folders = (Array.isArray(raw.folders) ? raw.folders : []) as Folder[]
  migrateSections(chats, folders)

  // Tolerate a hand-edited or foreign settings block, and migrate Ollama-era
  // model tags (e.g. "qwen3:14b") to .gguf file names.
  const storedModel = (raw.settings as Settings | undefined)?.model
  const model =
    typeof storedModel === 'string' && storedModel.toLowerCase().endsWith('.gguf') ? storedModel : DEFAULT_MODEL
  // the code model must survive a restart too (review M-01)
  const storedCodeModel = (raw.settings as Settings | undefined)?.codeModel
  const codeModel =
    typeof storedCodeModel === 'string' && storedCodeModel.toLowerCase().endsWith('.gguf') ? storedCodeModel : undefined

  // aliases/ranks are presentation-only prefs — carry them across restarts,
  // dropping anything malformed so an edited store can never block startup
  const modelPrefs = sanitizeModelPrefs((raw.settings as Settings | undefined)?.modelPrefs)

  data = { settings: { model, ...(codeModel ? { codeModel } : {}), ...(modelPrefs ? { modelPrefs } : {}) }, folders, chats }
}

/**
 * Validate model display preferences from disk or the API. Unknown categories,
 * non-string aliases, non-finite ranks and empty entries are dropped; aliases
 * are trimmed and capped. Returns undefined when nothing valid remains.
 * Exported for tests.
 */
export function sanitizeModelPrefs(raw: unknown): ModelPrefs | undefined {
  if (!raw || typeof raw !== 'object') return undefined
  const out: ModelPrefs = {}
  for (const cat of ['chat', 'code', 'image'] as const) {
    const group = (raw as Record<string, unknown>)[cat]
    if (!group || typeof group !== 'object') continue
    const clean: Record<string, { alias?: string; rank?: number }> = {}
    for (const [name, pref] of Object.entries(group as Record<string, unknown>)) {
      if (!name || name.length > 200 || !pref || typeof pref !== 'object') continue
      const entry: { alias?: string; rank?: number } = {}
      const alias = (pref as { alias?: unknown }).alias
      if (typeof alias === 'string' && alias.trim()) entry.alias = alias.trim().slice(0, 60)
      const rank = (pref as { rank?: unknown }).rank
      if (typeof rank === 'number' && Number.isFinite(rank)) {
        entry.rank = Math.max(-9999, Math.min(9999, Math.round(rank)))
      }
      if (entry.alias !== undefined || entry.rank !== undefined) clean[name] = entry
    }
    if (Object.keys(clean).length > 0) out[cat] = clean
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * One-time section migration for stores written before the app split into
 * sections. Pure and exported for tests. Rules: an explicit section wins;
 * legacy `kind: 'code'` → code; chats with documents → docs; plain
 * conversations → chat. Pre-section folders were created around document
 * work, so they land in docs.
 */
export function migrateSections(
  chats: Array<StoredChat & { kind?: string }>,
  folders: Array<Folder & { section?: string }>,
): void {
  const valid = new Set(['chat', 'docs', 'code'])
  for (const c of chats) {
    if (!valid.has(c.section as string)) {
      c.section = c.kind === 'code' ? 'code' : c.documents.length > 0 ? 'docs' : 'chat'
    }
    delete c.kind
  }
  for (const f of folders) {
    if (!valid.has(f.section as string)) f.section = 'docs'
  }
}

let timer: NodeJS.Timeout | null = null
let readFailed = false
let warnedReadOnly = false
// last persistence failure — surfaced through /api/health so the UI can warn
// instead of silently losing chats (review M-05); a one-shot retry re-arms
let lastSaveError: string | null = null
let retryTimer: NodeJS.Timeout | null = null

export function saveHealth(): { ok: boolean; error: string | null } {
  return { ok: lastSaveError === null, error: lastSaveError }
}

export function save(): void {
  if (timer) return
  timer = setTimeout(flush, 250)
}

export function flush(): void {
  if (timer) {
    clearTimeout(timer)
    timer = null
  }
  if (readFailed) {
    if (!warnedReadOnly) {
      warnedReadOnly = true
      console.error('[store] NOT saving: store.json could not be read at startup and will not be overwritten.')
    }
    return
  }
  try {
    // the store holds full document text — keep it readable only by this user
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
    // The temp name carries the pid: if two app instances ever overlap, they must
    // not write the same scratch file, or their output interleaves and the
    // renamed result is corrupt JSON.
    const tmp = `${FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2), { mode: 0o600 })
    fs.renameSync(tmp, FILE)
    lastSaveError = null
    if (retryTimer) {
      clearTimeout(retryTimer)
      retryTimer = null
    }
  } catch (e) {
    console.error('[store] failed to save:', e)
    lastSaveError = e instanceof Error ? e.message : String(e)
    // disk full / drive unplugged may be temporary — retry shortly, and every
    // later mutation schedules a write anyway
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null
        flush()
      }, 5000)
    }
  }
}

export const rid = (): string => randomUUID()

export function getData(): StoreData {
  return data
}

export function settings(): Settings {
  // stores written by older versions predate the code section
  data.settings.codeModel ??= DEFAULT_CODE_MODEL
  return data.settings
}

export function findChat(id: string): StoredChat | undefined {
  return data.chats.find((c) => c.id === id)
}

export function createChat(folderId: string | null, section: Section): StoredChat {
  const now = Date.now()
  const chat: StoredChat = {
    id: rid(),
    title: 'New chat',
    folderId,
    createdAt: now,
    updatedAt: now,
    documents: [],
    messages: [],
    section,
    ...(section === 'code' ? { codeFolder: null } : {}),
  }
  data.chats.unshift(chat)
  save()
  return chat
}

export function deleteChat(id: string): boolean {
  const before = data.chats.length
  data.chats = data.chats.filter((c) => c.id !== id)
  save()
  return data.chats.length < before
}

export function findFolder(id: string): Folder | undefined {
  return data.folders.find((f) => f.id === id)
}

export function createFolder(name: string, section: Section): Folder {
  const folder: Folder = { id: rid(), name, createdAt: Date.now(), section }
  data.folders.push(folder)
  save()
  return folder
}

export function deleteFolder(id: string): boolean {
  const before = data.folders.length
  data.folders = data.folders.filter((f) => f.id !== id)
  for (const c of data.chats) if (c.folderId === id) c.folderId = null
  save()
  return data.folders.length < before
}

export function toPublicChat(c: StoredChat): Chat {
  return {
    ...c,
    documents: c.documents.map((doc) => ({
      id: doc.id,
      name: doc.name,
      chars: doc.chars,
      tokens: doc.tokens,
      truncated: doc.truncated,
      pages: doc.pages,
      uploadedAt: doc.uploadedAt,
    })),
  }
}

export function pushMessage(
  chat: StoredChat,
  msg: Omit<Message, 'id' | 'ts'> & Partial<Pick<Message, 'id' | 'ts'>>,
): Message {
  const full: Message = { id: msg.id ?? rid(), ts: msg.ts ?? Date.now(), ...msg } as Message
  chat.messages.push(full)
  chat.updatedAt = Date.now()
  save()
  return full
}
