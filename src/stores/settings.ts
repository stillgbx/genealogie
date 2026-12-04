import { computed, watch } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import { detectLocale, i18n, type Locale } from '@/i18n'
import { APPEARANCES, DEFAULT_THEME, isTheme, SCHEMES, type Appearance, type ThemeId } from '@/themes'

// Persisted preferences (localStorage, prefix `genealogie.`). The inline script of index.html reads
// the same keys before the first paint, so the values are stored raw, exactly as it expects them.
export const useSettingsStore = defineStore('settings', () => {
  /** Content of `<meta name="color-scheme">`: `light dark` follows the system. */
  const scheme = useLocalStorage<string>('genealogie.scheme', SCHEMES.system)
  const themeRaw = useLocalStorage<string>('genealogie.theme', DEFAULT_THEME)
  /** '' = automatic (browser languages). */
  const localeRaw = useLocalStorage<string>('genealogie.locale', '')

  const appearance = computed<Appearance>({
    get: () => APPEARANCES.find((a) => SCHEMES[a] === scheme.value) ?? 'system',
    set: (a) => { scheme.value = SCHEMES[a] },
  })
  const theme = computed<ThemeId>({
    get: () => (isTheme(themeRaw.value) ? themeRaw.value : DEFAULT_THEME),
    set: (t) => { themeRaw.value = t },
  })
  const locale = computed<Locale>(() => detectLocale(localeRaw.value))

  watch(appearance, (a) => {
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', SCHEMES[a])
  }, { immediate: true })
  watch(theme, (t) => { document.documentElement.dataset.theme = t }, { immediate: true })
  watch(locale, (l) => {
    i18n.global.locale.value = l
    document.documentElement.lang = l
  }, { immediate: true })

  return { appearance, theme, locale, localeChoice: localeRaw }
})
