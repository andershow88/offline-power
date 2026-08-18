/**
 * Model display names and dropdown ordering, driven by the AI Library's
 * aliases and ranks (Settings.modelPrefs). Presentation only: the technical
 * name/tag always remains the identifier used to load and address a model.
 * App.tsx syncs the prefs whenever settings change; every component then
 * resolves labels through this module. Kept free of DOM/i18n imports so the
 * logic is unit-testable in node.
 */
import type { ModelPrefCategory, ModelPrefs } from '../../shared/types'

let prefs: ModelPrefs = {}

export function setModelPrefs(next: ModelPrefs | undefined): void {
  prefs = next ?? {}
}

export function getModelPrefs(): ModelPrefs {
  return prefs
}

/** Model files are shown without their .gguf extension (the existing display rule). */
export const stripGguf = (name: string): string => name.replace(/\.gguf$/i, '')

/** The configured alias for a model, or undefined when none is set. */
export function modelAlias(category: ModelPrefCategory, technical: string): string | undefined {
  const alias = prefs[category]?.[technical]?.alias?.trim()
  return alias ? alias : undefined
}

/**
 * Resolved display name: alias first, technical name (without .gguf) as the
 * fallback. `categories` may list several pools for contexts that show mixed
 * models (e.g. the "in memory" line, which can hold a chat OR a code model).
 */
export function modelLabel(
  categories: ModelPrefCategory | ModelPrefCategory[],
  technical: string,
  fallback?: string,
): string {
  for (const c of Array.isArray(categories) ? categories : [categories]) {
    const alias = modelAlias(c, technical)
    if (alias) return alias
  }
  return fallback ?? stripGguf(technical)
}

const rankOf = (category: ModelPrefCategory, technical: string): number => {
  const rank = prefs[category]?.[technical]?.rank
  return typeof rank === 'number' && Number.isFinite(rank) ? rank : Number.MAX_SAFE_INTEGER
}

/**
 * Order a dropdown list: lower rank first; entries without a rank keep the
 * existing (server-delivered) order after all ranked ones — a stable,
 * deterministic sort.
 */
export function sortModelsByRank(category: ModelPrefCategory, names: readonly string[]): string[] {
  return names
    .map((name, index) => ({ name, index, rank: rankOf(category, name) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.name)
}
