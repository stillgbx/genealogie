import type { Person, Tree, Union } from '@/model/schema'

export type ChildRelation = Union['children'][number]['relation']

export interface Relations {
  parents: { person: Person; relation: ChildRelation }[]
  unions: { union: Union; partner: Person | undefined; children: { person: Person; relation: ChildRelation }[] }[]
  /** `half`: at least one parent is not shared. */
  siblings: { person: Person; half: boolean }[]
}

/** Everything the tree says about a person's close family, derived from the unions. */
export function relationsOf(tree: Tree, id: string): Relations {
  const byId = new Map(tree.persons.map((p) => [p.id, p]))
  const parentIds = (child: string) => new Set(tree.unions.filter((u) => u.children.some((c) => c.person === child)).flatMap((u) => u.partners))

  const parents = new Map<string, { person: Person; relation: ChildRelation }>()
  const siblingIds = new Set<string>()
  for (const u of tree.unions) {
    const link = u.children.find((c) => c.person === id)
    if (!link) continue
    for (const pid of u.partners) {
      const person = byId.get(pid)
      // A parent reached through several unions keeps the first link found, biological before adoptive.
      if (person && (!parents.has(pid) || link.relation === 'biological')) parents.set(pid, { person, relation: link.relation })
    }
  }
  const mine = parentIds(id)
  for (const u of tree.unions) {
    if (!u.partners.some((p) => mine.has(p))) continue
    for (const c of u.children) if (c.person !== id) siblingIds.add(c.person)
  }

  return {
    parents: [...parents.values()],
    unions: tree.unions.filter((u) => u.partners.includes(id)).map((union) => ({
      union,
      partner: byId.get(union.partners.find((p) => p !== id) ?? ''),
      children: union.children.flatMap((c) => {
        const person = byId.get(c.person)
        return person ? [{ person, relation: c.relation }] : []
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
