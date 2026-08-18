import { type MouseEvent as ReactMouseEvent, useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Download,
  FileText,
  Folder as FolderIcon,
  FolderInput,
  FolderPlus,
  LibraryBig,
  ListChecks,
  MessageSquare,
  MoreHorizontal,
  Moon,
  PanelLeftClose,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Sun,
  Trash2,
} from 'lucide-react'
import type { Chat, Folder, Health } from '../../shared/types'
import { cx, relativeTime } from '../lib/util'
import { getLang, t, toggleLang } from '../lib/i18n'
import { modelLabel } from '../lib/modelNames'
import { Button, Dropdown, InlineEdit, MenuItem, Spinner } from './ui'
import { Logo } from './Logo'

const DEFAULT_WIDTH = 272
const MIN_WIDTH = 200
const MAX_WIDTH = 440

const clampWidth = (w: number) => Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, w))

/** ~60 chars of collapsed text around the first match, for search results. */
function snippet(content: string, q: string): string {
  const text = content.replace(/\s+/g, ' ')
  const idx = text.toLowerCase().indexOf(q)
  const start = idx < 0 ? 0 : Math.max(0, idx - 20)
  const end = Math.min(text.length, start + 60)
  return (start > 0 ? '…' : '') + text.slice(start, end).trim() + (end < text.length ? '…' : '')
}

interface SidebarProps {
  open: boolean
  onClose: () => void
  folders: Folder[]
  chats: Chat[]
  activeChatId: string | null
  streamingChatId: string | null
  health: Health | null
  theme: 'light' | 'dark'
  onToggleTheme: () => void
  onNewChat: () => void
  onSelectChat: (id: string) => void
  onRenameChat: (id: string, title: string) => void
  onMoveChat: (id: string, folderId: string | null) => void
  onDeleteChat: (id: string) => void
  /** bulk delete — resolves true when the user confirmed and deletion ran */
  onDeleteChats: (ids: string[]) => Promise<boolean>
  onCreateFolder: (name: string) => void
  onRenameFolder: (id: string, name: string) => void
  onDeleteFolder: (id: string) => void
  onRefreshHealth: () => void
  /** opens the AI Library dialog (model aliases + dropdown ranks) */
  onOpenAiLibrary: () => void
}

function CountBadge({ count }: { count: number }) {
  return (
    <span className="shrink-0 rounded-full bg-muted px-1.5 py-px text-[11px] text-muted-foreground">{count}</span>
  )
}

