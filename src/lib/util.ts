export function cx(...parts: Array<string | false | null | undefined>): string {
  return parts.filter(Boolean).join(' ')
}

/** "just now" / "5 minutes ago" / "3 hours ago" / "yesterday", then absolute "Jul 17, 2026 at 4:46 PM". */
export function relativeTime(ts: number): string {
  const diff = Date.now() - ts
  if (diff < 60_000) return 'just now'
  const minutes = Math.floor(diff / 60_000)
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? '' : 's'} ago`
  const hours = Math.floor(diff / 3_600_000)
  if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`
  if (diff < 172_800_000) return 'yesterday'
  const d = new Date(ts)
  const date = d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })
  return `${date} at ${time}`
}

export const isAbortError = (e: unknown): boolean =>
  e instanceof DOMException && e.name === 'AbortError'

export const errMsg = (e: unknown): string => (e instanceof Error ? e.message : String(e))

/** Model files are shown in the UI without their .gguf extension. */
export const displayModel = (name: string): string => name.replace(/\.gguf$/i, '')
