import type { PartialDate, Person, Place } from '@/model/schema'

type Translate = (key: string, named?: Record<string, unknown>) => string

/** Usual given name (or the first one) and birth surname. */
export function displayName(p: Person, unknown = '?'): string {
  const given = p.usual ?? p.given[0]
  return [given, p.surname].filter(Boolean).join(' ') || unknown
}

/** First letters of the usual given name and of the surname, for the card's medallion. */
export function initials(p: Person): string {
  return [p.usual ?? p.given[0], p.surname].map((s) => s?.trim()[0]?.toUpperCase() ?? '').join('') || '?'
}

/** A partial date in the reader's language, no more precise than it was recorded. */
export function formatPartial(value: string, locale: string): string {
  const [y, m, d] = value.split('-').map(Number)
  if (m === undefined) return String(y)
  const date = new Date(Date.UTC(y!, m - 1, d ?? 1))
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC', year: 'numeric', month: 'long', ...(d === undefined ? {} : { day: 'numeric' }),
  }).format(date)
}

export function formatDate(date: PartialDate, locale: string, t: Translate): string {
  const value = formatPartial(date.value, locale)
  if (date.qualifier === 'exact') return value
  if (date.qualifier === 'between') {
    return date.to ? t('date.between', { from: value, to: formatPartial(date.to, locale) }) : t('date.after', { date: value })
  }
  return t(`date.${date.qualifier}`, { date: value })
}

export function formatPlace(place: Place): string {
  const region = place.region ? ` (${place.region})` : ''
  return [place.name + region, place.country].filter(Boolean).join(', ')
}

/** The year of the event, or `?` when the date is only a bound ("after 1927" is not the year of death). */
const year = (p: Person, type: 'birth' | 'death') => {
  const date = p.events.find((e) => e.type === type)?.date
  if (!date) return undefined
  return date.qualifier === 'exact' || date.qualifier === 'about' ? date.value.slice(0, 4) : '?'
}

/** `1908 – 1979`, `° 1960` for someone with no recorded death, `† 1916` when only the death is known. */
export function lifespan(p: Person): string {
  const born = year(p, 'birth')
  const died = year(p, 'death')
  if (born && died) return `${born} – ${died}`
  if (born) return `° ${born}`
  if (died) return `† ${died}`
  return ''
}
