import type { FeatureCollection } from 'geojson'
import type { PartialDate, Person, Place, Tree } from '@/model/schema'

// The places of the tree, as the maps show them: one point per place, whatever the number of
// events that happened there.

export type Located = Place & { lat: number; lon: number }
export const isLocated = (p?: Place): p is Located => p?.lat !== undefined && p.lon !== undefined

/** One key per place: its INSEE code, else its coordinates, else its name. */
export function placeKey(p: Place): string {
  if (p.insee) return `insee:${p.insee}`
  if (isLocated(p)) return `at:${p.lat.toFixed(3)},${p.lon.toFixed(3)}`
  return `name:${[p.name, p.region, p.country].filter(Boolean).join('|').toLowerCase()}`
}

export interface Visit {
  person: Person
  /** Event type: birth, death, marriage… */
  type: string
  date?: PartialDate
}

export interface PlaceStop {
  key: string
  place: Located
  visits: Visit[]
}

/** Every event of the tree that has a place, person events and the union events of both partners. */
function* visits(tree: Tree): Generator<[Place, Visit]> {
  const byId = new Map(tree.persons.map((p) => [p.id, p]))
  for (const person of tree.persons) {
    for (const e of person.events) if (e.place) yield [e.place, { person, type: e.type, date: e.date }]
  }
  for (const u of tree.unions) {
    for (const e of u.events) {
      if (!e.place) continue
      for (const id of u.partners) {
        const person = byId.get(id)
        if (person) yield [e.place, { person, type: e.type, date: e.date }]
      }
    }
  }
}

/** The located places of the tree, and how many places could not be put on the map. */
export function placesOf(tree: Tree): { stops: PlaceStop[]; unlocated: number } {
  const stops = new Map<string, PlaceStop>()
  const unlocated = new Set<string>()
  for (const [place, visit] of visits(tree)) {
    const key = placeKey(place)
    if (!isLocated(place)) {
      unlocated.add(key)
      continue
    }
    const stop = stops.get(key) ?? { key, place, visits: [] }
    stop.visits.push(visit)
    stops.set(key, stop)
  }
  // A place located once is located: the occurrences without coordinates were not missing any.
  for (const key of stops.keys()) unlocated.delete(key)
  return { stops: [...stops.values()], unlocated: unlocated.size }
}

/** The places of one person, in the order of their dates (undated last). */
export function placesOfPerson(tree: Tree, id: string): PlaceStop[] {
  const order = (s: PlaceStop) => s.visits.map((v) => v.date?.value ?? '9999').sort()[0]!
  return placesOf(tree).stops
    .map((s) => ({ ...s, visits: s.visits.filter((v) => v.person.id === id) }))
    .filter((s) => s.visits.length)
    .sort((a, b) => order(a).localeCompare(order(b)))
}

let world: Promise<FeatureCollection> | null = null
/** Country borders and coasts (Natural Earth, 1:50m), loaded once and only by the maps. */
export function loadWorld(): Promise<FeatureCollection> {
  world ??= Promise.all([import('world-atlas/countries-50m.json'), import('topojson-client')]).then(([atlas, topojson]) => {
    const topology = atlas.default as unknown as Parameters<typeof topojson.feature>[0]
    return topojson.feature(topology, topology.objects.countries!) as unknown as FeatureCollection
  })
  return world
}

/** The four kinds of event the map view filters on. */
export type EventKind = 'birth' | 'death' | 'union' | 'other'
export function kindOf(type: string): EventKind {
  if (type === 'birth' || type === 'baptism') return 'birth'
  if (type === 'death' || type === 'burial' || type === 'died-for-france') return 'death'
  if (['marriage', 'pacs', 'engagement', 'divorce', 'separation'].includes(type)) return 'union'
  return 'other'
}

/** The sign of a kind of event on a map point: ° born, † died, ⚭ united, • the rest. */
export const KIND_SIGN: Record<EventKind, string> = { birth: '°', death: '†', union: '⚭', other: '•' }

/** The signs of the events at one place, in a fixed order, each once: `°†` for born and died there. */
export function signsOf(visits: Visit[]): string {
  const kinds = new Set(visits.map((v) => kindOf(v.type)))
  return (['birth', 'union', 'other', 'death'] as const).filter((k) => kinds.has(k)).map((k) => KIND_SIGN[k]).join('')
}
