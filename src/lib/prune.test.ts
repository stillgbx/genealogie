import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { cutsToReveal, pruneTree, unverifiedPersons, withoutPersons } from './prune'

const tree = parseTree(demo).tree as Tree
const ids = (t: Tree) => t.persons.map((p) => p.id).sort()

describe('prune', () => {
  it('changes nothing without a cut, or with a cut of a link the file no longer has', () => {
    expect(pruneTree(tree, []).tree).toBe(tree)
    expect(pruneTree(tree, [{ person: 'paul', union: 'u-gone' }]).tree).toBe(tree)
  })

  it('hides the parents of a person cut from them, and leaves a trace on the person', () => {
    const { tree: t, stubs } = pruneTree(tree, [{ person: 'marcel', union: 'u-auguste-leonie' }])
    expect(ids(t)).not.toContain('auguste')
    expect(ids(t)).not.toContain('leonie')
    expect(t.unions.some((u) => u.id === 'u-auguste-leonie')).toBe(false)
    expect(stubs).toEqual([{ person: 'marcel', union: 'u-auguste-leonie', at: 'person', kind: 'child', hidden: 2 }])
    expect(parseTree(t).issues).toEqual([])
  })

  it('hides a union, its other partner and its children when a partner is cut from it', () => {
    const { tree: t, stubs } = pruneTree(tree, [{ person: 'paul', union: 'u-paul-annie' }])
    for (const id of ['annie', 'julien', 'luc', 'camille']) expect(ids(t)).not.toContain(id)
    expect(stubs).toEqual([{ person: 'paul', union: 'u-paul-annie', at: 'person', kind: 'partner', hidden: 4 }])
  })

  it('keeps the children when only the other partner is cut', () => {
    const { tree: t, stubs } = pruneTree(tree, [{ person: 'monique', union: 'u-paul-monique' }])
    expect(ids(t)).not.toContain('monique')
    expect(t.unions.find((u) => u.id === 'u-paul-monique')).toMatchObject({ partners: ['paul'], children: [{ person: 'claire' }] })
    expect(stubs).toEqual([{ person: 'monique', union: 'u-paul-monique', at: 'union', kind: 'partner', hidden: 1 }])
  })

  it('keeps a person still joined another way, without the link cut', () => {
    // Annie is also the mother of Luc through her own union.
    const { tree: t, stubs } = pruneTree(tree, [{ person: 'annie', union: 'u-paul-annie' }])
    expect(ids(t)).toContain('annie')
    expect(t.unions.find((u) => u.id === 'u-paul-annie')?.partners).toEqual(['paul'])
    expect(stubs[0]).toMatchObject({ at: 'person', hidden: 0 })
  })

  it('names the cuts to lift to show a hidden person', () => {
    const cuts = [{ person: 'marcel', union: 'u-auguste-leonie' }, { person: 'paul', union: 'u-paul-annie' }]
    expect(cutsToReveal(tree, cuts, 'leonie')).toEqual([cuts[0]])
    expect(cutsToReveal(tree, cuts, 'camille')).toEqual([cuts[1]])
    expect(cutsToReveal(tree, cuts, 'claire')).toEqual([])
  })

  it('finds the persons known only from unverified sources, and drops what hangs from them', () => {
    // Auguste's birth and filiation rest only on someone else's tree; Léonie has no source at all.
    const shaky: Tree = {
      ...tree,
      sources: [...tree.sources, { id: 's-online', type: 'online-tree', title: 'Arbre en ligne (exemple)', confidence: 'unverified' }],
      persons: tree.persons.map((p) => (p.id === 'auguste' ? { ...p, events: [{ type: 'birth', sources: ['s-online'] }], notes: [] }
        : p.id === 'leonie' ? { ...p, events: [], notes: [] } : p)),
    }
    expect(unverifiedPersons(shaky).has('auguste')).toBe(true)
    expect(unverifiedPersons(shaky).has('leonie')).toBe(false)
    // Family memory is not counted as unverified: only the demo's branch from an online tree is.
    expect([...unverifiedPersons(tree)].sort()).toEqual(['anatole', 'sophie'])
    const kept = ids(withoutPersons(shaky, unverifiedPersons(shaky)))
    // Léonie stays: still the mother of Marcel, who is joined to the root.
    expect(kept).not.toContain('auguste')
    expect(kept).toContain('leonie')
    expect(kept).toContain('marcel')
  })
})
