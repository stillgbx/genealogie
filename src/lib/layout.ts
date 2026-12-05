import type { ElkExtendedEdge, ElkNode } from 'elkjs/lib/elk-api'
import type { Tree } from '@/model/schema'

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

/**
 * What the canvas draws: a PACS or a cohabitation without children carries no lineage, so it stays
 * on the person's panel only, and so does a partner whom nothing else ties to the tree.
 */
export function canvasTree(tree: Tree): Tree {
  const hidden = (u: Tree['unions'][number]) => (u.type === 'pacs' || u.type === 'cohabitation') && u.children.length === 0
  const unions = tree.unions.filter((u) => !hidden(u))
  const linked = new Set(unions.flatMap((u) => [...u.partners, ...u.children.map((c) => c.person)]))
  const dropped = new Set(tree.unions.filter(hidden).flatMap((u) => u.partners).filter((p) => !linked.has(p)))
  return { ...tree, unions, persons: tree.persons.filter((p) => !dropped.has(p.id)) }
}

export async function layoutTree(full: Tree): Promise<TreeLayout> {
  // The bundled build runs the algorithm in-process (no web worker to host), and is loaded on demand.
  const { default: ELK } = await import('elkjs/lib/elk.bundled.js')
  const tree = canvasTree(full)

  const ended = new Map(tree.unions.map((u) => [u.id, u.events.some((e) => e.type === 'divorce' || e.type === 'separation')]))
  const ends = new Map<string, { kind: EdgeKind; person: string; union: string }>()
  const edges: ElkExtendedEdge[] = []
  const edge = (id: string, from: string, to: string, kind: EdgeKind) => {
    const [person, union] = from.startsWith('p:') ? [from, to] : [to, from]
    ends.set(id, { kind, person: person.slice(2), union: union.slice(2) })
    edges.push({ id, sources: [from], targets: [to] })
  }
  for (const u of tree.unions) {
    for (const p of u.partners) edge(`${p}>${u.id}`, `p:${p}`, `u:${u.id}`, ended.get(u.id) ? 'partner-ended' : 'partner')
    // Siblings from the eldest to the youngest: ELK keeps the model order when nothing else decides.
    for (const c of [...u.children].sort((a, b) => birth(tree, a.person).localeCompare(birth(tree, b.person)))) {
      edge(`${u.id}>${c.person}`, `u:${u.id}`, `p:${c.person}`, c.relation === 'biological' ? 'child' : 'child-other')
    }
  }

  const graph: ElkNode = {
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'DOWN',
      'elk.edgeRouting': 'ORTHOGONAL',
      'elk.spacing.nodeNode': '28',
      'elk.layered.spacing.nodeNodeBetweenLayers': '34',
      'elk.layered.spacing.edgeNodeBetweenLayers': '16',
      'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.padding': '[top=40,left=40,bottom=40,right=40]',
    },
    children: [
      ...tree.persons.map((p) => ({ id: `p:${p.id}`, width: CARD_W, height: CARD_H })),
      ...tree.unions.map((u) => ({ id: `u:${u.id}`, width: UNION_SIZE, height: UNION_SIZE })),
    ],
    edges,
  }
  const out = await new ELK().layout(graph)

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
