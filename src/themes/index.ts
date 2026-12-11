// A theme is a set of CSS custom properties keyed on `:root[data-theme]` (styles/app.css), each a
// light/dark pair. Adding one: a block in app.css, an id here, a label in the locales.
export const THEMES = [
  'parchment', 'slate', 'forest',
  'catppuccin', 'dracula', 'miami-bay', 'miami-sunset', 'night-owl', 'synthwave84', 'tokyo-night',
] as const
export type ThemeId = (typeof THEMES)[number]
export const DEFAULT_THEME: ThemeId = 'parchment'

export function isTheme(v: unknown): v is ThemeId {
  return typeof v === 'string' && (THEMES as readonly string[]).includes(v)
}

/** `system` follows the device; the two others pin a scheme. Values are what `<meta name="color-scheme">` takes. */
export const SCHEMES = { system: 'light dark', light: 'light', dark: 'dark' } as const
export type Appearance = keyof typeof SCHEMES
export const APPEARANCES = Object.keys(SCHEMES) as Appearance[]
