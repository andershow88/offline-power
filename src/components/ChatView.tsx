import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, FilePen, FilePlus2, FileText, FileUp, FolderOpen, Info, Undo2, X } from 'lucide-react'
import type { Chat, Message, Source } from '../../shared/types'
import { SUPPORTED_EXTENSIONS, SUPPORTED_FORMATS_LABEL } from '../../shared/types'
import { parseEditBlocks } from '../../shared/edits'
import { api } from '../lib/api'
import { t } from '../lib/i18n'
import { pathBasename } from '../lib/paths'
import { highlightCode, languageForFile } from '../lib/highlight'
import { Button, Spinner } from './ui'
import { Logo } from './Logo'
import { Markdown } from './Markdown'

/**
 * The model's reasoning. While it streams (`live`) it shows in a quiet, distinct
 * style; once the answer starts it collapses to a single line the user can reopen.
 */
function Thinking({ text, live }: { text: string; live: boolean }) {
  const [open, setOpen] = useState(false)
  const boxRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (live && boxRef.current) boxRef.current.scrollTop = boxRef.current.scrollHeight
  }, [live, text])
  if (live) {
    return (
      <div className="mb-3 rounded-xl border border-border/60 bg-muted/40 px-3.5 py-2.5">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <Spinner className="size-3.5" /> {t('chat.thinking')}
        </div>
        <div ref={boxRef} className="mt-1.5 max-h-28 overflow-y-auto whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-muted-foreground/80">
          {text}
        </div>
      </div>
    )
  }
  return (
    <div className="mb-1.5">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronRight className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
        {t('chat.thoughts')}
      </button>
      {open && (
        <div className="mt-1.5 rounded-xl border border-border/60 bg-muted/40 px-3.5 py-2.5 whitespace-pre-wrap font-mono text-[12px] leading-relaxed text-muted-foreground/80">
          {text}
        </div>
      )}
    </div>
  )
}

