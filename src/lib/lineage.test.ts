import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { directLine, lineageTree, sidesOf } from './lineage'

const tree = parseTree(demo).tree as Tree
const sorted = (ids: Iterable<string>) => [...ids].sort()

describe('lineage', () => {
  it('follows the ancestors and the descendants of a person', () => {
    expect(sorted(directLine(tree, 'paul'))).toEqual(['auguste', 'claire', 'emile', 'jeanne', 'julien', 'lea', 'leonie', 'luc', 'marcel', 'paul', 'suzanne'])
  })

  it('keeps the partners of the descendants, drops the collateral lines', () => {
    const sub = lineageTree(tree, 'paul')
    const ids = sorted(sub.persons.map((p) => p.id))
    expect(ids).toEqual(['annie', 'auguste', 'claire', 'emile', 'jeanne', 'julien', 'lea', 'leonie', 'luc', 'marc', 'marcel', 'monique', 'paul', 'suzanne'])
    expect(sub.unions.find((u) => u.id === 'u-marcel-suzanne')?.children.map((c) => c.person)).toEqual(['paul'])
    // Still a valid tree: every reference resolves.
    expect(parseTree(sub).issues).toEqual([])
  })

  it('splits the ancestors into the paternal and the maternal side', () => {
    const { persons, unions } = sidesOf(tree, 'claire')
    expect(sorted(persons.keys())).toEqual(['auguste', 'emile', 'jeanne', 'leonie', 'marcel', 'monique', 'paul', 'suzanne'])
    expect(persons.get('auguste')).toBe('paternal')
    expect(persons.get('monique')).toBe('maternal')
    expect(unions.get('u-marcel-suzanne')).toBe('paternal')
    // The union that gave birth to the person belongs to neither side.
    expect(unions.has('u-paul-monique')).toBe(false)
  })

  it('marks an ancestor reached through both parents', () => {
    // Monique made a daughter of Émile and Jeanne too: her husband's grandparents become hers.
    const cousins: Tree = { ...tree, unions: tree.unions.map((u) => (u.id === 'u-emile-jeanne' ? { ...u, children: [...u.children, { ...u.children[0]!, person: 'monique' }] } : u)) }
    expect(sidesOf(cousins, 'claire').persons.get('emile')).toBe('both')
  })

  it('has no side for a person without parents', () => {
    expect(sidesOf(tree, 'auguste').persons.size).toBe(0)
  })
})
