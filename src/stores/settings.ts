import { computed, watch } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import { detectLocale, i18n, isLocale, type Locale } from '@/i18n'
import { LAYOUT_DIRECTIONS, LAYOUT_ORDERS, type LayoutDirection, type LayoutOrder } from '@/lib/layout'
import { APPEARANCES, DEFAULT_THEME, isTheme, SCHEMES, type Appearance, type ThemeId } from '@/themes'

/** The settings as stored: raw strings, checked when applied. */
export interface DisplayPrefs { locale?: string; appearance?: string; theme?: string; layoutOrder?: string; layoutDirection?: string }

// Persisted preferences (localStorage, prefix `genealogie.`). The inline script of index.html reads
// the same keys before the first paint, so the values are stored raw, exactly as it expects them.
// On the home server the account keeps a copy (stores/prefs.ts) that replaces this browser's on load.
export const useSettingsStore = defineStore('settings', () => {
  /** Content of `<meta name="color-scheme">`: `light dark` follows the system. */
  const scheme = useLocalStorage<string>('genealogie.scheme', SCHEMES.system)
  const themeRaw = useLocalStorage<string>('genealogie.theme', DEFAULT_THEME)
  /** '' = automatic (browser languages). */
  const localeRaw = useLocalStorage<string>('genealogie.locale', '')
  const layoutOrderRaw = useLocalStorage<string>('genealogie.layoutOrder', 'families')
  const layoutDirectionRaw = useLocalStorage<string>('genealogie.layoutDirection', 'down')

  const appearance = computed<Appearance>({
    get: () => APPEARANCES.find((a) => SCHEMES[a] === scheme.value) ?? 'system',
    set: (a) => { scheme.value = SCHEMES[a] },
  })
  const theme = computed<ThemeId>({
    get: () => (isTheme(themeRaw.value) ? themeRaw.value : DEFAULT_THEME),
    set: (t) => { themeRaw.value = t },
  })
  const locale = computed<Locale>(() => detectLocale(localeRaw.value))
  /** How the canvas arranges the tree (lib/layout.ts). */
  const layoutOrder = computed<LayoutOrder>({
    get: () => LAYOUT_ORDERS.find((o) => o === layoutOrderRaw.value) ?? 'families',
    set: (o) => { layoutOrderRaw.value = o },
  })
  const layoutDirection = computed<LayoutDirection>({
    get: () => LAYOUT_DIRECTIONS.find((d) => d === layoutDirectionRaw.value) ?? 'down',
    set: (d) => { layoutDirectionRaw.value = d },
  })

  watch(appearance, (a) => {
    document.querySelector('meta[name="color-scheme"]')?.setAttribute('content', SCHEMES[a])
  }, { immediate: true })
  watch(theme, (t) => { document.documentElement.dataset.theme = t }, { immediate: true })
  watch(locale, (l) => {
    i18n.global.locale.value = l
    document.documentElement.lang = l
  }, { immediate: true })

  /** The settings as the account keeps them (stores/prefs.ts, server/prefs.ts). */
  const display = computed<DisplayPrefs>(() => ({
    locale: localeRaw.value,
    appearance: appearance.value,
    theme: theme.value,
    layoutOrder: layoutOrder.value,
    layoutDirection: layoutDirection.value,
  }))
  /** Takes the account's settings; a value missing or unknown to this version leaves this browser's. */
  function applyDisplay(d: DisplayPrefs) {
    if (d.locale === '' || isLocale(d.locale)) localeRaw.value = d.locale
    const a = APPEARANCES.find((x) => x === d.appearance)
    if (a) appearance.value = a
    if (isTheme(d.theme)) theme.value = d.theme
    const o = LAYOUT_ORDERS.find((x) => x === d.layoutOrder)
    if (o) layoutOrder.value = o
    const dir = LAYOUT_DIRECTIONS.find((x) => x === d.layoutDirection)
    if (dir) layoutDirection.value = dir
  }

  return { appearance, theme, locale, localeChoice: localeRaw, layoutOrder, layoutDirection, display, applyDisplay }
})
