import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  FileCode2,
  Folder,
  FolderOpen,
  Maximize2,
  Minimize2,
  Minus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react'
import { MAX_CODE_SELECTION } from '../../shared/types'
import { api } from '../lib/api'
import { cx } from '../lib/util'
import { t } from '../lib/i18n'
import { highlightCode, languageForFile } from '../lib/highlight'
import { pathBasename } from '../lib/paths'
import { Spinner } from './ui'

interface CodeFileEntry {
  rel: string
  bytes: number
  lines: number
}

interface DirNode {
  name: string
  /** rel prefix of this directory, '' for the root */
  path: string
  dirs: DirNode[]
  files: CodeFileEntry[]
}

/** Code runs ~3.5 chars per token — a labeled estimate for the footer, not a promise. */
const CHARS_PER_TOKEN = 3.5

function buildTree(files: CodeFileEntry[]): DirNode {
  const root: DirNode = { name: '', path: '', dirs: [], files: [] }
  const dirIndex = new Map<string, DirNode>([['', root]])
  const dirFor = (dirPath: string): DirNode => {
    const hit = dirIndex.get(dirPath)
    if (hit) return hit
    const slash = dirPath.lastIndexOf('/')
    const parent = dirFor(slash >= 0 ? dirPath.slice(0, slash) : '')
    const node: DirNode = { name: dirPath.slice(slash + 1), path: dirPath, dirs: [], files: [] }
    parent.dirs.push(node)
    dirIndex.set(dirPath, node)
    return node
  }
  for (const f of files) {
    const slash = f.rel.lastIndexOf('/')
    dirFor(slash >= 0 ? f.rel.slice(0, slash) : '').files.push(f)
  }
  // office documents are appended to the scan after the sorted walk — sort
  // both dirs and files so every directory reads alphabetically
  for (const node of dirIndex.values()) {
    node.dirs.sort((a, b) => a.name.localeCompare(b.name))
    node.files.sort((a, b) => a.rel.localeCompare(b.rel))
  }
  return root
}

function relsUnder(node: DirNode): string[] {
  const out = node.files.map((f) => f.rel)
  for (const d of node.dirs) out.push(...relsUnder(d))
  return out
}

/** Tri-state checkbox as a plain button — real inputs fight the row layout. */
function TriCheck({ state, onClick }: { state: 'on' | 'off' | 'some'; onClick: () => void }) {
  return (
    <button
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={cx(
        'grid h-4 w-4 shrink-0 cursor-pointer place-items-center rounded border transition-colors',
        state === 'off'
          ? 'border-border bg-background hover:border-ring'
          : 'border-primary bg-primary text-primary-foreground',
      )}
    >
      {state === 'on' && <Check className="size-3" />}
      {state === 'some' && <Minus className="size-3" />}
    </button>
  )
}

/** Match cap: a one-letter flood must never freeze the highlighter. */
const MAX_PREVIEW_MATCHES = 2000

/**
 * Read-only file preview: searchable (highlighted matches, Enter/Shift+Enter
 * to jump, ⌘F focuses the field) and resizable (corner drag + maximize; the
 * size is remembered). Esc clears an active search first, then closes.
 */
