import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { treeStats } from './stats'

describe('treeStats', () => {
  it('counts persons, generations and the span of years', () => {
    const stats = treeStats(parseTree(demo).tree as Tree)
    expect(stats.persons).toBe(18)
    expect(stats.years).toEqual({ from: 1879, to: 2010 })
    expect(stats.generations).toBe(5)
  })

  it('counts the longest line, and no years when nothing is dated', () => {
    const tree = parseTree({
      version: 1,
      persons: [{ id: 'a' }, { id: 'b' }, { id: 'c' }, { id: 'd' }],
      unions: [{ id: 'u1', partners: ['a'], children: [{ person: 'b' }] }, { id: 'u2', partners: ['b', 'd'], children: [{ person: 'c' }] }],
    }).tree as Tree
    expect(treeStats(tree)).toEqual({ persons: 4, generations: 3 })
  })
})
