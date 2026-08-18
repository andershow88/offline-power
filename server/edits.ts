/**
 * Applies model-proposed edits to the user's project files — the only place in
 * the app that writes outside its own data directory, so the rails live here:
 *
 * - paths must resolve INSIDE the project root (realpath, symlink-escape proof)
 *   and never into .git/ or other ignored directories
 * - SEARCH text must match exactly once (whitespace-tolerant fallback), so a
 *   stale proposal fails loudly instead of corrupting a changed file
 * - every touched file is backed up under DATA_DIR/code-backups/ first, and a
 *   revert restores a backup (backing up the pre-revert state symmetrically)
 * - never auto-applied: callers pass the explicit indexes the user confirmed
 */
import fs from 'node:fs'
import path from 'node:path'
import type { EditResultItem } from '../shared/types'
import type { ProposedEdit } from '../shared/edits'
import { IGNORE_DIRS, MAX_FILE_BYTES } from './code'
import { DATA_DIR } from './store'
import { tr } from './i18n'

export const BACKUPS_DIR = path.join(DATA_DIR, 'code-backups')

interface BackupManifest {
  backupId: string
  chatId: string
  root: string
  ts: number
  /** mode: original file permissions, so a revert restores the executable bit too */
  files: Array<{ rel: string; existed: boolean; mode?: number }>
}

/**
 * Remove every backup of a chat — called when the chat itself is deleted.
 * Backups are only reachable through their chat's Revert buttons, so keeping
 * them past the chat would silently retain project source in the app data.
 */
export function removeChatBackups(chatId: string): void {
  // chat ids are server-generated UUIDs; refuse anything path-like anyway
  if (!chatId || chatId.includes('/') || chatId.includes('\\') || chatId.includes('..')) return
  try {
    fs.rmSync(path.join(BACKUPS_DIR, chatId), { recursive: true, force: true })
  } catch {
    /* best effort — leftovers stay harmless */
  }
}

/**
 * Resolve a model-written rel path to an absolute file path inside root, or
 * null when it points anywhere else. The deepest EXISTING ancestor is
 * realpath'ed so a symlinked directory inside the project cannot smuggle the
 * write outside; ignored directories and dotfiles stay off limits.
 */
export function resolveInRoot(root: string, rel: string): string | null {
  if (!rel || rel.length > 512 || path.isAbsolute(rel) || rel.includes('\\')) return null
  const segments = rel.split('/')
  for (const s of segments) {
    if (!s || s === '.' || s === '..') return null
    if (s.startsWith('.') && s !== '.env') return null
    if (IGNORE_DIRS.has(s.toLowerCase())) return null
  }
  let realRoot: string
  try {
    realRoot = fs.realpathSync(root)
  } catch {
    return null
  }
  const target = path.join(realRoot, ...segments)
  // realpath the deepest existing ancestor (the file itself may not exist yet)
  let probe = target
  while (!fs.existsSync(probe)) {
    const parent = path.dirname(probe)
    if (parent === probe) return null
    probe = parent
  }
  let realProbe: string
  try {
    realProbe = fs.realpathSync(probe)
  } catch {
    return null
  }
  if (realProbe !== realRoot && !(realProbe + path.sep).startsWith(realRoot + path.sep)) return null
  return target
}

/**
 * Replace `search` in `content` when it occurs exactly once. Falls back to a
 * line-trimmed comparison for whitespace drift. Returns the new content or a
 * reason string.
 */
