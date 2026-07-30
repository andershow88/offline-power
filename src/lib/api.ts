import type {
  AppState,
  Chat,
  Folder,
  Health,
  ImageMeta,
  ImagesStatus,
  LoadedModel,
  Section,
  Settings,
  Source,
} from '../../shared/types'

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
    const message = (body as { error?: string } | null)?.error ?? `Request failed (${r.status})`
    throw new Error(message)
  }
  return body as T
}

export const api = {
  state: (): Promise<AppState> => fetch('/api/state').then((r) => jsonOrError<AppState>(r)),

  health: (): Promise<Health> => fetch('/api/health').then((r) => jsonOrError<Health>(r)),

  warmup: (): Promise<void> =>
    fetch('/api/warmup', { method: 'POST' })
      .then(() => undefined)
      .catch(() => undefined),

  setModel: (model: string): Promise<{ settings: Settings }> =>
    fetch('/api/settings', { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ model }) }).then((r) =>
      jsonOrError(r),
    ),

  setCodeModel: (codeModel: string): Promise<{ settings: Settings }> =>
    fetch('/api/settings', { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ codeModel }) }).then((r) =>
      jsonOrError(r),
    ),

  createChat: (folderId: string | null, section: Section): Promise<{ chat: Chat }> =>
    fetch('/api/chats', { method: 'POST', headers: JSON_H, body: JSON.stringify({ folderId, section }) }).then((r) =>
      jsonOrError(r),
    ),

  updateChat: (
    id: string,
    patch: { title?: string; folderId?: string | null; codeFolder?: string | null },
  ): Promise<{ chat: Chat }> =>
    fetch(`/api/chats/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify(patch) }).then((r) =>
      jsonOrError(r),
    ),

  browseFolders: (path: string): Promise<{ path: string; parent: string | null; home: string; dirs: string[]; hasCode: boolean }> =>
    fetch(`/api/code/browse?path=${encodeURIComponent(path)}`).then((r) => jsonOrError(r)),

  folderSummary: (path: string): Promise<{ files: number; lines: number; bytes: number; truncated: boolean }> =>
    fetch(`/api/code/summary?path=${encodeURIComponent(path)}`).then((r) => jsonOrError(r)),

  deleteChat: (id: string): Promise<void> =>
    fetch(`/api/chats/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  createFolder: (name: string, section: Section): Promise<{ folder: Folder }> =>
    fetch('/api/folders', { method: 'POST', headers: JSON_H, body: JSON.stringify({ name, section }) }).then((r) =>
      jsonOrError(r),
    ),

  renameFolder: (id: string, name: string): Promise<{ folder: Folder }> =>
    fetch(`/api/folders/${id}`, { method: 'PATCH', headers: JSON_H, body: JSON.stringify({ name }) }).then((r) =>
      jsonOrError(r),
    ),

  deleteFolder: (id: string): Promise<void> =>
    fetch(`/api/folders/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  uploadDocument: async (chatId: string, file: File): Promise<{ chat: Chat }> => {
    const buf = await file.arrayBuffer()
    return fetch(`/api/chats/${chatId}/document?filename=${encodeURIComponent(file.name)}`, {
      method: 'POST',
      headers: { 'content-type': 'application/octet-stream' },
      body: buf,
    }).then((r) => jsonOrError(r))
  },

  removeDocument: (chatId: string, docId: string): Promise<{ chat: Chat }> =>
    fetch(`/api/chats/${chatId}/documents/${docId}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  unload: (): Promise<{ loaded: LoadedModel[] }> =>
    fetch('/api/unload', { method: 'POST' }).then((r) => jsonOrError(r)),

  /** Stream an answer. Resolves when generation finishes; throws on server error or abort.
   *  Routing (docs retrieval / free chat / code) follows the chat's own section server-side. */
  ask: async (
    chatId: string,
    question: string,
    signal: AbortSignal,
    onDelta: (delta: string) => void,
    onSources?: (sources: Source[]) => void,
    onThought?: (thought: string) => void,
  ): Promise<void> => {
    const r = await fetch(`/api/chats/${chatId}/ask`, {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ question }),
      signal,
    })
    if (!r.ok || !r.body) {
      let message = `Request failed (${r.status})`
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
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i: number
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim()
        buf = buf.slice(i + 1)
        if (!line) continue
        const j = JSON.parse(line) as { delta?: string; done?: boolean; error?: string; sources?: Source[]; thought?: string }
        if (j.error) throw new Error(j.error)
        if (j.sources?.length && onSources) onSources(j.sources)
        if (j.thought && onThought) onThought(j.thought)
        if (j.delta) onDelta(j.delta)
      }
    }
  },

  // ---------- images ----------

  imagesStatus: (): Promise<ImagesStatus> => fetch('/api/images/status').then((r) => jsonOrError<ImagesStatus>(r)),

  listImages: (): Promise<{ images: ImageMeta[] }> => fetch('/api/images').then((r) => jsonOrError(r)),

  deleteImage: (id: string): Promise<void> =>
    fetch(`/api/images/${id}`, { method: 'DELETE' }).then((r) => jsonOrError(r)),

  enhancePrompt: (text: string, signal?: AbortSignal): Promise<{ prompt: string }> =>
    fetch('/api/images/enhance', { method: 'POST', headers: JSON_H, body: JSON.stringify({ text }), signal }).then(
      (r) => jsonOrError(r),
    ),

  /** Stream one image generation; resolves with the stored image's metadata. */
  generateImage: async (
    params: { model: string; prompt: string; width: number; height: number; steps: number; seed: number | null },
    signal: AbortSignal,
    onProgress: (step: number, total: number) => void,
  ): Promise<ImageMeta> => {
    const r = await fetch('/api/images/generate', {
      method: 'POST',
      headers: JSON_H,
      body: JSON.stringify({ ...params, seed: params.seed ?? '' }),
      signal,
    })
    if (!r.ok || !r.body) {
      let message = `Request failed (${r.status})`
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
