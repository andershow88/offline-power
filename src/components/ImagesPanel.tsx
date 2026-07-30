import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  CircleAlert,
  Dices,
  Download,
  Images,
  RefreshCw,
  Sparkles,
  Square,
  Trash2,
  Wand2,
  X,
} from 'lucide-react'
import type { ImageMeta, ImagesStatus } from '../../shared/types'
import { api } from '../lib/api'
import { errMsg, isAbortError } from '../lib/util'
import { Button, Dropdown, MenuItem, Spinner, type ConfirmOptions } from './ui'

const SIZE_PRESETS = [
  { label: 'Square — 1024 × 1024', width: 1024, height: 1024 },
  { label: 'Portrait — 768 × 1024', width: 768, height: 1024 },
  { label: 'Landscape — 1024 × 768', width: 1024, height: 768 },
  { label: 'Small square — 768 × 768', width: 768, height: 768 },
  { label: 'Tiny square — 512 × 512', width: 512, height: 512 },
]

const STEP_CHOICES = [0, 4, 6, 8, 10, 12, 16, 20]

const fmtDuration = (ms: number) => `${(ms / 1000).toFixed(ms < 10_000 ? 1 : 0)} s`

interface ImagesPanelProps {
  active: boolean
  confirm: (opts: ConfirmOptions) => Promise<boolean>
  onHelp: (articleId: string) => void
}

/**
 * The Images section: prompt → local generation via Ollama → gallery under
 * data/images. Enforces the one-model rule visually (the server enforces it
 * for real) and hides itself behind a setup explainer when no backend exists.
 */