function FilePreview({
  folder,
  rel,
  included,
  onToggleInclude,
  onClose,
}: {
  folder: string
  rel: string
  included: boolean
  onToggleInclude: () => void
  onClose: () => void
}) {
  const [content, setContent] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [current, setCurrent] = useState(0)
  const [maximized, setMaximized] = useState(false)
  const [size, setSize] = useState(() => {
    try {
      const s = JSON.parse(localStorage.getItem('odp-preview-size') ?? '') as { w: number; h: number }
      if (Number.isFinite(s.w) && Number.isFinite(s.h)) {
        return {
          w: Math.min(Math.max(s.w, 480), window.innerWidth - 24),
          h: Math.min(Math.max(s.h, 320), window.innerHeight - 24),
        }
      }
    } catch {
      /* defaults below */
    }
    return { w: Math.min(900, window.innerWidth - 64), h: Math.round(window.innerHeight * 0.8) }
  })
  const searchRef = useRef<HTMLInputElement>(null)
  const activeMarkRef = useRef<HTMLElement | null>(null)

  useEffect(() => {
    setContent(null)
    api
      .codeFile(folder, rel)
      .then((r) => setContent(r.content))
      .catch(() => setContent(t('preview.readFailed')))
  }, [folder, rel])

  const q = query.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!content || q.length < 2) return []
    const text = content.toLowerCase()
    const out: number[] = []
    let i = 0
    while (out.length < MAX_PREVIEW_MATCHES) {
      const hit = text.indexOf(q, i)
      if (hit < 0) break
      out.push(hit)
      i = hit + q.length
    }
    return out
  }, [content, q])

  useEffect(() => setCurrent(0), [q, rel])
  useEffect(() => {
    activeMarkRef.current?.scrollIntoView({ block: 'center' })
  }, [current, matches])

  const step = (dir: 1 | -1) => {
    if (matches.length) setCurrent((c) => (c + dir + matches.length) % matches.length)
  }

  // Esc clears the search first, then closes (app convention: defaultPrevented);
  // ⌘F / Ctrl+F belongs to this in-file search while the preview is open
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        if (query) setQuery('')
        else onClose()
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        searchRef.current?.focus()
        searchRef.current?.select()
      }
    }
    document.addEventListener('keydown', onKey, { capture: true })
    return () => document.removeEventListener('keydown', onKey, { capture: true })
  }, [query, onClose])

  // no active search → syntax-highlighted view (language from the extension,
  // memoized; oversized files fall back to plain). An active search switches to
  // the plain rendering so the <mark> jump targets stay exact.
  const highlighted = useMemo(
    () => (content !== null && matches.length === 0 && !q ? highlightCode(content, languageForFile(rel) ?? undefined) : null),
    [content, matches.length, q, rel],
  )

  const body = useMemo(() => {
    if (content === null || matches.length === 0) return content
    const parts: React.ReactNode[] = []
    let last = 0
    matches.forEach((m, idx) => {
      parts.push(content.slice(last, m))
      parts.push(
        <mark
          key={idx}
          ref={
            idx === current
              ? (el: HTMLElement | null) => {
                  activeMarkRef.current = el
                }
              : undefined
          }
          className={
            idx === current
              ? 'rounded-sm bg-amber-400 text-black'
              : 'rounded-sm bg-amber-300/50 text-inherit dark:bg-amber-500/30'
          }
        >
          {content.slice(m, m + q.length)}
        </mark>,
      )
      last = m + q.length
    })
    parts.push(content.slice(last))
    return parts
  }, [content, matches, current, q])

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startY = e.clientY
    const start = size
    document.body.style.cursor = 'nwse-resize'
    const onMove = (ev: MouseEvent) =>
      setSize({
        w: Math.min(Math.max(start.w + ev.clientX - startX, 480), window.innerWidth - 24),
        h: Math.min(Math.max(start.h + ev.clientY - startY, 320), window.innerHeight - 24),
      })
    const onUp = () => {
      document.body.style.cursor = ''
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
      setSize((s) => {
        try {
          localStorage.setItem('odp-preview-size', JSON.stringify(s))
        } catch {
          /* not remembered */
        }
        return s
      })
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-3" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="relative flex max-h-full max-w-full flex-col rounded-2xl border border-border bg-background shadow-xl"
        style={maximized ? { width: 'calc(100vw - 24px)', height: 'calc(100vh - 24px)' } : { width: size.w, height: size.h }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-3">
          <FileCode2 className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1 truncate text-sm font-medium">{rel}</span>
          <TriCheck state={included ? 'on' : 'off'} onClick={onToggleInclude} />
          <span className="text-xs text-muted-foreground">{t('preview.include')}</span>
          <button
            title={maximized ? t('preview.restore') : t('preview.maximize')}
            onClick={() => setMaximized((m) => !m)}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            {maximized ? <Minimize2 className="size-4" /> : <Maximize2 className="size-4" />}
          </button>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="flex shrink-0 items-center gap-1.5 border-b border-border px-4 py-2">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                step(e.shiftKey ? -1 : 1)
              }
            }}
            placeholder={t('preview.searchInFile')}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          />
          {q.length >= 2 && (
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {matches.length
                ? `${current + 1}/${matches.length}${matches.length === MAX_PREVIEW_MATCHES ? '+' : ''}`
                : t('preview.noMatches')}
            </span>
          )}
          <button
            title={t('preview.prevMatch')}
            onClick={() => step(-1)}
            disabled={!matches.length}
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground disabled:opacity-40"
          >
            <ChevronUp className="size-3.5" />
          </button>
          <button
            title={t('preview.nextMatch')}
            onClick={() => step(1)}
            disabled={!matches.length}
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground enabled:hover:bg-accent enabled:hover:text-foreground disabled:opacity-40"
          >
            <ChevronDown className="size-3.5" />
          </button>
          {query && (
            <button
              title={t('preview.clearSearch')}
              onClick={() => setQuery('')}
              className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-4">
          {content === null ? (
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Spinner className="size-4" /> {t('common.loading')}
            </div>
          ) : highlighted ? (
            <pre
              className="hljs whitespace-pre text-xs leading-relaxed"
              // highlight.js escapes the content itself — safe innerHTML
              // eslint-disable-next-line react/no-danger
              dangerouslySetInnerHTML={{ __html: highlighted.html }}
            />
          ) : (
            <pre className="whitespace-pre text-xs leading-relaxed">{body}</pre>
          )}
        </div>
        {!maximized && (
          <div
            onMouseDown={startResize}
            title={t('preview.resize')}
            className="absolute -bottom-1 -right-1 grid h-5 w-5 cursor-nwse-resize place-items-end p-1"
          >
            <div className="h-2.5 w-2.5 rounded-br-sm border-b-2 border-r-2 border-ring" />
          </div>
        )}
      </div>
    </div>
  )
}

