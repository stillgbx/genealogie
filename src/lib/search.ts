import type { Person } from '@/model/schema'

/** Lower case, no diacritics: "helene" finds "Hélène". */
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/** Persons whose names contain every word of the query, in any order. */
export function searchPersons(persons: Person[], query: string): Person[] {
  const words = fold(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  return persons.filter((p) => {
    const hay = fold([...p.given, p.usual ?? '', p.surname].join(' '))
    return words.every((w) => hay.includes(w))
  })
}