function ChatRow({
  chat,
  active,
  streaming,
  indent,
  meta,
  folders,
  selectMode,
  selected,
  onSelect,
  onToggleSelect,
  onRename,
  onMove,
  onDelete,
}: {
  chat: Chat
  active: boolean
  streaming: boolean
  indent?: boolean
  /** second line under the title — relative time, or a match snippet in search results */
  meta: string
  folders: Folder[]
  selectMode: boolean
  selected: boolean
  onSelect: () => void
  onToggleSelect: () => void
  onRename: (title: string) => void
  onMove: (folderId: string | null) => void
  onDelete: () => void
}) {
  const [editing, setEditing] = useState(false)
  const [menuView, setMenuView] = useState<'main' | 'move'>('main')

  const exportChat = async () => {
    try {
      const r = await fetch('/api/chats/' + chat.id + '/export?format=md')
      if (!r.ok) throw new Error('Export failed (' + r.status + ')')
      const blob = await r.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = (chat.title || 'chat') + '.md'
      a.click()
      URL.revokeObjectURL(a.href)
    } catch (e) {
      // no toast system — a visible alert beats a silent nothing
      window.alert(t('sidebar.exportFailed', { msg: e instanceof Error ? e.message : String(e) }))
    }
  }

  if (editing) {
    return (
      <InlineEdit
        value={chat.title}
        onSubmit={onRename}
        onDone={() => setEditing(false)}
        className={cx(indent ? 'ml-5 w-[calc(100%-1.25rem)]' : 'w-full')}
      />
    )
  }

  return (
    <div
      onClick={selectMode ? onToggleSelect : onSelect}
      draggable={!selectMode}
      onDragStart={(e) => {
        if (selectMode) return
        e.dataTransfer.setData('application/x-chat-id', chat.id)
        e.dataTransfer.effectAllowed = 'move'
      }}
      className={cx(
        'group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm',
        indent && 'ml-5',
        (selectMode ? selected : active) ? 'bg-accent' : 'hover:bg-accent/60',
      )}
    >
      {selectMode && (
        <span
          className={cx(
            'grid size-4 shrink-0 place-items-center rounded border',
            selected ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background',
          )}
        >
          {selected && <Check className="size-3" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="truncate">{chat.title === 'New chat' ? t('app.newChat') : chat.title}</div>
        <div className="truncate text-[11px] text-muted-foreground">{meta}</div>
      </div>
      {streaming && <Spinner className="size-3 shrink-0 text-muted-foreground" />}
      {chat.documents.length > 0 && !streaming && (
        <FileText className="size-3.5 shrink-0 text-muted-foreground/60" />
      )}
      {!selectMode && (
        <div
          className={cx('shrink-0', active ? '' : 'opacity-0 group-hover:opacity-100')}
          onClick={(e) => e.stopPropagation()}
        >
          <Dropdown
            onOpen={() => setMenuView('main')}
            trigger={
              <button className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-border/60 hover:text-foreground">
                <MoreHorizontal className="size-4" />
              </button>
            }
          >
            {(close) =>
              menuView === 'main' ? (
                <>
                  <MenuItem
                    icon={<Pencil className="size-3.5" />}
                    onClick={() => {
                      setEditing(true)
                      close()
                    }}
                  >
                    {t('common.rename')}
                  </MenuItem>
                  <MenuItem icon={<FolderInput className="size-3.5" />} onClick={() => setMenuView('move')}>
                    {t('sidebar.moveTo')}
                  </MenuItem>
                  <MenuItem
                    icon={<Download className="size-3.5" />}
                    onClick={() => {
                      close()
                      void exportChat()
                    }}
                  >
                    {t('sidebar.export')}
                  </MenuItem>
                  <MenuItem
                    danger
                    icon={<Trash2 className="size-3.5" />}
                    onClick={() => {
                      close()
                      onDelete()
                    }}
                  >
                    {t('common.delete')}
                  </MenuItem>
                </>
              ) : (
                <>
                  {chat.folderId !== null && (
                    <MenuItem
                      onClick={() => {
                        close()
                        onMove(null)
                      }}
                    >
                      {t('sidebar.removeFromFolder')}
                    </MenuItem>
                  )}
                  {folders
                    .filter((f) => f.id !== chat.folderId)
                    .map((f) => (
                      <MenuItem
                        key={f.id}
                        icon={<FolderIcon className="size-3.5" />}
                        onClick={() => {
                          close()
                          onMove(f.id)
                        }}
                      >
                        {f.name}
                      </MenuItem>
                    ))}
                  {folders.length === 0 && (
                    <div className="px-2.5 py-1.5 text-xs text-muted-foreground">{t('sidebar.noFoldersYet')}</div>
                  )}
                </>
              )
            }
          </Dropdown>
        </div>
      )}
    </div>
  )
}

function FolderRow({
  folder,
  count,
  collapsed,
  onToggle,
  onRename,
  onDelete,
  onDropChat,
}: {
  folder: Folder
  count: number
  collapsed: boolean
  onToggle: () => void
  onRename: (name: string) => void
  onDelete: () => void
  onDropChat: (chatId: string) => void
}) {
  const [editing, setEditing] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  if (editing) {
    return (
      <InlineEdit value={folder.name} onSubmit={onRename} onDone={() => setEditing(false)} className="w-full" />
    )
  }

  return (
    <div
      onClick={onToggle}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('application/x-chat-id')) {
          e.preventDefault()
          e.dataTransfer.dropEffect = 'move'
          setDragOver(true)
        }
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        setDragOver(false)
        const chatId = e.dataTransfer.getData('application/x-chat-id')
        if (chatId) {
          e.preventDefault()
          onDropChat(chatId)
        }
      }}
      className={cx(
        'group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm',
        dragOver ? 'bg-accent ring-1 ring-brand/60' : 'hover:bg-accent/60',
      )}
    >
      {collapsed ? (
        <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
      ) : (
        <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
      )}
      <FolderIcon className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate font-medium">{folder.name}</span>
      <CountBadge count={count} />
      <div className="shrink-0 opacity-0 group-hover:opacity-100" onClick={(e) => e.stopPropagation()}>
        <Dropdown
          trigger={
            <button className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-border/60 hover:text-foreground">
              <MoreHorizontal className="size-4" />
            </button>
          }
        >
          {(close) => (
            <>
              <MenuItem
                icon={<Pencil className="size-3.5" />}
                onClick={() => {
                  setEditing(true)
                  close()
                }}
              >
                {t('common.rename')}
              </MenuItem>
              <MenuItem
                danger
                icon={<Trash2 className="size-3.5" />}
                onClick={() => {
                  close()
                  onDelete()
                }}
              >
                {t('common.delete')}
              </MenuItem>
            </>
          )}
        </Dropdown>
      </div>
    </div>
  )
}

