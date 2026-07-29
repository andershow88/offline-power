import { useId } from 'react'
import { cx } from '../lib/util'

/**
 * Offline Document Power brand symbol — a folded document shaped as a speech
 * bubble with the local-AI insight spark.
 *
 * The body is drawn in `currentColor` and the fold, text lines and spark are
 * masked out rather than painted in a background colour, so the mark sits
 * correctly on any surface (page, sidebar, hover states) in both themes.
 */
export function Logo({ className }: { className?: string }) {
  const maskId = useId()
  const body =
    'M15 4H37L56 23V45C56 51 51 56 45 56H29L18 64V56H15C9 56 4 51 4 45V15C4 9 9 4 15 4Z'
  const fold = 'M37 4L56 23H47C41 23 37 19 37 13Z'
  const spark = 'M43 29C44 36 47 39 54 40C47 41 44 44 43 51C42 44 39 41 32 40C39 39 42 36 43 29Z'

  return (
    <svg viewBox="0 0 64 64" className={cx('shrink-0', className)} role="img" aria-label="Offline Document Power">
      <mask id={maskId} maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">
        <rect width="64" height="64" fill="#000" />
        <path d={body} fill="#fff" />
        <path d={fold} fill="#000" />
        <rect x="14" y="22" width="17" height="5" rx="2.5" fill="#000" />
        <rect x="14" y="32" width="14" height="5" rx="2.5" fill="#000" />
        <path d={spark} fill="#000" />
      </mask>
      <rect width="64" height="64" fill="currentColor" mask={`url(#${maskId})`} />
      <path d={spark} fill="var(--brand)" />
    </svg>
  )
}
