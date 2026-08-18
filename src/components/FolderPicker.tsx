import { useEffect, useState } from 'react'
import { ChevronRight, CodeXml, Folder, House, X } from 'lucide-react'
import { api } from '../lib/api'
import { errMsg } from '../lib/util'
import { Button, Spinner } from './ui'
import { t } from '../lib/i18n'
import { pathCrumbs, pathSep } from '../lib/paths'

interface FolderPickerProps {
  onSelect: (path: string) => void
  onClose: () => void
}

const RECENT_KEY = 'odp-code-recent-folders'

function readRecents(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as string[]
    return Array.isArray(raw) ? raw.slice(0, 5) : []
  } catch {
    return []
  }
}

export function rememberRecentFolder(path: string): void {
  try {
    const next = [path, ...readRecents().filter((p) => p !== path)].slice(0, 5)
    localStorage.setItem(RECENT_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

/**
 * Local folder browser for the Code section — navigates directories through
 * the server (plain HTTP, no Electron IPC needed), so it works identically in
 * the packaged app and in browser mode.
 */
export function FolderPicker({ onSelect, onClose }: FolderPickerProps) {
  const [current, setCurrent] = useState('')
  const [parent, setParent] = useState<string | null>(null)
  const [home, setHome] = useState('')
  const [dirs, setDirs] = useState<string[]>([])
  const [hasCode, setHasCode] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pathInput, setPathInput] = useState('')
  const recents = readRecents()

  const navigate = (path: string) => {
    setLoading(true)
    setError(null)
    api
      .browseFolders(path)
      .then((r) => {
        setCurrent(r.path)
        setParent(r.parent)
        setHome(r.home)
        setDirs(r.dirs)
        setHasCode(r.hasCode)
        setPathInput(r.path)
      })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    navigate('')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault() // consumed: must not bubble into other Esc handlers
        onClose()
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [onClose])

  const select = (path: string) => {
    rememberRecentFolder(path)
    onSelect(path)
  }

  // breadcrumbs from the current absolute path — separator-agnostic (Windows!)
  const crumbs = pathCrumbs(current)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[70vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold">{t('picker.title')}</h2>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border px-3 py-2 text-[12px]">
          <button
            title={t('picker.homeFolder')}
            onClick={() => navigate(home)}
            className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <House className="size-3.5" />
          </button>
          {crumbs.map((c) => (
            <span key={c.path} className="flex shrink-0 items-center gap-1">
              <ChevronRight className="size-3 text-muted-foreground" />
              <button
                onClick={() => navigate(c.path)}
                className="cursor-pointer rounded px-1 py-0.5 hover:bg-accent"
              >
                {c.name}
              </button>
            </span>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
              <Spinner className="size-4" /> {t('common.loading')}
            </div>
          ) : error ? (
            <p className="px-2 py-4 text-[13px] text-red-500">{error}</p>
          ) : (
            <>
              {parent && (
                <button
                  onClick={() => navigate(parent)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] text-muted-foreground hover:bg-accent"
                >
                  <Folder className="size-4 shrink-0" />
                  ..
                </button>
              )}
              {dirs.map((d) => (
                <button
                  key={d}
                  onClick={() => navigate(current.replace(/[\\/]+$/, '') + pathSep(current) + d)}
                  className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-[13px] hover:bg-accent"
                >
                  <Folder className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate">{d}</span>
                </button>
              ))}
              {dirs.length === 0 && <p className="px-2.5 py-3 text-[13px] text-muted-foreground">{t('picker.noSubfolders')}</p>}
            </>
          )}
        </div>

        {recents.length > 0 && (
          <div className="shrink-0 border-t border-border px-3 py-2">
            <p className="mb-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{t('picker.recent')}</p>
            {recents.map((r) => (
              <button
                key={r}
                onClick={() => select(r)}
                title={r}
                className="flex w-full cursor-pointer items-center gap-2 rounded-lg px-2 py-1 text-[12px] text-muted-foreground hover:bg-accent hover:text-foreground"
              >
                <CodeXml className="size-3.5 shrink-0" />
                <span className="min-w-0 truncate">{r}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex shrink-0 items-center gap-2 border-t border-border p-3">
          <input
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') navigate(pathInput.trim())
            }}
            placeholder={t('picker.pathPlaceholder')}
            spellCheck={false}
            className="h-8 min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 font-mono text-[12px] outline-none placeholder:text-muted-foreground focus:border-ring"
          />
          <Button size="sm" onClick={() => select(current)} disabled={loading || !current}>
            {hasCode ? t('picker.useFolder') : t('picker.useAnyway')}
          </Button>
        </div>
      </div>
    </div>
  )
}
