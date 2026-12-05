import type { Tree } from '@/model/schema'

export interface TreeStats {
  persons: number
  /** The longest line of descent, counted in persons: a parent and a child make two generations. */
  generations: number
  /** The earliest and latest years of any dated event, when there is one. */
  years?: { from: number; to: number }
}

/** The figures shown under the tree's title. */
export function treeStats(tree: Tree): TreeStats {
  const parents = new Map<string, string[]>()
  for (const u of tree.unions) {
    for (const c of u.children) parents.set(c.person, [...(parents.get(c.person) ?? []), ...u.partners])
  }
  // parseTree guarantees an acyclic ancestry, so the memoised depth ends.
  const depth = new Map<string, number>()
  const depthOf = (id: string): number => {
    let d = depth.get(id)
    if (d === undefined) {
      d = 1 + Math.max(0, ...(parents.get(id) ?? []).map(depthOf))
      depth.set(id, d)
    }
    return d
  }
  const generations = Math.max(0, ...tree.persons.map((p) => depthOf(p.id)))

  const years: number[] = []
  const collect = (events: { date?: { value: string; to?: string } }[]) => {
    for (const e of events) {
      if (!e.date) continue
      years.push(Number(e.date.value.slice(0, 4)))
      if (e.date.to) years.push(Number(e.date.to.slice(0, 4)))
    }
  }
  for (const p of tree.persons) collect(p.events)
  for (const u of tree.unions) collect(u.events)

  return {
    persons: tree.persons.length,
    generations,
    ...(years.length ? { years: { from: Math.min(...years), to: Math.max(...years) } } : {}),
  }
}
