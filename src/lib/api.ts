import type {
  AppState,
  Chat,
  EditResultItem,
  Folder,
  Health,
  ImageMeta,
  ImagesStatus,
  LoadedModel,
  Section,
  Settings,
  Source,
} from '../../shared/types'

import { getLang, t } from './i18n'

/** Every API call carries the UI language so server messages come back localized. */
const f = (input: string, init?: RequestInit): Promise<Response> =>
  fetch(input, { ...init, headers: { ...(init?.headers as Record<string, string> | undefined), 'x-lang': getLang() } })

export const apiFetch = f

const JSON_H = { 'content-type': 'application/json' }

async function jsonOrError<T>(r: Response): Promise<T> {
  if (r.status === 204) return undefined as T
  let body: unknown = null
  try {
    body = await r.json()
  } catch {
    /* non-JSON response */
  }
  if (!r.ok) {
    const message = (body as { error?: string } | null)?.error ?? t('common.requestFailed', { status: r.status })
    throw new Error(message)
  }
  return body as T
}

export const api = {
  state: (): Promise<AppState> => f('/api/state').then((r) => jsonOrError<AppState>(r)),

  health: (): Promise<Health> => f('/api/health').then((r) => jsonOrError<Health>(r)),

  warmup: (): Promise<void> =>
    f('/api/warmup', { method: 'POST' })
      .then(() => undefined)
      .catch(() => undefined),

  setModel: (model: string): Promise<{ settings: Settings }> =>
    f('/api/settings', { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ model }) }).then((r) =>
      jsonOrError(r),
    ),

  setCodeModel: (codeModel: string): Promise<{ settings: Settings }> =>
    f('/api/settings', { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ codeModel }) }).then((r) =>
      jsonOrError(r),
    ),

  createChat: (folderId: string | null, section: Section): Promise<{ chat: Chat }> =>
    f('/api/chats', { method: 'POST', headers: JSON_H, body: JSON.stringify({ folderId, section }) }).then((r) =>
      jsonOrError(r),
    ),

  updateChat: (
    id: string,
    patch: { title?: string; folderId?: string | null; codeFolder?: string | null; codeSelection?: string[] | null },
  ): Promise<{ chat: Chat }> =>
    f(`/api/chats/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify(patch) }).then((r) =>
      jsonOrError(r),
    ),

  codeFiles: (
    path: string,
    fresh = false,
  ): Promise<{ files: Array<{ rel: string; bytes: number; lines: number }>; truncated: boolean }> =>
    f(`/api/code/files?path=${encodeURIComponent(path)}${fresh ? '&fresh=1' : ''}`).then((r) => jsonOrError(r)),

  setModelPrefs: (modelPrefs: import('../../shared/types').ModelPrefs): Promise<{ settings: Settings }> =>
    f('/api/settings', { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ modelPrefs }) }).then((r) =>
      jsonOrError(r),
    ),

  retryEmbeds: (): Promise<{ pending: number; failed: number }> =>
    f('/api/maintenance/retry-embeds', { method: 'POST' }).then((r) => jsonOrError(r)),

  codeFile: (path: string, rel: string): Promise<{ rel: string; content: string }> =>
    f(`/api/code/file?path=${encodeURIComponent(path)}&rel=${encodeURIComponent(rel)}`).then((r) => jsonOrError(r)),

  applyEdits: (
    chatId: string,
    messageId: string,
    apply: number[],
    overwrite: number[],
  ): Promise<{ chat: Chat; backupId: string; results: EditResultItem[] }> =>
    f(`/api/chats/${chatId}/edits`, {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ messageId, apply, overwrite }),
    }).then((r) => jsonOrError(r)),

  revertEdits: (chatId: string, backupId: string): Promise<{ chat: Chat }> =>
    f(`/api/chats/${chatId}/edits/revert`, {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ backupId }),
    }).then((r) => jsonOrError(r)),

  browseFolders: (path: string): Promise<{ path: string; parent: string | null; home: string; dirs: string[]; hasCode: boolean }> =>
    f(`/api/code/browse?path=${encodeURIComponent(path)}`).then((r) => jsonOrError(r)),

  folderSummary: (path: string): Promise<{ files: number; lines: number; bytes: number; truncated: boolean }> =>
    f(`/api/code/summary?path=${encodeURIComponent(path)}`).then((r) => jsonOrError(r)),

  deleteChat: (id: string): Promise<void> =>
    f(`/api/chats/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  createFolder: (name: string, section: Section): Promise<{ folder: Folder }> =>
    f('/api/folders', { method: 'POST', headers: JSON_H, body: JSON.stringify({ name, section }) }).then((r) =>
      jsonOrError(r),
    ),

  renameFolder: (id: string, name: string): Promise<{ folder: Folder }> =>
    f(`/api/folders/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ name }) }).then((r) =>
      jsonOrError(r),
    ),

  deleteFolder: (id: string): Promise<void> =>
    f(`/api/folders/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  uploadDocument: async (chatId: string, file: File): Promise<{ chat: Chat }> => {
    const buf = await file.arrayBuffer()
    return f(`/api/chats/${chatId}/document?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: buf,
    }).then((r) => jsonOrError(r))
  },

  removeDocument: (chatId: string, docId: string): Promise<{ chat: Chat }> =>
    f(`/api/chats/${chatId}/documents/${docId}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  unload: (): Promise<{ loaded: LoadedModel[] }> =>
    f('/api/unload', { method: 'POST' }).then((r) => jsonOrError(r)),

  /** Stream an answer. Resolves when generation finishes; throws on server error or abort.
   *  Routing (docs retrieval / free chat / code) follows the chat's own section server-side. */
  ask: async (
    chatId: string,
    question: string,
    signal: AbortSignal,
    onDelta: (delta: string) => void,
    onSources?: (sources: Source[]) => void,
    onThought?: (thought: string) => void,
  ): Promise<{ messageId?: string; model?: string }> => {
    const r = await f(`/api/chats/${chatId}/ask`, {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ question }),
      signal,
    })
    if (!r.ok || !r.body) {
      let message = t('common.requestFailed', { status: r.status })
      try {
        message = ((await r.json()) as { error?: string }).error ?? message
      } catch {
        /* ignore */
      }
      throw new Error(message)
    }
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    // the final event carries the PERSISTED assistant-message id + model — the
    // client must adopt them, or Apply on a fresh edit proposal targets an id
    // the server never stored (review H-01)
    let result: { messageId?: string; model?: string } = {}
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        const j = JSON.parse(line) as {
          delta?: string
          done?: boolean
          error?: string
          sources?: Source[]
          thought?: string
          messageId?: string
          model?: string
        }
        if (j.error) {
          // a partial answer may have been persisted server-side — carry its id
          const err = new Error(j.error) as Error & { messageId?: string; model?: string }
          err.messageId = j.messageId
          err.model = j.model
          throw err
        }
        if (j.done) result = { messageId: j.messageId, model: j.model }
        if (j.sources?.length && onSources) onSources(j.sources)
        if (j.thought && onThought) onThought(j.thought)
        if (j.delta) onDelta(j.delta)
      }
    }
    return result
  },

  // ---------- images ----------

  imagesStatus: (): Promise<ImagesStatus> => f('/api/images/status').then((r) => jsonOrError<ImagesStatus>(r)),

  listImages: (): Promise<{ images: ImageMeta[] }> => f('/api/images').then((r) => jsonOrError(r)),

  deleteImage: (id: string): Promise<void> =>
    f(`/api/images/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  enhancePrompt: (text: string, signal?: AbortSignal): Promise<{ prompt: string }> =>
    f('/api/images/enhance', { method: 'POST', headers: JSON_H, body: JSON.stringify({ text }), signal }).then(
      (r) => jsonOrError(r),
    ),

  /** Stream one image generation; resolves with the stored image's metadata. */
  generateImage: async (
    params: { model: string; prompt: string; width: number; height: number; steps: number; seed: number | null },
    signal: AbortSignal,
    onProgress: (step: number, total: number) => void,
  ): Promise<ImageMeta> => {
    const r = await f('/api/images/generate', {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ ...params, seed: params.seed ?? '' }),
      signal,
    })
    if (!r.ok || !r.body) {
      let message = t('common.requestFailed', { status: r.status })
      try {
        message = ((await r.json()) as { error?: string }).error ?? message
      } catch {
        /* ignore */
      }
      throw new Error(message)
    }
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    let image: ImageMeta | null = null
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        const j = JSON.parse(line) as {
          progress?: { step: number; total: number }
          done?: boolean
          image?: ImageMeta
          error?: string
        }
        if (j.error) throw new Error(j.error)
        if (j.progress) onProgress(j.progress.step, j.progress.total)
        if (j.image) image = j.image
      }
    }
    if (!image) throw new Error('The generation ended without a result.')
    return image
  },
}
