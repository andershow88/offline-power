/**
 * Offline help system: Markdown articles bundled in help/, indexed at startup
 * with the same BM25 machinery user documents use. Powers the searchable help
 * center and the help assistant (which answers ONLY from these articles).
 */
import fs from 'node:fs'
import path from 'node:path'
import { Bm25Index } from './bm25'
import { ROOT } from './store'

export interface HelpArticle {
  id: string
  title: string
  category: string
  body: string
}

const articles: HelpArticle[] = []
const index = new Bm25Index()

/** Minimal frontmatter parser for the three known keys. */
function parseArticle(raw: string): HelpArticle | null {
  const m = raw.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/)
  if (!m) return null
  const meta: Record<string, string> = {}
  for (const line of m[1].split('\n')) {
    const i = line.indexOf(':')
    if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim()
  }
  if (!meta.id || !meta.title) return null
  return { id: meta.id, title: meta.title, category: meta.category ?? 'General', body: m[2].trim() }
}

export function initHelp(): void {
  const dir = path.join(ROOT, 'help')
  let files: string[]
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'))
  } catch {
    return // no help content shipped — endpoints answer empty
  }
  for (const f of files) {
    try {
      const article = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'))
      if (article) {
        articles.push(article)
        index.add(article.id, articles.length - 1, `${article.title}\n${article.body}`)
      }
    } catch (e) {
      console.error(`[help] skipping unreadable article ${f}:`, e)
    }
  }
  console.log(`[help] loaded ${articles.length} articles`)
}

export function helpList(): Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> {
  return articles.map(({ id, title, category }) => ({ id, title, category }))
}

export function helpGet(id: string): HelpArticle | undefined {
  return articles.find((a) => a.id === id)
}

export function helpSearch(query: string, topK = 6): Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> {
  const seen = new Set<string>()
  const out: Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> = []
  for (const hit of index.search(query, topK * 2)) {
    if (seen.has(hit.docKey)) continue
    seen.add(hit.docKey)
    const a = helpGet(hit.docKey)
    if (a) out.push({ id: a.id, title: a.title, category: a.category })
    if (out.length >= topK) break
  }
  return out
}

/** Article excerpts for the help assistant's grounding. */
export function helpPassages(query: string, topK = 3): HelpArticle[] {
  const seen = new Set<string>()
  const out: HelpArticle[] = []
  for (const hit of index.search(query, topK * 2)) {
    if (seen.has(hit.docKey)) continue
    seen.add(hit.docKey)
    const a = helpGet(hit.docKey)
    if (a) out.push(a)
    if (out.length >= topK) break
  }
  return out
}
