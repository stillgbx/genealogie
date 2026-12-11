import type { Tree } from '@/model/schema'
import { CARD_H, CARD_W, type EdgeKind, type LayoutDirection, type TreeLayout } from '@/lib/layout'

// The hourglass chart: one person in the middle, their ancestors above, their descendants below
// (or before and after, from left to right). Every ancestor's family keeps a band of its own: the
// father's whole side on the left of the person (above, from left to right), the mother's on the
// right (below), and so on at each generation (a strict pedigree). Each band
// also holds the ancestor's brothers and sisters, with their descendants, on its outer side.
// The bands are packed row by row: one slides under another where their rows leave room.
// It is computed along two axes, `u` across a generation and `v` from one to the next, which are
// x and y from top to bottom, y and x from left to right.
// Whoever is not reached that way (the families of those who married in) is not drawn.

const GAP = 24
/** Between the bands of two ancestors: wider, so that each branch reads apart. */
const BRANCH = 48
const ROW_GAP = 76
const PAD = 40

/**
 * A piece of the chart: the span it takes in each row (generation), relative to its own origin,
 * and how to lay it out from an origin.
 */
interface Block { rows: Map<number, [number, number]>; put: (x: number) => void }

function shifted(b: Block, dx: number): Block {
  return { rows: new Map([...b.rows].map(([g, [l, r]]) => [g, [l + dx, r + dx]])), put: (x) => b.put(x + dx) }
}

function merged(a: Block, b: Block): Block {
  const rows = new Map(a.rows)
  for (const [g, [l, r]] of b.rows) {
    const o = rows.get(g)
    rows.set(g, o ? [Math.min(o[0], l), Math.max(o[1], r)] : [l, r])
  }
  return { rows, put: (x) => { a.put(x); b.put(x) } }
}

const extent = (b: Block) => {
  const spans = [...b.rows.values()]
  return [Math.min(...spans.map((s) => s[0])), Math.max(...spans.map((s) => s[1]))] as const
}

/**
 * Blocks left to right, each as close to the previous ones as their rows allow: only a row they
 * both use keeps them apart. Two blocks with no row in common are put side by side.
 */
function pack(blocks: Block[], gap: number): Block {
  let acc: Block | null = null
  for (const b of blocks) {
    if (!b.rows.size) continue
    if (!acc) { acc = b; continue }
    let dx = -Infinity
    for (const [g, [l]] of b.rows) {
      const o = acc.rows.get(g)
      if (o) dx = Math.max(dx, o[1] + gap - l)
    }
    if (dx === -Infinity) dx = extent(acc)[1] + gap - extent(b)[0]
    acc = merged(acc, shifted(b, dx))
  }
  return acc ?? { rows: new Map(), put: () => {} }
}

/** The middle of a block's span in one row. */
const middle = (b: Block, gen: number) => {
  const s = b.rows.get(gen)
  return s ? (s[0] + s[1]) / 2 : 0
}

