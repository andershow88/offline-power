import { type ReactNode, useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { errMsg } from '../lib/util'
import { apiFetch } from '../lib/api'
import { t } from '../lib/i18n'
import { Button, Spinner } from './ui'

interface LibraryDoc {
  docId: string
  name: string
  pageCount: number
  chunkCount: number
  totalTokens: number
  embedded: boolean
  indexedAt: number
  bytes: number
}

/** The slice of GET /api/stats this panel reads. */
interface LibraryStats {
  library: { docs: LibraryDoc[]; pendingEmbeds: number; failedEmbeds?: number }
  orphans: { count: number; bytes: number }
}

const MB = 1024 ** 2
const GB = 1024 ** 3

/** bytes → "X.X MB" below 1 GB, "X.X GB" above */
const fmtBytes = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${(b / MB).toFixed(1)} MB`)

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

export function LibraryPanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [stats, setStats] = useState<LibraryStats | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<LibraryDoc[] | null>(null)
  const [previewLoading, setPreviewLoading] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [freed, setFreed] = useState<number | null>(null)
  const [cleanupError, setCleanupError] = useState<string | null>(null)

  const loadStats = useCallback(async () => {
    try {
      const r = await apiFetch('/api/stats')
      if (!r.ok) throw new Error(t('common.requestFailed', { status: r.status }))
      setStats((await r.json()) as LibraryStats)
      setError(null)
    } catch (e) {
      setError(errMsg(e))
    }
  }, [])

  useEffect(() => {
    if (!open) return
    setStats(null)
    setError(null)
    setPreview(null)
    setFreed(null)
    setCleanupError(null)
    void loadStats()
  }, [open, loadStats])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault() // consumed: must not also stop a running generation
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  async function startCleanup() {
    setPreviewLoading(true)
    setCleanupError(null)
    setFreed(null)
    try {
      const r = await apiFetch('/api/maintenance/orphans')
      if (!r.ok) throw new Error(t('common.requestFailed', { status: r.status }))
      const { orphans } = (await r.json()) as { orphans: LibraryDoc[] }
      if (orphans.length === 0) {
        // the stats were stale — nothing left to remove
        setPreview(null)
        void loadStats()
      } else {
        setPreview(orphans)
      }
    } catch (e) {
      setCleanupError(errMsg(e))
    } finally {
      setPreviewLoading(false)
    }
  }

  async function confirmCleanup(docs: LibraryDoc[]) {
    setDeleting(true)
    setCleanupError(null)
    try {
      const r = await apiFetch('/api/maintenance/cleanup', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ docIds: docs.map((d) => d.docId) }),
      })
      if (!r.ok) throw new Error(t('common.requestFailed', { status: r.status }))
      const { freedBytes } = (await r.json()) as { freedBytes: number }
      setFreed(freedBytes)
      setPreview(null)
      void loadStats()
    } catch (e) {
      setCleanupError(errMsg(e))
    } finally {
      setDeleting(false)
    }
  }

  async function apiRetryEmbeds() {
    try {
      const { api } = await import('../lib/api')
      await api.retryEmbeds()
      void loadStats()
    } catch (e) {
      setCleanupError(errMsg(e))
    }
  }

  const docs = stats?.library.docs ?? []

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[85vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-semibold">{t('library.title')}</h2>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
              {error}
            </div>
          )}
          {!stats && !error && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Spinner className="size-4" /> {t('common.loading')}
            </div>
          )}

          {stats && (
            <>
              <Section title={t('library.documents')}>
                {docs.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('library.empty')}</p>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-border">
                    <table className="w-full text-[13px]">
                      <thead>
                        <tr className="border-b border-border text-left text-xs text-muted-foreground">
                          <th className="px-3 py-2 font-medium">{t('library.document')}</th>
                          <th className="px-3 py-2 text-right font-medium">{t('library.pages')}</th>
                          <th className="px-3 py-2 text-right font-medium">{t('library.chunks')}</th>
                          <th className="px-3 py-2 text-right font-medium">{t('library.size')}</th>
                          <th className="px-3 py-2 font-medium">{t('library.status')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {docs.map((d) => (
                          <tr key={d.docId} className="border-b border-border/60 last:border-b">
                            <td className="max-w-52 truncate px-3 py-1.5" title={d.name}>
                              {d.name}
                            </td>
                            <td className="px-3 py-1.5 text-right">{d.pageCount}</td>
                            <td className="px-3 py-1.5 text-right">{d.chunkCount}</td>
                            <td className="px-3 py-1.5 text-right">{(d.bytes / MB).toFixed(1)} MB</td>
                            <td className="px-3 py-1.5 text-muted-foreground">{d.embedded ? t('library.indexed') : t('library.indexingNow')}</td>
                          </tr>
                        ))}
                        <tr className="font-medium">
                          <td className="px-3 py-1.5">
                            {docs.length} {docs.length === 1 ? t('library.docOne') : t('library.docMany')}
                          </td>
                          <td className="px-3 py-1.5 text-right">{docs.reduce((a, d) => a + d.pageCount, 0)}</td>
                          <td className="px-3 py-1.5 text-right">{docs.reduce((a, d) => a + d.chunkCount, 0)}</td>
                          <td className="px-3 py-1.5 text-right">
                            {(docs.reduce((a, d) => a + d.bytes, 0) / MB).toFixed(1)} MB
                          </td>
                          <td className="px-3 py-1.5" />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                )}
                {stats.library.pendingEmbeds > 0 && (
                  <p className="mt-1.5 text-xs text-amber-600 dark:text-amber-400">
                    {stats.library.pendingEmbeds === 1
                      ? t('library.stillIndexingOne')
                      : t('library.stillIndexingMany', { n: stats.library.pendingEmbeds })}
                  </p>
                )}
                {(stats.library.failedEmbeds ?? 0) > 0 && (
                  <div className="mt-1.5 flex items-center justify-between gap-3">
                    <p className="min-w-0 text-xs text-danger">
                      {stats.library.failedEmbeds === 1
                        ? t('library.embedFailedOne')
                        : t('library.embedFailedMany', { n: stats.library.failedEmbeds ?? 0 })}
                    </p>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => {
                        void apiRetryEmbeds()
                      }}
                    >
                      {t('library.retryIndexing')}
                    </Button>
                  </div>
                )}
              </Section>

              <Section title={t('library.cleanup')}>
                {freed !== null && (
                  <p className="mb-2 text-sm text-emerald-600 dark:text-emerald-400">{t('library.freed', { size: fmtBytes(freed) })}</p>
                )}
                {cleanupError && <p className="mb-2 text-sm text-danger">{cleanupError}</p>}
                {preview ? (
                  <div className="rounded-xl border border-border bg-muted/40 p-3">
                    <p className="text-sm leading-relaxed text-muted-foreground">{t('library.cleanupExplain')}</p>
                    <div className="mt-2 space-y-1">
                      {preview.map((d) => (
                        <div key={d.docId} className="flex items-baseline justify-between gap-3 text-[13px]">
                          <span className="min-w-0 truncate" title={d.name}>
                            {d.name}
                          </span>
                          <span className="shrink-0 text-muted-foreground">{fmtBytes(d.bytes)}</span>
                        </div>
                      ))}
                    </div>
                    <div className="mt-2 flex items-baseline justify-between border-t border-border pt-2 text-[13px] font-medium">
                      <span>{t('library.total')}</span>
                      <span>{fmtBytes(preview.reduce((a, d) => a + d.bytes, 0))}</span>
                    </div>
                    <div className="mt-3 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setPreview(null)} disabled={deleting}>
                        {t('common.cancel')}
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => void confirmCleanup(preview)}
                        disabled={deleting}
                      >
                        {deleting && <Spinner className="size-3.5" />}{' '}
                        {t('library.deleteN', { n: preview.length, items: preview.length === 1 ? t('library.item') : t('library.items') })}
                      </Button>
                    </div>
                  </div>
                ) : stats.orphans.count === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('library.nothingToClean')}</p>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm">
                      {stats.orphans.count === 1
                        ? t('library.leftoverOne', { size: fmtBytes(stats.orphans.bytes) })
                        : t('library.leftoverMany', { n: stats.orphans.count, size: fmtBytes(stats.orphans.bytes) })}
                    </span>
                    <Button variant="outline" size="sm" onClick={() => void startCleanup()} disabled={previewLoading}>
                      {previewLoading && <Spinner className="size-3.5" />} {t('library.cleanUp')}
                    </Button>
                  </div>
                )}
              </Section>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
