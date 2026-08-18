/**
 * Display helpers for filesystem paths that must work for BOTH separators:
 * the server returns POSIX paths on macOS and backslash paths on Windows
 * (review L-04). Pure string work — no node imports in the renderer.
 */

export const pathParts = (p: string): string[] => p.split(/[\\/]+/).filter(Boolean)

export const pathBasename = (p: string): string => pathParts(p).pop() ?? p

export const pathSep = (p: string): string => (p.includes('\\') ? '\\' : '/')

/** Breadcrumbs with clickable prefixes, sliced from the ORIGINAL string so drive letters and UNC prefixes survive. */
export function pathCrumbs(p: string): Array<{ name: string; path: string }> {
  const out: Array<{ name: string; path: string }> = []
  const re = /[^\\/]+/g
  let m: RegExpExecArray | null
  while ((m = re.exec(p))) out.push({ name: m[0], path: p.slice(0, m.index + m[0].length) })
  return out
}
