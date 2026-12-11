import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import en from '@/i18n/locales/en.json'
import fr from '@/i18n/locales/fr.json'
import { zoomAround } from '@/composables/usePanZoom'
import { type PartialDate, parseTree, type Tree } from '@/model/schema'
import { badgesOf } from './badges'
import { ageOf, displayName, formatAge, formatDate, formatPartial, initials, lifespan } from './format'
import { CARD_H, CARD_W, familyOrder, layoutTree } from './layout'
import { relationsOf, visibleTree } from './relations'
import { searchPersons } from './search'

const tree = parseTree(demo).tree as Tree
const person = (id: string) => tree.persons.find((p) => p.id === id)!
const t = (key: string, named?: Record<string, unknown>) => `${key}:${Object.values(named ?? {}).join('|')}`

describe('format', () => {
  it('names a person by the usual given name', () => {
    expect(displayName(person('annie'))).toBe('Annie Spécimen')
    expect(displayName(person('auguste'))).toBe('Auguste Fictif')
    expect(initials(person('annie'))).toBe('AS')
    expect(initials(person('emile'))).toBe('ÉD')
  })

  it('keeps a date as precise as it was recorded', () => {
    expect(formatPartial('1880', 'fr')).toBe('1880')
    expect(formatPartial('1880-03', 'fr')).toBe('mars 1880')
    expect(formatPartial('1880-03-12', 'fr')).toBe('12 mars 1880')
    expect(formatPartial('1880-03-12', 'en')).toBe('March 12, 1880')
  })

  it('qualifies an uncertain date', () => {
    expect(formatDate({ value: '1951', qualifier: 'about' }, 'fr', t)).toBe('date.about:1951')
    expect(formatDate({ value: '1900', qualifier: 'between', to: '1905' }, 'fr', t)).toBe('date.between:1900|1905')
    expect(formatDate({ value: '1900', qualifier: 'exact' }, 'fr', t)).toBe('1900')
  })

  it('summarises a life', () => {
    expect(lifespan(person('marcel'))).toBe('1908 – 1979')
    expect(lifespan(person('claire'))).toBe('° 1960')
    // "after 1970" bounds the death, it does not date it
    expect(lifespan(person('jeanne'))).toBe('1886 – ?')
  })
})

describe('relationsOf', () => {
  it('finds the unions of someone who remarried, each with its children, the present one first', () => {
    const { unions } = relationsOf(tree, 'paul')
    expect(unions.map((u) => [u.partner?.id, u.children.map((c) => c.person.id)])).toEqual([
      ['annie', ['julien', 'luc']],
      ['monique', ['claire']],
    ])
  })

  it('puts the most recent union first, an undated one dated by its children', () => {
    const t2 = parseTree({
      version: 1,
      persons: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'k', events: [{ type: 'birth', date: { value: '2004' } }] }],
      unions: [
        { id: 'pacs', type: 'pacs', partners: ['a', 'b'], children: [{ person: 'k' }] },
        { id: 'mar', type: 'marriage', partners: ['a', 'c'], events: [{ type: 'marriage', date: { value: '2023' } }] },
      ],
    }).tree as Tree
    expect(relationsOf(t2, 'a').unions.map((u) => u.union.id)).toEqual(['mar', 'pacs'])
  })

  it('tells half-siblings from full ones', () => {
    const siblings = Object.fromEntries(relationsOf(tree, 'julien').siblings.map((s) => [s.person.id, s.half]))
    expect(siblings).toEqual({ claire: true, luc: false })
  })

  it('keeps the biological link over the adoptive one for a parent reached twice', () => {
    const parents = Object.fromEntries(relationsOf(tree, 'luc').parents.map((p) => [p.person.id, p.relation]))
    expect(parents).toEqual({ annie: 'biological', paul: 'adopted' })
  })

  it('carries a link to confirm to both ends', () => {
    expect(relationsOf(tree, 'marcel').parents.every((p) => p.uncertain)).toBe(true)
    const children = relationsOf(tree, 'auguste').unions.flatMap((u) => u.children)
    expect(children.map((c) => [c.person.id, c.uncertain])).toEqual([['marcel', true]])
    expect(relationsOf(tree, 'luc').parents.some((p) => p.uncertain)).toBe(false)
  })

  it('handles a single-parent union', () => {
    expect(relationsOf(tree, 'annie').unions.find((u) => u.union.id === 'u-annie-seule')?.partner).toBeUndefined()
  })
})

