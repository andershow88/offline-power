import { useEffect, useRef } from 'react'
import { ArrowUp, Paperclip, Square } from 'lucide-react'
import { SUPPORTED_EXTENSIONS, SUPPORTED_FORMATS_LABEL } from '../../shared/types'
import { Spinner } from './ui'

interface ComposerProps {
  value: string
  onChange: (v: string) => void
  onSend: () => void
  onStop: () => void
  onAttach: (files: File[]) => void
  /** stream running in the active chat → show stop button */
  streaming: boolean
  /** anything in flight anywhere → block sending */
  busy: boolean
  /** upload in progress: which file of how many */
  progress: { done: number; total: number } | null
  hasDoc: boolean
  /** false in the Chat section — free conversation has no document attach */
  canAttach: boolean
  /** Code section: coding placeholder text */
  codeMode?: boolean
}

export function Composer({
  value,
  onChange,
  onSend,
  onStop,
  onAttach,
  streaming,
  busy,
  progress,
  hasDoc,
  canAttach,
  codeMode,
}: ComposerProps) {
  const ta = useRef<HTMLTextAreaElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    const el = ta.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = Math.min(el.scrollHeight, 224) + 'px'
  }, [value])

  const canSend = !!value.trim() && !busy

  return (
    <div className="px-4 pb-5 pt-2">
      <div className="mx-auto w-full max-w-3xl">
        <div className="rounded-[26px] border border-border bg-background shadow-sm transition-colors focus-within:border-ring">
          <textarea
            ref={ta}
            rows={1}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                if (canSend) onSend()
              }
            }}
            placeholder={
              codeMode
                ? 'Ask about the code, or describe what to build…'
                : !canAttach
                  ? 'Ask anything…'
                  : hasDoc
                    ? 'Ask about the document…'
                    : 'Upload a document or just ask something…'
            }
            className="max-h-56 w-full resize-none bg-transparent px-4 pb-1 pt-3.5 text-[15px] outline-none placeholder:text-muted-foreground"
          />
          <div className="flex items-center justify-between px-2.5 pb-2.5">
            <div className="flex items-center gap-2">
              {canAttach && (
                <button
                  title={`Attach documents (${SUPPORTED_FORMATS_LABEL}) — several at once is fine`}
                  onClick={() => fileRef.current?.click()}
                  disabled={busy}
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
                >
                  <Paperclip className="size-[17px]" />
                </button>
              )}
              {progress && (
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Spinner className="size-3.5" />
                  {progress.total > 1
                    ? `Reading document ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`
                    : 'Reading document…'}
                </span>
              )}
              <input
                ref={fileRef}
                type="file"
                hidden
                multiple
                accept={SUPPORTED_EXTENSIONS.map((e) => '.' + e).join(',')}
                onChange={(e) => {
                  const files = Array.from(e.target.files ?? [])
                  if (files.length) onAttach(files)
                  e.target.value = ''
                }}
              />
            </div>
            {streaming ? (
              <button
                title="Stop generating"
                onClick={onStop}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-85"
              >
                <Square className="size-3" fill="currentColor" />
              </button>
            ) : (
              <button
                title="Send"
                onClick={onSend}
                disabled={!canSend}
                className="grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-primary text-primary-foreground transition-opacity hover:opacity-85 disabled:opacity-30"
              >
                <ArrowUp className="size-[17px]" />
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-center text-[11px] text-muted-foreground">
          Runs 100% locally — no data leaves this computer.
        </p>
      </div>
    </div>
  )
}
