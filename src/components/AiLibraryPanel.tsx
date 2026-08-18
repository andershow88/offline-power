import { useEffect, useMemo, useState } from 'react'
import { Check, LibraryBig, X } from 'lucide-react'
import type { Health, ImagesStatus, ModelPrefCategory, ModelPrefs, Settings } from '../../shared/types'
import { api } from '../lib/api'
import { errMsg } from '../lib/util'
import { t } from '../lib/i18n'
import { stripGguf } from '../lib/modelNames'
import { Button, Spinner } from './ui'

interface DraftEntry {
  alias: string
  rank: string
}
type Draft = Record<ModelPrefCategory, Record<string, DraftEntry>>

const emptyDraft = (): Draft => ({ chat: {}, code: {}, image: {} })

function draftFromPrefs(prefs: ModelPrefs | undefined): Draft {
  const d = emptyDraft()
  for (const cat of ['chat', 'code', 'image'] as const) {
    for (const [name, pref] of Object.entries(prefs?.[cat] ?? {})) {
      d[cat][name] = { alias: pref.alias ?? '', rank: pref.rank !== undefined ? String(pref.rank) : '' }
    }
  }
  return d
}

/** Draft → ModelPrefs: trim aliases, drop empty entries, ignore invalid ranks. */
function prefsFromDraft(draft: Draft): ModelPrefs {
  const out: ModelPrefs = {}
  for (const cat of ['chat', 'code', 'image'] as const) {
    const clean: Record<string, { alias?: string; rank?: number }> = {}
    for (const [name, entry] of Object.entries(draft[cat])) {
      const pref: { alias?: string; rank?: number } = {}
      const alias = entry.alias.trim()
      if (alias) pref.alias = alias.slice(0, 60)
      const rank = Number(entry.rank)
      if (entry.rank.trim() !== '' && Number.isFinite(rank)) pref.rank = Math.round(rank)
      if (pref.alias !== undefined || pref.rank !== undefined) clean[name] = pref
    }
    if (Object.keys(clean).length > 0) out[cat] = clean
  }
  return out
}

/**
 * The AI Library: every configured model, grouped the way the app actually
 * assigns them — one shared pool for Chat/Documents/image-prompt LLMs, an
 * independent Code pool, and the image models. Aliases and ranks are display
 * preferences only; the technical name stays visible and untouched.
 */
export function AiLibraryPanel({
  open,
  onClose,
  health,
  imagesStatus,
  prefs,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  health: Health | null
  imagesStatus: ImagesStatus | null
  prefs: ModelPrefs | undefined
  onSaved: (settings: Settings) => void
}) {
  const [draft, setDraft] = useState<Draft>(emptyDraft)
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setDraft(draftFromPrefs(prefs))
    setSaved(false)
    setError(null)
  }, [open, prefs])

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

  const sections = useMemo(
    () =>
      [
        { cat: 'chat' as const, title: t('ailib.catChat'), note: t('ailib.catChatNote'), models: health?.models ?? [] },
        { cat: 'code' as const, title: t('ailib.catCode'), note: t('ailib.catCodeNote'), models: health?.codeModels ?? [] },
        {
          cat: 'image' as const,
          title: t('ailib.catImage'),
          note: t('ailib.catImageNote'),
          models: (imagesStatus?.models ?? []).map((m) => m.tag),
        },
      ] as const,
    [health, imagesStatus],
  )

  if (!open) return null

  const entry = (cat: ModelPrefCategory, name: string): DraftEntry => draft[cat][name] ?? { alias: '', rank: '' }
  const setEntry = (cat: ModelPrefCategory, name: string, patch: Partial<DraftEntry>) => {
    setSaved(false)
    setDraft((d) => ({ ...d, [cat]: { ...d[cat], [name]: { ...entry(cat, name), ...patch } } }))
  }

  /** Same alias twice within one pool would be ambiguous — flag it, never block. */
  const duplicates = (cat: ModelPrefCategory, models: readonly string[]): Set<string> => {
    const seen = new Map<string, number>()
    for (const m of models) {
      const alias = entry(cat, m).alias.trim().toLowerCase()
      if (alias) seen.set(alias, (seen.get(alias) ?? 0) + 1)
    }
    return new Set([...seen.entries()].filter(([, n]) => n > 1).map(([a]) => a))
  }

  async function saveAll() {
    setSaving(true)
    setError(null)
    try {
      const { settings } = await api.setModelPrefs(prefsFromDraft(draft))
      onSaved(settings)
      setSaved(true)
    } catch (e) {
      setError(errMsg(e))
    } finally {
      setSaving(false)
    }
  }

  const inputCls =
    'h-8 w-full rounded-lg border border-border bg-background px-2 text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring'

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-5 py-3">
          <LibraryBig className="size-4 shrink-0 text-muted-foreground" />
          <h2 className="min-w-0 flex-1 truncate text-base font-semibold">{t('ailib.title')}</h2>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          <p className="text-[13px] leading-relaxed text-muted-foreground">{t('ailib.intro')}</p>
          {error && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">{error}</div>
          )}
          {sections.map((s) => {
            const dups = duplicates(s.cat, s.models)
            return (
              <section key={s.cat}>
                <h3 className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{s.title}</h3>
                <p className="mb-2 mt-0.5 text-xs text-muted-foreground">{s.note}</p>
                {s.models.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t('ailib.none')}</p>
                ) : (
                  <div className="overflow-hidden rounded-xl border border-border">
                    <div className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4.5rem] gap-2 border-b border-border bg-muted/50 px-3 py-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      <span>{t('ailib.colTechnical')}</span>
                      <span>{t('ailib.colAlias')}</span>
                      <span>{t('ailib.colRank')}</span>
                    </div>
                    {s.models.map((m) => {
                      const e = entry(s.cat, m)
                      const isDup = !!e.alias.trim() && dups.has(e.alias.trim().toLowerCase())
                      return (
                        <div
                          key={m}
                          className="grid grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_4.5rem] items-center gap-2 border-b border-border/60 px-3 py-1.5 last:border-b-0"
                        >
                          <code className="min-w-0 truncate font-mono text-xs" title={m}>
                            {stripGguf(m)}
                          </code>
                          <div className="min-w-0">
                            <input
                              value={e.alias}
                              maxLength={60}
                              placeholder={t('ailib.aliasPlaceholder')}
                              onChange={(ev) => setEntry(s.cat, m, { alias: ev.target.value })}
                              className={inputCls}
                            />
                            {isDup && <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-500">{t('ailib.duplicate')}</p>}
                          </div>
                          <input
                            value={e.rank}
                            inputMode="numeric"
                            placeholder="–"
                            onChange={(ev) => setEntry(s.cat, m, { rank: ev.target.value.replace(/[^\d-]/g, '') })}
                            className={inputCls}
                            title={t('ailib.rankTitle')}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
              </section>
            )
          })}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border px-5 py-3">
          <span className="min-w-0 truncate text-xs text-muted-foreground">
            {saved ? t('ailib.saved') : t('ailib.footerHint')}
          </span>
          <Button size="sm" onClick={() => void saveAll()} disabled={saving}>
            {saving ? <Spinner className="size-3.5" /> : <Check className="size-3.5" />} {t('ailib.save')}
          </Button>
        </div>
      </div>
    </div>
  )
}
