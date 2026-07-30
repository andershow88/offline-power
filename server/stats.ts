/**
 * Local usage statistics — per-day aggregates only, so the file stays tiny
 * forever (one small object per calendar day, pruned after 400 days). No
 * per-event log, no telemetry, never leaves the machine.
 */
import fs from 'node:fs'
import path from 'node:path'
import { DATA_DIR } from './store'

export interface DayStats {
  questions: number
  retrievals: number
  chatOnly: number
  errors: number
  ttftMsSum: number
  totalMsSum: number
  perDoc: Record<string, number>
  /** generated images (optional — absent in files written by older versions) */
  images?: number
  imageMsSum?: number
}

const FILE = path.join(DATA_DIR, 'stats.json')
const MAX_DAYS = 400

let days: Record<string, DayStats> = {}
let timer: NodeJS.Timeout | null = null

export function loadStats(): void {
  try {
    days = JSON.parse(fs.readFileSync(FILE, 'utf8')) as Record<string, DayStats>
  } catch {
    days = {}
  }
}

function save(): void {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    try {
      const keys = Object.keys(days).sort()
      for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete days[k]
      fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
      const tmp = `${FILE}.${process.pid}.tmp`
      fs.writeFileSync(tmp, JSON.stringify(days), { mode: 0o600 })
      fs.renameSync(tmp, FILE)
    } catch (e) {
      console.error('[stats] failed to save:', e)
    }
  }, 2000)
}

// LOCAL calendar day — must match the dashboard's local-day filters, otherwise
// every question between local midnight and UTC midnight lands on the wrong day
const dayKey = (ts: number): string => {
  const d = new Date(ts)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

export function recordQuestion(ev: {
  retrieved: boolean
  docNames: string[]
  ttftMs: number
  totalMs: number
  error?: boolean
}): void {
  const key = dayKey(Date.now())
  const d = (days[key] ??= { questions: 0, retrievals: 0, chatOnly: 0, errors: 0, ttftMsSum: 0, totalMsSum: 0, perDoc: {} })
  d.questions++
  if (ev.error) d.errors++
  if (ev.retrieved) {
    d.retrievals++
    for (const name of ev.docNames) d.perDoc[name] = (d.perDoc[name] ?? 0) + 1
  } else {
    d.chatOnly++
  }
  d.ttftMsSum += ev.ttftMs
  d.totalMsSum += ev.totalMs
  save()
}

/** Write pending stats now — for quit paths and rare, expensive events. */
export function flushStats(): void {
  if (!timer) return
  clearTimeout(timer)
  timer = null
  try {
    const keys = Object.keys(days).sort()
    for (const k of keys.slice(0, Math.max(0, keys.length - MAX_DAYS))) delete days[k]
    fs.mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 })
    const tmp = `${FILE}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(days), { mode: 0o600 })
    fs.renameSync(tmp, FILE)
  } catch (e) {
    console.error('[stats] failed to flush:', e)
  }
}

export function recordImage(durationMs: number): void {
  const key = dayKey(Date.now())
  const d = (days[key] ??= { questions: 0, retrievals: 0, chatOnly: 0, errors: 0, ttftMsSum: 0, totalMsSum: 0, perDoc: {} })
  d.images = (d.images ?? 0) + 1
  d.imageMsSum = (d.imageMsSum ?? 0) + durationMs
  // images are rare and took a minute of work each — persist immediately so a
  // quit right after generating never loses the count
  save()
  flushStats()
}

export interface StatsAggregate {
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

/** Aggregate a date range (inclusive, 'YYYY-MM-DD'). Exported pure for tests. */
export function aggregateRange(all: Record<string, DayStats>, from?: string, to?: string): StatsAggregate {
  const perDoc = new Map<string, number>()
  const daily: Array<{ day: string; questions: number }> = []
  let questions = 0
  let retrievals = 0
  let chatOnly = 0
  let errors = 0
  let ttft = 0
  let total = 0
  let images = 0
  let imageMs = 0
  for (const day of Object.keys(all).sort()) {
    if ((from && day < from) || (to && day > to)) continue
    const d = all[day]
    questions += d.questions
    retrievals += d.retrievals
    chatOnly += d.chatOnly
    errors += d.errors
    ttft += d.ttftMsSum
    total += d.totalMsSum
    images += d.images ?? 0
    imageMs += d.imageMsSum ?? 0
    daily.push({ day, questions: d.questions })
    for (const [name, n] of Object.entries(d.perDoc)) perDoc.set(name, (perDoc.get(name) ?? 0) + n)
  }
  return {
    questions,
    retrievals,
    chatOnly,
    errors,
    avgTtftMs: questions ? Math.round(ttft / questions) : 0,
    avgTotalMs: questions ? Math.round(total / questions) : 0,
    images,
    avgImageMs: images ? Math.round(imageMs / images) : 0,
    perDoc: [...perDoc.entries()]
      .map(([name, n]) => ({ name, questions: n }))
      .sort((a, b) => b.questions - a.questions)
      .slice(0, 20),
    daily,
  }
}

export function queryStats(from?: string, to?: string): StatsAggregate {
  return aggregateRange(days, from, to)
}
