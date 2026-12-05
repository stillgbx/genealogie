import type { Person, PersonEvent } from '@/model/schema'

// The distinctions shown as badges, on the cards of the tree and at the top of the person panel.
// Mort pour la France has no character: it is the tricolour cockade (`.cockade`, styles/app.css).

export const BADGE_ICONS = { 'died-for-france': '', decoration: '🎖', ward: '⚑' } as const
export type BadgeType = keyof typeof BADGE_ICONS

export interface Badge {
  type: BadgeType
  icon: string
  events: PersonEvent[]
}

/** The person's distinctions, one entry per kind, in a fixed order. */
export function badgesOf(person: Person): Badge[] {
  return (Object.keys(BADGE_ICONS) as BadgeType[]).flatMap((type) => {
    const events = person.events.filter((e) => e.type === type)
    return events.length ? [{ type, icon: BADGE_ICONS[type], events }] : []
  })
}