interface CodeExplorerProps {
  folder: string
  selection: string[]
  onChangeSelection: (rels: string[]) => void
}

/**
 * Solution-Explorer-style panel for the Code section: the scanned file tree
 * with search, per-file selection (checkboxes drive which files the model
 * reads) and a read-only preview. Shows exactly what the scan sees — binary
 * files and ignored folders stay invisible on purpose.
 */
export function CodeExplorer({ folder, selection, onChangeSelection }: CodeExplorerProps) {
  const [files, setFiles] = useState<CodeFileEntry[] | null>(null)
  const [truncated, setTruncated] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [capHint, setCapHint] = useState(false)
  const [previewRel, setPreviewRel] = useState<string | null>(null)
  const [width, setWidth] = useState(() => {
    try {
      const v = parseInt(localStorage.getItem('odp-explorer-width') ?? '', 10)
      if (Number.isFinite(v)) return Math.min(480, Math.max(200, v))
    } catch {
      /* default below */
    }
    return 264
  })
  const [expanded, setExpanded] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem('odp-explorer-open:' + folder) ?? '[]') as string[])
    } catch {
      return new Set()
    }
  })

  const selected = useMemo(() => new Set(selection), [selection])

  const load = (path: string, fresh = false) => {
    setLoading(true)
    setError(null)
    api
      .codeFiles(path, fresh)
      .then((r) => {
        setFiles(r.files)
        setTruncated(r.truncated)
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    setFiles(null)
    setQuery('')
    setPreviewRel(null)
    try {
      setExpanded(new Set(JSON.parse(localStorage.getItem('odp-explorer-open:' + folder) ?? '[]') as string[]))
    } catch {
      setExpanded(new Set())
    }
    load(folder)
  }, [folder])

  useEffect(() => {
    try {
      localStorage.setItem('odp-explorer-width', String(width))
    } catch {
      /* not remembered */
    }
  }, [width])

  useEffect(() => {
    try {
      localStorage.setItem('odp-explorer-open:' + folder, JSON.stringify([...expanded]))
    } catch {
      /* not remembered */
    }
  }, [expanded, folder])

  const tree = useMemo(() => (files ? buildTree(files) : null), [files])
  const knownRels = useMemo(() => new Set((files ?? []).map((f) => f.rel)), [files])
  // selection entries can go stale when files are renamed outside the app —
  // count and estimate only what still exists (the server drops the rest too)
  const liveSelection = useMemo(() => selection.filter((r) => knownRels.has(r)), [selection, knownRels])
  const selectedBytes = useMemo(() => {
    const map = new Map((files ?? []).map((f) => [f.rel, f.bytes]))
    return liveSelection.reduce((n, r) => n + (map.get(r) ?? 0), 0)
  }, [files, liveSelection])

  const applySelection = (next: Set<string>) => {
    if (next.size > MAX_CODE_SELECTION) {
      setCapHint(true)
      return
    }
    setCapHint(false)
    onChangeSelection([...next])
  }

  const toggleFile = (rel: string) => {
    const next = new Set(selected)
    if (next.has(rel)) next.delete(rel)
    else next.add(rel)
    applySelection(next)
  }

  const toggleDir = (node: DirNode) => {
    const rels = relsUnder(node)
    const next = new Set(selected)
    const allOn = rels.length > 0 && rels.every((r) => next.has(r))
    if (allOn) for (const r of rels) next.delete(r)
    else for (const r of rels) next.add(r)
    applySelection(next)
  }

  const toggleExpand = (dirPath: string) => {
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(dirPath)) next.delete(dirPath)
      else next.add(dirPath)
      return next
    })
  }

  const openPreview = (rel: string) => setPreviewRel(rel)

  const startResize = (e: React.MouseEvent) => {
    e.preventDefault()
    const startX = e.clientX
    const startWidth = width
    document.body.style.cursor = 'col-resize'
    const onMove = (ev: MouseEvent) => setWidth(Math.min(480, Math.max(200, startWidth + ev.clientX - startX)))
    const onUp = () => {
      document.body.style.cursor = ''
      document.removeEventListener('mousemove', onMove)
      document.removeEventListener('mouseup', onUp)
    }
    document.addEventListener('mousemove', onMove)
    document.addEventListener('mouseup', onUp)
  }

  const fileRow = (f: CodeFileEntry, depth: number) => (
    <div
      key={f.rel}
      className="group flex h-7 cursor-pointer items-center gap-1.5 rounded-md pr-1.5 text-[13px] hover:bg-accent"
      style={{ paddingLeft: depth * 14 + 24 }}
      onClick={() => openPreview(f.rel)}
      title={t('explorer.linesTitle', { rel: f.rel, lines: f.lines.toLocaleString() })}
    >
      <TriCheck state={selected.has(f.rel) ? 'on' : 'off'} onClick={() => toggleFile(f.rel)} />
      <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">{f.rel.split('/').pop()}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground opacity-0 group-hover:opacity-100">{f.lines}</span>
    </div>
  )

  const dirRows = (node: DirNode, depth: number): React.ReactNode[] => {
    const rows: React.ReactNode[] = []
    for (const d of node.dirs) {
      const open = expanded.has(d.path)
      const rels = relsUnder(d)
      const onCount = rels.reduce((n, r) => n + (selected.has(r) ? 1 : 0), 0)
      rows.push(
        <div
          key={d.path}
          className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md pr-1.5 text-[13px] hover:bg-accent"
          style={{ paddingLeft: depth * 14 + 6 }}
          onClick={() => toggleExpand(d.path)}
        >
          {open ? (
            <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <TriCheck
            state={onCount === 0 ? 'off' : onCount === rels.length ? 'on' : 'some'}
            onClick={() => toggleDir(d)}
          />
          {open ? (
            <FolderOpen className="size-3.5 shrink-0 text-muted-foreground" />
          ) : (
            <Folder className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className="min-w-0 flex-1 truncate font-medium">{d.name}</span>
        </div>,
      )
      if (open) rows.push(...dirRows(d, depth + 1))
    }
    // dirRows is only ever called for the root and for open directories,
    // so this node's own files always render
    for (const f of node.files) rows.push(fileRow(f, depth))
    return rows
  }

  const q = query.trim().toLowerCase()
  const matches = q && files ? files.filter((f) => f.rel.toLowerCase().includes(q)) : null

  return (
    <div
      className="relative flex h-full shrink-0 flex-col border-r border-border bg-sidebar"
      style={{ width }}
    >
      <div className="flex h-14 shrink-0 items-center gap-2 border-b border-border px-3">
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" title={folder}>
          {pathBasename(folder)}
        </span>
        <button
          title={t('explorer.rescan')}
          onClick={() => load(folder, true)}
          className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          {loading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
        </button>
      </div>

      <div className="shrink-0 p-2">
        <div className="flex h-8 items-center gap-1.5 rounded-lg border border-border bg-background px-2">
          <Search className="size-3.5 shrink-0 text-muted-foreground" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('explorer.findFiles')}
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
          />
          {query && (
            <button
              onClick={() => setQuery('')}
              className="grid h-5 w-5 shrink-0 cursor-pointer place-items-center rounded text-muted-foreground hover:text-foreground"
            >
              <X className="size-3" />
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        {error && <div className="px-1.5 py-2 text-xs text-danger">{error}</div>}
        {!error && !files && (
          <div className="flex items-center gap-2 px-1.5 py-2 text-xs text-muted-foreground">
            <Spinner className="size-3.5" /> {t('explorer.scanning')}
          </div>
        )}
        {files && files.length === 0 && (
          <div className="px-1.5 py-2 text-xs text-muted-foreground">{t('explorer.noFiles')}</div>
        )}
        {matches
          ? matches.map((f) => (
              <div
                key={f.rel}
                className="flex h-7 cursor-pointer items-center gap-1.5 rounded-md px-1.5 text-[13px] hover:bg-accent"
                onClick={() => openPreview(f.rel)}
                title={f.rel}
              >
                <TriCheck state={selected.has(f.rel) ? 'on' : 'off'} onClick={() => toggleFile(f.rel)} />
                <FileCode2 className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="min-w-0 flex-1 truncate">{f.rel}</span>
              </div>
            ))
          : tree && dirRows(tree, 0)}
        {matches && matches.length === 0 && (
          <div className="px-1.5 py-2 text-xs text-muted-foreground">{t('explorer.noMatch', { q: query })}</div>
        )}
      </div>

      <div className="shrink-0 space-y-1 border-t border-border p-2 text-xs text-muted-foreground">
        {truncated && (
          <div className="rounded-md bg-muted px-2 py-1 text-[11px]">
            {t('explorer.truncated')}
          </div>
        )}
        {capHint && (
          <div className="rounded-md bg-muted px-2 py-1 text-[11px] text-amber-600 dark:text-amber-500">
            {t('explorer.capped', { max: MAX_CODE_SELECTION })}
          </div>
        )}
        <div className="flex items-center gap-2 px-0.5">
          <span className="min-w-0 flex-1 truncate">
            {liveSelection.length > 0
              ? t('explorer.selectedSummary', { n: liveSelection.length, tokens: Math.max(1, Math.round(selectedBytes / CHARS_PER_TOKEN / 1000)) })
              : t('explorer.noneSelected', { n: files?.length ?? 0 })}
          </span>
          {liveSelection.length > 0 && (
            <button
              onClick={() => applySelection(new Set())}
              className="shrink-0 cursor-pointer rounded-md px-1.5 py-0.5 hover:bg-accent hover:text-foreground"
            >
              {t('explorer.clear')}
            </button>
          )}
        </div>
      </div>

      {/* right-edge drag handle, same pattern as the chat sidebar */}
      <div
        onMouseDown={startResize}
        className="absolute -right-0.5 top-0 z-10 h-full w-1 cursor-col-resize hover:bg-ring/40"
      />

      {previewRel && (
        <FilePreview
          folder={folder}
          rel={previewRel}
          included={selected.has(previewRel)}
          onToggleInclude={() => toggleFile(previewRel)}
          onClose={() => setPreviewRel(null)}
        />
      )}
    </div>
  )
}
