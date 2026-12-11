import type { ELK, ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api'
import type { Tree } from '@/model/schema'
import { hourglassLayout } from '@/lib/hourglass'

// Positions of the tree, computed by ELK's layered algorithm on a graph where UNIONS ARE NODES:
// partner → union → child. A person with two unions simply has two outgoing edges, a child adopted
// by a step-parent two incoming ones; no special case for blended families.

export const CARD_W = 204
export const CARD_H = 58
export const UNION_SIZE = 16

export type EdgeKind = 'partner' | 'partner-ended' | 'child' | 'child-other'

export interface TreeLayout {
  width: number
  height: number
  /** Top-left corner of each person card. */
  persons: { id: string; x: number; y: number }[]
  /** Centre of each union marker. */
  unions: { id: string; x: number; y: number; ended: boolean }[]
  /** Each edge joins a person (partner or child) and a union. */
  edges: { id: string; kind: EdgeKind; person: string; union: string; d: string }[]
}

const birth = (tree: Tree, id: string) => tree.persons.find((p) => p.id === id)?.events.find((e) => e.type === 'birth')?.date?.value ?? '9999'
const isEnded = (u: Tree['unions'][number]) => u.events.some((e) => e.type === 'divorce' || e.type === 'separation')
/** When a union began, as far as the file says: its first dated event, else its eldest child's birth. */
const startOf = (tree: Tree, u: Tree['unions'][number]) =>
  [...u.events.map((e) => e.date?.value ?? ''), ...u.children.map((c) => birth(tree, c.person))].filter((d) => d && d !== '9999').sort()[0] ?? ''

/**
 * The order ELK keeps within each row (persons and unions, as node ids): families stay together.
 * The walk starts from the top ancestors of the root person, father's side first, and goes down:
 * each person, then each of their partners right beside them, their union, and their children from
 * the eldest. Children whose partner has a family of their own go to the end of their brothers and
 * sisters, the man who carries the root's line on last of all: the families they married into
 * follow right after the whole family, on that side. Whoever is still left comes after, the same way.
 */
export function familyOrder(tree: Tree): string[] {
  const order: string[] = []
  const seen = new Set<string>()
  const add = (id: string) => { if (!seen.has(id)) { seen.add(id); order.push(id) } }
  const parentsOf = new Map<string, Tree['unions'][number]>()
  for (const u of tree.unions) for (const c of u.children) if (!parentsOf.has(c.person) || c.relation === 'biological') parentsOf.set(c.person, u)
  const unionsOf = new Map<string, Tree['unions']>()
  for (const u of tree.unions) for (const p of u.partners) unionsOf.set(p, [...(unionsOf.get(p) ?? []), u])
  // The current union first, its partner right beside the person; ended ones (divorce, separation)
  // after, the most recent first.
  for (const list of unionsOf.values()) list.sort((a, b) => Number(isEnded(a)) - Number(isEnded(b)) || startOf(tree, b).localeCompare(startOf(tree, a)))
  const male = new Set(tree.persons.filter((p) => p.sex === 'M').map((p) => p.id))

  /** The top ancestors above a person, left to right: a father's before a mother's. */
  const tops = (id: string, out: string[] = [], path = new Set<string>()): string[] => {
    if (path.has(id)) return out
    path.add(id)
    const birthOf = parentsOf.get(id)
    if (!birthOf) { if (!out.includes(id)) out.push(id) }
    else for (const p of [...birthOf.partners].sort((a, b) => Number(male.has(b)) - Number(male.has(a)))) tops(p, out, path)
    return out
  }
  // Men of the root's line who carry it on with a wife.
  const last = new Set<string>()
  const sosa = new Set<string>()
  const up = (id: string) => { if (sosa.has(id)) return; sosa.add(id); parentsOf.get(id)?.partners.forEach(up) }
  if (tree.root) up(tree.root)
  for (const p of sosa) if (male.has(p) && unionsOf.get(p)?.some((u) => u.children.some((c) => sosa.has(c.person)))) last.add(p)

  /** 0 stays in birth order; 1 (a partner with a family of their own) and 2 (the root's line) go to the end. */
  const toEdge = (id: string) => (last.has(id) ? 2 : (unionsOf.get(id) ?? []).some((u) => u.partners.some((q) => q !== id && parentsOf.has(q))) ? 1 : 0)
  const inLaws: string[] = []
  const visit = (id: string) => {
    if (seen.has(`p:${id}`)) return
    add(`p:${id}`)
    for (const u of unionsOf.get(id) ?? []) {
      for (const q of u.partners) add(`p:${q}`)
      add(`u:${u.id}`)
      const children = [...u.children]
        .sort((a, b) => birth(tree, a.person).localeCompare(birth(tree, b.person)))
        .sort((a, b) => toEdge(a.person) - toEdge(b.person))
      for (const c of children) visit(c.person)
      // The families of those who married in come after the whole family, not inside it.
      for (const c of children) for (const v of unionsOf.get(c.person) ?? []) inLaws.push(...v.partners.filter((q) => q !== c.person))
    }
  }
  const start = tree.root ?? tree.persons[0]?.id
  const family = (id: string) => {
    tops(id).forEach(visit)
    visit(id)
    for (let q = inLaws.shift(); q; q = inLaws.shift()) tops(q).forEach(visit)
  }
  if (start) family(start)
  tree.persons.forEach((p) => family(p.id))
  for (const u of tree.unions) add(`u:${u.id}`)
  return order
}

/** How the canvas arranges the tree: the user's choice (settings). */
export const LAYOUT_ORDERS = ['compact', 'families', 'hourglass'] as const
export type LayoutOrder = (typeof LAYOUT_ORDERS)[number]
export const LAYOUT_DIRECTIONS = ['down', 'right'] as const
export type LayoutDirection = (typeof LAYOUT_DIRECTIONS)[number]
export interface LayoutOptions {
  /**
   * `families`: each row in the family order (familyOrder). `compact`: ELK free to cut crossings.
   * `hourglass`: one person's ancestors before, each branch on its side, their descendants after
   * (hourglass.ts, no ELK).
   */
  order: LayoutOrder
  /** `down`: generations from top to bottom; `right`: from left to right. */
  direction: LayoutDirection
  /** The person in the middle of the hourglass (the root when absent). */
  center?: string
}

/** Bump when a change here moves the cards: the layouts kept by the browser (layoutCache.ts) are then dropped. */
export const LAYOUT_VERSION = 1

let running: ELK | null = null
/**
 * The layout engine, loaded on demand. In the browser it runs in a web worker: a large tree takes
 * seconds and the page must stay responsive. A new layout stops the one still running (its result
 * would be dropped anyway). Without workers (the tests) it runs in-process.
 */
async function engine(): Promise<ELK> {
  if (typeof Worker === 'undefined') {
    const { default: Bundled } = await import('elkjs/lib/elk.bundled.js')
    return new Bundled()
  }
  const [{ default: Api }, { default: ElkWorker }] = await Promise.all([import('elkjs/lib/elk-api.js'), import('elkjs/lib/elk-worker.min.js?worker')])
  running?.terminateWorker()
  running = new Api({ workerFactory: () => new ElkWorker() })
  return running
}

export async function layoutTree(tree: Tree, options: LayoutOptions = { order: 'compact', direction: 'down' }): Promise<TreeLayout> {
  if (options.order === 'hourglass') return hourglassLayout(tree, options.direction, options.center)

  const ended = new Map(tree.unions.map((u) => [u.id, isEnded(u)]))
  const ends = new Map<string, { kind: EdgeKind; person: string; union: string }>()
  const edges: ElkExtendedEdge[] = []
  const edge = (id: string, from: string, to: string, kind: EdgeKind) => {
    const [person, union] = from.startsWith('p:') ? [from, to] : [to, from]
    ends.set(id, { kind, person: person.slice(2), union: union.slice(2) })
    edges.push({ id, sources: [from], targets: [to] })
  }
  const families = options.order === 'families'
  // Compact: the file's order, siblings from the eldest, a hint ELK may override.
  const order = families ? familyOrder(tree) : [...tree.persons.map((p) => `p:${p.id}`), ...tree.unions.map((u) => `u:${u.id}`)]
  const rank = new Map(families ? order.map((id, i) => [id, i]) : tree.persons.map((p) => [`p:${p.id}`, birth(tree, p.id)] as const).sort((a, b) => a[1].localeCompare(b[1])).map(([id], i) => [id, i]))
  if (!families) tree.unions.forEach((u, i) => rank.set(`u:${u.id}`, i))
  const byOrder = <T>(list: T[], id: (t: T) => string) => [...list].sort((a, b) => (rank.get(id(a)) ?? 0) - (rank.get(id(b)) ?? 0))
  for (const u of byOrder(tree.unions, (u) => `u:${u.id}`)) {
    for (const p of byOrder(u.partners, (p) => `p:${p}`)) edge(`${p}>${u.id}`, `p:${p}`, `u:${u.id}`, ended.get(u.id) ? 'partner-ended' : 'partner')
    // Siblings in the order chosen (eldest first).
    for (const c of byOrder(u.children, (c) => `p:${c.person}`)) {
      edge(`${u.id}>${c.person}`, `u:${u.id}`, `p:${c.person}`, c.relation === 'biological' ? 'child' : 'child-other')
    }
  }

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': options.direction === 'right' ? 'RIGHT' : 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '28',
      'elk.layered.spacing.nodeNodeBetweenLayers': '34',
      'elk.layered.spacing.edgeNodeBetweenLayers': '16',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      // The family order (familyOrder) is kept within each row, even at the cost of a crossing.
      'elk.layered.crossingMinimization.forceNodeModelOrder': String(families),
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
    children: order.map((id) => (id.startsWith('p:') ? { id, width: CARD_W, height: CARD_H } : { id, width: UNION_SIZE, height: UNION_SIZE })),
    edges,
  }
  const elk = await engine()
  const out = await elk.layout(graph)
  if (elk === running) {
    elk.terminateWorker()
    running = null
  }

  const layout: TreeLayout = { width: out.width ?? 0, height: out.height ?? 0, persons: [], unions: [], edges: [] }
  for (const n of out.children ?? []) {
    const id = n.id.slice(2)
    if (n.id.startsWith('p:')) layout.persons.push({ id, x: n.x ?? 0, y: n.y ?? 0 })
    else layout.unions.push({ id, x: (n.x ?? 0) + UNION_SIZE / 2, y: (n.y ?? 0) + UNION_SIZE / 2, ended: ended.get(id) ?? false })
  }
  for (const e of (out.edges ?? []) as ElkExtendedEdge[]) {
    const d = (e.sections ?? []).map((s) => [s.startPoint, ...(s.bendPoints ?? []), s.endPoint].map((pt, i) => `${i ? 'L' : 'M'}${pt.x} ${pt.y}`).join(' ')).join(' ')
    layout.edges.push({ id: e.id, ...ends.get(e.id)!, d })
  }
  return layout
}
