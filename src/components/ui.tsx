import { type ButtonHTMLAttributes, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { cx } from '../lib/util'
import { t } from '../lib/i18n'

// ---------- Button ----------

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'ghost' | 'outline' | 'danger'
  size?: 'sm' | 'md' | 'icon'
}

const VARIANTS: Record<NonNullable<ButtonProps['variant']>, string> = {
  default: 'bg-primary text-primary-foreground hover:opacity-85',
  ghost: 'text-foreground hover:bg-accent',
  outline: 'border border-border text-foreground hover:bg-accent',
  danger: 'bg-danger text-white hover:opacity-85',
}

const SIZES: Record<NonNullable<ButtonProps['size']>, string> = {
  sm: 'h-8 px-2.5 text-[13px] rounded-lg',
  md: 'h-9 px-3.5 text-sm rounded-lg',
  icon: 'h-8 w-8 rounded-lg',
}

export function Button({ variant = 'default', size = 'md', className, ...props }: ButtonProps) {
  return (
    <button
      className={cx(
        'inline-flex cursor-pointer select-none items-center justify-center gap-1.5 font-medium transition-colors',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-40',
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
      {...props}
    />
  )
}

// ---------- InlineEdit ----------

/**
 * Single-line editor for renaming things in place. Enter and the blur it causes
 * would otherwise both submit, so the commit is guarded to run exactly once.
 */
export function InlineEdit({
  value,
  placeholder,
  className,
  onSubmit,
  onDone,
}: {
  value: string
  placeholder?: string
  className?: string
  /** called once with the trimmed value, only when it actually changed */
  onSubmit: (next: string) => void
  /** called once when editing ends, whether or not anything changed */
  onDone: () => void
}) {
  const [draft, setDraft] = useState(value)
  const finished = useRef(false)

  const finish = (submit: boolean) => {
    if (finished.current) return
    finished.current = true
    const next = draft.trim()
    if (submit && next && next !== value) onSubmit(next)
    onDone()
  }

  return (
    <input
      autoFocus
      value={draft}
      placeholder={placeholder}
      onChange={(e) => setDraft(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') finish(true)
        if (e.key === 'Escape') {
        e.preventDefault()
        finish(false)
      }
      }}
      onBlur={() => finish(true)}
      // no width here on purpose — each call site sets its own
      className={cx(
        'rounded-lg border border-ring bg-background px-2 py-1.5 text-sm outline-none placeholder:text-muted-foreground',
        className,
      )}
    />
  )
}

// ---------- Dropdown ----------

interface DropdownProps {
  trigger: ReactNode
  children: (close: () => void) => ReactNode
  align?: 'left' | 'right'
  onOpen?: () => void
  /** replaces the default size/scroll classes — for panels that manage their own layout */
  panelClassName?: string
}

export function Dropdown({ trigger, children, align = 'right', onOpen, panelClassName }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="relative" ref={ref}>
      <div
        onClick={(e) => {
          e.stopPropagation()
          if (!open) onOpen?.()
          setOpen((o) => !o)
        }}
      >
        {trigger}
      </div>
      {open && (
        <div
          className={cx(
            'absolute z-30 mt-1 rounded-xl border border-border bg-background p-1 shadow-lg',
            panelClassName ?? 'max-h-72 min-w-44 overflow-y-auto',
            align === 'right' ? 'right-0' : 'left-0',
          )}
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  )
}

export function MenuItem({
  icon,
  danger,
  disabled,
  children,
  onClick,
}: {
  icon?: ReactNode
  danger?: boolean
  disabled?: boolean
  children: ReactNode
  onClick: () => void
}) {
  return (
    <button
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
      className={cx(
        'flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-1.5 text-left text-[13px] hover:bg-accent',
        danger && 'text-danger',
        disabled && 'pointer-events-none opacity-40',
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{children}</span>
    </button>
  )
}

// ---------- Confirm dialog ----------

export interface ConfirmOptions {
  title: string
  body?: string
  confirmLabel?: string
  danger?: boolean
}

export function ConfirmDialog({ opts, onResolve }: { opts: ConfirmOptions; onResolve: (ok: boolean) => void }) {
  const panel = useRef<HTMLDivElement>(null)
  const titleId = useId()
  const bodyId = useId()

  useEffect(() => {
    const previouslyFocused = document.activeElement as HTMLElement | null
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        onResolve(false)
        return
      }
      if (e.key === 'Enter') {
        onResolve(true)
        return
      }
      // keep focus inside the dialog while it is open
      if (e.key === 'Tab' && panel.current) {
        const focusable = panel.current.querySelectorAll<HTMLElement>('button, [href], input, [tabindex]:not([tabindex="-1"])')
        if (focusable.length === 0) return
        const first = focusable[0]
        const last = focusable[focusable.length - 1]
        const active = document.activeElement
        if (e.shiftKey && (active === first || !panel.current.contains(active))) {
          e.preventDefault()
          last.focus()
        } else if (!e.shiftKey && active === last) {
          e.preventDefault()
          first.focus()
        }
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      previouslyFocused?.focus?.()
    }
  }, [onResolve])

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={() => onResolve(false)}>
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={opts.body ? bodyId : undefined}
        className="w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id={titleId} className="text-base font-semibold">
          {opts.title}
        </h2>
        {opts.body && (
          <p id={bodyId} className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {opts.body}
          </p>
        )}
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="outline" size="sm" onClick={() => onResolve(false)}>
            {t('common.cancel')}
          </Button>
          <Button variant={opts.danger ? 'danger' : 'default'} size="sm" onClick={() => onResolve(true)} autoFocus>
            {opts.confirmLabel ?? t('common.confirm')}
          </Button>
        </div>
      </div>
    </div>
  )
}

// ---------- Spinner ----------

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cx('animate-spin', className)} />
}
