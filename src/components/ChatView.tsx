import { useEffect, useRef, useState } from 'react'
import { Check, ChevronRight, Copy, FileText, FileUp, FolderOpen, Info, X } from 'lucide-react'
import type { Chat, Source } from '../../shared/types'
import { SUPPORTED_EXTENSIONS, SUPPORTED_FORMATS_LABEL } from '../../shared/types'
import { api } from '../lib/api'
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
          <Spinner className="size-3.5" /> Thinking…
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
        Thoughts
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
        Sources ({sources.length})
      </button>
      {open && (
        <div className="mt-1.5 space-y-1.5">
          {sources.map((s, i) => (
            <div key={i} className="rounded-lg border border-border bg-muted/50 px-3 py-2 text-xs">
              <div className="font-medium text-foreground">
                [{i + 1}] {s.doc}
                {s.section ? ` · §${s.section}` : ''} ·{' '}
                {s.unit === 'lines'
                  ? s.pageEnd > s.page
                    ? `lines ${s.page}–${s.pageEnd}`
                    : `line ${s.page}`
                  : s.pageEnd > s.page
                    ? `p. ${s.page}–${s.pageEnd}`
                    : `p. ${s.page}`}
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
}

const SUGGESTIONS = ['Summarize this document', 'What are the key points?', 'List all important dates and numbers']

export function ChatView({ chat, streamText, streamThinking, error, uploading, mode, onDismissError, onSuggest, onPickFiles, onPickFolder }: ChatViewProps) {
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
      ? [...SUGGESTIONS.map((s) => s.replace('this document', 'these documents')), 'Compare the documents — what are the key differences?']
      : SUGGESTIONS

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
              <h1 className="mt-5 text-xl font-semibold">Code with the model</h1>
              {chat?.codeFolder ? (
                <>
                  <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    Analyzing <span className="font-medium text-foreground">{chat.codeFolder.split('/').pop()}</span> —
                    ask about the code, request changes, or have new code written. Answers cite files and line numbers.
                  </p>
                  <p className="mt-2 text-xs text-muted-foreground">
                    {folderScan === null ? (
                      <span className="inline-flex items-center gap-1.5">
                        <Spinner className="size-3" /> Scanning folder…
                      </span>
                    ) : folderScan.files === 0 ? (
                      <span className="text-amber-600 dark:text-amber-500">
                        No readable files found in this folder — check that the code files are downloaded locally (not
                        cloud placeholders) and pick the folder that contains them.
                      </span>
                    ) : (
                      <>
                        {folderScan.files.toLocaleString('en-US')} files ·{' '}
                        {folderScan.lines.toLocaleString('en-US')} lines recognized
                        {folderScan.truncated ? ' (large project — capped; search still finds the relevant parts)' : ''}
                      </>
                    )}
                  </p>
                </>
              ) : (
                <>
                  <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                    Choose a local project folder to analyze its code — or just start describing what you want to
                    build. Everything stays on this computer.
                  </p>
                  <Button className="mt-5" onClick={onPickFolder}>
                    <FolderOpen className="size-4" /> Choose folder
                  </Button>
                </>
              )}
            </div>
          ) : mode === 'chat' ? (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <Logo className="h-14 w-14 text-foreground" />
              <h1 className="mt-5 text-xl font-semibold">Chat with the model</h1>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                General questions, writing, brainstorming — straight from the model's knowledge, fully offline.
                Documents are not searched here; switch to Documents for that.
              </p>
            </div>
          ) : (
            <div className="flex min-h-[55vh] flex-col items-center justify-center text-center">
              <Logo className="h-14 w-14 text-foreground" />
              <h1 className="mt-5 text-xl font-semibold">Analyze your documents</h1>
              <p className="mt-1.5 max-w-sm text-sm leading-relaxed text-muted-foreground">
                Drop {SUPPORTED_FORMATS_LABEL} files anywhere in this window — one or several at once. Everything
                stays on this computer.
              </p>
              <Button className="mt-5" onClick={() => fileRef.current?.click()} disabled={uploading}>
                {uploading ? <Spinner className="size-4" /> : <FileUp className="size-4" />} Choose files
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
              <p className="mt-3 text-xs text-muted-foreground">…or just start chatting below.</p>
            </div>
          )
        ) : (
          <div className="space-y-5">
            {docCount === 0 && mode !== 'chat' && (
              <div className="flex justify-center">
                <span className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1 text-xs text-muted-foreground">
                  <Info className="size-3.5 shrink-0" />
                  <span className="truncate">
                    No documents attached — answering from the model's general knowledge.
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
                  {m.sources && m.sources.length > 0 && <Sources sources={m.sources} />}
                  <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground">
                    {m.stopped && <span className="italic">stopped</span>}
                    <button
                      onClick={() => copy(m.id, m.content)}
                      title="Copy answer"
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
