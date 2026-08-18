/**
 * Model-proposed file edits, as fenced blocks inside a normal answer. Parsed
 * identically on the server (apply pipeline) and in the UI (preview cards):
 *
 * ```edit src/lib/util.ts
 * <<<<<<< SEARCH
 * old lines, verbatim
 * =======
 * new lines
 * >>>>>>> REPLACE
 * ```
 *
 * ```create src/lib/new.ts
 * full file content
 * ```
 *
 * The parser is deliberately forgiving around the blocks (any prose) and
 * strict inside them: a malformed block is skipped, never guessed at.
 * Known limit: file content containing a line that is exactly ``` ends the
 * fence early — acceptable for code, and the preview makes it visible.
 */

export interface ProposedEdit {
  kind: 'edit' | 'create'
  /** repo-relative path as the model wrote it — validated server-side, never trusted */
  rel: string
  /** kind 'edit': the exact lines to find */
  search?: string
  /** kind 'edit': the replacement lines */
  replace?: string
  /** kind 'create': the whole file */
  content?: string
}

const FENCE_OPEN = /^```(edit|create)\s+(.+?)\s*$/
const SEARCH_MARK = /^<{7}\s*SEARCH\s*$/
const DIVIDER_MARK = /^={7}\s*$/
const REPLACE_MARK = /^>{7}\s*REPLACE\s*$/

/** Strip quotes/backticks models like to wrap paths in. */
function cleanRel(raw: string): string {
  return raw.replace(/^["'`]+|["'`]+$/g, '').trim()
}

export function parseEditBlocks(text: string): ProposedEdit[] {
  const lines = text.split('\n')
  const out: ProposedEdit[] = []
  let i = 0
  while (i < lines.length) {
    const open = FENCE_OPEN.exec(lines[i])
    if (!open) {
      i++
      continue
    }
    const kind = open[1] as 'edit' | 'create'
    const rel = cleanRel(open[2])
    const body: string[] = []
    let closed = false
    i++
    while (i < lines.length) {
      if (lines[i].trim() === '```') {
        closed = true
        i++
        break
      }
      body.push(lines[i])
      i++
    }
    if (!closed || !rel) continue

    if (kind === 'create') {
      out.push({ kind, rel, content: body.join('\n') })
      continue
    }

    // edit body must be exactly: SEARCH mark, lines, divider, lines, REPLACE mark
    const sIdx = body.findIndex((l) => SEARCH_MARK.test(l))
    const dIdx = body.findIndex((l) => DIVIDER_MARK.test(l))
    const rIdx = body.findIndex((l) => REPLACE_MARK.test(l))
    if (sIdx < 0 || dIdx < 0 || rIdx < 0 || !(sIdx < dIdx && dIdx < rIdx)) continue
    const search = body.slice(sIdx + 1, dIdx).join('\n')
    const replace = body.slice(dIdx + 1, rIdx).join('\n')
    if (!search.trim()) continue // an empty SEARCH could never match exactly once
    out.push({ kind, rel, search, replace })
  }
  return out
}
