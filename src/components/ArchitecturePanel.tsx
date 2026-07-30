import { type ReactNode, useEffect } from 'react'
import { AppWindow, Brain, Database, FileUp, MessageCircle, Network, ShieldCheck, WifiOff, X } from 'lucide-react'
import { cx } from '../lib/util'

/** Tiny neutral chip for technology names in a band's title row. */
function TechBadge({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
      {children}
    </span>
  )
}

/** Brand-tinted chip — reserved for security and privacy guarantees. */
function BrandChip({ children }: { children: ReactNode }) {
  return (
    <span className="rounded-full border border-brand/30 bg-brand/10 px-2 py-0.5 text-[11px] font-medium text-brand">
      {children}
    </span>
  )
}

function RouteChip({ children }: { children: ReactNode }) {
  return (
    <code className="rounded-md border border-border bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
      {children}
    </code>
  )
}

function Arrow() {
  return (
    <div aria-hidden className="py-1.5 text-center text-base leading-none text-muted-foreground">
      ↓
    </div>
  )
}

function Box({ title, desc, mono }: { title: string; desc?: string; mono?: boolean }) {
  return (
    <div className="rounded-lg border border-border bg-muted/30 px-3 py-2.5">
      <div className={cx('font-medium', mono ? 'font-mono text-xs' : 'text-[13px]')}>{title}</div>
      {desc && <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{desc}</div>}
    </div>
  )
}

function Band({
  icon,
  name,
  note,
  badges,
  children,
}: {
  icon: ReactNode
  name: string
  note?: string
  badges: string[]
  children: ReactNode
}) {
  return (
    <section className="rounded-xl border border-border p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </span>
        <h3 className="text-sm font-semibold">{name}</h3>
        {note && <span className="text-xs text-muted-foreground">{note}</span>}
        <span className="min-w-2 flex-1" />
        <span className="flex flex-wrap items-center gap-1.5">
          {badges.map((b) => (
            <TechBadge key={b}>{b}</TechBadge>
          ))}
        </span>
      </div>
      <div className="mt-3">{children}</div>
    </section>
  )
}

function FlowCard({ icon, title, steps }: { icon: ReactNode; title: string; steps: string[] }) {
  return (
    <div className="rounded-xl border border-border p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-muted text-muted-foreground">
          {icon}
        </span>
        <h3 className="text-sm font-semibold">{title}</h3>
      </div>
      <ol className="mt-3 space-y-2">
        {steps.map((s, i) => (
          <li key={s} className="flex items-start gap-2.5 text-[13px] leading-relaxed">
            <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
              {i + 1}
            </span>
            <span>{s}</span>
          </li>
        ))}
      </ol>
    </div>
  )
}

const ROUTES = [
  '/api/chats',
  '/ask (stream)',
  '/document',
  '/code',
  '/images (stream)',
  '/stats',
  '/statistics',
  '/maintenance',
  '/help',
  '/export',
]

const OFFLINE_GUARANTEES = [
  'engine can never download (build:never)',
  'renderer network filter',
  'loopback binding',
  'image engine reached on 127.0.0.1 only',
  'no telemetry, no cloud, no accounts',
  'documents and images never leave this computer',
]

export function ArchitecturePanel({ open, onClose }: { open: boolean; onClose: () => void }) {
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault() // consumed: must not also stop a running generation
        onClose()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[90vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <div className="flex flex-wrap items-baseline gap-x-2.5">
            <h2 className="text-base font-semibold">Architecture</h2>
            <span className="text-xs text-muted-foreground">how everything fits together — all on this computer</span>
          </div>
          <button
            title="Close"
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          <div className="mx-auto max-w-5xl">
            <Band
              icon={<AppWindow className="size-4" />}
              name="User Interface"
              note="Electron window"
              badges={['Electron 43', 'React 19', 'Vite', 'Tailwind 4']}
            >
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <Box title="Home — Documents · Chat · Code · Images" />
                <Box title="Chat + Thinking + Sources" />
                <Box title="Code — folder picker, file/line citations" />
                <Box title="Images — prompt, progress, gallery" />
                <Box title="Sidebar — search, folders, multi-select" />
                <Box title="Library · Dashboard · Help · Architecture" />
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Network className="size-4" />}
              name="Loopback API"
              note="127.0.0.1 only"
              badges={['Express', 'NDJSON streaming']}
            >
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {ROUTES.map((r) => (
                    <RouteChip key={r}>{r}</RouteChip>
                  ))}
                </div>
                <div className="ml-auto flex flex-wrap items-center gap-1.5">
                  <ShieldCheck className="size-3.5 text-brand" />
                  <BrandChip>CSP</BrandChip>
                  <BrandChip>Host-header guard</BrandChip>
                  <BrandChip>no external requests</BrandChip>
                </div>
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Brain className="size-4" />}
              name="Intelligence layer"
              badges={['node-llama-cpp', 'llama.cpp', 'GGUF']}
            >
              <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-4">
                <Box
                  title="Router"
                  desc="Decides per message: document search or normal chat. Pure rules — zero cost."
                />
                <Box
                  title="Hybrid retrieval"
                  desc="BM25 keyword index and semantic vectors, fused. Returns the top-8 passages with page and section."
                />
                <Box
                  title="Engine"
                  desc="Chat models qwen3-1.7b / 4b / 8b and code models qwen2.5-coder-14b / qwen3-coder-30b — one in RAM at a time — plus the 0.6b embedding model. Reasoning budget and a 40,960-token context ladder."
                />
                <Box
                  title="Image engine (optional)"
                  desc="Local Ollama on 127.0.0.1 with z-image-turbo / flux2-klein. One model at a time: chat is freed before, the image model right after each picture."
                />
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Database className="size-4" />}
              name="Storage"
              note="all local, user-owned"
              badges={['JSON sidecars', 'atomic writes', 'SHA-256 dedup']}
            >
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Box mono title="store.json" desc="Chats, messages and settings in one file." />
                <Box mono title="library/<doc>/" desc="pages.json, chunks.jsonl and vectors.f32 per document." />
                <Box mono title="images/<month>/" desc="Generated PNGs (prompt embedded) plus manifest.json." />
                <Box mono title="stats.json" desc="Per-day usage aggregates for the dashboard." />
                <Box mono title="models/" desc="The GGUF model files the engine loads." />
              </div>
              <p className="mt-2.5 text-xs text-muted-foreground">
                macOS path: <code className="font-mono">~/Library/Application Support/offlinedocumentpower</code>
              </p>
            </Band>

            <Arrow />

            <section className="rounded-xl border border-brand/30 bg-brand/5 p-4">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
                  <WifiOff className="size-4" />
                </span>
                <h3 className="text-sm font-semibold">Offline by construction</h3>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {OFFLINE_GUARANTEES.map((g) => (
                  <BrandChip key={g}>{g}</BrandChip>
                ))}
              </div>
            </section>

            <div className="mt-5 grid gap-3 md:grid-cols-2">
              <FlowCard
                icon={<FileUp className="size-4" />}
                title="When you add a document"
                steps={[
                  'Text is extracted page by page',
                  'Split into ~350-token chunks, headings kept',
                  'Keyword index — ready instantly',
                  'Semantic vectors — built in the background',
                ]}
              />
              <FlowCard
                icon={<MessageCircle className="size-4" />}
                title="When you ask"
                steps={[
                  'The router picks document search or plain chat',
                  'The top passages are found across your documents',
                  'The model answers with [file, p. N] citations',
                  'The Sources panel lets you verify every claim',
                ]}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
