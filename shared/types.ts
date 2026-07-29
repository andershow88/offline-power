export type Role = 'user' | 'assistant' | 'doc'

/** A retrieved document passage an answer was based on. */
export interface Source {
  doc: string
  /** numbered heading the passage sits under, '' when none was detected */
  section: string
  page: number
  pageEnd: number
  text: string
}

export interface Message {
  id: string
  role: Role
  content: string
  ts: number
  model?: string
  stopped?: boolean
  /** passages retrieved for this answer — shown under it so citations are checkable */
  sources?: Source[]
  /** the model's reasoning for this answer — collapsed in the UI, expandable on demand */
  thinking?: string
}

export interface DocMeta {
  id: string
  name: string
  chars: number
  pages?: number
  /** exact token count once the model has seen it, estimated before that */
  tokens?: number
  /** true when the document did not fully fit the context on the last question */
  truncated: boolean
  uploadedAt: number
}

export interface Chat {
  id: string
  title: string
  folderId: string | null
  createdAt: number
  updatedAt: number
  documents: DocMeta[]
  messages: Message[]
}

export interface Folder {
  id: string
  name: string
  createdAt: number
}

export interface Settings {
  model: string
}

export interface AppState {
  settings: Settings
  folders: Folder[]
  chats: Chat[]
}

export interface LoadedModel {
  name: string
  sizeGb: number
}

export interface Health {
  /** .gguf model files the engine can load */
  models: string[]
  /** the model currently selected in settings */
  model: string
  /** whether the selected model exists on disk */
  modelInstalled: boolean
  /** models currently held in memory */
  loaded: LoadedModel[]
  /** context window of the loaded model in tokens, null while nothing is loaded */
  contextSize: number | null
  /** documents still waiting to be embedded for search */
  pendingEmbeds?: number
}

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'log']

/** Alternative spellings that should not appear separately in user-facing lists. */
const EXTENSION_ALIASES = new Set(['markdown'])

/** Human-readable format list, derived from SUPPORTED_EXTENSIONS so both stay in sync. */
export const SUPPORTED_FORMATS_LABEL = SUPPORTED_EXTENSIONS.filter((e) => !EXTENSION_ALIASES.has(e))
  .map((e) => e.toUpperCase())
  .join(', ')

export const MAX_DOCS_PER_CHAT = 10
