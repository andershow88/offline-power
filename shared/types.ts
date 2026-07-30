export type Role = 'user' | 'assistant' | 'doc'

/** A retrieved document passage an answer was based on. */
export interface Source {
  doc: string
  /** numbered heading the passage sits under, '' when none was detected */
  section: string
  page: number
  pageEnd: number
  text: string
  /** 'lines' for code excerpts (page/pageEnd are line numbers); default pages */
  unit?: 'lines'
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
  /** 'code' = lives in the Code section, answered by the code model */
  kind?: 'code'
  /** absolute path of the project folder a code chat analyzes */
  codeFolder?: string | null
}

export interface Folder {
  id: string
  name: string
  createdAt: number
}

export interface Settings {
  model: string
  /** model used by the Code section; lives in models/coding/ */
  codeModel?: string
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
  /** code models found in models/coding/ */
  codeModels: string[]
  /** the code model currently selected in settings */
  codeModel: string
  codeModelInstalled: boolean
  /** models currently held in memory */
  loaded: LoadedModel[]
  /** context window of the loaded model in tokens, null while nothing is loaded */
  contextSize: number | null
  /** documents still waiting to be embedded for search */
  pendingEmbeds?: number
}

/** How a question should be routed: free chat or document analysis. */
export type AskMode = 'chat' | 'docs'

/** One image model offered by the local image backend. */
export interface ImageModelInfo {
  /** full Ollama tag, e.g. "x/z-image-turbo:latest" */
  tag: string
  /** clean name for the dropdown, e.g. "z-image-turbo" */
  display: string
  sizeGb?: number
  /** rough warm generation time on this machine class, for the progress UI */
  estSeconds: number
}

export interface ImagesStatus {
  /** backend reachable AND at least one image model pulled */
  available: boolean
  /** a generation is running right now */
  running: boolean
  models: ImageModelInfo[]
}

/** A generated image, as stored in data/images/manifest.json. */
export interface ImageMeta {
  id: string
  /** path relative to data/images/ */
  file: string
  prompt: string
  model: string
  width: number
  height: number
  /** 0 = model default */
  steps: number
  seed: number
  bytes: number
  durationMs: number
  createdAt: number
}

export const SUPPORTED_EXTENSIONS = ['pdf', 'docx', 'txt', 'md', 'markdown', 'csv', 'json', 'log']

/** Alternative spellings that should not appear separately in user-facing lists. */
const EXTENSION_ALIASES = new Set(['markdown'])

/** Human-readable format list, derived from SUPPORTED_EXTENSIONS so both stay in sync. */
export const SUPPORTED_FORMATS_LABEL = SUPPORTED_EXTENSIONS.filter((e) => !EXTENSION_ALIASES.has(e))
  .map((e) => e.toUpperCase())
  .join(', ')

export const MAX_DOCS_PER_CHAT = 10