export function Sidebar(props: SidebarProps) {
  const {
    open,
    onClose,
    folders,
    chats,
    activeChatId,
    streamingChatId,
    health,
    theme,
    onToggleTheme,
    onNewChat,
    onSelectChat,
    onRenameChat,
    onMoveChat,
    onDeleteChat,
    onDeleteChats,
    onCreateFolder,
    onRenameFolder,
    onDeleteFolder,
    onRefreshHealth,
    onOpenAiLibrary,
  } = props

  const [newFolderMode, setNewFolderMode] = useState(false)
  const [query, setQuery] = useState('')
  const [selectMode, setSelectMode] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [resizing, setResizing] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [width, setWidth] = useState(() => {
    try {
      const v = parseInt(localStorage.getItem('odp-sidebar-width') ?? '', 10)
      return Number.isFinite(v) ? clampWidth(v) : DEFAULT_WIDTH
    } catch {
      return DEFAULT_WIDTH
    }
  })
  const [collapsed, setCollapsed] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('collapsedFolders') ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })
  const [chatsCollapsed, setChatsCollapsed] = useState(() => {
    try {
      return localStorage.getItem('odp-chats-collapsed') === '1'
    } catch {
      return false
    }
  })

  useEffect(() => {
    try {
      localStorage.setItem('collapsedFolders', JSON.stringify([...collapsed]))
    } catch {
      /* storage disabled or full — collapsing just won't be remembered */
    }
  }, [collapsed])

  useEffect(() => {
    try {
      localStorage.setItem('odp-chats-collapsed', chatsCollapsed ? '1' : '0')
    } catch {
      /* storage disabled or full — collapsing just won't be remembered */
    }
  }, [chatsCollapsed])

  useEffect(() => {
    try {
      localStorage.setItem('odp-sidebar-width', String(width))
    } catch {
      /* storage disabled or full — the width just won't be remembered */
    }
  }, [width])

  // deleted chats must not linger in the selection
  useEffect(() => {
    setSelected((s) => {
      const ids = new Set(chats.map((c) => c.id))
      const next = new Set([...s].filter((id) => ids.has(id)))
      return next.size === s.size ? s : next
    })
  }, [chats])

  const rootChats = useMemo(
    () => chats.filter((c) => !c.folderId).sort((a, b) => b.updatedAt - a.updatedAt),
    [chats],
  )

  const byFolder = useMemo(() => {
    const m = new Map<string, Chat[]>()
    for (const f of folders) m.set(f.id, [])
    for (const c of chats) {
      if (c.folderId && m.has(c.folderId)) m.get(c.folderId)!.push(c)
    }
    for (const list of m.values()) list.sort((a, b) => b.updatedAt - a.updatedAt)
    return m
  }, [folders, chats])

  // full-text search across titles and message contents, root and folder chats alike
  const q = query.trim().toLowerCase()
  const results = useMemo(() => {
    if (!q) return []
    const out: { chat: Chat; meta: string }[] = []
    for (const c of chats) {
      const msg = c.messages.find((m) => m.content.toLowerCase().includes(q))
      if (!msg && !c.title.toLowerCase().includes(q)) continue
      out.push({ chat: c, meta: msg ? snippet(msg.content, q) : relativeTime(c.updatedAt) })
    }
    return out.sort((a, b) => b.chat.updatedAt - a.chat.updatedAt)
  }, [chats, q])

  const toggleSelectMode = () => {
    setSelectMode((m) => !m)
    setSelected(new Set())
  }

  const toggleSelected = (id: string) =>
    setSelected((s) => {
      const next = new Set(s)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  const deleteSelected = async () => {
    const ok = await onDeleteChats([...selected])
    if (ok) {
      setSelectMode(false)
      setSelected(new Set())
    }
  }

  const startResize = (e: ReactMouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    let raw = startWidth
    setResizing(true)
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    const onMove = (ev: MouseEvent) => {
      raw = startWidth + ev.clientX - startX
      setWidth(clampWidth(raw))
    }
    const onUp = () => {
      setResizing(false)
      document.body.style.cursor = ''
      document.body.style.userSelect = ''
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      // dragged well past the minimum → the user means "close it": retract like
      // the close button would, and keep the pre-drag width for the next open
      if (raw < MIN_WIDTH - 60) {
        setWidth(startWidth)
        onClose()
      }
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const renderChatRow = (c: Chat, meta: string, indent?: boolean) => (
    <ChatRow
      key={c.id}
      chat={c}
      indent={indent}
      meta={meta}
      active={c.id === activeChatId}
      streaming={c.id === streamingChatId}
      folders={folders}
      selectMode={selectMode}
      selected={selected.has(c.id)}
      onSelect={() => onSelectChat(c.id)}
      onToggleSelect={() => toggleSelected(c.id)}
      onRename={(t) => onRenameChat(c.id, t)}
      onMove={(fid) => onMoveChat(c.id, fid)}
      onDelete={() => onDeleteChat(c.id)}
    />
  )

  const healthDot = !health ? 'bg-zinc-400' : !health.modelInstalled ? 'bg-amber-500' : 'bg-brand'

  const healthText = !health
    ? t('sidebar.startingEngine')
    : !health.modelInstalled
      ? health.models.length === 0
        ? t('sidebar.noModel')
        : t('sidebar.modelMissing', { model: modelLabel('chat', health.model) })
      : t('sidebar.modelReady', { model: modelLabel('chat', health.model) })

  // documents still being embedded show up quietly next to the engine status
  const statusText = health?.pendingEmbeds ? t('sidebar.indexing', { status: healthText, n: health.pendingEmbeds }) : healthText

  return (
    <aside
      style={{ width, marginLeft: open ? 0 : -width }}
      className="relative flex h-full shrink-0 flex-col border-r border-border bg-sidebar transition-[margin-left] duration-200"
    >
      <div className="flex items-center justify-between px-3 pb-1 pt-3">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-semibold">
          <Logo className="h-[18px] w-[18px] text-foreground" />
          <span className="truncate">BüttiMind - Local AI Studio</span>
        </span>
        <button
          title={t('sidebar.hide')}
          onClick={onClose}
          className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <PanelLeftClose className="size-4" />
        </button>
      </div>

      <div className="px-3 pt-2">
        <Button variant="outline" className="w-full justify-start gap-2 bg-background" onClick={onNewChat}>
          <Plus className="size-4" /> {t('app.newChat')}
        </Button>
      </div>

      <div className="flex items-center gap-1.5 px-3 pt-2">
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault()
                setQuery('')
              }
            }}
            placeholder={t('sidebar.searchChats')}
            className="h-8 w-full rounded-lg border border-border bg-background pl-8 pr-2 text-sm outline-none placeholder:text-muted-foreground focus:border-ring"
          />
        </div>
        <button
          title={selectMode ? t('sidebar.exitSelection') : t('sidebar.selectChats')}
          onClick={toggleSelectMode}
          className={cx(
            'grid h-8 w-8 shrink-0 cursor-pointer place-items-center rounded-lg',
            selectMode ? 'bg-accent text-foreground' : 'text-muted-foreground hover:bg-accent hover:text-foreground',
          )}
        >
          <ListChecks className="size-4" />
        </button>
      </div>

      <nav className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2 py-4">
        {q ? (
          <section>
            {results.length === 0 && (
              <p className="px-2 py-1 text-xs text-muted-foreground/70">{t('sidebar.noMatches')}</p>
            )}
            {results.map((r) => renderChatRow(r.chat, r.meta))}
          </section>
        ) : (
          <>
            <section
              // dropping a chat on the plain list pulls it back out of its folder
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes('application/x-chat-id')) {
                  e.preventDefault()
                  e.dataTransfer.dropEffect = 'move'
                }
              }}
              onDrop={(e) => {
                const chatId = e.dataTransfer.getData('application/x-chat-id')
                if (chatId) {
                  e.preventDefault()
                  onMoveChat(chatId, null)
                }
              }}
            >
              <div
                onClick={() => setChatsCollapsed((c) => !c)}
                className="group flex cursor-pointer items-center gap-1.5 rounded-lg px-2 py-1.5 text-sm hover:bg-accent/60"
              >
                {chatsCollapsed ? (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <MessageSquare className="size-4 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate font-medium">{t('sidebar.chats')}</span>
                <CountBadge count={rootChats.length} />
              </div>
              {!chatsCollapsed && (
                <>
                  {rootChats.length === 0 && (
                    <p className="px-2 py-1 text-xs text-muted-foreground/70">{t('sidebar.noChats')}</p>
                  )}
                  {rootChats.map((c) => renderChatRow(c, relativeTime(c.updatedAt)))}
                </>
              )}
            </section>

            <section>
              <div className="mb-1 flex items-center justify-between px-2">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{t('sidebar.folders')}</span>
                <button
                  title={t('sidebar.newFolder')}
                  onClick={() => setNewFolderMode(true)}
                  className="grid h-6 w-6 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <FolderPlus className="size-3.5" />
                </button>
              </div>
              {newFolderMode && (
                <InlineEdit
                  value=""
                  placeholder={t('sidebar.folderName')}
                  className="mb-1 w-full"
                  onSubmit={onCreateFolder}
                  onDone={() => setNewFolderMode(false)}
                />
              )}
              {folders.length === 0 && !newFolderMode && (
                <p className="px-2 py-1 text-xs text-muted-foreground/70">{t('sidebar.organize')}</p>
              )}
              {folders.map((f) => {
                const list = byFolder.get(f.id) ?? []
                const isCollapsed = collapsed.has(f.id)
                return (
                  <div key={f.id}>
                    <FolderRow
                      folder={f}
                      count={list.length}
                      collapsed={isCollapsed}
                      onToggle={() =>
                        setCollapsed((s) => {
                          const n = new Set(s)
                          if (n.has(f.id)) n.delete(f.id)
                          else n.add(f.id)
                          return n
                        })
                      }
                      onRename={(name) => onRenameFolder(f.id, name)}
                      onDelete={() => onDeleteFolder(f.id)}
                      onDropChat={(chatId) => onMoveChat(chatId, f.id)}
                    />
                    {!isCollapsed && list.length === 0 && (
                      <p className="ml-5 px-2 py-1 text-xs text-muted-foreground/70">{t('sidebar.emptyFolder')}</p>
                    )}
                    {!isCollapsed && list.map((c) => renderChatRow(c, relativeTime(c.updatedAt)))}
                  </div>
                )
              })}
            </section>
          </>
        )}
      </nav>

      {selectMode && (
        <div className="flex shrink-0 items-center gap-2 border-t border-border p-3">
          <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{t('sidebar.nSelected', { n: selected.size })}</span>
          <Button size="sm" variant="danger" disabled={selected.size === 0} onClick={() => void deleteSelected()}>
            {t('common.delete')}
          </Button>
          <Button size="sm" variant="outline" onClick={toggleSelectMode}>
            {t('common.cancel')}
          </Button>
        </div>
      )}

      <div className="space-y-1 border-t border-border p-3">
        {/* px-1.5 + a size-4 icon slot + gap-2 — the exact metrics of the theme
            button below, so the dot sits in the same column as the Sun/Moon icon */}
        <div className="flex items-center gap-2 px-1.5 text-xs text-muted-foreground">
          <span className="grid size-4 shrink-0 place-items-center">
            <span
              className={cx('h-3 w-3 rounded-full', healthDot, healthDot === 'bg-brand' && 'status-pulse')}
            />
          </span>
          <span className="min-w-0 flex-1 truncate" title={statusText}>
            {statusText}
          </span>
          <button
            title={t('ailib.open')}
            aria-label={t('ailib.open')}
            onClick={onOpenAiLibrary}
            className="grid h-6 w-6 cursor-pointer place-items-center rounded-md hover:bg-accent hover:text-foreground"
          >
            <LibraryBig className="size-3" />
          </button>
          <button
            title={t('sidebar.recheckEngine')}
            onClick={onRefreshHealth}
            className="grid h-6 w-6 cursor-pointer place-items-center rounded-md hover:bg-accent hover:text-foreground"
          >
            <RefreshCw className="size-3" />
          </button>
        </div>
        <div className="flex items-center gap-1">
          <button
            onClick={onToggleTheme}
            className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-[13px] text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {theme === 'dark' ? <Sun className="size-4" /> : <Moon className="size-4" />}
            {theme === 'dark' ? t('sidebar.lightMode') : t('sidebar.darkMode')}
          </button>
          <button
            onClick={toggleLang}
            title={t('app.langSwitch')}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-[11px] font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {getLang() === 'de' ? 'EN' : 'DE'}
          </button>
          <button
            title={t('sidebar.about')}
            onClick={() => setAboutOpen(true)}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <Code2 className="size-4" />
          </button>
        </div>
      </div>

      {aboutOpen && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={() => setAboutOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3">
              <Logo className="h-9 w-9 text-foreground" />
              <div>
                <div className="text-sm font-semibold">BüttiMind - Local AI Studio</div>
                <div className="text-xs text-muted-foreground">{t('sidebar.version', { v: __APP_VERSION__, d: __BUILD_DATE__ })}</div>
              </div>
            </div>
            <div className="mt-4 space-y-1.5 text-[13px] leading-relaxed">
              <div>
                <span className="text-muted-foreground">Developer:</span> Anderson Büttenbender
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">
                Private, non-commercial software built for personal use. Runs fully offline — documents and
                conversations never leave this computer. Provided as is, without warranty of any kind.
              </p>
            </div>
            <div className="mt-4 flex items-end justify-between gap-3">
              <div className="text-[11px] leading-relaxed text-muted-foreground">
                Copyright © 2026 BüttiMind
                <br />
                Anderson Büttenbender
              </div>
              <Button size="sm" onClick={() => setAboutOpen(false)} autoFocus>
                Close
              </Button>
            </div>
          </div>
        </div>
      )}

      {open && (
        <div
          onMouseDown={startResize}
          onDoubleClick={() => setWidth(DEFAULT_WIDTH)}
          title="Drag to resize · double-click to reset"
          className={cx(
            'absolute right-0 top-0 z-10 h-full w-[3px] cursor-col-resize',
            resizing ? 'bg-brand/60' : 'hover:bg-brand/40',
          )}
        />
      )}
    </aside>
  )
}