describe('searchPersons', () => {
  it('ignores case, accents and word order', () => {
    expect(searchPersons(tree.persons, 'fictif helene').map((p) => p.id)).toEqual(['helene'])
    expect(searchPersons(tree.persons, '  ')).toEqual([])
  })
})

describe('layoutTree', () => {
  it('leaves a hidden person and their childless union off the canvas', () => {
    const shown = visibleTree(tree)
    expect(shown.unions.map((u) => u.id)).not.toContain('u-julien-camille')
    expect(shown.unions.map((u) => u.id)).toContain('u-claire-marc')
    expect(shown.persons.map((p) => p.id)).toContain('julien')
    expect(shown.persons.map((p) => p.id)).not.toContain('camille')
  })

  it('shows a childless PACS whose partners are not hidden', () => {
    const t = parseTree({ version: 1, persons: [{ id: 'a' }, { id: 'b' }], unions: [{ id: 'u', type: 'pacs', partners: ['a', 'b'] }] }).tree as Tree
    expect(visibleTree(t)).toBe(t)
  })

  it('keeps the union of a hidden partner for its children, as a single-parent one', () => {
    const t = parseTree({
      version: 1,
      persons: [{ id: 'a' }, { id: 'b', hidden: true }, { id: 'c' }],
      unions: [{ id: 'u', partners: ['a', 'b'], children: [{ person: 'c' }] }],
    }).tree as Tree
    expect(visibleTree(t).unions).toEqual([expect.objectContaining({ id: 'u', partners: ['a'] })])
  })

  it('orders the rows by families, the current partner beside, the root line last of its siblings', () => {
    const order = familyOrder(tree)
    expect(new Set(order).size).toBe(order.length)
    expect(order.filter((id) => id.startsWith('u:'))).toHaveLength(tree.unions.length)
    const persons = order.filter((id) => id.startsWith('p:')).map((id) => id.slice(2))
    const at = (id: string) => persons.indexOf(id)
    // From the root's father's father down; Paul, of the line, after his younger sister Hélène.
    expect(persons.slice(0, 4)).toEqual(['auguste', 'leonie', 'marcel', 'suzanne'])
    expect(at('helene')).toBeLessThan(at('paul'))
    // In Paul's row: his current wife beside him, the divorced one after.
    expect(persons.filter((id) => ['paul', 'annie', 'monique'].includes(id))).toEqual(['paul', 'annie', 'monique'])
    expect(at('annie')).toBe(at('paul') + 1)
  })

  it('lays out compact and from left to right too', async () => {
    const shown = visibleTree(tree)
    for (const order of ['families', 'compact'] as const) {
      const layout = await layoutTree(shown, { order, direction: 'right' })
      expect(layout.persons).toHaveLength(shown.persons.length)
      // Parents left of their children.
      const x = new Map(layout.persons.map((p) => [p.id, p.x]))
      for (const u of shown.unions) for (const c of u.children) for (const p of u.partners) expect(x.get(p)! + CARD_W).toBeLessThan(x.get(c.person)!)
    }
  })

  it('lays out an hourglass: the paternal side left of the root, the maternal right, without overlap', async () => {
    const shown = visibleTree(tree)
    const layout = await layoutTree(shown, { order: 'hourglass', direction: 'down' })
    const at = new Map(layout.persons.map((p) => [p.id, p]))
    const root = at.get(shown.root!)!
    const parents = shown.unions.find((u) => u.children.some((c) => c.person === shown.root))!.partners.map((id) => shown.persons.find((p) => p.id === id)!)
    const father = at.get(parents.find((p) => p.sex === 'M')!.id)!
    const mother = at.get(parents.find((p) => p.sex === 'F')!.id)!
    expect(father.x).toBeLessThan(root.x)
    expect(mother.x).toBeGreaterThan(root.x)
    expect(father.y).toBeLessThan(root.y)
    for (const a of layout.persons) for (const b of layout.persons) {
      if (a !== b && a.y === b.y) expect(Math.abs(a.x - b.x)).toBeGreaterThanOrEqual(CARD_W)
    }
    for (const e of layout.edges) expect(at.has(e.person)).toBe(true)
    // From left to right: the parents before, the father's side above.
    const across = new Map((await layoutTree(shown, { order: 'hourglass', direction: 'right' })).persons.map((p) => [p.id, p]))
    expect(across.get(father.id)!.x).toBeLessThan(across.get(shown.root!)!.x)
    expect(across.get(father.id)!.y).toBeLessThan(across.get(shown.root!)!.y)
    expect(across.get(mother.id)!.y).toBeGreaterThan(across.get(shown.root!)!.y)
  })

  it('places everyone, parents above their children, without overlap', async () => {
    const shown = visibleTree(tree)
    const layout = await layoutTree(shown)
    expect(layout.persons).toHaveLength(shown.persons.length)
    expect(layout.unions).toHaveLength(shown.unions.length)
    const y = new Map(layout.persons.map((p) => [p.id, p.y]))
    for (const u of tree.unions) {
      for (const c of u.children) for (const p of u.partners) expect(y.get(p)! + CARD_H).toBeLessThan(y.get(c.person)!)
    }
    const spots = new Set(layout.persons.map((p) => `${Math.round(p.x)},${Math.round(p.y)}`))
    expect(spots.size).toBe(shown.persons.length)
    expect(layout.edges.find((e) => e.id === 'u-paul-annie>luc')?.kind).toBe('child-other')
    expect(layout.edges.find((e) => e.id === 'paul>u-paul-monique')?.kind).toBe('partner-ended')
    expect(layout.edges.every((e) => e.d.startsWith('M'))).toBe(true)
  })
})

