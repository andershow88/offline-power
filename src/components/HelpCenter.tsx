import { useEffect, useMemo, useRef, useState } from 'react'
import { Send, X } from 'lucide-react'
import { cx, errMsg, isAbortError } from '../lib/util'
import { Button, Spinner } from './ui'
import { Markdown } from './Markdown'

interface HelpArticleMeta {
  id: string
  title: string
  category: string
}

interface HelpArticle extends HelpArticleMeta {
  body: string
}

/** What the right content panel is currently showing. */
type PanelView = 'overview' | 'article' | 'answer'

const LAST_ARTICLE_KEY = 'odp-help-last'

export function HelpCenter({
  open,
  onClose,
  initialArticle,
}: {
  open: boolean
  onClose: () => void
  initialArticle?: string | null
}) {
  const [query, setQuery] = useState('')
  const [articles, setArticles] = useState<HelpArticleMeta[]>([])
  const [listError, setListError] = useState<string | null>(null)
  const [view, setView] = useState<PanelView>('overview')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [article, setArticle] = useState<HelpArticle | null>(null)
  const [articleLoading, setArticleLoading] = useState(false)
  const [articleError, setArticleError] = useState<string | null>(null)
  const [askQ, setAskQ] = useState('')
  const [askQuestion, setAskQuestion] = useState('')
  const [askAnswer, setAskAnswer] = useState('')
  const [asking, setAsking] = useState(false)
  const [askStopped, setAskStopped] = useState(false)
  const [askError, setAskError] = useState<string | null>(null)
  const askAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    if (!open) {
      askAbort.current?.abort()
      return
    }
    // ALWAYS clear the loading flag — closing mid-load must never leave a stuck spinner behind
    setArticleLoading(false)
    setArticleError(null)
    setQuery('')
    setAskQ('')
    setAskQuestion('')
    setAskAnswer('')
    setAsking(false)
    setAskStopped(false)
    setAskError(null)
    // restore the last viewed article; with none, the panel shows the overview —
    // never an arbitrary auto-selected article
    let restore = initialArticle ?? null
    if (!restore) {
      try {
        restore = localStorage.getItem(LAST_ARTICLE_KEY)
      } catch {
        restore = null
      }
    }
    if (initialArticle) {
      try {
        localStorage.setItem(LAST_ARTICLE_KEY, initialArticle)
      } catch {
        /* ignore */
      }
    }
    setSelectedId(restore)
    setArticle(null)
    setView(restore ? 'article' : 'overview')
  }, [open, initialArticle])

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

  // article list, re-fetched as the search term settles (250 ms debounce)
  useEffect(() => {
    if (!open) return
    const q = query.trim()
    const t = setTimeout(
      () => {
        fetch(q ? `/api/help?q=${encodeURIComponent(q)}` : '/api/help')
          .then(async (r) => {
            if (!r.ok) throw new Error(`Request failed (${r.status})`)
            return (await r.json()) as { articles: HelpArticleMeta[] }
          })
          .then((j) => {
            setArticles(j.articles)
            setListError(null)
          })
          .catch((e) => setListError(errMsg(e)))
      },
      q ? 250 : 0,
    )
    return () => clearTimeout(t)
  }, [open, query])

  useEffect(() => {
    if (!open || !selectedId) return
    let cancelled = false
    setArticleLoading(true)
    setArticleError(null)
    fetch(`/api/help/${selectedId}`)
      .then(async (r) => {
        if (!r.ok) throw new Error(`Request failed (${r.status})`)
        return (await r.json()) as { article: HelpArticle }
      })
      .then((j) => {
        if (!cancelled) setArticle(j.article)
      })
      .catch((e) => {
        if (!cancelled) setArticleError(errMsg(e))
      })
      .finally(() => {
        if (!cancelled) setArticleLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, selectedId])

  const groups = useMemo(() => {
    const g: { category: string; items: HelpArticleMeta[] }[] = []
    for (const a of articles) {
      const existing = g.find((x) => x.category === a.category)
      if (existing) existing.items.push(a)
      else g.push({ category: a.category, items: [a] })
    }
    return g
  }, [articles])

  if (!open) return null

  function selectArticle(id: string) {
    // picking an article leaves the answer view; a still-streaming answer is cut off
    if (asking) askAbort.current?.abort()
    setSelectedId(id)
    setView('article')
    try {
      localStorage.setItem(LAST_ARTICLE_KEY, id)
    } catch {
      /* ignore */
    }
  }

  async function ask() {
    const q = askQ.trim()
    if (!q || asking) return
    setAskQuestion(q)
    setAskQ('')
    setAskAnswer('')
    setAskStopped(false)
    setAskError(null)
    setAsking(true)
    setView('answer')
    const ac = new AbortController()
    askAbort.current = ac
    try {
      const r = await fetch('/api/help/ask', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ question: q }),
        signal: ac.signal,
      })
      if (!r.ok || !r.body) {
        let message = `Request failed (${r.status})`
        try {
          message = ((await r.json()) as { error?: string }).error ?? message
        } catch {
          /* ignore */
        }
        throw new Error(message)
      }
      const reader = r.body.getReader()
      const dec = new TextDecoder()
      let buf = ''
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        buf += dec.decode(value, { stream: true })
        let i: number
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i).trim()
          buf = buf.slice(i + 1)
          if (!line) continue
          const j = JSON.parse(line) as { delta?: string; done?: boolean; error?: string }
          if (j.error) throw new Error(j.error)
          if (j.delta) setAskAnswer((a) => a + j.delta)
        }
      }
    } catch (e) {
      if (isAbortError(e)) setAskStopped(true)
      else setAskError(errMsg(e))
    } finally {
      setAsking(false)
      askAbort.current = null
    }
  }

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/40 p-4" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        className="flex h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-2xl border border-border bg-background shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between border-b border-border px-5 py-3">
          <h2 className="text-base font-semibold">Help</h2>
          <button
            title="Close"
            onClick={onClose}
            className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="flex min-h-0 flex-1">
          <div className="flex w-72 shrink-0 flex-col border-r border-border">
            <div className="p-3">
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search help…"
                className="w-full rounded-lg border border-border bg-background px-2.5 py-1.5 text-sm outline-none placeholder:text-muted-foreground focus:border-ring"
              />
            </div>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 pb-3">
              {listError && <p className="px-1 text-xs text-danger">{listError}</p>}
              {groups.map((g) => (
                <div key={g.category}>
                  <div className="mb-1 px-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    {g.category}
                  </div>
                  {g.items.map((a) => (
                    <button
                      key={a.id}
                      onClick={() => selectArticle(a.id)}
                      className={cx(
                        'w-full cursor-pointer rounded-lg px-2 py-1.5 text-left text-[13px]',
                        a.id === selectedId && view === 'article' ? 'bg-accent' : 'hover:bg-accent/60',
                      )}
                    >
                      {a.title}
                    </button>
                  ))}
                </div>
              ))}
              {!listError && groups.length === 0 && (
                <p className="px-1 text-xs text-muted-foreground">No articles found.</p>
              )}
            </div>
            <div className="shrink-0 border-t border-border p-3">
              <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Ask about the app
              </div>
              <div className="flex items-center gap-1.5">
                <input
                  value={askQ}
                  onChange={(e) => setAskQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') void ask()
                  }}
                  placeholder="How do I…?"
                  className="min-w-0 flex-1 rounded-lg border border-border bg-background px-2.5 py-1.5 text-[13px] outline-none placeholder:text-muted-foreground focus:border-ring"
                />
                <Button size="sm" title="Send" onClick={() => void ask()} disabled={asking || !askQ.trim()}>
                  {asking ? <Spinner className="size-3.5" /> : <Send className="size-3.5" />}
                </Button>
              </div>
            </div>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {view === 'answer' ? (
              <div>
                <p className="text-[13px] font-semibold">{askQuestion}</p>
                {askAnswer !== '' && (
                  <div className="mt-3">
                    <Markdown text={askAnswer} />
                  </div>
                )}
                {asking ? (
                  <div className="mt-4 flex items-center gap-3">
                    <span className="cursor-blink text-xs text-muted-foreground">Generating answer…</span>
                    <Button variant="outline" size="sm" onClick={() => askAbort.current?.abort()}>
                      Cancel
                    </Button>
                  </div>
                ) : askError ? (
                  <p className="mt-4 text-sm text-danger">The answer could not be generated — {askError}</p>
                ) : askStopped ? (
                  <p className="mt-4 text-xs italic text-muted-foreground">Stopped.</p>
                ) : null}
              </div>
            ) : articleLoading ? (
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner className="size-4" /> Loading…
              </div>
            ) : articleError ? (
              <p className="text-sm text-danger">{articleError}</p>
            ) : view === 'article' && article ? (
              <>
                <h2 className="text-lg font-semibold">{article.title}</h2>
                <div className="mt-3">
                  <Markdown text={article.body} />
                </div>
              </>
            ) : (
              <>
                <h2 className="text-lg font-semibold">Welcome</h2>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                  Everything about the app in one place. Pick an article on the left, search for a topic, or ask a
                  question in your own words below the article list.
                </p>
                {groups.length > 0 && (
                  <div className="mt-4 space-y-1.5">
                    {groups.map((g) => (
                      <button
                        key={g.category}
                        onClick={() => selectArticle(g.items[0].id)}
                        className="block w-full cursor-pointer rounded-xl border border-border px-3.5 py-2.5 text-left transition-colors hover:bg-accent/60"
                      >
                        <span className="text-sm font-medium">{g.category}</span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {g.items.length} {g.items.length === 1 ? 'article' : 'articles'}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