/** The passages an answer was based on — collapsed by default, one glance to verify a citation. */
function Sources({ sources }: { sources: Source[] }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="mt-2">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex cursor-pointer items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
      >
        <ChevronRight className={`size-3.5 transition-transform ${open ? 'rotate-90' : ''}`} />
        {t('chat.sources', { n: sources.length })}
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5">
          {sources.map((s, i) => (
            <div key={i} className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs">
              <div className="font-medium text-foreground">
                [{i + 1}] {s.doc}
                {s.section ? ` · §${s.section}` : ''} ·{' '}
                {s.unit === 'lines'
                  ? t('chat.lines', { a: s.page, b: s.pageEnd > s.page ? s.pageEnd : s.page })
                  : s.pageEnd > s.page
                    ? `${t('chat.pageShort')} ${s.page}–${s.pageEnd}`
                    : `${t('chat.pageShort')} ${s.page}`}
              </div>
              <div className="mt-1 line-clamp-3 whitespace-pre-wrap text-muted-foreground">{s.text}</div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

interface ChatViewProps {
  chat: Chat | null
  /** streaming text for this chat; '' = waiting for first token; null = not streaming */
  streamText: string | null
  /** streaming reasoning for this chat; null = not streaming */
  streamThinking: string | null
  error: string | null
  uploading: boolean
  /** 'docs' = document analysis; 'chat' = free conversation; 'code' = project folder */
  mode: 'chat' | 'docs' | 'code'
  onDismissError: () => void
  onSuggest: (q: string) => void
  onPickFiles: (files: File[]) => void
  /** Code section: open the project-folder picker */
  onPickFolder?: () => void
  /** Code section: apply / revert model-proposed edits */
  onApplyEdits?: (messageId: string, apply: number[], overwrite: number[]) => Promise<void>
  onRevertEdits?: (backupId: string) => Promise<void>
}

const suggestionKeys = () => [t('chat.suggestion1'), t('chat.suggestion2'), t('chat.suggestion3')]

/** One pane of an edit card, syntax-highlighted by the target file's extension. */
function CodePane({ code, rel, className }: { code: string; rel: string; className: string }) {
  const lit = useMemo(() => highlightCode(code, languageForFile(rel) ?? undefined), [code, rel])
  return lit ? (
    // highlight.js escapes the content itself — safe innerHTML
    // eslint-disable-next-line react/no-danger
    <pre className={`hljs ${className}`} dangerouslySetInnerHTML={{ __html: lit.html }} />
  ) : (
    <pre className={className}>{code}</pre>
  )
}

/**
 * Model-proposed file changes under an assistant answer (code chats only).
 * Preview first, apply per file, revert from the automatic backup — the model
 * never touches a file without the user clicking Apply.
 */
function EditProposals({
  message,
  onApply,
  onRevert,
}: {
  message: Message
  onApply: (messageId: string, apply: number[], overwrite: number[]) => Promise<void>
  onRevert: (backupId: string) => Promise<void>
}) {
  const edits = useMemo(() => parseEditBlocks(message.content), [message.content])
  const [checked, setChecked] = useState<Set<number>>(() => new Set(edits.map((_, i) => i)))
  const [overwrite, setOverwrite] = useState<Set<number>>(new Set())
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [pending, setPending] = useState(false)
  if (edits.length === 0) return null
  const report = message.editReport

  const toggle = (set: Set<number>, i: number, update: (s: Set<number>) => void) => {
    const next = new Set(set)
    if (next.has(i)) next.delete(i)
    else next.add(i)
    update(next)
  }

  const run = async () => {
    setPending(true)
    try {
      await onApply(message.id, [...checked].sort((a, b) => a - b), [...overwrite])
    } finally {
      setPending(false)
    }
  }
  const runRevert = async () => {
    if (!report) return
    setPending(true)
    try {
      await onRevert(report.backupId)
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-border">
      <div className="flex items-center gap-2 border-b border-border bg-muted/60 px-3 py-2">
        <FilePen className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium">
          {t('edits.title', { n: edits.length, files: edits.length === 1 ? t('edits.fileEdit') : t('edits.fileEdits') })}
        </span>
        {report && !report.revertedAt && (
          <Button size="sm" variant="ghost" onClick={() => void runRevert()} disabled={pending}>
            <Undo2 className="size-3.5" /> {t('edits.revert')}
          </Button>
        )}
        <Button size="sm" onClick={() => void run()} disabled={pending || checked.size === 0}>
          {pending ? <Spinner className="size-3.5" /> : <Check className="size-3.5" />}
          {report ? t('edits.applyAgain') : checked.size === edits.length ? t('edits.applyAll') : t('edits.applyN', { n: checked.size })}
        </Button>
      </div>
      <div className="divide-y divide-border">
        {edits.map((e, i) => {
          // results cover only the blocks that were applied; match by path (first hit)
          const result = report?.results.find((r) => r.rel === e.rel)
          const isOpen = e.kind === 'edit' || expanded.has(i)
          return (
            <div key={i} className="px-3 py-2">
              <div className="flex items-center gap-2">
                <button
                  onClick={() => toggle(checked, i, setChecked)}
                  className={`grid h-4 w-4 shrink-0 cursor-pointer place-items-center rounded border transition-colors ${
                    checked.has(i) ? 'border-primary bg-primary text-primary-foreground' : 'border-border bg-background hover:border-ring'
                  }`}
                >
                  {checked.has(i) && <Check className="size-3" />}
                </button>
                {e.kind === 'create' ? (
                  <FilePlus2 className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <FilePen className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <code className="min-w-0 flex-1 truncate text-xs">{e.rel}</code>
                {e.kind === 'create' && (
                  <>
                    <label className="flex shrink-0 cursor-pointer items-center gap-1 text-[11px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={overwrite.has(i)}
                        onChange={() => toggle(overwrite, i, setOverwrite)}
                        className="size-3"
                      />
                      {t('edits.overwrite')}
                    </label>
                    <button
                      onClick={() => toggle(expanded, i, setExpanded)}
                      className="shrink-0 cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      {expanded.has(i) ? t('edits.hide') : t('edits.show')}
                    </button>
                  </>
                )}
              </div>
              {isOpen && (
                <div className="mt-2 space-y-1.5">
                  {e.kind === 'edit' ? (
                    <>
                      <CodePane
                        code={e.search ?? ''}
                        rel={e.rel}
                        className="overflow-x-auto rounded-lg border border-border bg-red-500/5 p-2 text-[11px] leading-relaxed"
                      />
                      <CodePane
                        code={e.replace ?? ''}
                        rel={e.rel}
                        className="overflow-x-auto rounded-lg border border-border bg-emerald-500/5 p-2 text-[11px] leading-relaxed"
                      />
                    </>
                  ) : (
                    <CodePane
                      code={e.content ?? ''}
                      rel={e.rel}
                      className="max-h-64 overflow-auto rounded-lg border border-border bg-emerald-500/5 p-2 text-[11px] leading-relaxed"
                    />
                  )}
                </div>
              )}
              {result && (
                <div
                  className={`mt-1.5 text-[11px] ${
                    result.status === 'applied' ? 'text-emerald-600 dark:text-emerald-500' : 'text-amber-600 dark:text-amber-500'
                  }`}
                >
                  {result.status === 'applied'
                    ? result.created
                      ? t('edits.created')
                      : t('edits.applied')
                    : t('edits.failed', { reason: result.reason ?? t('edits.unknownReason') })}
                </div>
              )}
            </div>
          )
        })}
      </div>
      {report?.revertedAt && (
        <div className="border-t border-border bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
          {t('edits.revertedNote')}
        </div>
      )}
    </div>
  )
}

export function ChatView({ chat, streamText, streamThinking, error, uploading, mode, onDismissError, onSuggest, onPickFiles, onPickFolder, onApplyEdits, onRevertEdits }: ChatViewProps) {
  const scroller = useRef<HTMLDivElement>(null)
  const endRef = useRef<HTMLDivElement>(null)
  const stick = useRef(true)
  const fileRef = useRef<HTMLInputElement>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  // live scan summary for the selected code folder — the user must SEE what was recognized
  const [folderScan, setFolderScan] = useState<{ files: number; lines: number; truncated: boolean } | null>(null)
  const codeFolder = mode === 'code' ? (chat?.codeFolder ?? null) : null
  useEffect(() => {
    if (!codeFolder) {
      setFolderScan(null)
      return
    }
    let stale = false
    setFolderScan(null)
    api
      .folderSummary(codeFolder)
      .then((s) => {
        if (!stale) setFolderScan(s)
      })
      .catch(() => {})
    return () => {
      stale = true
    }
  }, [codeFolder])

  const msgCount = chat?.messages.length ?? 0
  useEffect(() => {
    if (stick.current) endRef.current?.scrollIntoView()
  }, [msgCount, streamText])

  useEffect(() => {
    const el = scroller.current
    if (!el) return
    const onScroll = () => {
      stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 120
    }
    el.addEventListener('scroll', onScroll)
    return () => el.removeEventListener('scroll', onScroll)
  }, [])

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text)
      setCopiedId(id)
      setTimeout(() => setCopiedId(null), 1200)
    } catch {
      /* clipboard unavailable */
    }
  }

  const conversationStarted = (chat?.messages ?? []).some((m) => m.role !== 'doc')
  const docCount = chat?.documents.length ?? 0
  const showHero = !chat || (chat.messages.length === 0 && docCount === 0)
  // suggestion chips are document questions — pointless in the Chat section
  const showSuggestions = docCount > 0 && !conversationStarted && streamText === null && mode !== 'chat'
  const suggestions =
    docCount > 1
      ? [t('chat.suggestion1Many'), t('chat.suggestion2Many'), t('chat.suggestion3'), t('chat.suggestionCompare')]
      : suggestionKeys()

  return (
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-3xl px-4 py-6">
        {error && (
          <div className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-danger/30 bg-danger/10 px-3.5 py-2.5 text-sm text-danger">
            <span className="min-w-0">{error}</span>
            <button onClick={onDismissError} className="shrink-0 cursor-pointer opacity-70 hover:opacity-100">
              <X className="size-4" />
            </button>
          </div>
        )}

        {showHero ? (
          mode === 'code' ? (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <Logo className="h-14 w-14 text-foreground" />
              <h1 className="mt-5 text-xl font-semibold">{t('chat.heroCodeTitle')}</h1>
              {chat?.codeFolder ? (
                <>
                  <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    {t('chat.heroCodeFolder', { name: pathBasename(chat.codeFolder) })}
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {folderScan === null ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Spinner className="size-3" /> {t('chat.scanningFolder')}
                      </span>
                    ) : folderScan.files === 0 ? (
                      <span className="text-amber-600 dark:text-amber-500">
                        {t('chat.noReadableFiles')}
                      </span>
                    ) : (
                      <>
                        {t('chat.folderStats', { files: folderScan.files.toLocaleString(), lines: folderScan.lines.toLocaleString() })}
                        {folderScan.truncated ? t('chat.folderCapped') : ''}
                      </>
                    )}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    {t('chat.heroCodeNoFolder')}
                  </p>
                  <Button className="mt-5" onClick={onPickFolder}>
                    <FolderOpen className="size-4" /> {t('chat.chooseFolder')}
                  </Button>
                </>
              )}
            </div>
          ) : mode === 'chat' ? (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <Logo className="h-14 w-14 text-foreground" />
              <h1 className="mt-5 text-xl font-semibold">{t('chat.heroChatTitle')}</h1>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">{t('chat.heroChatDesc')}</p>
            </div>
          ) : (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <Logo className="h-14 w-14 text-foreground" />
              <h1 className="mt-5 text-xl font-semibold">{t('chat.heroDocsTitle')}</h1>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                {t('chat.heroDocsDesc', { formats: SUPPORTED_FORMATS_LABEL })}
              </p>
              <Button className="mt-5" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Spinner className="size-4" /> : <FileUp className="size-4" />} {t('chat.chooseFiles')}
              </Button>
              <input
                ref={fileRef}
                type="file"
                hidden
                multiple
                accept={SUPPORTED_EXTENSIONS.map((e) => '.' + e).join(',')}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length) onPickFiles(files)
                  e.target.value = ''
                }}
              />
              <p className="mt-3 text-xs text-muted-foreground">{t('chat.orChat')}</p>
            </div>
          )
        ) : (
          <div className="space-y-5">
            {docCount === 0 && mode === 'docs' && (
              <div className="flex justify-center">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
                  <Info className="size-3.5 shrink-0" />
                  <span className="truncate">
                    {t('chat.noDocsPill')}
                  </span>
                </span>
              </div>
            )}
            {chat.messages.map((m) =>
              m.role === 'doc' ? (
                <div key={m.id} className="flex justify-center">
                  <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
                    <FileText className="size-3.5 shrink-0" />
                    <span className="truncate">{m.content}</span>
                  </span>
                </div>
              ) : m.role === 'user' ? (
                <div key={m.id} className="flex justify-end">
                  <div className="max-w-[78%] whitespace-pre-wrap rounded-3xl bg-muted px-4 py-2.5 text-[15px]">
                    {m.content}
                  </div>
                </div>
              ) : (
                <div key={m.id} className="group">
                  {m.thinking && <Thinking text={m.thinking} live={false} />}
                  <Markdown text={m.content} />
                  {mode === 'code' && onApplyEdits && onRevertEdits && (
                    <EditProposals message={m} onApply={onApplyEdits} onRevert={onRevertEdits} />
                  )}
                  {m.sources && m.sources.length > 0 && <Sources sources={m.sources} />}
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    {m.stopped && <span className="italic">{t('chat.stopped')}</span>}
                    <button
                      onClick={() => copy(m.id, m.content)}
                      title={t('chat.copyAnswer')}
                      className="cursor-pointer opacity-0 transition-opacity hover:text-foreground group-hover:opacity-100"
                    >
                      {copiedId === m.id ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
                    </button>
                  </div>
                </div>
              ),
            )}

            {streamText !== null && (
              <div>
                {/* reasoning: live and visible until the answer starts, then collapsed */}
                {streamThinking &&
                  (streamText === '' ? (
                    <Thinking text={streamThinking} live />
                  ) : (
                    <Thinking text={streamThinking} live={false} />
                  ))}
                {streamText === '' ? (
                  !streamThinking && (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground">
                      <Spinner className="size-4" /> Reading…
                    </div>
                  )
                ) : (
                  <div>
                    <Markdown text={streamText} />
                    <span className="cursor-blink ml-0.5 inline-block h-4 w-2 rounded-sm bg-foreground align-text-bottom" />
                  </div>
                )}
              </div>
            )}

            {showSuggestions && (
              <div className="flex flex-wrap gap-2 pt-1">
                {suggestions.map((s) => (
                  <button
                    key={s}
                    onClick={() => onSuggest(s)}
                    className="cursor-pointer rounded-full border border-border px-3.5 py-1.5 text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                  >
                    {s}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
        <div ref={endRef} />
      </div>
    </div>
  )
}
