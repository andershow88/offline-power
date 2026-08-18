/**
 * The app's entire localization, dependency-free. English is the key source
 * of truth; German must cover every key (typechecked). Components subscribe
 * via useLang() and re-render on switch; module code (api.ts, util.ts) reads
 * the current language through getLang()/t() directly.
 *
 * Persisted server-side texts (chat log lines like "Attached …") are written
 * in the language that was active when they were created — they are history,
 * like a log, and deliberately keep their language.
 */
import { useSyncExternalStore } from 'react'
import { de } from './strings.de'
import { en } from './strings.en'

export type Lang = 'de' | 'en'
export type MsgKey = keyof typeof en

const LANG_KEY = 'lang'

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(LANG_KEY)
    if (saved === 'de' || saved === 'en') return saved
  } catch {
    /* fall through to system language */
  }
  return typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('de') ? 'de' : 'en'
}

let current: Lang = detectLang()
const listeners = new Set<() => void>()

export function getLang(): Lang {
  return current
}

export function setLang(next: Lang): void {
  if (next === current) return
  current = next
  try {
    localStorage.setItem(LANG_KEY, next)
  } catch {
    /* not remembered */
  }
  document.documentElement.lang = next
  for (const l of listeners) l()
}

export function toggleLang(): void {
  setLang(current === 'de' ? 'en' : 'de')
}

/** Translate a key, with {name} placeholder interpolation. */
export function t(key: MsgKey, params?: Record<string, string | number>): string {
  const table = current === 'de' ? de : en
  let s: string = table[key] ?? en[key] ?? key
  if (params) {
    for (const [k, v] of Object.entries(params)) s = s.replaceAll(`{${k}}`, String(v))
  }
  return s
}

/** Singular/plural pick — German and English both pluralize on n !== 1. */
export function tn(one: MsgKey, many: MsgKey, n: number, params?: Record<string, string | number>): string {
  return t(n === 1 ? one : many, { n, ...params })
}

const subscribe = (cb: () => void) => {
  listeners.add(cb)
  return () => {
    listeners.delete(cb)
  }
}

/** React subscription: components re-render when the language changes. */
export function useLang(): { lang: Lang; t: typeof t; tn: typeof tn; toggle: () => void } {
  const lang = useSyncExternalStore(subscribe, getLang)
  return { lang, t, tn, toggle: toggleLang }
}

document.documentElement.lang = current