/** The hourglass of `center` (the tree's root when not given or not in the tree). */
export function hourglassLayout(tree: Tree, direction: LayoutDirection = 'down', center?: string): TreeLayout {
  const down = direction === 'down'
  /** A card's size across a generation, and along. */
  const across = down ? CARD_W : CARD_H
  const along = down ? CARD_H : CARD_W
  const card = (gen: number, put: (x: number) => void): Block => ({ rows: new Map([[gen, [0, across]]]), put })
  const birth = new Map(tree.persons.map((p) => [p.id, p.events.find((e) => e.type === 'birth')?.date?.value ?? '9999']))
  const byBirth = (a: string, b: string) => birth.get(a)!.localeCompare(birth.get(b)!)
  const male = new Set(tree.persons.filter((p) => p.sex === 'M').map((p) => p.id))
  const female = new Set(tree.persons.filter((p) => p.sex === 'F').map((p) => p.id))
  const parentsOf = new Map<string, Tree['unions'][number]>()
  for (const u of tree.unions) for (const c of u.children) if (!parentsOf.has(c.person) || c.relation === 'biological') parentsOf.set(c.person, u)
  const unionsOf = new Map<string, Tree['unions']>()
  for (const u of tree.unions) for (const p of u.partners) unionsOf.set(p, [...(unionsOf.get(p) ?? []), u])

  const root = center && birth.has(center) ? center : tree.root ?? tree.persons[0]?.id
  /** The person in the middle and their ancestors: each has a band of their own. */
  const line = new Set<string>()
  const up = (id: string) => { if (line.has(id)) return; line.add(id); parentsOf.get(id)?.partners.forEach(up) }
  if (root) up(root)
  const claimed = new Set(line)
  /** Each placed person: left edge and generation (0 the middle one, -1 the parents, 1 the children). */
  const at = new Map<string, { x: number; gen: number }>()
  /** The union a person of the line was born of → that person: the union stands right above them. */
  const lineChild = new Map<string, string>()

  const person = (id: string, gen: number) => card(gen, (x) => at.set(id, { x, gen }))
  const take = (ids: string[]) => {
    const list = [...new Set(ids)].filter((c) => !claimed.has(c)).sort(byBirth)
    list.forEach((c) => claimed.add(c))
    return list
  }

  /** A person with their partners beside them, and all their descendants below, centred under them. */
  const descendants = (id: string, gen: number): Block => {
    const unions = unionsOf.get(id) ?? []
    const partners = take(unions.flatMap((u) => u.partners.filter((p) => p !== id)))
    const kids = unions.flatMap((u) => take(u.children.map((c) => c.person)))
    const couple = pack([person(id, gen), ...partners.map((p) => person(p, gen))], GAP)
    const below = pack(kids.map((c) => descendants(c, gen + 1)), GAP)
    if (!below.rows.size) return couple
    return merged(below, shifted(couple, middle(below, gen + 1) - middle(couple, gen)))
  }

  /**
   * A person of the line among their brothers and sisters, these on the outer side: to the left on
   * a father's side, to the right on a mother's. Around the middle one: the elder left, the younger
   * right, the father's other children further left, the mother's further right.
   */
  const siblings = (id: string, gen: number, side: 'left' | 'right' | 'root', father?: string, mother?: string): Block => {
    const born = parentsOf.get(id)
    if (born) lineChild.set(born.id, id)
    const full = take(born?.children.map((c) => c.person) ?? [])
    const halfOf = (parent?: string) => take((parent ? unionsOf.get(parent) ?? [] : []).filter((u) => u !== born).flatMap((u) => u.children.map((c) => c.person)))
    const fatherSide = halfOf(father)
    const motherSide = halfOf(mother)
    const blocks = (ids: string[]) => ids.map((c) => descendants(c, gen))
    let self: Block
    if (side === 'root') self = descendants(id, gen)
    else {
      // Their other partners (not of the line) beside them, on the outer side; their children are
      // the brothers and sisters of the next person of the line, one row down.
      const others = take((unionsOf.get(id) ?? []).flatMap((u) => u.partners.filter((p) => p !== id)))
      const cards = [person(id, gen), ...others.map((p) => person(p, gen))]
      self = pack(side === 'left' ? cards.reverse() : cards, GAP)
    }
    if (side === 'left') return pack([...blocks([...fatherSide, ...motherSide, ...full]), self], GAP)
    if (side === 'right') return pack([self, ...blocks([...full, ...fatherSide, ...motherSide])], GAP)
    const elder = full.filter((c) => byBirth(c, id) < 0)
    const younger = full.filter((c) => byBirth(c, id) >= 0)
    return pack([...blocks([...fatherSide, ...elder]), self, ...blocks([...younger, ...motherSide])], GAP)
  }

  const banded = new Set<string>()
  /** The band of a person of the line: their father's band, their own family, their mother's band. */
  const band = (id: string, gen: number, side: 'left' | 'right' | 'root'): Block => {
    if (banded.has(id)) return { rows: new Map(), put: () => {} }
    banded.add(id)
    const parents = [...(parentsOf.get(id)?.partners ?? [])].sort((a, b) => Number(male.has(b)) - Number(male.has(a)))
    // A single parent known: on the side of their sex.
    const [father, mother] = parents.length === 1 && female.has(parents[0]!) ? [undefined, parents[0]] : parents
    const left = father ? band(father, gen - 1, 'left') : null
    const own = siblings(id, gen, side, father, mother)
    const right = mother ? band(mother, gen - 1, 'right') : null
    return pack([left, own, right].filter((b): b is Block => !!b), BRANCH)
  }

  const chart = root ? band(root, 0, 'root') : null
  const [l, r] = chart?.rows.size ? extent(chart) : [0, 0]
  chart?.put(PAD - l)

  const gens = [...at.values()].map((p) => p.gen)
  const top = Math.min(0, ...gens)
  const bottom = Math.max(0, ...gens)
  const vOf = (gen: number) => PAD + (gen - top) * (along + ROW_GAP)
  const breadth = r - l + 2 * PAD
  const depth = (bottom - top + 1) * (along + ROW_GAP) - ROW_GAP + 2 * PAD
  /** A point from (u, v) to the page. */
  const xy = (u: number, v: number) => (down ? `${u} ${v}` : `${v} ${u}`)
  const path = (pts: [number, number][]) => pts.map(([u, v], i) => `${i ? 'L' : 'M'}${xy(u, v)}`).join(' ')
  const layout: TreeLayout = {
    width: down ? breadth : depth,
    height: down ? depth : breadth,
    persons: [...at].map(([id, p]) => (down ? { id, x: p.x, y: vOf(p.gen) } : { id, x: vOf(p.gen), y: p.x })),
    unions: [],
    edges: [],
  }
  const centre = (id: string) => at.get(id)!.x + across / 2

  for (const u of tree.unions) {
    const partners = u.partners.filter((p) => at.has(p))
    if (!partners.length) continue
    const kids = u.children.filter((c) => at.has(c.person))
    const gen = Math.max(...partners.map((p) => at.get(p)!.gen))
    const uv = vOf(gen) + along + ROW_GAP / 2
    const xs = kids.map((c) => centre(c.person))
    const of = lineChild.get(u.id)
    const uu = of && at.has(of) ? centre(of)
      : partners.length > 1 ? (centre(partners[0]!) + centre(partners[1]!)) / 2
        : xs.length ? (Math.min(...xs) + Math.max(...xs)) / 2 : centre(partners[0]!)
    const ended = u.events.some((e) => e.type === 'divorce' || e.type === 'separation')
    layout.unions.push({ id: u.id, x: down ? uu : uv, y: down ? uv : uu, ended })
    const edge = (id: string, kind: EdgeKind, person: string, d: string) => layout.edges.push({ id, kind, person, union: u.id, d })
    for (const p of partners) {
      const pu = centre(p)
      edge(`${p}>${u.id}`, ended ? 'partner-ended' : 'partner', p, path([[pu, vOf(at.get(p)!.gen) + along], [pu, uv], [uu, uv]]))
    }
    // The children hang from a bar a little lower than the partners' one.
    const bar = uv + ROW_GAP / 4
    for (const c of kids) {
      const cu = centre(c.person)
      edge(`${u.id}>${c.person}`, c.relation === 'biological' ? 'child' : 'child-other', c.person, path([[uu, uv], [uu, bar], [cu, bar], [cu, vOf(at.get(c.person)!.gen)]]))
    }
  }
  return layout
}
