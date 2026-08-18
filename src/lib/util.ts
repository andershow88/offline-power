import { getLang, t, tn } from './i18n'

export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/** "just now" / "5 minutes ago" / "3 hours ago" / "yesterday", then an absolute date — localized. */
export function relativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return t('time.justNow')
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return tn('time.minuteAgo', 'time.minutesAgo', minutes)
  const hours = Math.floor(diff / 3_600_000)
  if (hours < 24) return tn('time.hourAgo', 'time.hoursAgo', hours)
  if (diff < 172_800_000) return t('time.yesterday')
  const locale = getLang() === 'de' ? 'de-DE' : 'en-US'
  const d = new Date(ts)
  const date = d.toLocaleDateString(locale, { month: 'short', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' })
  return t('time.at', { date, time })
}

export const isAbortError = (e: unknown): boolean =>
  e instanceof DOMException && e.name === 'AbortError'

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Model files are shown in the UI without their .gguf extension. */
export const displayModel = (name: string): string => name.replace(/\.gguf$/i, '')
