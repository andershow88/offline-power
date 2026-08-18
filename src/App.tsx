import { type DragEvent, useCallback, useEffect, useRef, useState } from 'react'
import {
  Activity,
  Boxes,
  Lightbulb,
  Check,
  ChevronDown,
  CircleAlert,
  CircleHelp,
  CodeXml,
  FileText,
  FileUp,
  FolderOpen,
  House,
  Images,
  ListTree,
  MessagesSquare,
  Moon,
  PanelLeft,
  Pencil,
  Power,
  RefreshCw,
  SquarePen,
  Sun,
  X,
} from 'lucide-react'
import type { Chat, DocMeta, Folder, Health, ImagesStatus, Message, Section, Settings, Source } from '../shared/types'
import { MAX_DOCS_PER_CHAT, SUPPORTED_EXTENSIONS, SUPPORTED_FORMATS_LABEL } from '../shared/types'
import { api } from './lib/api'
import { cx, errMsg, isAbortError } from './lib/util'
import { t, useLang } from './lib/i18n'
import { pathBasename } from './lib/paths'
import { modelLabel, setModelPrefs, sortModelsByRank } from './lib/modelNames'
import { Sidebar } from './components/Sidebar'
import { ChatView } from './components/ChatView'
import { Composer } from './components/Composer'
import { LibraryPanel } from './components/LibraryPanel'
import { DashboardPanel } from './components/DashboardPanel'
import { HelpCenter } from './components/HelpCenter'
import { ArchitecturePanel } from './components/ArchitecturePanel'
import { type AppView, HomeScreen } from './components/HomeScreen'
import { ImagesPanel } from './components/ImagesPanel'
import { TipsPanel } from './components/TipsPanel'
import { AiLibraryPanel } from './components/AiLibraryPanel'
import { CodeExplorer } from './components/CodeExplorer'
import { FolderPicker, rememberRecentFolder } from './components/FolderPicker'
import { Button, ConfirmDialog, type ConfirmOptions, Dropdown, InlineEdit, MenuItem } from './components/ui'

const scrub = (t: string) =>
  t
    .replace(/<think>[\s\S]*?<\/think>/g, '')
    .replace(/<think>[\s\S]*$/, '')
    .trim()

const cxHeaderBtn = (active: boolean) =>
  cx(
    'grid h-8 w-8 cursor-pointer place-items-center rounded-lg',
    active ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
  )

/** Icon-only theme switch for the header — state and persistence live in App. */
function ThemeToggle({ theme, onToggle }: { theme: 'light' | 'dark'; onToggle: () => void }) {
  return (
    <button
      title={theme === 'dark' ? t('app.themeToLight') : t('app.themeToDark')}
      onClick={onToggle}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  )
}

