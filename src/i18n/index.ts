import { createI18n } from 'vue-i18n'
import en from './locales/en.json'
import fr from './locales/fr.json'

export const LOCALES = ['fr', 'en'] as const
export type Locale = (typeof LOCALES)[number]
export const LOCALE_LABELS: Record<Locale, string> = { fr: 'Français', en: 'English' }

export function isLocale(v: unknown): v is Locale {
  return typeof v === 'string' && (LOCALES as readonly string[]).includes(v)
}

/** Explicit choice (persisted by the settings store), otherwise the browser languages, otherwise French. */
export function detectLocale(saved: string | null, languages: readonly string[] = navigator.languages ?? [navigator.language]): Locale {
  if (isLocale(saved)) return saved
  for (const l of languages) {
    const base = l.toLowerCase().split('-')[0]
    if (isLocale(base)) return base
  }
  return 'fr'
}

export const i18n = createI18n({
  legacy: false,
  locale: detectLocale(null),
  fallbackLocale: 'fr',
  messages: { fr, en },
})
