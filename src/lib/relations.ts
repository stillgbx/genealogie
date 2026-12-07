import type { Person, Tree, Union } from '@/model/schema'

export type ChildRelation = Union['children'][number]['relation']

/** How a child is linked to a parent: by birth or not, and whether the records agree on it. */
export interface Link { person: Person; relation: ChildRelation; uncertain: boolean }

export interface Relations {
  parents: Link[]
  unions: { union: Union; partner: Person | undefined; children: Link[] }[]
  /** `half`: at least one parent is not shared. */
  siblings: { person: Person; half: boolean }[]
}

/**
 * A person's unions, the present one first: the most recent before the older ones, and those that
 * ended (divorce, separation) last. Strict chronology would open the list on a former partner.
 */
function orderUnions(unions: Union[], byId: Map<string, Person>): Union[] {
  const ended = (u: Union) => u.events.some((e) => e.type === 'divorce' || e.type === 'separation')
  /** When it began: its first dated event, else the birth of its first child. */
  const start = (u: Union) => {
    const dates = u.events.filter((e) => e.type !== 'divorce' && e.type !== 'separation').flatMap((e) => (e.date ? [e.date.value] : []))
    if (!dates.length) {
      for (const c of u.children) {
        const birth = byId.get(c.person)?.events.find((e) => e.type === 'birth' || e.type === 'baptism')?.date?.value
        if (birth) dates.push(birth)
      }
    }
    return dates.sort()[0] ?? ''
  }
  return unions
    .map((u, i) => ({ u, i, ended: ended(u), start: start(u) }))
    .sort((a, b) => Number(a.ended) - Number(b.ended) || b.start.localeCompare(a.start) || a.i - b.i)
    .map(({ u }) => u)
}

/**
 * The tree as the canvas and the maps show it: without the persons marked `hidden`. A union with a
 * hidden partner stays only for its children, as a single-parent one.
 */
export function visibleTree(tree: Tree): Tree {
  const hidden = new Set(tree.persons.filter((p) => p.hidden).map((p) => p.id))
  if (!hidden.size) return tree
  const unions = tree.unions.flatMap((u) => {
    const partners = u.partners.filter((p) => !hidden.has(p))
    const children = u.children.filter((c) => !hidden.has(c.person))
    if (!partners.length || (partners.length < u.partners.length && !children.length)) return []
    return [partners.length === u.partners.length && children.length === u.children.length ? u : { ...u, partners, children }]
  })
  return { ...tree, persons: tree.persons.filter((p) => !hidden.has(p.id)), unions }
}

/** Everything the tree says about a person's close family, derived from the unions. */
export function relationsOf(tree: Tree, id: string): Relations {
  const byId = new Map(tree.persons.map((p) => [p.id, p]))
  const parentIds = (child: string) => new Set(tree.unions.filter((u) => u.children.some((c) => c.person === child)).flatMap((u) => u.partners))

  const parents = new Map<string, Link>()
  const siblingIds = new Set<string>()
  for (const u of tree.unions) {
    const link = u.children.find((c) => c.person === id)
    if (!link) continue
    for (const pid of u.partners) {
      const person = byId.get(pid)
      // A parent reached through several unions keeps the first link found, biological before adoptive.
      if (person && (!parents.has(pid) || link.relation === 'biological')) parents.set(pid, { person, relation: link.relation, uncertain: link.uncertain })
    }
  }
  const mine = parentIds(id)
  for (const u of tree.unions) {
    if (!u.partners.some((p) => mine.has(p))) continue
    for (const c of u.children) if (c.person !== id) siblingIds.add(c.person)
  }

  return {
    parents: [...parents.values()],
    unions: orderUnions(tree.unions.filter((u) => u.partners.includes(id)), byId).map((union) => ({
      union,
      partner: byId.get(union.partners.find((p) => p !== id) ?? ''),
      children: union.children.flatMap((c) => {
        const person = byId.get(c.person)
        return person ? [{ person, relation: c.relation, uncertain: c.uncertain }] : []
      }),
    })),
    siblings: [...siblingIds].flatMap((sid) => {
      const person = byId.get(sid)
      if (!person) return []
      const theirs = parentIds(sid)
      return [{ person, half: theirs.size !== mine.size || [...theirs].some((p) => !mine.has(p)) }]
    }),
  }
}
