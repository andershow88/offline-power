import { type ReactNode, useEffect } from 'react'
import { AppWindow, Brain, Database, FileUp, MessageCircle, Network, ShieldCheck, WifiOff, X } from 'lucide-react'
import { cx } from '../lib/util'
import { t } from '../lib/i18n'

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

const offlineGuarantees = () => [t('arch.off1'), t('arch.off2'), t('arch.off3'), t('arch.off4'), t('arch.off5'), t('arch.off6')]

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
            <h2 className="text-base font-semibold">{t('arch.title')}</h2>
            <span className="text-xs text-muted-foreground">{t('arch.subtitle')}</span>
          </div>
          <button
            title={t('common.close')}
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
              name={t('arch.uiBand')}
              note={t('arch.uiNote')}
              badges={['Electron 43', 'React 19', 'Vite', 'Tailwind 4']}
            >
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <Box title={t('arch.uiHome')} />
                <Box title={t('arch.uiChat')} />
                <Box title={t('arch.uiCode')} />
                <Box title={t('arch.uiImages')} />
                <Box title={t('arch.uiSidebar')} />
                <Box title={t('arch.uiPanels')} />
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Network className="size-4" />}
              name={t('arch.apiBand')}
              note={t('arch.apiNote')}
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
                  <BrandChip>{t('arch.noExternal')}</BrandChip>
                </div>
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Brain className="size-4" />}
              name={t('arch.intelBand')}
              badges={['node-llama-cpp', 'llama.cpp', 'GGUF']}
            >
              <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-4">
                <Box title={t('arch.router')} desc={t('arch.routerDesc')} />
                <Box title={t('arch.retrieval')} desc={t('arch.retrievalDesc')} />
                <Box title={t('arch.engine')} desc={t('arch.engineDesc')} />
                <Box title={t('arch.imageEngine')} desc={t('arch.imageEngineDesc')} />
              </div>
            </Band>

            <Arrow />

            <Band
              icon={<Database className="size-4" />}
              name={t('arch.storageBand')}
              note={t('arch.storageNote')}
              badges={['JSON sidecars', 'atomic writes', 'SHA-256 dedup']}
            >
              <div className="grid gap-2.5 sm:grid-cols-2">
                <Box mono title="store.json" desc={t('arch.storeDesc')} />
                <Box mono title="library/<doc>/" desc={t('arch.libraryDesc')} />
                <Box mono title="images/<month>/" desc={t('arch.imagesDesc')} />
                <Box mono title="stats.json" desc={t('arch.statsDesc')} />
                <Box mono title="models/" desc={t('arch.modelsDesc')} />
                <Box mono title="code-backups/" desc={t('arch.backupsDesc')} />
              </div>
              <p className="mt-2.5 text-xs text-muted-foreground">
                {t('arch.macPath')} <code className="font-mono">~/Library/Application Support/offlinedocumentpower</code>
              </p>
            </Band>

            <Arrow />

            <section className="rounded-xl border border-brand/30 bg-brand/5 p-4">
              <div className="flex items-center gap-2">
                <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-brand/10 text-brand">
                  <WifiOff className="size-4" />
                </span>
                <h3 className="text-sm font-semibold">{t('arch.offlineTitle')}</h3>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {offlineGuarantees().map((g) => (
                  <BrandChip key={g}>{g}</BrandChip>
                ))}
              </div>
            </section>

            <div className="mt-5 grid gap-3 md:grid-cols-2">
              <FlowCard
                icon={<FileUp className="size-4" />}
                title={t('arch.flowDocTitle')}
                steps={[t('arch.flowDoc1'), t('arch.flowDoc2'), t('arch.flowDoc3'), t('arch.flowDoc4')]}
              />
              <FlowCard
                icon={<MessageCircle className="size-4" />}
                title={t('arch.flowAskTitle')}
                steps={[t('arch.flowAsk1'), t('arch.flowAsk2'), t('arch.flowAsk3'), t('arch.flowAsk4')]}
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}
