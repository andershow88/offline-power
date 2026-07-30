import { type ReactNode, useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronRight, X } from 'lucide-react'
import { cx, displayModel, errMsg } from '../lib/util'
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
const fmtInt = (n: number) => n.toLocaleString('en-US')

/** Local calendar date as YYYY-MM-DD — the statistics API works in dates, not timestamps. */
const localDay = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

const daysAgo = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() - n)
  return d
}

type Preset = 'today' | '7d' | '30d' | '90d' | 'all' | 'custom'

const PRESETS: Array<{ id: Preset; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: '7d', label: '7 days' },
  { id: '30d', label: '30 days' },
  { id: '90d', label: '90 days' },
  { id: 'all', label: 'All time' },
  { id: 'custom', label: 'Custom' },
]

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

const CHIP_LABEL: Record<Level, string> = { ok: 'Healthy', warn: 'Attention', bad: 'Critical', info: 'Info' }

function Chip({ level, label }: { level: Level; label?: string }) {
  return (
    <span className={cx('rounded-full px-2 py-0.5 text-[11px] font-medium', CHIP[level])}>
      {label ?? CHIP_LABEL[level]}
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
    return <p className="text-sm text-muted-foreground">No questions in this period yet.</p>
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
    return <p className="text-sm text-muted-foreground">No questions in this period yet.</p>
  }
  const max = Math.max(1, ...days.map((x) => x.n))
  return (
    <div>
      <div className="flex h-24 items-end gap-px border-b border-border">
        {days.map((x) => (
          <div
            key={x.day}
            title={`${x.day} — ${x.n} ${x.n === 1 ? 'question' : 'questions'}`}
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
          Learn more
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

type EstModel = 'qwen3-1.7b-param' | 'qwen3-4b-param' | 'qwen3-8b-Param'
// typical 4-bit .gguf file sizes, used for the RAM headroom check
const MODEL_GB: Record<EstModel, number> = {
  'qwen3-1.7b-param': 1.4,
  'qwen3-4b-param': 2.5,
  'qwen3-8b-Param': 5.2,
}
// per-question bands incl. reasoning, anchored on real measurements of this
// machine (1.7B ≈ 5.6 s total, 4B 10–25 s observed); Speed = lower half,
// Quality = upper half. Estimates, not guarantees.
const RESPONSE_BAND: Record<EstModel, { speed: string; quality: string }> = {
  'qwen3-1.7b-param': { speed: '4–9 s', quality: '7–14 s' },
  'qwen3-4b-param': { speed: '10–18 s', quality: '14–25 s' },
  'qwen3-8b-Param': { speed: '14–24 s', quality: '18–35 s' },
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
    fetch('/api/stats')
      .then(async (r) => {
        if (!r.ok) throw new Error(`Request failed (${r.status})`)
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
    fetch(qs ? `/api/statistics?${qs}` : '/api/statistics')
      .then(async (r) => {
        if (!r.ok) throw new Error(`Request failed (${r.status})`)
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
      ? { label: 'May be unstable', level: 'bad' }
      : chunksMax >= 25_000
        ? { label: 'Heavy', level: 'warn' }
        : { label: 'Comfortable', level: 'ok' }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-semibold">Dashboard</h2>
          <button
            title="Close"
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
                  {p.label}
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
                <span className="text-xs text-muted-foreground">to</span>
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
              <Spinner className="size-4" /> Loading…
            </div>
          )}

          {stat && (
            <div className={cx('space-y-6', statLoading && 'opacity-60')}>
              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
                <Card label="Questions asked" value={fmtInt(stat.questions)} />
                <Card
                  label="Document search · chat-only"
                  value={`${fmtInt(stat.retrievals)} · ${fmtInt(stat.chatOnly)}`}
                  sub="with documents vs chat-only"
                />
                <Card
                  label="Avg response time"
                  value={`${(stat.avgTotalMs / 1000).toFixed(1)} s`}
                  sub={`first token avg ${(stat.avgTtftMs / 1000).toFixed(1)} s`}
                />
                <Card label="Chats" value={stats ? fmtInt(stats.chats.count) : '—'} />
                <Card
                  label="Documents"
                  value={stats ? fmtInt(docs.length) : '—'}
                  sub={stats ? fmtBytes(docBytes) : undefined}
                />
                <Card
                  label="Storage used"
                  value={stats ? fmtBytes(stats.data.storeBytes + stats.data.libraryBytes + stats.data.imagesBytes) : '—'}
                  sub={stats && stats.data.imagesBytes > 0 ? `images ${fmtBytes(stats.data.imagesBytes)}` : undefined}
                />
                {(stat.images > 0 || (stats?.images.count ?? 0) > 0) && (
                  <Card
                    label="Images generated"
                    value={fmtInt(stat.images)}
                    sub={
                      stat.images > 0
                        ? `avg ${(stat.avgImageMs / 1000).toFixed(0)} s each · ${stats ? fmtInt(stats.images.count) : '—'} stored`
                        : `${stats ? fmtInt(stats.images.count) : '—'} stored`
                    }
                  />
                )}
                {stat.errors > 0 && <Card label="Errors" value={fmtInt(stat.errors)} danger />}
              </div>

              <Section title="Questions per day">
                <DailyChart daily={stat.daily} from={from} to={to} />
              </Section>

              {stat.perDoc.length > 0 && (
                <Section title="Documents by usage">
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
            <Section title="Health">
              <div className="space-y-2">
                <HealthRow
                  title="RAM"
                  level={ramLevel}
                  value={report ? `${fmtGb(report.used)} of ${fmtGb(report.total)} used (${report.usedPct} %)` : '—'}
                  onHelp={onHelp}
                >
                  {report && (
                    <>
                      <div>{fmtGb(report.available)} available</div>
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
                        ? `${fmtGb(engine.vramUsed)} used`
                        : `${fmtGb(engine.vramUsed)} of ${fmtGb(engine.vramTotal)}`
                      : 'No model loaded'
                  }
                >
                  {engine?.unified && 'Unified memory — shared with RAM'}
                </HealthRow>
                <HealthRow
                  title="Disk"
                  level={diskLevel}
                  value={disk ? `${fmtGb(disk.free)} free of ${fmtGb(disk.total)}` : 'Not available'}
                  onHelp={onHelp}
                >
                  {diskLevel === 'warn' && 'Free space is getting low — consider clearing some room.'}
                  {diskLevel === 'bad' && 'Very little free space — indexing new documents may fail.'}
                </HealthRow>
                <HealthRow
                  title="Context"
                  level="info"
                  value={stats.models.contextSize ? `${fmtInt(stats.models.contextSize)} tokens` : '—'}
                >
                  {stats.models.loaded.length > 0
                    ? `In memory: ${stats.models.loaded.map((m) => `${displayModel(m.name)} (${m.sizeGb} GB)`).join(', ')}`
                    : 'No model in memory'}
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
              Capacity estimator
            </button>
            {estOpen && (
              <div className="mt-2 rounded-xl border border-border p-3.5">
                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs text-muted-foreground">
                    Documents
                    <input
                      type="number"
                      min={1}
                      value={estDocs}
                      onChange={(e) => setEstDocs(Number(e.target.value))}
                      className={estimatorInput}
                    />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    Pages per document
                    <input
                      type="number"
                      min={1}
                      value={estPages}
                      onChange={(e) => setEstPages(Number(e.target.value))}
                      className={estimatorInput}
                    />
                  </label>
                  <label className="text-xs text-muted-foreground">
                    Model
                    <select
                      value={estModel}
                      onChange={(e) => setEstModel(e.target.value as EstModel)}
                      className={estimatorInput}
                    >
                      <option value="qwen3-1.7b-param">qwen3-1.7b-param</option>
                      <option value="qwen3-4b-param">qwen3-4b-param</option>
                      <option value="qwen3-8b-Param">qwen3-8b-Param</option>
                    </select>
                  </label>
                  <div className="text-xs text-muted-foreground">
                    Priority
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
                          {p === 'speed' ? 'Speed' : 'Quality'}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
                <div className="mt-3 space-y-1 border-t border-border pt-3">
                  <Row label="Extracted text" value={`≈ ${(chars / MB).toFixed(chars / MB < 10 ? 1 : 0)} MB`} />
                  <Row label="Chunks" value={`${fmtInt(chunksMin)} – ${fmtInt(chunksMax)}`} />
                  <Row
                    label="Index size on disk"
                    value={`${fmtInt(Math.round(indexMbMin))} – ${fmtInt(Math.round(indexMbMax))} MB`}
                  />
                  <Row label="Indexing time" value={`${fmtDur(embedSecMin)} – ${fmtDur(embedSecMax)}`} />
                  <Row label="Per-question response" value={responseBand} />
                  <Row
                    label="Memory the model needs"
                    value={`≈ ${(MODEL_GB[estModel] + 1.5).toFixed(1)} GB while answering`}
                  />
                  <div className="flex items-center justify-between gap-3 pt-1 text-sm">
                    <span className="text-muted-foreground">Verdict</span>
                    <Chip level={verdict.level} label={verdict.label} />
                  </div>
                </div>
                <p className="mt-3 text-xs text-muted-foreground">
                  Estimates from measurements on this machine, with safety margins — not guarantees.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
