import type { Tree } from '@/model/schema'

// Pruning: each reader hides the links they choose. A cut is one link of the drawing, a person and
// a union (as a partner or as a child). What the cuts part from the anchor (the root of the tree)
// is hidden; what was never joined to it stays.

export interface Cut {
  person: string
  union: string
}

/** A cut seen from the side that stays: where to draw its trace, and how many it hides. */
export interface Stub extends Cut {
  /** The end still shown: the person (`person`) or the union (`union`). */
  at: 'person' | 'union'
  /** The link is the person's as a child of the union, or as one of its partners. */
  kind: 'child' | 'partner'
  /** Persons hidden behind this cut alone or with others. */
  hidden: number
}

export interface Pruned {
  tree: Tree
  stubs: Stub[]
  /** Ids of the persons the cuts hide. */
  hidden: Set<string>
}

export const cutKey = (c: Cut) => `${c.person}>${c.union}`

type Node = `p:${string}` | `u:${string}`

/** Person and union nodes and their links, a cut link left out when `cut` says so. */
function graph(tree: Tree) {
  const links = new Map<Node, { node: Node; key: string }[]>()
  const link = (person: string, union: string) => {
    const key = cutKey({ person, union })
    const p: Node = `p:${person}`
    const u: Node = `u:${union}`
    links.set(p, [...(links.get(p) ?? []), { node: u, key }])
    links.set(u, [...(links.get(u) ?? []), { node: p, key }])
  }
  for (const u of tree.unions) {
    for (const p of u.partners) link(p, u.id)
    for (const c of u.children) link(c.person, u.id)
  }
  return links
}

function reach(links: ReturnType<typeof graph>, start: Node, cut: Set<string>, stop?: Set<Node>): Set<Node> {
  const seen = new Set<Node>([start])
  const todo = [start]
  for (let n = todo.pop(); n; n = todo.pop()) {
    for (const l of links.get(n) ?? []) {
      if (cut.has(l.key) || seen.has(l.node) || stop?.has(l.node)) continue
      seen.add(l.node)
      todo.push(l.node)
    }
  }
  return seen
}

/** The tree without what the cuts part from its root, and the trace of each cut. */
export function pruneTree(tree: Tree, cuts: Cut[]): Pruned {
  const anchor = tree.root && tree.persons.some((p) => p.id === tree.root) ? tree.root : tree.persons[0]?.id
  const links = graph(tree)
  const all = new Set([...links.values()].flatMap((ls) => ls.map((l) => l.key)))
  // A cut of a link the file no longer has is left aside.
  const cut = new Set(cuts.map(cutKey).filter((k) => all.has(k)))
  if (!anchor || !cut.size) return { tree, stubs: [], hidden: new Set() }

  const start: Node = `p:${anchor}`
  const joined = reach(links, start, new Set())
  const kept = reach(links, start, cut)
  const gone = new Set([...joined].filter((n) => !kept.has(n)))
  const hidden = new Set([...gone].filter((n) => n.startsWith('p:')).map((n) => n.slice(2)))

  const unions = tree.unions.flatMap((u) => {
    if (gone.has(`u:${u.id}`)) return []
    const shown = (person: string) => !hidden.has(person) && !cut.has(cutKey({ person, union: u.id }))
    const partners = u.partners.filter(shown)
    const children = u.children.filter((c) => shown(c.person))
    // A union left with no one on one side of it has nothing to draw.
    return partners.length || children.length ? [{ ...u, partners, children }] : []
  })
  const drawn = new Set(unions.map((u) => u.id))

  const stubs: Stub[] = []
  for (const u of tree.unions) {
    const ends = [...u.partners.map((p) => [p, 'partner'] as const), ...u.children.map((c) => [c.person, 'child'] as const)]
    for (const [person, kind] of ends) {
      if (!cut.has(cutKey({ person, union: u.id }))) continue
      const personShown = !hidden.has(person)
      const unionShown = drawn.has(u.id)
      if (!personShown && !unionShown) continue
      const at = personShown ? 'person' : 'union'
      const far: Node = at === 'person' ? `u:${u.id}` : `p:${person}`
      const behind = gone.has(far) ? [...reach(links, far, cut, kept)].filter((n) => n.startsWith('p:')).length : 0
      stubs.push({ person, union: u.id, at, kind, hidden: behind })
    }
  }
  return { tree: { ...tree, persons: tree.persons.filter((p) => !hidden.has(p.id)), unions }, stubs, hidden }
}

/**
 * The fewest cuts to lift for a person to be shown again: those on the path from the root that
 * crosses the fewest of them.
 */
export function cutsToReveal(tree: Tree, cuts: Cut[], person: string): Cut[] {
  const anchor = tree.root ?? tree.persons[0]?.id
  if (!anchor) return []
  const links = graph(tree)
  const cut = new Map(cuts.map((c) => [cutKey(c), c]))
  // 0-1 breadth-first search: crossing a cut costs 1, any other link 0.
  const cost = new Map<Node, number>([[`p:${anchor}`, 0]])
  const via = new Map<Node, { from: Node; key: string }>()
  const queue: Node[] = [`p:${anchor}`]
  while (queue.length) {
    const n = queue.shift()!
    for (const l of links.get(n) ?? []) {
      const c = cost.get(n)! + (cut.has(l.key) ? 1 : 0)
      if (c >= (cost.get(l.node) ?? Infinity)) continue
      cost.set(l.node, c)
      via.set(l.node, { from: n, key: l.key })
      if (cut.has(l.key)) queue.push(l.node)
      else queue.unshift(l.node)
    }
  }
  const out: Cut[] = []
  for (let n: Node | undefined = `p:${person}`, step = via.get(n); step; n = step.from, step = via.get(n)) {
    const c = cut.get(step.key)
    if (c) out.push(c)
  }
  return out
}

/**
 * The persons known only from unverified sources such as other people's online trees: every source
 * of their facts and of their filiation is `unverified`, and none is family memory (the close
 * family is known that way). A person with no source at all is not counted.
 */
export function unverifiedPersons(tree: Tree): Set<string> {
  const byId = new Map(tree.sources.map((s) => [s.id, s]))
  const filiation = new Map<string, string[]>()
  for (const u of tree.unions) for (const c of u.children) filiation.set(c.person, [...(filiation.get(c.person) ?? []), ...c.sources])
  return new Set(tree.persons.filter((p) => {
    const ids = [...p.events.flatMap((e) => e.sources), ...p.notes.flatMap((n) => n.sources), ...(filiation.get(p.id) ?? [])]
    return ids.length > 0 && ids.every((id) => byId.get(id)?.confidence === 'unverified' && byId.get(id)?.type !== 'family')
  }).map((p) => p.id))
}

/** The tree without these persons and what was joined to the root only through them. */
export function withoutPersons(tree: Tree, ids: Set<string>): Tree {
  if (!ids.size) return tree
  const cuts = tree.unions.flatMap((u) => [...u.partners, ...u.children.map((c) => c.person)].filter((p) => ids.has(p)).map((person) => ({ person, union: u.id })))
  return pruneTree(tree, cuts).tree
}
