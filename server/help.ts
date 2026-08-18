/**
 * Offline help system: Markdown articles bundled per language in help/en and
 * help/de, each indexed at startup with the same BM25 machinery user documents
 * use. Powers the searchable help center and the help assistant (which answers
 * ONLY from these articles) — in the requester's language.
 */
import fs from 'node:fs'
import path from 'node:path'
import { Bm25Index } from './bm25'
import type { Lang } from './i18n'
import { ROOT } from './store'

export interface HelpArticle {
  id: string
  title: string
  category: string
  body: string
}

interface LangPack {
  articles: HelpArticle[]
  index: Bm25Index
}

const packs: Record<Lang, LangPack> = {
  en: { articles: [], index: new Bm25Index() },
  de: { articles: [], index: new Bm25Index() },
}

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

function loadPack(lang: Lang): void {
  const dir = path.join(ROOT, 'help', lang)
  let files: string[]
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith('.md'))
  } catch {
    return // language not shipped — endpoints answer empty for it
  }
  const pack = packs[lang]
  for (const f of files) {
    try {
      const article = parseArticle(fs.readFileSync(path.join(dir, f), 'utf8'))
      if (article) {
        pack.articles.push(article)
        pack.index.add(article.id, pack.articles.length - 1, `${article.title}\n${article.body}`)
      }
    } catch (e) {
      console.error(`[help] skipping unreadable article ${lang}/${f}:`, e)
    }
  }
}

export function initHelp(): void {
  loadPack('en')
  loadPack('de')
  console.log(`[help] loaded ${packs.en.articles.length} en + ${packs.de.articles.length} de articles`)
}

/** German falls back to English per article, so a missing translation never hides content. */
function packFor(lang: Lang): LangPack {
  return packs[lang].articles.length > 0 ? packs[lang] : packs.en
}

export function helpList(lang: Lang = 'en'): Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> {
  return packFor(lang).articles.map(({ id, title, category }) => ({ id, title, category }))
}

export function helpGet(id: string, lang: Lang = 'en'): HelpArticle | undefined {
  return packFor(lang).articles.find((a) => a.id === id) ?? packs.en.articles.find((a) => a.id === id)
}

export function helpSearch(query: string, lang: Lang = 'en', topK = 6): Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> {
  const pack = packFor(lang)
  const seen = new Set<string>()
  const out: Array<Pick<HelpArticle, 'id' | 'title' | 'category'>> = []
  for (const hit of pack.index.search(query, topK * 2)) {
    if (seen.has(hit.docKey)) continue
    seen.add(hit.docKey)
    const a = pack.articles.find((x) => x.id === hit.docKey)
    if (a) out.push({ id: a.id, title: a.title, category: a.category })
    if (out.length >= topK) break
  }
  return out
}

/** Article excerpts for the help assistant's grounding. */
export function helpPassages(query: string, lang: Lang = 'en', topK = 3): HelpArticle[] {
  const pack = packFor(lang)
  const seen = new Set<string>()
  const out: HelpArticle[] = []
  for (const hit of pack.index.search(query, topK * 2)) {
    if (seen.has(hit.docKey)) continue
    seen.add(hit.docKey)
    const a = pack.articles.find((x) => x.id === hit.docKey)
    if (a) out.push(a)
    if (out.length >= topK) break
  }
  return out
}