describe('zoomAround', () => {
  it('keeps the point under the cursor in place', () => {
    const v = zoomAround({ x: 10, y: 20, k: 1 }, 100, 100, 2)
    expect(v).toEqual({ x: -80, y: -60, k: 2 })
    // the world point under (100, 100) is unchanged: (100 - x) / k
    expect((100 - v.x) / v.k).toBe(90)
  })

  it('clamps the scale', () => {
    expect(zoomAround({ x: 0, y: 0, k: 1 }, 0, 0, 100).k).toBe(2.5)
  })
})

describe('badgesOf', () => {
  it('gives one badge per kind of distinction, in a fixed order', () => {
    expect(badgesOf(person('emile')).map((b) => b.type)).toEqual(['died-for-france', 'decoration'])
    expect(badgesOf(person('suzanne')).map((b) => b.type)).toEqual(['ward'])
    expect(badgesOf(person('auguste')).map((b) => b.type)).toEqual(['convict'])
    expect(badgesOf(person('jeanne')).map((b) => b.type)).toEqual(['canonization'])
    expect(badgesOf(person('lea'))).toEqual([])
  })
})

describe('locales', () => {
  const keys = (o: object, prefix = ''): string[] => Object.entries(o).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`]))
  it('have the same keys', () => {
    expect(keys(en).sort()).toEqual(keys(fr).sort())
  })
})

describe('ageOf', () => {
  const p = (birth: PartialDate, death?: PartialDate, living = false) => ({
    ...person('marcel'), living,
    events: [{ type: 'birth' as const, date: birth, sources: [] }, ...(death ? [{ type: 'death' as const, date: death, sources: [] }] : [])],
  })
  const today = new Date(2026, 11, 7)
  const t = (_: string, n: number) => `${n}`

  it('gives the age at death, as precise as the dates', () => {
    expect(ageOf(p({ value: '1908-01-05', qualifier: 'exact' }, { value: '1979-01-04', qualifier: 'exact' }))).toEqual({ min: 70, max: 70, about: false })
    expect(ageOf(p({ value: '1908', qualifier: 'exact' }, { value: '1979', qualifier: 'exact' }))).toEqual({ min: 70, max: 71, about: false })
    expect(formatAge({ min: 70, max: 71, about: false }, t)).toBe('70–71')
    expect(formatAge(ageOf(p({ value: '1908', qualifier: 'about' }, { value: '1979-05', qualifier: 'exact' }))!, t)).toBe('≈ 71')
  })

  it('gives the age today only to someone marked living', () => {
    expect(ageOf(p({ value: '1960-12-08', qualifier: 'exact' }, undefined, true), today)).toEqual({ min: 65, max: 65, about: false })
    expect(ageOf(p({ value: '1880', qualifier: 'exact' }), today)).toBeUndefined()
  })

  it('gives no age from a date that is only a bound', () => {
    expect(ageOf(p({ value: '1886', qualifier: 'exact' }, { value: '1970', qualifier: 'after' }))).toBeUndefined()
    expect(ageOf(p({ value: '1900', qualifier: 'between', to: '1902' }, { value: '1970-06-01', qualifier: 'exact' }))).toEqual({ min: 67, max: 70, about: false })
  })
})
