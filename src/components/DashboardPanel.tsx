import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { cx, errMsg } from '../lib/util'
import { apiFetch } from '../lib/api'
import { getLang, t } from '../lib/i18n'
import { modelLabel, sortModelsByRank } from '../lib/modelNames'
import { Spinner } from './ui'

interface MemoryReport {
  total: number
  available: number
  used: number
  usedPct: number
  status: 'healthy' | 'attention' | 'critical'
  threshold: string
  explanation: string
  recommendation: string
}

/** The slice of GET /api/stats this panel reads. */
interface Stats {
  memory: {
    processRss: number
    systemTotal: number
    systemFree: number
    report: MemoryReport
    engine: null | { vramTotal: number; vramUsed: number; unified: boolean }
  }
  disk: null | { total: number; free: number }
  data: { storeBytes: number; libraryBytes: number; imagesBytes: number }
  library: { docs: Array<{ bytes: number }>; pendingEmbeds: number }
  images: { count: number; generating: boolean }
  chats: { count: number; messages: number }
  models: { loaded: Array<{ name: string; sizeGb: number }>; contextSize: number | null }
}

/** GET /api/statistics — usage aggregates for a date range. */
interface Statistics {
  questions: number
  retrievals: number
  chatOnly: number
  errors: number
  avgTtftMs: number
  avgTotalMs: number
  images: number
  avgImageMs: number
  perDoc: Array<{ name: string; questions: number }>
  daily: Array<{ day: string; questions: number }>
}

const MB = 1024 ** 2
const GB = 1024 ** 3

/** bytes → "X.X MB" below 1 GB, "X.X GB" above */
const fmtBytes = (b: number) => (b >= GB ? `${(b / GB).toFixed(1)} GB` : `${(b / MB).toFixed(1)} MB`)
const fmtGb = (b: number) => `${(b / GB).toFixed(1)} GB`
const fmtInt = (n: number) => n.toLocaleString(getLang() === 'de' ? 'de-DE' : 'en-US')

/** Local calendar date as YYYY-MM-DD — the statistics API works in dates, not timestamps. */
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d
}

type Preset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom'

const PRESETS = [
  { id: 'today', labelKey: 'dash.today' },
  { id: '7d', labelKey: 'dash.7d' },
  { id: '30d', labelKey: 'dash.30d' },
  { id: '90d', labelKey: 'dash.90d' },
  { id: 'all', labelKey: 'dash.allTime' },
  { id: 'custom', labelKey: 'dash.custom' },
] as const

function rangeFor(preset: Preset, customFrom: string, customTo: string): { from?: string; to?: string } {
  const today = localDay(new Date())
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case '7d':
      return { from: localDay(daysAgo(6)), to: today }
    case '30d':
      return { from: localDay(daysAgo(29)), to: today }
    case '90d':
      return { from: localDay(daysAgo(89)), to: today }
    case 'custom':
      return { from: customFrom || undefined, to: customTo || undefined }
    case 'all':
      return {}
  }
}

type Level = 'ok' | 'warn' | 'bad' | 'info'

const CHIP: Record<Level, string> = {
  ok: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  warn: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  bad: 'bg-red-500/10 text-red-600 dark:text-red-400',
  info: 'bg-muted text-muted-foreground',
}

const chipLabel = (level: Level): string =>
  level === 'ok' ? t('dash.healthy') : level === 'warn' ? t('dash.attention') : level === 'bad' ? t('dash.critical') : t('dash.info')

function Chip({ level, label }: { level: Level; label?: string }) {
  return (
    <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-medium', CHIP[level])}>
      {label ?? chipLabel(level)}
    </span>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3 className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between gap-3 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <span className="text-right">{value}</span>
    </div>
  )
}

function Card({ label, value, sub, danger }: { label: string; value: string; sub?: string; danger?: boolean }) {
  return (
    <div className="rounded-xl border border-border bg-muted/30 px-3.5 py-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cx('mt-1 text-xl font-semibold tracking-tight', danger && 'text-danger')}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div>}
    </div>
  )
}

