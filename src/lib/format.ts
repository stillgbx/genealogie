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

/** An age only as precise as the dates it comes from: `min` and `max` years, `about` when a date is approximate. */
export interface Age { min: number; max: number; about: boolean }

type Day = [number, number, number]
const before = (a: Day, b: Day) => a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])
const yearsBetween = (from: Day, to: Day) => Math.max(0, to[0] - from[0] - (before(to, from) ? 1 : 0))

/** The first and last day a recorded date may stand for, or nothing when it is only a bound ("before 1900"). */
function span(date: PartialDate): [Day, Day] | undefined {
  if (date.qualifier === 'before' || date.qualifier === 'after') return undefined
  if (date.qualifier === 'between' && !date.to) return undefined
  const first = (v: string): Day => {
    const [y, m, d] = v.split('-').map(Number)
    return [y!, m ?? 1, d ?? 1]
  }
  const last = (v: string): Day => {
    const [y, m, d] = v.split('-').map(Number)
    const month = m ?? 12
    return [y!, month, d ?? new Date(Date.UTC(y!, month, 0)).getUTCDate()]
  }
  return [first(date.value), last(date.qualifier === 'between' ? date.to! : date.value)]
}

/** Age at death, or today for someone marked living; nothing when a date is missing or only a bound. */
export function ageOf(p: Person, today = new Date()): Age | undefined {
  const birth = p.events.find((e) => e.type === 'birth')?.date
  const death = p.events.find((e) => e.type === 'death')?.date
  if (!birth || (!death && !p.living)) return undefined
  const born = span(birth)
  const now: Day = [today.getFullYear(), today.getMonth() + 1, today.getDate()]
  const end = death ? span(death) : [now, now] as [Day, Day]
  if (!born || !end) return undefined
  return { min: yearsBetween(born[1], end[0]), max: yearsBetween(born[0], end[1]), about: birth.qualifier === 'about' || death?.qualifier === 'about' }
}

type Plural = (key: string, n: number) => string

/** `71 ans`, `69–70 ans` when the dates are years only, `≈ 70 ans` when one of them is approximate. */
export function formatAge(age: Age, t: Plural): string {
  if (age.about) return `≈ ${t('age.years', age.max)}`
  return age.min === age.max ? t('age.years', age.max) : `${age.min}–${t('age.years', age.max)}`
}
