import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { layoutTree } from './layout'
import { decode, encode } from './layoutCache'

const tree = parseTree(demo).tree as Tree

describe('layout cache', () => {
  it('stores a layout without any id of the tree, and gives it back whole', async () => {
    const layout = await layoutTree(tree)
    const stored = encode(tree, layout)
    const text = JSON.stringify(stored)
    for (const id of [...tree.persons.map((p) => p.id), ...tree.unions.map((u) => u.id)]) expect(text).not.toContain(`"${id}"`)
    expect(decode(tree, stored)).toEqual(layout)
  })

  it('refuses a layout that does not fit the tree', async () => {
    const stored = encode(tree, await layoutTree(tree))
    expect(decode({ ...tree, persons: tree.persons.slice(0, 2) }, stored)).toBeNull()
  })
})