/** Questions per day as plain divs — one flex column per day, height scaled to the busiest day. */
function DailyChart({ daily, from, to }: { daily: Statistics['daily']; from?: string; to?: string }) {
  if (daily.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('dash.noQuestions')}</p>
  }
  const parse = (day: string) => {
    const [y, m, d] = day.split('-').map(Number)
    return new Date(y, m - 1, d)
  }
  const start = from ?? daily[0].day
  const end = to ?? daily[daily.length - 1].day
  const byDay = new Map(daily.map((d) => [d.day, d.questions]))
  const days: Array<{ day: string; n: number }> = []
  const endDate = parse(end)
  // fill the gaps so the time axis is honest. Very long ranges keep the NEWEST
  // 450 days — truncating from the start, not the end (review finding: the old
  // cap cut off the recent end and showed an all-zero chart for long ranges)
  const startDate = parse(start)
  const minStart = new Date(endDate)
  minStart.setDate(minStart.getDate() - 449)
  if (startDate < minStart) startDate.setTime(minStart.getTime())
  for (let d = startDate; d <= endDate && days.length < 450; d.setDate(d.getDate() + 1)) {
    const key = localDay(d)
    days.push({ day: key, n: byDay.get(key) ?? 0 })
  }
  if (days.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('dash.noQuestions')}</p>
  }
  const max = Math.max(1, ...days.map((x) => x.n))
  return (
    <div>
      <div className="flex h-24 items-end gap-px border-b border-border">
        {days.map((x) => (
          <div
            key={x.day}
            title={`${x.day} — ${x.n} ${x.n === 1 ? t('dash.questionWord') : t('dash.questionsWord')}`}
            className="flex h-full flex-1 items-end"
          >
            {x.n > 0 && (
              <div className="w-full rounded-t-sm bg-brand/80" style={{ height: `${Math.max(4, (x.n / max) * 100)}%` }} />
            )}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-muted-foreground">
        <span>{days[0].day}</span>
        <span>{days[days.length - 1].day}</span>
      </div>
    </div>
  )
}

function HealthRow({
  title,
  level,
  value,
  onHelp,
  children,
}: {
  title: string
  level: Level
  value: string
  onHelp?: (articleId: string) => void
  children?: ReactNode
}) {
  return (
    <div className="rounded-xl border border-border px-3.5 py-2.5">
      <div className="flex items-center gap-2">
        <span className="w-16 shrink-0 text-sm font-medium">{title}</span>
        <Chip level={level} />
        <span className="min-w-0 flex-1 truncate text-right text-sm text-muted-foreground" title={value}>
          {value}
        </span>
      </div>
      {children && <div className="mt-1.5 text-xs leading-relaxed text-muted-foreground">{children}</div>}
      {onHelp && (level === 'warn' || level === 'bad') && (
        <button
          onClick={() => onHelp('warnings-and-status')}
          className="mt-1.5 cursor-pointer text-xs underline underline-offset-2 hover:opacity-80"
        >
          {t('common.learnMore')}
        </button>
      )}
    </div>
  )
}

// ---- capacity estimator: MEASURED constants (this machine, real corpus) ----
const CHARS_PER_PAGE = 2_800 // measured on real corpus
const CHARS_PER_TOKEN_MIN = 2.6 // measured: German contract (token-dense text)
const CHARS_PER_TOKEN_MAX = 3.9 // measured: NASA handbook (token-light text)
const TOKENS_PER_CHUNK = 390 // measured average chunk size
const EMBED_TOKENS_PER_S = 5_686 // embedding throughput measured on this machine
const VECTOR_BYTES_PER_CHUNK = 4 * 1024 // 4 KB of vectors per chunk

type EstModel =
  | 'qwen3-1.7b-param'
  | 'llama3.2-3b'
  | 'qwen3-4b-param'
  | 'llama3.1-8b'
  | 'qwen3-8b-Param'
  | 'qwen3-14b'
// .gguf file sizes of the bundled models, used for the RAM headroom check
const MODEL_GB: Record<EstModel, number> = {
  'qwen3-1.7b-param': 1.4,
  'llama3.2-3b': 2.0,
  'qwen3-4b-param': 2.5,
  'llama3.1-8b': 4.9,
  'qwen3-8b-Param': 5.2,
  'qwen3-14b': 9.3,
}
// per-question bands incl. reasoning. The 1.7B/4B/8B bands are real
// measurements on this machine class; bands marked ≈ are scaled from those by
// model size (14B additionally anchored on a measured 8B-vs-14B comparison).
const RESPONSE_BAND: Record<EstModel, { speed: string; quality: string }> = {
  'qwen3-1.7b-param': { speed: '4–9 s', quality: '7–14 s' },
  'llama3.2-3b': { speed: '≈ 8–14 s', quality: '≈ 11–20 s' },
  'qwen3-4b-param': { speed: '10–18 s', quality: '14–25 s' },
  'llama3.1-8b': { speed: '≈ 14–24 s', quality: '≈ 18–35 s' },
  'qwen3-8b-Param': { speed: '14–24 s', quality: '18–35 s' },
  'qwen3-14b': { speed: '≈ 24–41 s', quality: '≈ 31–60 s' },
}
/** Estimator options follow the same AI-Library rank as the chat dropdown (prefs are keyed by filename). */
const estModelsOrdered = (): EstModel[] =>
  sortModelsByRank('chat', (Object.keys(MODEL_GB) as EstModel[]).map((m) => `${m}.gguf`)).map(
    (f) => f.replace(/\.gguf$/i, '') as EstModel,
  )

// image generation: anchored on real measurements of this machine
// (z-image-turbo 512² = 22 s and 1024² = 72 s; flux2-klein 768² = 20 s),
// other sizes interpolated/scaled linearly by pixel count.
type EstImgModel = 'z-image-turbo' | 'flux2-klein'
const IMG_SIZES = [
  { label: '1024 × 1024', px: 1024 * 1024 },
  { label: '1024 × 768', px: 1024 * 768 },
  { label: '768 × 768', px: 768 * 768 },
  { label: '512 × 512', px: 512 * 512 },
] as const
function imageSeconds(model: EstImgModel, px: number): { s: number; measured: boolean } {
  if (model === 'z-image-turbo') {
    const a = 512 * 512
    const b = 1024 * 1024
    const s = Math.round(22 + ((72 - 22) * (px - a)) / (b - a))
    return { s, measured: px === a || px === b }
  }
  return { s: Math.max(6, Math.round((20 * px) / (768 * 768))), measured: px === 768 * 768 }
}

const fmtDur = (s: number) => (s < 90 ? `${Math.max(1, Math.round(s))} s` : `${Math.round(s / 60)} min`)

const estimatorInput =
  'mt-1 w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm text-foreground outline-none focus:border-ring'

export function DashboardPanel({
  open,
  onClose,
  onHelp,
}: {
  open: boolean
  onClose: () => void
  onHelp: (articleId: string) => void
}) {
  const [stats, setStats] = useState<Stats | null>(null)
  const [statsError, setStatsError] = useState<string | null>(null)
  const [stat, setStat] = useState<Statistics | null>(null)
  const [statError, setStatError] = useState<string | null>(null)
  const [statLoading, setStatLoading] = useState(false)
  const [preset, setPreset] = useState<Preset>('30d')
  const [customFrom, setCustomFrom] = useState(() => localDay(daysAgo(29)))
  const [customTo, setCustomTo] = useState(() => localDay(new Date()))
  const [estOpen, setEstOpen] = useState(false)
  const [estDocs, setEstDocs] = useState(10)
  const [estPages, setEstPages] = useState(100)
  const [estModel, setEstModel] = useState<EstModel>('qwen3-4b-param')
  const [estPriority, setEstPriority] = useState<'speed' | 'quality'>('speed')
  const [estImgModel, setEstImgModel] = useState<EstImgModel>('z-image-turbo')
  const [estImgSize, setEstImgSize] = useState<(typeof IMG_SIZES)[number]>(IMG_SIZES[0])
  const estRef = useRef<HTMLElement>(null)
  // opening the estimator scrolls it fully into view — it sits at the panel's bottom
  useEffect(() => {
    if (estOpen) setTimeout(() => estRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 30)
  }, [estOpen])

  // fetch once on open — no polling
  useEffect(() => {
    if (!open) return
    setStats(null)
    setStatsError(null)
    apiFetch('/api/stats')
      .then(async (r) => {
        if (!r.ok) throw new Error(t('common.requestFailed', { status: r.status }))
        return (await r.json()) as Stats
      })
      .then(setStats)
      .catch((e) => setStatsError(errMsg(e)))
  }, [open])

  useEffect(() => {
    if (!open) return
    const { from, to } = rangeFor(preset, customFrom, customTo)
    const params = new URLSearchParams()
    if (from) params.set('from', from)
    if (to) params.set('to', to)
    const qs = params.toString()
    let cancelled = false
    setStatLoading(true)
    apiFetch(qs ? `/api/statistics?${qs}` : '/api/statistics')
      .then(async (r) => {
        if (!r.ok) throw new Error(t('common.requestFailed', { status: r.status }))
        return (await r.json()) as { stats: Statistics }
      })
      .then((j) => {
        if (cancelled) return
        setStat(j.stats)
        setStatError(null)
      })
      .catch((e) => {
        if (!cancelled) setStatError(errMsg(e))
      })
      .finally(() => {
        if (!cancelled) setStatLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, preset, customFrom, customTo])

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

  const { from, to } = rangeFor(preset, customFrom, customTo)

  const report = stats?.memory.report ?? null
  const ramLevel: Level = !report ? 'info' : report.status === 'healthy' ? 'ok' : report.status === 'attention' ? 'warn' : 'bad'
  const disk = stats?.disk ?? null
  const diskLevel: Level = !disk ? 'info' : disk.free < 8 * GB ? 'bad' : disk.free < 20 * GB ? 'warn' : 'ok'
  const engine = stats?.memory.engine ?? null
  const docs = stats?.library.docs ?? []
  const docBytes = docs.reduce((a, d) => a + d.bytes, 0)

  // ---- capacity estimator ----
  const chars = Math.max(1, estDocs) * Math.max(1, estPages) * CHARS_PER_PAGE
  const tokensMin = chars / CHARS_PER_TOKEN_MAX
  const tokensMax = chars / CHARS_PER_TOKEN_MIN
  const chunksMin = Math.ceil(tokensMin / TOKENS_PER_CHUNK)
  const chunksMax = Math.ceil(tokensMax / TOKENS_PER_CHUNK)
  // index on disk = extracted text (~1 byte/char) + vectors per chunk
  const indexMbMin = (chars + chunksMin * VECTOR_BYTES_PER_CHUNK) / MB
  const indexMbMax = (chars + chunksMax * VECTOR_BYTES_PER_CHUNK) / MB
  const embedSecMin = tokensMin / EMBED_TOKENS_PER_S
  const embedSecMax = tokensMax / EMBED_TOKENS_PER_S
  const responseBand = RESPONSE_BAND[estModel][estPriority]
  const availGb = report ? report.available / GB : null
  // verdict uses the UPPER end of the chunk range — estimates carry safety margins
  const verdict: { label: string; level: Level } =
    (availGb !== null && MODEL_GB[estModel] + 1.5 > availGb) || chunksMax >= 60_000
      ? { label: t('est.unstable'), level: 'bad' }
      : chunksMax >= 25_000
        ? { label: t('est.heavy'), level: 'warn' }
        : { label: t('est.comfortable'), level: 'ok' }
  const imgEst = imageSeconds(estImgModel, estImgSize.px)

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-semibold">{t('dash.title')}</h2>
          <button
            title={t('common.close')}
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto p-5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex overflow-hidden rounded-lg border border-border">
              {PRESETS.map((p) => (
                <button
                  key={p.id}
                  onClick={() => setPreset(p.id)}
                  className={cx(
                    'cursor-pointer px-2.5 py-1.5 text-[13px] transition-colors',
                    preset === p.id ? 'bg-accent font-medium' : 'text-muted-foreground hover:bg-accent/60',
                  )}
                >
                  {t(p.labelKey)}
                </button>
              ))}
            </div>
            {preset === 'custom' && (
              <div className="flex items-center gap-1.5">
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-lg border border-border bg-background px-2 py-1 text-[13px] outline-none [color-scheme:light] focus:border-ring dark:[color-scheme:dark]"
                />
                <span className="text-xs text-muted-foreground">{t('dash.rangeTo')}</span>
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-lg border border-border bg-background px-2 py-1 text-[13px] outline-none [color-scheme:light] focus:border-ring dark:[color-scheme:dark]"
                />
              </div>
            )}
          </div>

          {(statsError || statError) && (
            <div className="rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
              {statsError ?? statError}
            </div>
          )}
          {!stat && !statError && (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Spinner className="size-4" /> {t('common.loading')}
            </div>
          )}

          {stat && (
            <div className={cx('space-y-6', statLoading && 'opacity-60')}>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <Card label={t('dash.questionsAsked')} value={fmtInt(stat.questions)} />
                <Card
                  label={t('dash.searchVsChat')}
                  value={`${fmtInt(stat.retrievals)} · ${fmtInt(stat.chatOnly)}`}
                  sub={t('dash.searchVsChatSub')}
                />
                <Card
                  label={t('dash.avgResponse')}
                  value={`${(stat.avgTotalMs / 1000).toFixed(1)} s`}
                  sub={t('dash.firstTokenAvg', { s: (stat.avgTtftMs / 1000).toFixed(1) })}
                />
                <Card label={t('dash.chats')} value={stats ? fmtInt(stats.chats.count) : '—'} />
                <Card
                  label={t('dash.documents')}
                  value={stats ? fmtInt(docs.length) : '—'}
                  sub={stats ? fmtBytes(docBytes) : undefined}
                />
                <Card
                  label={t('dash.storageUsed')}
                  value={stats ? fmtBytes(stats.data.storeBytes + stats.data.libraryBytes + stats.data.imagesBytes) : '—'}
                  sub={stats && stats.data.imagesBytes > 0 ? t('dash.imagesPart', { size: fmtBytes(stats.data.imagesBytes) }) : undefined}
                />
                {(stat.images > 0 || (stats?.images.count ?? 0) > 0) && (
                  <Card
                    label={t('dash.imagesGenerated')}
                    value={fmtInt(stat.images)}
                    sub={
                      stat.images > 0
                        ? t('dash.imagesAvg', { s: (stat.avgImageMs / 1000).toFixed(0), stored: stats ? fmtInt(stats.images.count) : '—' })
                        : t('dash.imagesStored', { stored: stats ? fmtInt(stats.images.count) : '—' })
                    }
                  />
                )}
                {stat.errors > 0 && <Card label={t('dash.errors')} value={fmtInt(stat.errors)} danger />}
              </div>

              <Section title={t('dash.questionsPerDay')}>
                <DailyChart daily={stat.daily} from={from} to={to} />
              </Section>

              {stat.perDoc.length > 0 && (
                <Section title={t('dash.docsByUsage')}>
                  <div className="space-y-1">
                    {stat.perDoc.slice(0, 8).map((d) => (
                      <div key={d.name} className="flex items-baseline justify-between gap-3 text-[13px]">
                        <span className="min-w-0 truncate" title={d.name}>
                          {d.name}
                        </span>
                        <span className="shrink-0 text-muted-foreground">{fmtInt(d.questions)}</span>
                      </div>
                    ))}
                  </div>
                </Section>
              )}
            </div>
          )}

          {stats && (
            <Section title={t('dash.health')}>
              <div className="space-y-2">
                <HealthRow
                  title="RAM"
                  level={ramLevel}
                  value={report ? t('dash.ramUsed', { used: fmtGb(report.used), total: fmtGb(report.total), pct: report.usedPct }) : '—'}
                  onHelp={onHelp}
                >
                  {report && (
                    <>
                      <div>{t('dash.available', { avail: fmtGb(report.available) })}</div>
                      {report.status !== 'healthy' && (
                        <>
                          <div className="mt-1">{report.threshold}</div>
                          <div className="mt-1">{report.explanation}</div>
                          <div className="mt-1">{report.recommendation}</div>
                        </>
                      )}
                    </>
                  )}
                </HealthRow>
                <HealthRow
                  title="VRAM"
                  level="info"
                  value={
                    engine
                      ? engine.unified
                        ? t('dash.vramUsed', { used: fmtGb(engine.vramUsed) })
                        : t('dash.vramOf', { used: fmtGb(engine.vramUsed), total: fmtGb(engine.vramTotal) })
                      : t('dash.noModelLoaded')
                  }
                >
                  {engine?.unified && t('dash.unifiedNote')}
                </HealthRow>
                <HealthRow
                  title="Disk"
                  level={diskLevel}
                  value={disk ? t('dash.diskFree', { free: fmtGb(disk.free), total: fmtGb(disk.total) }) : t('dash.notAvailable')}
                  onHelp={onHelp}
                >
                  {diskLevel === 'warn' && t('dash.diskWarn')}
                  {diskLevel === 'bad' && t('dash.diskBad')}
                </HealthRow>
                <HealthRow
                  title={t('dash.context')}
                  level="info"
                  value={stats.models.contextSize ? t('dash.tokens', { n: fmtInt(stats.models.contextSize) }) : '—'}
                >
                  {stats.models.loaded.length > 0
                    ? t('dash.inMemoryList', { list: stats.models.loaded.map((m) => `${modelLabel(['chat', 'code'], m.name)} (${m.sizeGb} GB)`).join(', ') })
                    : t('dash.noModelInMemory')}
                </HealthRow>
              </div>
            </Section>
          )}

          <section ref={estRef}>
            <button
              onClick={() => setEstOpen((o) => !o)}
              className="flex cursor-pointer items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground transition-colors hover:text-foreground"
            >
              {estOpen ? <ChevronDown className="size-3.5" /> : <ChevronRight className="size-3.5" />}
              {t('est.title')}
            </button>
            {estOpen && (
              <div className="mt-2 rounded-xl border border-border p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-muted-foreground">
                    {t('est.docs')}
                    <input
                      type="number"
                      min={1}
                      value={estDocs}
                      onChange={(e) => setEstDocs(Number(e.target.value))}
                      className={estimatorInput}
                    />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    {t('est.pagesPerDoc')}
                    <input
                      type="number"
                      min={1}
                      value={estPages}
                      onChange={(e) => setEstPages(Number(e.target.value))}
                      className={estimatorInput}
                    />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    {t('est.model')}
                    <select
                      value={estModel}
                      onChange={(e) => setEstModel(e.target.value as EstModel)}
                      className={estimatorInput}
                    >
                      {estModelsOrdered().map((m) => (
                        <option key={m} value={m}>
                          {modelLabel('chat', `${m}.gguf`, m)} ({MODEL_GB[m]} GB)
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="text-xs text-muted-foreground">
                    {t('est.priority')}
                    <div className="mt-1 flex overflow-hidden rounded-lg border border-border">
                      {(['speed', 'quality'] as const).map((p) => (
                        <button
                          key={p}
                          onClick={() => setEstPriority(p)}
                          className={cx(
                            'flex-1 cursor-pointer px-2.5 py-1.5 text-[13px] transition-colors',
                            estPriority === p
                              ? 'bg-accent font-medium text-foreground'
                              : 'hover:bg-accent/60',
                          )}
                        >
                          {p === 'speed' ? t('est.speed') : t('est.quality')}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-3 space-y-1 border-t border-border pt-3">
                  <Row label={t('est.extracted')} value={`≈ ${(chars / MB).toFixed(chars / MB < 10 ? 1 : 0)} MB`} />
                  <Row label={t('est.chunks')} value={`${fmtInt(chunksMin)} – ${fmtInt(chunksMax)}`} />
                  <Row
                    label={t('est.indexSize')}
                    value={`${fmtInt(Math.round(indexMbMin))} – ${fmtInt(Math.round(indexMbMax))} MB`}
                  />
                  <Row label={t('est.indexTime')} value={`${fmtDur(embedSecMin)} – ${fmtDur(embedSecMax)}`} />
                  <Row label={t('est.perQuestion')} value={responseBand} />
                  <Row label={t('est.memoryNeeded')} value={t('est.whileAnswering', { gb: (MODEL_GB[estModel] + 1.5).toFixed(1) })} />
                  <div className="flex items-center justify-between gap-3 pt-1 text-sm">
                    <span className="text-muted-foreground">{t('est.verdict')}</span>
                    <Chip level={verdict.level} label={verdict.label} />
                  </div>
                </div>
                <div className="mt-3 border-t border-border pt-3">
                  <div className="mb-2 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {t('est.imagesTitle')}
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <label className="text-xs text-muted-foreground">
                      {t('est.imageModel')}
                      <select
                        value={estImgModel}
                        onChange={(e) => setEstImgModel(e.target.value as EstImgModel)}
                        className={estimatorInput}
                      >
                        <option value="z-image-turbo">z-image-turbo</option>
                        <option value="flux2-klein">flux2-klein</option>
                      </select>
                    </label>
                    <label className="text-xs text-muted-foreground">
                      {t('est.imageSize')}
                      <select
                        value={estImgSize.label}
                        onChange={(e) => setEstImgSize(IMG_SIZES.find((x) => x.label === e.target.value) ?? IMG_SIZES[0])}
                        className={estimatorInput}
                      >
                        {IMG_SIZES.map((x) => (
                          <option key={x.label} value={x.label}>
                            {x.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                  <div className="mt-2">
                    <Row
                      label={t('est.imageTime')}
                      value={`≈ ${imgEst.s} s (${imgEst.measured ? t('est.imageMeasured') : t('est.imageScaled')})`}
                    />
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  {t('est.footnote')} {t('est.scaledNote')}
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
