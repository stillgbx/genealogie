import type { Person, PersonEvent } from '@/model/schema'

// The distinctions shown as badges, on the cards of the tree and at the top of the person panel.
// Each is drawn by BadgeIcon.vue; Mort pour la France is the tricolour cockade (`.cockade`, styles/app.css).

export const BADGE_TYPES = ['died-for-france', 'decoration', 'ward', 'convict', 'canonization'] as const
export type BadgeType = (typeof BADGE_TYPES)[number]

export interface Badge {
  type: BadgeType
  events: PersonEvent[]
}

/** The person's distinctions, one entry per kind, in a fixed order. */
export function badgesOf(person: Person): Badge[] {
  return BADGE_TYPES.flatMap((type) => {
    const events = person.events.filter((e) => e.type === type)
    return events.length ? [{ type, events }] : []
  })
}
