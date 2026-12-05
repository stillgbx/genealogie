import type { Tree } from '@/model/schema'

// Direct line and parental sides of a person, walked through the unions (every kind of child link
// counts: an adoptive line is a line of the tree as it is drawn).

function walk(start: Iterable<string>, next: (id: string) => Iterable<string>): Set<string> {
  const seen = new Set<string>()
  const todo = [...start]
  for (let id = todo.pop(); id !== undefined; id = todo.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    todo.push(...next(id))
  }
  return seen
}

const parentsOf = (tree: Tree, id: string) => tree.unions.filter((u) => u.children.some((c) => c.person === id)).flatMap((u) => u.partners)
const childrenOf = (tree: Tree, id: string) => tree.unions.filter((u) => u.partners.includes(id)).flatMap((u) => u.children.map((c) => c.person))

/** The person, their ancestors and their descendants. */
export function directLine(tree: Tree, id: string): Set<string> {
  const up = walk([id], (p) => parentsOf(tree, p))
  const down = walk([id], (p) => childrenOf(tree, p))
  return new Set([...up, ...down])
}

/**
 * The tree reduced to the direct line of a person, plus the partners of their descendants (the
 * other parent of each descendant child). A union stays when it keeps a child, or a descendant's
 * childless couple.
 */
export function lineageTree(tree: Tree, id: string): Tree {
  const line = directLine(tree, id)
  const descendants = walk([id], (p) => childrenOf(tree, p))
  const keep = new Set(line)
  for (const u of tree.unions) if (u.partners.some((p) => descendants.has(p))) u.partners.forEach((p) => keep.add(p))

  const unions = tree.unions.flatMap((u) => {
    const children = u.children.filter((c) => line.has(c.person))
    const partners = u.partners.filter((p) => keep.has(p))
    const couple = u.partners.some((p) => descendants.has(p))
    return partners.length && (children.length || couple) ? [{ ...u, partners, children }] : []
  })
  return { ...tree, persons: tree.persons.filter((p) => keep.has(p.id)), unions }
}

export type Side = 'paternal' | 'maternal' | 'both'

export interface Sides {
  /** Each ancestor of the person, by the parent they descend through. */
  persons: Map<string, Side>
  /** The unions that join two generations of one side. */
  unions: Map<string, Side>
}

/**
 * The paternal and maternal ancestors of a person. The father is the parent recorded as a man,
 * the mother as a woman; failing that, the order of the partners in the union. An ancestor
 * reached through both (cousins who married) is `both`.
 */
export function sidesOf(tree: Tree, id: string): Sides {
  const persons = new Map<string, Side>()
  const unions = new Map<string, Side>()
  const birth = tree.unions.find((u) => u.children.some((c) => c.person === id && c.relation === 'biological'))
    ?? tree.unions.find((u) => u.children.some((c) => c.person === id))
  if (!birth) return { persons, unions }

  const sex = new Map(tree.persons.map((p) => [p.id, p.sex]))
  const [first, second] = birth.partners
  const father = birth.partners.find((p) => sex.get(p) === 'M') ?? (sex.get(first ?? '') === 'F' ? second : first)
  const mother = birth.partners.find((p) => p !== father)

  const mark = (map: Map<string, Side>, key: string, side: Side) => {
    const was = map.get(key)
    map.set(key, was && was !== side ? 'both' : side)
  }
  for (const [parent, side] of [[father, 'paternal'], [mother, 'maternal']] as const) {
    if (!parent) continue
    const line = walk([parent], (p) => parentsOf(tree, p))
    line.forEach((p) => mark(persons, p, side))
    for (const u of tree.unions) {
      if (u.children.some((c) => line.has(c.person)) && u.partners.some((p) => line.has(p))) mark(unions, u.id, side)
    }
  }
  return { persons, unions }
}