export function replaceOnce(content: string, search: string, replace: string): { ok: true; next: string } | { ok: false; reason: string } {
  const first = content.indexOf(search)
  if (first >= 0) {
    if (content.indexOf(search, first + 1) >= 0) {
      return { ok: false, reason: tr('The text to replace appears more than once — make the SEARCH section more specific.', 'Der zu ersetzende Text kommt mehrfach vor — mache den SEARCH-Abschnitt eindeutiger.') }
    }
    return { ok: true, next: content.slice(0, first) + replace + content.slice(first + search.length) }
  }
  // whitespace-tolerant fallback: match on trimmed lines
  const contentLines = content.split('\n')
  const searchLines = search.split('\n').map((l) => l.trim())
  const hits: number[] = []
  for (let i = 0; i + searchLines.length <= contentLines.length; i++) {
    let match = true
    for (let j = 0; j < searchLines.length; j++) {
      if (contentLines[i + j].trim() !== searchLines[j]) {
        match = false
        break
      }
    }
    if (match) hits.push(i)
  }
  if (hits.length === 0) {
    return { ok: false, reason: tr('The text to replace was not found — the file may have changed since the model read it.', 'Der zu ersetzende Text wurde nicht gefunden — die Datei hat sich womöglich geändert, seit das Modell sie gelesen hat.') }
  }
  if (hits.length > 1) {
    return { ok: false, reason: tr('The text to replace appears more than once — make the SEARCH section more specific.', 'Der zu ersetzende Text kommt mehrfach vor — mache den SEARCH-Abschnitt eindeutiger.') }
  }
  const start = hits[0]
  const next = [...contentLines.slice(0, start), ...replace.split('\n'), ...contentLines.slice(start + searchLines.length)]
  return { ok: true, next: next.join('\n') }
}

export interface ApplyOutcome {
  backupId: string
  results: EditResultItem[]
}

/**
 * Apply the given edits to the project. Each edit succeeds or fails on its
 * own; originals are backed up before the first write. Returns per-edit
 * results plus the backup id (created even if everything failed — harmless).
 */
/** Same-millisecond applies must never share a backup folder. */
let backupSeq = 0

export function applyProposedEdits(
  root: string,
  chatId: string,
  edits: ProposedEdit[],
  overwrite: Set<number> = new Set(),
): ApplyOutcome {
  const ts = Date.now()
  const backupId = `${ts}-${backupSeq++}`
  const backupDir = path.join(BACKUPS_DIR, chatId, backupId)
  const manifest: BackupManifest = { backupId, chatId, root, ts, files: [] }
  const backedUp = new Set<string>()

  const backup = (rel: string, abs: string): void => {
    if (backedUp.has(rel)) return
    backedUp.add(rel)
    const existed = fs.existsSync(abs)
    let mode: number | undefined
    if (existed) {
      try {
        mode = fs.statSync(abs).mode & 0o777
      } catch {
        /* mode stays unknown */
      }
      const dest = path.join(backupDir, rel)
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 })
      fs.copyFileSync(abs, dest)
    }
    manifest.files.push({ rel, existed, mode })
  }

  const results: EditResultItem[] = edits.map((edit, i) => {
    const abs = resolveInRoot(root, edit.rel)
    if (!abs) return { rel: edit.rel, status: 'failed' as const, reason: tr('This path is outside the project or not allowed.', 'Dieser Pfad liegt außerhalb des Projekts oder ist nicht erlaubt.') }

    if (edit.kind === 'create') {
      if (fs.existsSync(abs) && !overwrite.has(i)) {
        return { rel: edit.rel, status: 'failed' as const, reason: tr('This file already exists — tick "overwrite" to replace it.', 'Diese Datei existiert bereits — hake „überschreiben“ an, um sie zu ersetzen.') }
      }
      try {
        fs.mkdirSync(path.dirname(backupDir), { recursive: true, mode: 0o700 })
        // when overwriting, the original's permissions must survive the rename
        const prevMode = fs.existsSync(abs) ? fs.statSync(abs).mode & 0o777 : null
        backup(edit.rel, abs)
        fs.mkdirSync(path.dirname(abs), { recursive: true })
        const tmp = `${abs}.${process.pid}.tmp`
        fs.writeFileSync(tmp, edit.content ?? '')
        if (prevMode !== null) fs.chmodSync(tmp, prevMode)
        fs.renameSync(tmp, abs)
        return { rel: edit.rel, status: 'applied' as const, created: true }
      } catch (e) {
        return { rel: edit.rel, status: 'failed' as const, reason: e instanceof Error ? e.message : tr('Write failed.', 'Schreiben fehlgeschlagen.') }
      }
    }

    // kind 'edit'
    let content: string
    let fileMode: number
    try {
      const stat = fs.statSync(abs)
      if (!stat.isFile()) return { rel: edit.rel, status: 'failed' as const, reason: tr('This path is not a file.', 'Dieser Pfad ist keine Datei.') }
      if (stat.size > MAX_FILE_BYTES) {
        return { rel: edit.rel, status: 'failed' as const, reason: tr('This file is larger than the 512 KB edit limit.', 'Diese Datei ist größer als das 512-KB-Limit für Änderungen.') }
      }
      fileMode = stat.mode & 0o777
      content = fs.readFileSync(abs, 'utf8')
    } catch {
      return { rel: edit.rel, status: 'failed' as const, reason: tr('This file does not exist in the project.', 'Diese Datei existiert im Projekt nicht.') }
    }
    const replaced = replaceOnce(content, edit.search ?? '', edit.replace ?? '')
    if (!replaced.ok) return { rel: edit.rel, status: 'failed' as const, reason: replaced.reason }
    try {
      backup(edit.rel, abs)
      const tmp = `${abs}.${process.pid}.tmp`
      fs.writeFileSync(tmp, replaced.next)
      // rename replaces the inode — without this an edited 0755 script becomes 0644
      fs.chmodSync(tmp, fileMode)
      fs.renameSync(tmp, abs)
      return { rel: edit.rel, status: 'applied' as const }
    } catch (e) {
      return { rel: edit.rel, status: 'failed' as const, reason: e instanceof Error ? e.message : tr('Write failed.', 'Schreiben fehlgeschlagen.') }
    }
  })

  if (manifest.files.length > 0) {
    fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 })
    fs.writeFileSync(path.join(backupDir, 'manifest.json'), JSON.stringify(manifest, null, 1), { mode: 0o600 })
  }
  return { backupId, results }
}

