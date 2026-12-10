import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { directLine, lineageTree, quartiers, sidesOf, sosaNumbers, sosaPlace } from './lineage'

const tree = parseTree(demo).tree as Tree
const sorted = (ids: Iterable<string>) => [...ids].sort()

describe('lineage', () => {
  it('follows the ancestors and the descendants of a person', () => {
    expect(sorted(directLine(tree, 'paul'))).toEqual(['auguste', 'claire', 'emile', 'jeanne', 'julien', 'lea', 'leonie', 'luc', 'marcel', 'paul', 'suzanne'])
  })

  it('keeps the partners of the descendants, drops the collateral lines', () => {
    const sub = lineageTree(tree, 'paul')
    const ids = sorted(sub.persons.map((p) => p.id))
    expect(ids).toEqual(['annie', 'auguste', 'camille', 'claire', 'emile', 'jeanne', 'julien', 'lea', 'leonie', 'luc', 'marc', 'marcel', 'monique', 'paul', 'suzanne'])
    expect(sub.unions.find((u) => u.id === 'u-marcel-suzanne')?.children.map((c) => c.person)).toEqual(['paul'])
    // Still a valid tree: every reference resolves.
    expect(parseTree(sub).issues).toEqual([])
  })

  it('adds the blood relatives up to a generation of common ancestors', () => {
    const ids = (n: number) => sorted(lineageTree(tree, 'claire', n).persons.map((p) => p.id))
    // Alone, the line leaves out the half-brothers.
    expect(ids(0)).not.toContain('julien')
    // Through her father: her half-brothers, their mother and partners, never the aunt's family.
    expect(ids(1)).toEqual(['annie', 'auguste', 'camille', 'claire', 'emile', 'jeanne', 'julien', 'lea', 'leonie', 'luc', 'marc', 'marcel', 'monique', 'paul', 'suzanne'])
    // Through her grandparents: the aunt, her husband and the first cousin.
    expect(ids(2)).toEqual(sorted([...ids(1), 'helene', 'anatole', 'sophie']))
    expect(ids(Infinity)).toEqual(ids(2))
    expect(parseTree(lineageTree(tree, 'claire', 2)).issues).toEqual([])
  })

  it('splits the ancestors into the paternal and the maternal side', () => {
    const { persons, unions } = sidesOf(tree, 'claire')
    expect(sorted(persons.keys())).toEqual(['auguste', 'emile', 'jeanne', 'leonie', 'marcel', 'monique', 'paul', 'suzanne'])
    expect(persons.get('auguste')).toBe('paternal')
    expect(persons.get('monique')).toBe('maternal')
    expect(unions.get('u-marcel-suzanne')).toBe('paternal')
    // The union that gave birth to the person belongs to neither side: it is named apart.
    expect(unions.has('u-paul-monique')).toBe(false)
    expect(sidesOf(tree, 'claire').birth).toBe('u-paul-monique')
  })

  it('marks an ancestor reached through both parents', () => {
    // Monique made a daughter of Émile and Jeanne too: her husband's grandparents become hers.
    const cousins: Tree = { ...tree, unions: tree.unions.map((u) => (u.id === 'u-emile-jeanne' ? { ...u, children: [...u.children, { ...u.children[0]!, person: 'monique' }] } : u)) }
    expect(sidesOf(cousins, 'claire').persons.get('emile')).toBe('both')
  })

  it('numbers the ancestors of a person', () => {
    const sosa = sosaNumbers(tree, 'claire')
    expect(Object.fromEntries(sosa)).toEqual({ claire: 1, paul: 2, monique: 3, marcel: 4, suzanne: 5, auguste: 8, leonie: 9, emile: 10, jeanne: 11 })
    expect(sosaPlace(1)).toEqual({ generation: 0 })
    expect(sosaPlace(3)).toEqual({ generation: 1 })
    expect(sosaPlace(5)).toEqual({ generation: 2, side: 'paternal' })
    expect(sosaPlace(6)).toEqual({ generation: 2, side: 'maternal' })
    expect(sosaPlace(11)).toEqual({ generation: 3, side: 'paternal' })
    expect(sosaPlace(12)).toEqual({ generation: 3, side: 'maternal' })
  })

  it('names the families of the grandparents, else of the parents, else the person', () => {
    expect(quartiers(tree, 'claire')).toEqual(['Fictif', 'Démo'])
    expect(quartiers(tree, 'marcel')).toEqual(['Fictif', 'Exemple'])
    expect(quartiers(tree, 'auguste')).toEqual(['Fictif'])
  })

  it('has no side for a person without parents', () => {
    expect(sidesOf(tree, 'auguste').persons.size).toBe(0)
  })
})