export function ImagesPanel({ active, confirm, onHelp }: ImagesPanelProps) {
  const [status, setStatus] = useState<ImagesStatus | null>(null)
  const [statusLoading, setStatusLoading] = useState(true)
  const [model, setModel] = useState('')
  const [prompt, setPrompt] = useState('')
  const [size, setSize] = useState(SIZE_PRESETS[0])
  const [steps, setSteps] = useState(0)
  const [seed, setSeed] = useState('')
  const [enhancing, setEnhancing] = useState(false)
  const [gen, setGen] = useState<{ step: number; total: number; startedAt: number } | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const [result, setResult] = useState<ImageMeta | null>(null)
  const [gallery, setGallery] = useState<ImageMeta[]>([])
  const [lightbox, setLightbox] = useState<ImageMeta | null>(null)
  const [error, setError] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const enhanceAbortRef = useRef<AbortController | null>(null)

  const refresh = useCallback(() => {
    setStatusLoading(true)
    api
      .imagesStatus()
      .then((s) => {
        setStatus(s)
        setModel((cur) => (cur && s.models.some((m) => m.tag === cur) ? cur : (s.models[0]?.tag ?? '')))
      })
      .catch((e) => setError(errMsg(e)))
      .finally(() => setStatusLoading(false))
    api
      .listImages()
      .then((r) => setGallery(r.images))
      .catch(() => {})
  }, [])

  useEffect(() => {
    if (active) refresh()
  }, [active, refresh])

  // elapsed-seconds ticker while a generation runs
  useEffect(() => {
    if (!gen) return
    const t = setInterval(() => setElapsed(Math.round((Date.now() - gen.startedAt) / 1000)), 500)
    return () => clearInterval(t)
  }, [gen])

  // Escape cancels the running generation (unless a dialog consumed it)
  useEffect(() => {
    if (!gen) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) abortRef.current?.abort()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [gen])

  // the lightbox consumes Escape — in CAPTURE phase, so it wins over the
  // generation-abort listener above regardless of registration order
  useEffect(() => {
    if (!lightbox) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        setLightbox(null)
      }
    }
    document.addEventListener('keydown', onKey, true)
    return () => document.removeEventListener('keydown', onKey, true)
  }, [lightbox])

  // safety net: abort any in-flight work if the panel ever unmounts
  useEffect(
    () => () => {
      abortRef.current?.abort()
      enhanceAbortRef.current?.abort()
    },
    [],
  )

  const currentModel = status?.models.find((m) => m.tag === model) ?? null
  const busy = !!gen || enhancing

  async function enhance() {
    if (enhancing) {
      enhanceAbortRef.current?.abort()
      return
    }
    const text = prompt.trim()
    if (!text || busy) return
    setError(null)
    setEnhancing(true)
    const ac = new AbortController()
    enhanceAbortRef.current = ac
    try {
      const { prompt: better } = await api.enhancePrompt(text, ac.signal)
      setPrompt(better)
    } catch (e) {
      if (!isAbortError(e)) setError(errMsg(e))
    } finally {
      setEnhancing(false)
      enhanceAbortRef.current = null
    }
  }

  async function generate() {
    const p = prompt.trim()
    if (!p || !model || busy) return
    setError(null)
    setResult(null)
    const seedNum = seed.trim() === '' ? null : Number(seed.trim())
    if (seedNum !== null && (!Number.isInteger(seedNum) || seedNum < 0 || seedNum > 2147483647)) {
      setError('Seed must be a whole number between 0 and 2147483647 — or leave it empty for random.')
      return
    }
    const ac = new AbortController()
    abortRef.current = ac
    setGen({ step: 0, total: 0, startedAt: Date.now() })
    setElapsed(0)
    try {
      const meta = await api.generateImage(
        { model, prompt: p, width: size.width, height: size.height, steps, seed: seedNum },
        ac.signal,
        (step, total) => setGen((g) => (g ? { ...g, step, total } : g)),
      )
      setResult(meta)
      setGallery((g) => [meta, ...g])
    } catch (e) {
      if (!isAbortError(e)) setError(errMsg(e))
    } finally {
      setGen(null)
      abortRef.current = null
    }
  }

  async function remove(img: ImageMeta) {
    const ok = await confirm({
      title: 'Delete image?',
      body: 'This permanently removes the image file from this computer.',
      confirmLabel: 'Delete',
      danger: true,
    })
    if (!ok) return
    try {
      await api.deleteImage(img.id)
      setGallery((g) => g.filter((i) => i.id !== img.id))
      setLightbox((l) => (l?.id === img.id ? null : l))
      setResult((r) => (r?.id === img.id ? null : r))
    } catch (e) {
      setError(errMsg(e))
    }
  }

  function reuse(img: ImageMeta) {
    setPrompt(img.prompt)
    setSeed(String(img.seed))
    setSteps(img.steps)
    const preset = SIZE_PRESETS.find((s) => s.width === img.width && s.height === img.height)
    if (preset) setSize(preset)
    const backendModel = status?.models.find((m) => m.tag === img.model)
    if (backendModel) setModel(backendModel.tag)
    setLightbox(null)
  }

  // ---------- backend missing: friendly setup explainer ----------

  if (status && !status.available) {
    return (
      <div className="flex flex-1 items-center justify-center overflow-y-auto p-8">
        <div className="w-full max-w-md rounded-xl border border-border bg-background p-6">
          <div className="flex items-center gap-2.5">
            <span className="grid h-10 w-10 place-items-center rounded-lg bg-muted text-muted-foreground">
              <Images className="size-5" />
            </span>
            <h2 className="text-base font-semibold">Image generation is not set up yet</h2>
          </div>
          <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
            This section uses <span className="font-medium text-foreground">Ollama</span> as a local image engine.
            Everything runs on this Mac — the app itself never downloads anything.
          </p>
          <ol className="mt-3 space-y-2 text-[13px] leading-relaxed">
            {[
              <>Install Ollama from <code className="rounded bg-muted px-1">ollama.com</code> (one-time)</>,
              <>In Terminal, run <code className="rounded bg-muted px-1">ollama pull x/z-image-turbo</code></>,
              <>Keep Ollama running, then check again below</>,
            ].map((step, i) => (
              <li key={i} className="flex items-start gap-2.5">
                <span className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex items-center justify-between">
            <button
              onClick={() => onHelp('creating-images')}
              className="cursor-pointer text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            >
              Open the guide
            </button>
            <Button size="sm" onClick={refresh} disabled={statusLoading}>
              {statusLoading ? <Spinner className="size-3.5" /> : <RefreshCw className="size-3.5" />}
              Check again
            </Button>
          </div>
        </div>
      </div>
    )
  }

  // ---------- main layout: form left, result + gallery right ----------

  const pct = gen && gen.total > 0 ? Math.round((gen.step / gen.total) * 100) : null

  return (
    <div className="flex min-h-0 flex-1">
      {/* form column */}
      <div className="flex w-80 shrink-0 flex-col gap-4 overflow-y-auto border-r border-border p-4">
        <div>
          <label className="text-xs font-medium text-muted-foreground">Image model</label>
          <Dropdown
            align="left"
            trigger={
              <button className="mt-1 flex h-9 w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-border px-2.5 text-[13px] transition-colors hover:bg-accent">
                <span className="truncate">{currentModel?.display ?? 'Select model'}</span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            }
          >
            {(close) => (
              <>
                {(status?.models ?? []).map((m) => (
                  <MenuItem
                    key={m.tag}
                    icon={m.tag === model ? <Check className="size-3.5" /> : <span className="inline-block w-3.5" />}
                    onClick={() => {
                      close()
                      setModel(m.tag)
                    }}
                  >
                    {m.display}
                    {m.sizeGb ? <span className="ml-1 text-muted-foreground">({m.sizeGb} GB)</span> : null}
                  </MenuItem>
                ))}
              </>
            )}
          </Dropdown>
          {currentModel && (
            <p className="mt-1 text-[11px] text-muted-foreground">
              Typically ~{currentModel.estSeconds} s per image on this Mac.
            </p>
          )}
        </div>

        <div className="flex min-h-0 flex-col">
          <label className="text-xs font-medium text-muted-foreground">Prompt</label>
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe the image — English works best. Short idea? Use Enhance below."
            rows={6}
            maxLength={2000}
            className="mt-1 w-full resize-y rounded-lg border border-border bg-background p-2.5 text-[13px] leading-relaxed outline-none placeholder:text-muted-foreground focus:border-ring"
          />
          <button
            onClick={() => void enhance()}
            disabled={!enhancing && (!prompt.trim() || busy)}
            title="The chat model turns your idea into a detailed English image prompt (runs before, never alongside, the image model)"
            className="mt-1.5 flex h-8 cursor-pointer items-center justify-center gap-1.5 rounded-lg border border-border text-[13px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:cursor-default disabled:opacity-50"
          >
            {enhancing ? <Spinner className="size-3.5" /> : <Wand2 className="size-3.5" />}
            {enhancing ? 'Cancel enhancing' : 'Enhance prompt'}
          </button>
        </div>

        <div>
          <label className="text-xs font-medium text-muted-foreground">Size</label>
          <Dropdown
            align="left"
            trigger={
              <button className="mt-1 flex h-9 w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-border px-2.5 text-[13px] transition-colors hover:bg-accent">
                <span className="truncate">{size.label}</span>
                <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
              </button>
            }
          >
            {(close) => (
              <>
                {SIZE_PRESETS.map((s) => (
                  <MenuItem
                    key={s.label}
                    icon={s === size ? <Check className="size-3.5" /> : <span className="inline-block w-3.5" />}
                    onClick={() => {
                      close()
                      setSize(s)
                    }}
                  >
                    {s.label}
                  </MenuItem>
                ))}
              </>
            )}
          </Dropdown>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="text-xs font-medium text-muted-foreground">Steps</label>
            <Dropdown
              align="left"
              trigger={
                <button className="mt-1 flex h-9 w-full cursor-pointer items-center justify-between gap-1.5 rounded-lg border border-border px-2.5 text-[13px] transition-colors hover:bg-accent">
                  <span>{steps === 0 ? 'Default' : steps}</span>
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              }
            >
              {(close) => (
                <>
                  {STEP_CHOICES.map((s) => (
                    <MenuItem
                      key={s}
                      icon={s === steps ? <Check className="size-3.5" /> : <span className="inline-block w-3.5" />}
                      onClick={() => {
                        close()
                        setSteps(s)
                      }}
                    >
                      {s === 0 ? 'Default (recommended)' : String(s)}
                    </MenuItem>
                  ))}
                </>
              )}
            </Dropdown>
          </div>
          <div>
            <label className="text-xs font-medium text-muted-foreground">Seed</label>
            <div className="mt-1 flex h-9 items-center rounded-lg border border-border pr-1">
              <input
                value={seed}
                onChange={(e) => setSeed(e.target.value.replace(/[^\d]/g, ''))}
                placeholder="random"
                inputMode="numeric"
                className="h-full w-full min-w-0 rounded-lg bg-transparent px-2.5 text-[13px] outline-none placeholder:text-muted-foreground"
              />
              {seed && (
                <button
                  onClick={() => setSeed('')}
                  title="Back to random"
                  className="grid h-6 w-6 shrink-0 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <Dices className="size-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {gen ? (
          <Button variant="outline" onClick={() => abortRef.current?.abort()}>
            <Square className="size-3.5" /> Cancel
          </Button>
        ) : (
          <Button onClick={() => void generate()} disabled={!prompt.trim() || !model || busy}>
            <Sparkles className="size-3.5" /> Generate
          </Button>
        )}

        <p className="text-[11px] leading-relaxed text-muted-foreground">
          One model at a time: generating frees the chat model first; the image model leaves memory right after the
          image. Your next chat question simply reloads its model.
        </p>
      </div>

      {/* result + gallery column */}
      <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-4">
        {error && (
          <div className="mb-3 flex items-start gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-[13px]">
            <CircleAlert className="mt-0.5 size-4 shrink-0 text-red-500" />
            <span className="min-w-0 flex-1">{error}</span>
            <button
              onClick={() => setError(null)}
              className="shrink-0 cursor-pointer text-muted-foreground hover:text-foreground"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )}

        {gen && (
          <div className="mb-4 rounded-xl border border-border p-4">
            <div className="flex items-center justify-between text-[13px]">
              <span className="font-medium">Generating…</span>
              <span className="text-muted-foreground">
                {pct !== null ? `${pct} %` : currentModel ? `${elapsed} s of ~${currentModel.estSeconds} s` : `${elapsed} s`}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
              {pct !== null ? (
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-500"
                  style={{ width: `${Math.max(3, pct)}%` }}
                />
              ) : (
                <div
                  className="h-full rounded-full bg-[var(--brand)] transition-[width] duration-500"
                  style={{
                    width: `${Math.max(3, Math.min(96, currentModel ? (elapsed / currentModel.estSeconds) * 100 : 5))}%`,
                  }}
                />
              )}
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
              Press Esc or Cancel to stop. The image model is removed from memory as soon as the image is done.
            </p>
          </div>
        )}

        {result && !gen && (
          <div className="mb-4 overflow-hidden rounded-xl border border-border">
            <button className="block w-full cursor-zoom-in" onClick={() => setLightbox(result)}>
              <img
                src={`/api/images/${result.id}/file`}
                alt={result.prompt}
                className="mx-auto max-h-[52vh] w-auto max-w-full"
              />
            </button>
            <div className="flex items-center gap-2 border-t border-border px-3 py-2 text-[12px] text-muted-foreground">
              <span className="min-w-0 flex-1 truncate" title={result.prompt}>
                {result.prompt}
              </span>
              <span className="shrink-0">
                {result.width}×{result.height} · seed {result.seed} · {fmtDuration(result.durationMs)}
              </span>
              <a
                href={`/api/images/${result.id}/file`}
                download={`${result.id}.png`}
                title="Download"
                className="grid h-7 w-7 shrink-0 cursor-pointer place-items-center rounded-md hover:bg-accent hover:text-foreground"
              >
                <Download className="size-3.5" />
              </a>
            </div>
          </div>
        )}

        <div className="mb-2 flex items-center justify-between">
          <h3 className="text-xs font-medium text-muted-foreground">
            Gallery {gallery.length > 0 && `— ${gallery.length} image${gallery.length === 1 ? '' : 's'}`}
          </h3>
          {status?.running && !gen && <span className="text-[11px] text-muted-foreground">a generation is running…</span>}
        </div>
        {gallery.length === 0 && !gen ? (
          <div className="grid flex-1 place-items-center rounded-xl border border-dashed border-border p-8 text-center">
            <div className="flex flex-col items-center gap-2 text-muted-foreground">
              <Images className="size-8" />
              <p className="text-sm">No images yet — describe one on the left and press Generate.</p>
              <p className="text-xs">Images are saved locally under data/images and never leave this computer.</p>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {gallery.map((img) => (
              <button
                key={img.id}
                onClick={() => setLightbox(img)}
                className="group relative aspect-square cursor-zoom-in overflow-hidden rounded-lg border border-border bg-muted"
                title={img.prompt}
              >
                <img
                  src={`/api/images/${img.id}/file`}
                  alt={img.prompt}
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform group-hover:scale-105"
                />
              </button>
            ))}
          </div>
        )}
      </div>

      {/* lightbox */}
      {lightbox && (
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/60 p-6" onClick={() => setLightbox(null)}>
          <div
            className="flex max-h-full w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-h-0 flex-1 overflow-auto bg-muted/40">
              <img
                src={`/api/images/${lightbox.id}/file`}
                alt={lightbox.prompt}
                className="mx-auto max-h-[70vh] w-auto max-w-full"
              />
            </div>
            <div className="border-t border-border p-3">
              <p className="text-[13px] leading-relaxed">{lightbox.prompt}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-[12px] text-muted-foreground">
                <span>
                  {lightbox.width}×{lightbox.height} · steps {lightbox.steps === 0 ? 'default' : lightbox.steps} · seed{' '}
                  {lightbox.seed} · {fmtDuration(lightbox.durationMs)} ·{' '}
                  {new Date(lightbox.createdAt).toLocaleString('en-GB')}
                </span>
                <span className="flex-1" />
                <Button size="sm" variant="outline" onClick={() => reuse(lightbox)}>
                  <RefreshCw className="size-3.5" /> Use settings
                </Button>
                <a href={`/api/images/${lightbox.id}/file`} download={`${lightbox.id}.png`}>
                  <Button size="sm" variant="outline">
                    <Download className="size-3.5" /> Download
                  </Button>
                </a>
                <Button size="sm" variant="outline" onClick={() => void remove(lightbox)}>
                  <Trash2 className="size-3.5" /> Delete
                </Button>
                <button
                  onClick={() => setLightbox(null)}
                  title="Close"
                  className="grid h-8 w-8 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <X className="size-4" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
