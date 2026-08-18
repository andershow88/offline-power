/**
 * Server-side language context. The client sends its UI language as an
 * `x-lang` header; a middleware stores it in an AsyncLocalStorage so every
 * user-facing string (errors, chat log messages) can be produced in the right
 * language WITHOUT threading a lang parameter through the whole call tree.
 * Outside a request (tests, startup) the default is English.
 */
import { AsyncLocalStorage } from 'node:async_hooks'

export type Lang = 'de' | 'en'

const store = new AsyncLocalStorage<Lang>()

export function runWithLang<T>(lang: Lang, fn: () => T): T {
  return store.run(lang, fn)
}

export function currentLang(): Lang {
  return store.getStore() ?? 'en'
}

/** The right variant for the current request's language. */
export function tr(en: string, de: string): string {
  return currentLang() === 'de' ? de : en
}

/** Locale for number formatting in user-facing server messages. */
export function trLocale(): string {
  return currentLang() === 'de' ? 'de-DE' : 'en-US'
}
