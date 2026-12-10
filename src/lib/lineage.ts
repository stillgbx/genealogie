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

/** The ancestors of a person, each at its nearest generation (parents 1, grandparents 2…). */
function generations(tree: Tree, id: string): Map<string, number> {
  const gen = new Map([[id, 0]])
  for (const [p, g] of gen) for (const parent of parentsOf(tree, p)) if (!gen.has(parent)) gen.set(parent, g + 1)
  return gen
}

/**
 * The tree reduced to the direct line of a person and, with `collaterals` above 0, their blood
 * relatives: the descendants of their ancestors up to that generation (1 adds the siblings and
 * nephews, 2 the uncles and first cousins…). Kept with them, the partners of those descendants
 * (the other parent of each child), never the partners' other families. A union stays when it
 * keeps a child, or a descendant's childless couple.
 */
export function lineageTree(tree: Tree, id: string, collaterals = 0): Tree {
  const up = generations(tree, id)
  const sources = [...up].filter(([, g]) => g <= collaterals).map(([p]) => p)
  const descendants = walk(sources, (p) => childrenOf(tree, p))
  const line = new Set([...up.keys(), ...descendants])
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
  /** The union the person was born of: its father's link is paternal, its mother's maternal. */
  birth?: string
}

/** The union a person was born of, biological first. */
const birthUnion = (tree: Tree, id: string) =>
  tree.unions.find((u) => u.children.some((c) => c.person === id && c.relation === 'biological'))
    ?? tree.unions.find((u) => u.children.some((c) => c.person === id))

/**
 * The father and the mother of a person, from the union they were born of (biological first). The
 * father is the parent recorded as a man, the mother as a woman; failing that, the order of the
 * partners in the union.
 */
export function fatherAndMother(tree: Tree, id: string): { father?: string; mother?: string } {
  const birth = birthUnion(tree, id)
  if (!birth) return {}
  const sex = (pid?: string) => tree.persons.find((p) => p.id === pid)?.sex
  const [first, second] = birth.partners
  const father = birth.partners.find((p) => sex(p) === 'M') ?? (sex(first) === 'F' ? second : first)
  return { father, mother: birth.partners.find((p) => p !== father) }
}

/**
 * Sosa-Stradonitz numbers of the ancestors of `root`: the root is 1, the father of n is 2n, its
 * mother 2n + 1. An ancestor reached twice (cousins who married) keeps the smallest number.
 */
export function sosaNumbers(tree: Tree, root: string): Map<string, number> {
  const numbers = new Map<string, number>()
  // Breadth first: the smallest number of an ancestor is met first.
  const todo: [string, number][] = [[root, 1]]
  for (let item = todo.shift(); item; item = todo.shift()) {
    const [id, n] = item
    if (numbers.has(id)) continue
    numbers.set(id, n)
    const { father, mother } = fatherAndMother(tree, id)
    if (father) todo.push([father, 2 * n])
    if (mother) todo.push([mother, 2 * n + 1])
  }
  return numbers
}

/**
 * The families a person comes from, the "quartiers" of genealogists: the birth surnames of their
 * four grandparents (Sosa 4 to 7) in Sosa order, each once. Short of any, those of the parents,
 * else the person's own.
 */
export function quartiers(tree: Tree, root: string): string[] {
  const sosa = sosaNumbers(tree, root)
  const surname = new Map(tree.persons.map((p) => [p.id, p.surname]))
  const at = (from: number, to: number) => [...new Set([...sosa]
    .filter(([, n]) => n >= from && n <= to)
    .sort((a, b) => a[1] - b[1])
    .map(([id]) => surname.get(id) ?? '')
    .filter(Boolean))]
  for (const [from, to] of [[4, 7], [2, 3], [1, 1]] as const) {
    const names = at(from, to)
    if (names.length) return names
  }
  return []
}

/** Generation of a Sosa number, the root being 0, and the side of its line from generation 2 on. */
export function sosaPlace(n: number): { generation: number; side?: 'paternal' | 'maternal' } {
  const generation = Math.floor(Math.log2(n))
  if (generation < 2) return { generation }
  return { generation, side: n < 3 * 2 ** (generation - 1) ? 'paternal' : 'maternal' }
}

/**
 * The paternal and maternal ancestors of a person (see `fatherAndMother`). An ancestor reached
 * through both (cousins who married) is `both`.
 */
export function sidesOf(tree: Tree, id: string): Sides {
  const persons = new Map<string, Side>()
  const unions = new Map<string, Side>()
  const { father, mother } = fatherAndMother(tree, id)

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
  return { persons, unions, birth: father || mother ? birthUnion(tree, id)?.id : undefined }
}