/** Shows the language you can switch TO — DE while English is active, EN while German is. */
function LangToggle() {
  const { lang, toggle } = useLang()
  return (
    <button
      title={t('app.langSwitch')}
      onClick={toggle}
      className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-[11px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
    >
      {lang === 'de' ? 'EN' : 'DE'}
    </button>
  )
}

function EditableTitle({ title, onRename }: { title: string; onRename: (t: string) => void }) {
  const [editing, setEditing] = useState(false)

  if (editing) {
    return <InlineEdit value={title} onSubmit={onRename} onDone={() => setEditing(false)} className="w-64" />
  }

  return (
    <button
      onClick={() => setEditing(true)}
      title={t('app.renameChat')}
      className="group flex min-w-0 cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1 text-sm font-medium hover:bg-accent"
    >
      <span className="max-w-72 truncate">{title === 'New chat' ? t('app.newChat') : title}</span>
      <Pencil className="size-3 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
    </button>
  )
}

function ModelSelect({
  health,
  current,
  canUnload,
  onSelect,
  onUnload,
  modelList,
  installed,
  category,
}: {
  health: Health | null
  current: string
  canUnload: boolean
  onSelect: (m: string) => void
  onUnload: () => void
  /** override the offered models (the Code section lists models/coding/) */
  modelList?: string[]
  installed?: boolean
  /** alias/rank pool this dropdown belongs to */
  category: 'chat' | 'code'
}) {
  const models = sortModelsByRank(category, modelList ?? health?.models ?? [])
  const loaded = health?.loaded ?? []
  const missing = health ? !(installed ?? health.modelInstalled) : false
  return (
    <Dropdown
      align="right"
      // roomy panel: shows every model when the window allows it, scrolls the
      // LIST only when it does not — the memory/unload footer stays visible
      panelClassName="flex max-h-[min(78vh,44rem)] min-w-72 flex-col overflow-hidden"
      trigger={
        <button
          title={t('app.chooseModel')}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-border px-2.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {missing && <CircleAlert className="size-3.5 text-amber-500" />}
          <span className="max-w-40 truncate">{current ? modelLabel(category, current) : t('app.modelFallback')}</span>
          <ChevronDown className="size-3.5" />
        </button>
      }
    >
      {(close) => (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {models.map((m) => (
              <MenuItem
                key={m}
                icon={m === current ? <Check className="size-3.5" /> : <span className="inline-block w-3.5" />}
                onClick={() => {
                  close()
                  if (m !== current) onSelect(m)
                }}
              >
                {modelLabel(category, m)}
              </MenuItem>
            ))}
            {!models.length && (
              <div className="px-2.5 py-1.5 text-xs text-muted-foreground">{t('app.noGgufFound')}</div>
            )}
          </div>
          <div className="shrink-0 border-t border-border pt-1">
            <div className="px-2.5 pb-0.5 pt-1 text-[11px] text-muted-foreground">
              {loaded.length > 0
                ? t('app.inMemory', {
                    list: loaded.map((l) => `${modelLabel(['chat', 'code'], l.name)} (${l.sizeGb} GB)`).join(', '),
                  }) + (health?.contextSize ? t('app.contextSuffix', { n: health.contextSize.toLocaleString() }) : '')
                : t('dash.noModelInMemory')}
            </div>
            <MenuItem
              icon={<Power className="size-3.5" />}
              disabled={loaded.length === 0 || !canUnload}
              onClick={() => {
                close()
                onUnload()
              }}
            >
              {t('app.unloadModel')}
            </MenuItem>
          </div>
        </>
      )}
    </Dropdown>
  )
}

/** Compact section switcher — every part of the app stays one click away. */
function ViewSwitcher({ view, onChange }: { view: AppView; onChange: (v: AppView) => void }) {
  const items: Array<{ view: AppView; icon: typeof FileText; label: string }> = [
    { view: 'chat', icon: MessagesSquare, label: t('home.chatTitle') },
    { view: 'docs', icon: FileText, label: t('home.docsTitle') },
    { view: 'code', icon: CodeXml, label: t('home.codeTitle') },
    { view: 'images', icon: Images, label: t('home.imagesTitle') },
  ]
  return (
    <div className="flex h-8 items-center gap-0.5 rounded-lg border border-border p-0.5">
      {items.map((it) => (
        <button
          key={it.view}
          title={it.label}
          onClick={() => onChange(it.view)}
          className={
            'flex h-6.5 cursor-pointer items-center gap-1.5 rounded-md px-2 text-[12px] font-medium transition-colors ' +
            (view === it.view
              ? 'bg-accent text-foreground'
              : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground')
          }
        >
          <it.icon className="size-3.5" />
          <span className="hidden md:inline">{it.label}</span>
        </button>
      ))}
    </div>
  )
}

function docTitle(doc: DocMeta): string {
  const size = doc.tokens
    ? t('app.docTokens', { tokens: doc.tokens.toLocaleString() }) + (doc.pages ? t('app.docPagesSuffix', { pages: doc.pages }) : '')
    : t('app.docChars', { chars: doc.chars.toLocaleString() })
  return doc.truncated ? t('app.docTruncated', { name: doc.name, size }) : t('app.docPlain', { name: doc.name, size })
}

function DocsChip({ docs, onRemove }: { docs: DocMeta[]; onRemove: (doc: DocMeta) => void }) {
  if (docs.length === 1) {
    const doc = docs[0]
    return (
      <div
        className="flex h-8 max-w-64 items-center gap-1.5 rounded-full border border-border bg-muted px-3 text-xs"
        title={docTitle(doc)}
      >
        <FileText className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate">{doc.name}</span>
        {doc.truncated && <CircleAlert className="size-3.5 shrink-0 text-amber-500" />}
        <button
          onClick={() => onRemove(doc)}
          title={t('app.removeDocument')}
          className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
        >
          <X className="size-3.5" />
        </button>
      </div>
    )
  }
  const anyTruncated = docs.some((d) => d.truncated)
  return (
    <Dropdown
      align="right"
      trigger={
        <button
          title={t('app.attachedDocs')}
          className="flex h-8 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted px-3 text-xs transition-colors hover:bg-accent"
        >
          <FileText className="size-3.5 shrink-0 text-muted-foreground" />
          <span>{t('app.nDocuments', { n: docs.length })}</span>
          {anyTruncated && <CircleAlert className="size-3.5 shrink-0 text-amber-500" />}
          <ChevronDown className="size-3.5 text-muted-foreground" />
        </button>
      }
    >
      {(close) => (
        <>
          {docs.map((d) => (
            <div key={d.id} className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] hover:bg-accent">
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate" title={docTitle(d)}>
                {d.name}
              </span>
              {d.truncated && <CircleAlert className="size-3.5 shrink-0 text-amber-500" />}
              <button
                onClick={() => {
                  close()
                  onRemove(d)
                }}
                title={t('app.removeDocument')}
                className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </>
      )}
    </Dropdown>
  )
}

export default function App() {
  useLang() // language switches re-render the whole tree
  const [settings, setSettings] = useState<Settings>({ model: '', codeModel: '' })
  const [folders, setFolders] = useState<Folder[]>([])
  const [chats, setChats] = useState<Chat[]>([])
  const [activeChatId, setActiveChatId] = useState<string | null>(null)
  const [sidebarOpen, setSidebarOpen] = useState(true)
  const [health, setHealth] = useState<Health | null>(null)
  const [composer, setComposer] = useState('')
  const [stream, setStream] = useState<{ chatId: string; text: string; thinking: string } | null>(null)
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [confirmReq, setConfirmReq] = useState<{ opts: ConfirmOptions; resolve: (ok: boolean) => void } | null>(null)
  const [drag, setDrag] = useState(0)
  const [libraryOpen, setLibraryOpen] = useState(false)
  const [dashboardOpen, setDashboardOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState<false | string | true>(false)
  const [architectureOpen, setArchitectureOpen] = useState(false)
  const [tipsOpen, setTipsOpen] = useState(false)
  const [aiLibraryOpen, setAiLibraryOpen] = useState(false)
  // the app opens on the chooser; every section stays reachable via the header switcher
  const [view, setView] = useState<AppView>('home')
  const [imagesStatus, setImagesStatus] = useState<ImagesStatus | null>(null)
  const [folderPickerOpen, setFolderPickerOpen] = useState(false)
  const [explorerOpen, setExplorerOpen] = useState(() => {
    try {
      return localStorage.getItem('odp-explorer-panel') !== '0'
    } catch {
      return true
    }
  })
  // version-scoped: a new version (or a new computer) shows the intro again
  const onboardKey = 'odp-onboarded-' + __APP_VERSION__
  const [showOnboarding, setShowOnboarding] = useState(() => {
    try {
      return !localStorage.getItem(onboardKey)
    } catch {
      return false
    }
  })
  // unchecked by default: the user should read the intro and opt out consciously
  const [onboardDontShow, setOnboardDontShow] = useState(false)
  const [theme, setThemeState] = useState<'light' | 'dark'>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  const abortRef = useRef<AbortController | null>(null)
  const warmedRef = useRef(false)

  // aliases/ranks live in settings — mirror them into the label module so
  // every component resolves display names consistently
  setModelPrefs(settings.modelPrefs)

  const activeChat = chats.find((c) => c.id === activeChatId) ?? null
  // every section owns its history exclusively — chats AND folders never leak
  // into another section's sidebar
  const section: Section = view === 'chat' ? 'chat' : view === 'code' ? 'code' : 'docs'
  const visibleChats = chats.filter((c) => c.section === section)
  const visibleFolders = folders.filter((f) => f.section === section)

  useEffect(() => {
    api
      .state()
      .then((s) => {
        setSettings(s.settings)
        setFolders(s.folders)
        setChats(s.chats)
      })
      .catch((e) => setError(t('app.stateLoadFailed', { msg: errMsg(e) })))
  }, [])

  const refreshHealth = useCallback(() => {
    api
      .health()
      .then(setHealth)
      .catch(() => {})
  }, [])

  useEffect(() => {
    refreshHealth()
    const t = setInterval(refreshHealth, 30_000)
    return () => clearInterval(t)
  }, [refreshHealth])

  // quick local probe so the home screen can hint at the Images setup state —
  // re-probed on every return to Home, so adding the model files shows up
  useEffect(() => {
    if (view !== 'home') return
    api
      .imagesStatus()
      .then(setImagesStatus)
      .catch(() => {})
  }, [view])

  useEffect(() => {
    if (health?.modelInstalled && !warmedRef.current) {
      warmedRef.current = true
      void api.warmup()
    }
  }, [health])

  // Esc stops the current generation
  useEffect(() => {
    if (!stream) return
    const onKey = (e: KeyboardEvent) => {
      // modals consume their Escape (defaultPrevented) — only a free Escape stops generation
      if (e.key === 'Escape' && !e.defaultPrevented) abortRef.current?.abort()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [stream])

  const toggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    setThemeState(next)
    document.documentElement.classList.toggle('dark', next === 'dark')
    try {
      localStorage.setItem('theme', next)
    } catch {
      /* ignore */
    }
  }

  const confirm = (opts: ConfirmOptions) => new Promise<boolean>((resolve) => setConfirmReq({ opts, resolve }))

  const dismissOnboarding = () => {
    setShowOnboarding(false)
    if (!onboardDontShow) return // unchecked: show again on the next launch
    try {
      localStorage.setItem(onboardKey, '1')
    } catch {
      /* ignore */
    }
  }

  const updateChatLocal = (id: string, fn: (c: Chat) => Chat) =>
    setChats((cs) => cs.map((c) => (c.id === id ? fn(c) : c)))

  const toggleExplorer = () => {
    setExplorerOpen((open) => {
      try {
        localStorage.setItem('odp-explorer-panel', open ? '0' : '1')
      } catch {
        /* not remembered */
      }
      return !open
    })
  }

  // explorer selection: instant local update, debounced persist — checking ten
  // boxes in a row must not fire ten PATCH requests
  const selectionTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const changeSelection = (chatId: string, rels: string[]) => {
    updateChatLocal(chatId, (c) => ({ ...c, codeSelection: rels }))
    if (selectionTimer.current) clearTimeout(selectionTimer.current)
    selectionTimer.current = setTimeout(() => {
      api
        .updateChat(chatId, { codeSelection: rels })
        .then(({ chat }) => updateChatLocal(chatId, () => chat))
        .catch((e) => setError(errMsg(e)))
    }, 500)
  }

  async function ensureChat(): Promise<Chat> {
    if (activeChat) return activeChat
    const { chat } = await api.createChat(null, section)
    setChats((cs) => [chat, ...cs])
    setActiveChatId(chat.id)
    return chat
  }

  function finishStream(
    chatId: string,
    raw: string,
    stopped: boolean,
    model: string,
    tmpId: string,
    sources?: Source[],
    thinking?: string,
    serverId?: string,
  ) {
    const text = scrub(raw)
    setStream(null)
    if (!text) {
      // nothing usable was generated — the server rolled this question back as well
      updateChatLocal(chatId, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== tmpId) }))
      return
    }
    const msg: Message = {
      // the server's persisted id, so edit cards work without a reload (H-01);
      // the synthetic fallback only remains for aborted streams
      id: serverId ?? 'a-' + Date.now(),
      role: 'assistant',
      content: text,
      ts: Date.now(),
      model,
      stopped: stopped || undefined,
      sources: sources?.length ? sources : undefined,
      thinking: thinking?.trim() ? thinking.trim() : undefined,
    }
    updateChatLocal(chatId, (c) => ({ ...c, updatedAt: Date.now(), messages: [...c.messages, msg] }))
  }

  async function send(text?: string) {
    const q = (text ?? composer).trim()
    if (!q || stream || uploadProgress) return
    setError(null)
    let chat: Chat
    try {
      chat = await ensureChat()
    } catch (e) {
      setError(errMsg(e))
      return
    }
    const model = settings.model
    const tmpId = 'tmp-' + Date.now()
    const userMsg: Message = { id: tmpId, role: 'user', content: q, ts: Date.now() }
    updateChatLocal(chat.id, (c) => ({
      ...c,
      title: c.title === 'New chat' ? q.slice(0, 60) : c.title,
      updatedAt: Date.now(),
      messages: [...c.messages, userMsg],
    }))
    setComposer('')
    setStream({ chatId: chat.id, text: '', thinking: '' })
    const ac = new AbortController()
    abortRef.current = ac
    let acc = ''
    let thoughts = ''
    let srcs: Source[] = []
    try {
      const result = await api.ask(
        chat.id,
        q,
        ac.signal,
        (d) => {
          acc += d
          setStream((s) => (s ? { ...s, text: s.text + d } : s))
        },
        (s) => {
          srcs = s
        },
        (t) => {
          thoughts += t
          setStream((s) => (s ? { ...s, thinking: s.thinking + t } : s))
        },
      )
      finishStream(chat.id, acc, false, result.model ?? model, tmpId, srcs, thoughts, result.messageId)
    } catch (e) {
      if (isAbortError(e)) {
        finishStream(chat.id, acc, true, model, tmpId, srcs, thoughts)
      } else if (acc) {
        const info = e as Error & { messageId?: string; model?: string }
        finishStream(chat.id, acc, true, info.model ?? model, tmpId, srcs, thoughts, info.messageId)
        setError(errMsg(e))
      } else {
        setStream(null)
        updateChatLocal(chat.id, (c) => ({ ...c, messages: c.messages.filter((m) => m.id !== tmpId) }))
        // restore the failed question only if the user hasn't typed something new meanwhile
        setComposer((cur) => cur || q)
        setError(errMsg(e))
      }
    } finally {
      abortRef.current = null
    }
  }

  const stopStreaming = () => abortRef.current?.abort()

  async function handleUpload(files: File[]) {
    if (stream || uploadProgress || files.length === 0) return
    const problems: string[] = []
    const valid: File[] = []
    for (const file of files) {
      const ext = file.name.toLowerCase().split('.').pop() ?? ''
      if (!SUPPORTED_EXTENSIONS.includes(ext)) {
        problems.push(t('app.unsupportedType', { name: file.name, ext }))
      } else if (file.size > 30 * 1024 * 1024) {
        problems.push(t('app.tooLarge', { name: file.name }))
      } else {
        valid.push(file)
      }
    }
    const existing = activeChat?.documents.length ?? 0
    if (existing + valid.length > MAX_DOCS_PER_CHAT) {
      setError(t('app.docCap', { max: MAX_DOCS_PER_CHAT, existing }))
      return
    }
    setError(
      problems.length ? t('app.skipped', { list: problems.join('; '), formats: SUPPORTED_FORMATS_LABEL }) : null,
    )
    if (valid.length === 0) return
    setUploadProgress({ done: 0, total: valid.length })
    try {
      const chat = await ensureChat()
      // one failed file must not silently drop the files after it — try each,
      // collect the failures, and report them together at the end
      const failed: string[] = []
      for (let i = 0; i < valid.length; i++) {
        setUploadProgress({ done: i, total: valid.length })
        try {
          const { chat: updated } = await api.uploadDocument(chat.id, valid[i])
          setChats((cs) => cs.map((c) => (c.id === updated.id ? updated : c)))
        } catch (e) {
          failed.push(`"${valid[i].name}": ${errMsg(e)}`)
        }
      }
      if (failed.length) setError(t('app.uploadFailedSome', { failed: failed.length, total: valid.length, list: failed.join('; ') }))
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setUploadProgress(null)
    }
  }

  async function newChat() {
    try {
      const { chat } = await api.createChat(null, section)
      setChats((cs) => [chat, ...cs])
      setActiveChatId(chat.id)
      setError(null)
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function selectCodeModel(codeModel: string) {
    try {
      await api.setCodeModel(codeModel)
      setSettings((s) => ({ ...s, codeModel }))
      refreshHealth()
    } catch (e) {
      setError(errMsg(e))
    }
  }

  /** Attach a project folder to the active code chat (creating one if needed). */
  async function pickCodeFolder(path: string) {
    setFolderPickerOpen(false)
    try {
      const chat = await ensureChat()
      const { chat: updated } = await api.updateChat(chat.id, { codeFolder: path })
      setChats((cs) => cs.map((c) => (c.id === updated.id ? updated : c)))
      rememberRecentFolder(path)
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function renameChat(id: string, title: string) {
    try {
      await api.updateChat(id, { title })
      updateChatLocal(id, (c) => ({ ...c, title }))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function moveChat(id: string, folderId: string | null) {
    try {
      await api.updateChat(id, { folderId })
      updateChatLocal(id, (c) => ({ ...c, folderId }))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function removeChats(ids: string[]): Promise<boolean> {
    if (ids.length === 0) return false
    const ok = await confirm(
      ids.length === 1
        ? {
            title: t('app.deleteChatTitle'),
            body: t('app.deleteChatBody'),
            confirmLabel: t('common.delete'),
            danger: true,
          }
        : {
            title: t('app.deleteChatsTitle', { n: ids.length }),
            body: t('app.deleteChatsBody'),
            confirmLabel: t('common.delete'),
            danger: true,
          },
    )
    if (!ok) return false
    // one failed delete must not stop the rest — collect failures, report once
    const failed: string[] = []
    for (const id of ids) {
      try {
        await api.deleteChat(id)
        setChats((cs) => cs.filter((c) => c.id !== id))
        setActiveChatId((cur) => (cur === id ? null : cur))
      } catch (e) {
        failed.push(errMsg(e))
      }
    }
    if (failed.length) setError(t('app.deleteChatsFailed', { failed: failed.length, total: ids.length, first: failed[0] }))
    return true
  }

  const removeChat = (id: string) => removeChats([id])

  async function createFolder(name: string) {
    try {
      const { folder } = await api.createFolder(name, section)
      setFolders((fs) => [...fs, folder])
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function renameFolder(id: string, name: string) {
    try {
      await api.renameFolder(id, name)
      setFolders((fs) => fs.map((f) => (f.id === id ? { ...f, name } : f)))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function removeFolder(id: string) {
    const ok = await confirm({
      title: t('app.deleteFolderTitle'),
      body: t('app.deleteFolderBody'),
      confirmLabel: t('common.delete'),
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteFolder(id)
      setFolders((fs) => fs.filter((f) => f.id !== id))
      setChats((cs) => cs.map((c) => (c.folderId === id ? { ...c, folderId: null } : c)))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function selectModel(model: string) {
    try {
      await api.setModel(model)
      // merge — replacing the object would silently drop codeModel (review M-01)
      setSettings((s) => ({ ...s, model }))
      refreshHealth()
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function removeDocument(doc: DocMeta) {
    if (!activeChat) return
    const ok = await confirm({
      title: t('app.removeDocTitle'),
      body: t('app.removeDocBody', { name: doc.name }),
      confirmLabel: t('app.removeDocLabel'),
    })
    if (!ok) return
    try {
      const { chat } = await api.removeDocument(activeChat.id, doc.id)
      setChats((cs) => cs.map((c) => (c.id === chat.id ? chat : c)))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  async function unloadModels() {
    try {
      await api.unload()
      refreshHealth()
    } catch (e) {
      setError(errMsg(e))
    }
  }

  const onDragEnter = (e: DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) {
      e.preventDefault()
      setDrag((d) => d + 1)
    }
  }
  const onDragOver = (e: DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) e.preventDefault()
  }
  const onDragLeave = (e: DragEvent) => {
    if (e.dataTransfer.types.includes('Files')) setDrag((d) => Math.max(0, d - 1))
  }
  const onDrop = (e: DragEvent) => {
    e.preventDefault()
    setDrag(0)
    const files = Array.from(e.dataTransfer.files ?? [])
    if (files.length) void handleUpload(files)
  }

  const chatLike = view === 'chat' || view === 'docs' || view === 'code'

  // section changes clear the transient error banner — a docs upload error must
  // not resurface stale when the user comes back from Images (review finding)
  const changeView = (v: AppView) => {
    setError(null)
    setView(v)
    // the active chat must belong to the section being entered
    const target: Section | null = v === 'chat' ? 'chat' : v === 'code' ? 'code' : v === 'docs' ? 'docs' : null
    if (target) {
      setActiveChatId((cur) => {
        const c = chats.find((x) => x.id === cur)
        return c && c.section !== target ? null : cur
      })
    }
  }

  return (
    <div className="flex h-full overflow-hidden">
      {chatLike && (
        <Sidebar
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          folders={visibleFolders}
          chats={visibleChats}
          activeChatId={activeChatId}
          streamingChatId={stream?.chatId ?? null}
          health={health}
          theme={theme}
          onToggleTheme={toggleTheme}
          onNewChat={() => void newChat()}
          onSelectChat={(id) => {
            setActiveChatId(id)
            setError(null)
          }}
          onRenameChat={(id, t) => void renameChat(id, t)}
          onMoveChat={(id, f) => void moveChat(id, f)}
          onDeleteChat={(id) => void removeChat(id)}
          onDeleteChats={removeChats}
          onCreateFolder={(n) => void createFolder(n)}
          onRenameFolder={(id, n) => void renameFolder(id, n)}
          onDeleteFolder={(id) => void removeFolder(id)}
          onRefreshHealth={refreshHealth}
          onOpenAiLibrary={() => setAiLibraryOpen(true)}
        />
      )}

      {view === 'code' && activeChat?.codeFolder && explorerOpen && (
        <CodeExplorer
          folder={activeChat.codeFolder}
          selection={activeChat.codeSelection ?? []}
          onChangeSelection={(rels) => changeSelection(activeChat.id, rels)}
        />
      )}

      <main
        className="relative flex h-full min-w-0 flex-1 flex-col"
        onDragEnter={view === 'docs' || view === 'code' ? onDragEnter : undefined}
        onDragOver={view === 'docs' || view === 'code' ? onDragOver : undefined}
        onDragLeave={view === 'docs' || view === 'code' ? onDragLeave : undefined}
        onDrop={view === 'docs' || view === 'code' ? onDrop : undefined}
      >
        <header className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
          {/* the welcome screen has no sidebar, so the theme switch lives top-left here */}
          {view === 'home' && (
            <>
              <ThemeToggle theme={theme} onToggle={toggleTheme} />
              <LangToggle />
            </>
          )}
          {chatLike && !sidebarOpen && (
            <>
              <button
                title={t('app.showSidebar')}
                onClick={() => setSidebarOpen(true)}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <PanelLeft className="size-4" />
              </button>
              {/* the sidebar's "New chat" stays reachable while it is retracted */}
              <button
                title={t('app.newChat')}
                onClick={() => void newChat()}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <SquarePen className="size-4" />
              </button>
            </>
          )}
          {view !== 'home' && (
            <>
              <button
                title={t('app.startScreen')}
                onClick={() => changeView('home')}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <House className="size-4" />
              </button>
              <ViewSwitcher view={view} onChange={changeView} />
            </>
          )}
          {chatLike &&
            (activeChat ? (
              <EditableTitle title={activeChat.title} onRename={(t) => void renameChat(activeChat.id, t)} />
            ) : (
              <span className="px-2 text-sm font-medium text-muted-foreground">{t('app.newChat')}</span>
            ))}
          <div className="flex-1" />
          {(view === 'docs' || view === 'code') && activeChat && activeChat.documents.length > 0 && (
            <DocsChip docs={activeChat.documents} onRemove={(d) => void removeDocument(d)} />
          )}
          {view === 'code' && activeChat?.codeFolder && (
            <button
              title={explorerOpen ? t('app.hideProjectFiles') : t('app.showProjectFiles')}
              onClick={toggleExplorer}
              className={cxHeaderBtn(explorerOpen)}
            >
              <ListTree className="size-4" />
            </button>
          )}
          {view === 'code' && (
            <button
              title={activeChat?.codeFolder ? activeChat.codeFolder : t('app.chooseFolderTitle')}
              onClick={() => setFolderPickerOpen(true)}
              className="flex h-8 max-w-64 cursor-pointer items-center gap-1.5 rounded-full border border-border bg-muted px-3 text-xs transition-colors hover:bg-accent"
            >
              <CodeXml className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="min-w-0 truncate">
                {activeChat?.codeFolder ? pathBasename(activeChat.codeFolder) : t('chat.chooseFolder')}
              </span>
              <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
            </button>
          )}
          <button
            title={t('app.library')}
            onClick={() => setLibraryOpen(true)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <FolderOpen className="size-4" />
          </button>
          <button
            title={t('app.dashboard')}
            onClick={() => setDashboardOpen(true)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Activity className="size-4" />
          </button>
          <button
            title={t('app.help')}
            onClick={() => setHelpOpen(true)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <CircleHelp className="size-4" />
          </button>
          <button
            title={t('app.tips')}
            onClick={() => setTipsOpen(true)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Lightbulb className="size-4" />
          </button>
          <button
            title={t('app.architecture')}
            onClick={() => setArchitectureOpen(true)}
            className="grid h-8 w-8 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Boxes className="size-4" />
          </button>
          <ModelSelect
            health={health}
            current={view === 'code' ? (settings.codeModel ?? '') : settings.model}
            canUnload={!stream && !uploadProgress}
            onSelect={(m) => void (view === 'code' ? selectCodeModel(m) : selectModel(m))}
            onUnload={() => void unloadModels()}
            modelList={view === 'code' ? (health?.codeModels ?? []) : undefined}
            installed={view === 'code' ? health?.codeModelInstalled : undefined}
            category={view === 'code' ? 'code' : 'chat'}
          />
        </header>

        {chatLike && health && !health.modelInstalled && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border bg-muted/60 px-4 py-2 text-[13px]">
            <CircleAlert className="size-4 shrink-0 text-amber-500" />
            <span className="min-w-0 flex-1">
              {health.models.length === 0 ? (
                <>
                  {t('app.noModelFound')}
                </>
              ) : (
                <>
                  {t('app.modelMissing', { model: health.model })}
                </>
              )}
            </span>
            <button
              title={t('app.recheck')}
              onClick={refreshHealth}
              className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <RefreshCw className="size-3.5" />
            </button>
          </div>
        )}

        {health?.save && !health.save.ok && (
          <div className="flex shrink-0 items-center gap-2 border-b border-border bg-danger/10 px-4 py-2 text-[13px] text-danger">
            <CircleAlert className="size-4 shrink-0" />
            <span className="min-w-0 flex-1">{t('app.saveFailed', { msg: health.save.error ?? '' })}</span>
          </div>
        )}

        {view === 'home' && <HomeScreen imagesStatus={imagesStatus} onSelect={changeView} />}

        {chatLike && (
          <>
            <ChatView
              chat={activeChat}
              streamText={stream && stream.chatId === activeChatId ? stream.text : null}
              streamThinking={stream && stream.chatId === activeChatId ? stream.thinking : null}
              error={error}
              onDismissError={() => setError(null)}
              uploading={!!uploadProgress}
              mode={view === 'code' ? 'code' : view === 'chat' ? 'chat' : 'docs'}
              onSuggest={(q) => void send(q)}
              onPickFiles={(fs) => void handleUpload(fs)}
              onPickFolder={() => setFolderPickerOpen(true)}
              onApplyEdits={async (messageId, apply, overwrite) => {
                if (!activeChat) return
                try {
                  const { chat } = await api.applyEdits(activeChat.id, messageId, apply, overwrite)
                  setChats((cs) => cs.map((c) => (c.id === chat.id ? chat : c)))
                } catch (e) {
                  setError(errMsg(e))
                }
              }}
              onRevertEdits={async (backupId) => {
                if (!activeChat) return
                try {
                  const { chat } = await api.revertEdits(activeChat.id, backupId)
                  setChats((cs) => cs.map((c) => (c.id === chat.id ? chat : c)))
                } catch (e) {
                  setError(errMsg(e))
                }
              }}
            />

            {view === 'code' && activeChat && (activeChat.codeSelection?.length ?? 0) > 0 && (
              <div className="flex shrink-0 items-center justify-center pb-1">
                <span className="flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
                  <ListTree className="size-3" />
                  {activeChat.codeSelection!.length === 1
                    ? t('app.selectionPillOne')
                    : t('app.selectionPillMany', { n: activeChat.codeSelection!.length })}
                  <button
                    title={t('app.selectionPillClear')}
                    onClick={() => changeSelection(activeChat.id, [])}
                    className="grid h-4 w-4 cursor-pointer place-items-center rounded-full hover:bg-accent hover:text-foreground"
                  >
                    <X className="size-3" />
                  </button>
                </span>
              </div>
            )}

            <Composer
              value={composer}
              onChange={setComposer}
              onSend={() => void send()}
              onStop={stopStreaming}
              onAttach={(fs) => void handleUpload(fs)}
              streaming={!!stream && stream.chatId === activeChatId}
              busy={!!stream || !!uploadProgress}
              progress={uploadProgress}
              hasDoc={!!activeChat && activeChat.documents.length > 0}
              canAttach={view === 'docs' || view === 'code'}
              codeMode={view === 'code'}
            />
          </>
        )}

        {/* always mounted: a running generation (progress, Cancel, result) must
            survive switching to Chat/Docs/Home and back (review finding) */}
        <div className={view === 'images' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'}>
          <ImagesPanel active={view === 'images'} confirm={confirm} onHelp={(id) => setHelpOpen(id)} />
        </div>

        {(view === 'docs' || view === 'code') && drag > 0 && (
          <div className="pointer-events-none absolute inset-2 z-40 grid place-items-center rounded-2xl border-2 border-dashed border-ring bg-background/80">
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <FileUp className="size-8" />
              <span className="text-sm font-medium">{t('app.dropDocuments')}</span>
            </div>
          </div>
        )}
      </main>

      {confirmReq && (
        <ConfirmDialog
          opts={confirmReq.opts}
          onResolve={(ok) => {
            confirmReq.resolve(ok)
            setConfirmReq(null)
          }}
        />
      )}

      <LibraryPanel open={libraryOpen} onClose={() => setLibraryOpen(false)} />
      <DashboardPanel
        open={dashboardOpen}
        onClose={() => setDashboardOpen(false)}
        onHelp={(id) => {
          setDashboardOpen(false)
          setHelpOpen(id)
        }}
      />
      <HelpCenter
        open={helpOpen !== false}
        initialArticle={typeof helpOpen === 'string' ? helpOpen : null}
        onClose={() => setHelpOpen(false)}
      />
      <ArchitecturePanel open={architectureOpen} onClose={() => setArchitectureOpen(false)} />
      <TipsPanel open={tipsOpen} onClose={() => setTipsOpen(false)} />
      <AiLibraryPanel
        open={aiLibraryOpen}
        onClose={() => setAiLibraryOpen(false)}
        health={health}
        imagesStatus={imagesStatus}
        prefs={settings.modelPrefs}
        onSaved={(s) => setSettings(s)}
      />
      {folderPickerOpen && (
        <FolderPicker onSelect={(p) => void pickCodeFolder(p)} onClose={() => setFolderPickerOpen(false)} />
      )}

      {showOnboarding && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4">
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl"
          >
            <h2 className="text-base font-semibold">{t('app.onboardTitle')}</h2>
            <ol className="mt-3 space-y-2 text-sm leading-relaxed">
              {[t('app.onboardStep1'), t('app.onboardStep2'), t('app.onboardStep3'), t('app.onboardStep4')].map((step, i) => (
                <li key={step} className="flex items-start gap-2.5">
                  <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
                    {i + 1}
                  </span>
                  <span>{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-3 text-sm font-medium">{t('app.onboardStays')}</p>
            <label className="mt-3 flex cursor-pointer items-center gap-2 text-[13px] text-muted-foreground">
              <input
                type="checkbox"
                checked={onboardDontShow}
                onChange={(e) => setOnboardDontShow(e.target.checked)}
                className="size-3.5 accent-[var(--brand)]"
              />
              {t('app.onboardDontShow')}
            </label>
            <div className="mt-4 flex items-center justify-between">
              <button
                onClick={() => {
                  dismissOnboarding()
                  setHelpOpen('getting-started')
                }}
                className="cursor-pointer text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
              >
                {t('app.onboardGuide')}
              </button>
              <Button size="sm" onClick={dismissOnboarding} autoFocus>
                {t('app.onboardGotIt')}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