/**
 * Restore a backup. The pre-revert state of every affected file is itself
 * backed up first (as revert-<ts>), so a revert can be undone the same way.
 */
export function revertBackup(chatId: string, backupId: string): { restored: number; root: string } {
  if (!/^[0-9]+(-[0-9]+)?$/.test(backupId)) throw new Error(tr('Unknown backup.', 'Unbekanntes Backup.'))
  const backupDir = path.join(BACKUPS_DIR, chatId, backupId)
  let manifest: BackupManifest
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(backupDir, 'manifest.json'), 'utf8')) as BackupManifest
  } catch {
    throw new Error(tr('This backup no longer exists.', 'Dieses Backup existiert nicht mehr.'))
  }
  if (manifest.chatId !== chatId) throw new Error(tr('This backup belongs to a different chat.', 'Dieses Backup gehört zu einem anderen Chat.'))
  const root = manifest.root
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(tr('The project folder of this backup no longer exists.', 'Der Projektordner dieses Backups existiert nicht mehr.'))
  }

  // symmetric safety net: capture the current state before restoring
  const preDir = path.join(BACKUPS_DIR, chatId, `revert-${Date.now()}`)
  let restored = 0
  for (const f of manifest.files) {
    const abs = resolveInRoot(root, f.rel)
    if (!abs) continue
    if (fs.existsSync(abs)) {
      const dest = path.join(preDir, f.rel)
      fs.mkdirSync(path.dirname(dest), { recursive: true, mode: 0o700 })
      fs.copyFileSync(abs, dest)
    }
    if (f.existed) {
      const src = path.join(backupDir, f.rel)
      if (!fs.existsSync(src)) continue
      fs.mkdirSync(path.dirname(abs), { recursive: true })
      fs.copyFileSync(src, abs)
      // restore the original permissions too (executable bit!)
      if (typeof f.mode === 'number') {
        try {
          fs.chmodSync(abs, f.mode)
        } catch {
          /* content restored; mode best-effort */
        }
      }
      restored++
    } else {
      // the edit created this file — reverting removes it again
      try {
        fs.rmSync(abs, { force: true })
        restored++
      } catch {
        /* already gone */
      }
    }
  }
  return { restored, root }
}
