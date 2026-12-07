import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree } from './schema'

const base = () => ({
  version: 1,
  persons: [{ id: 'a', surname: 'Fictif' }, { id: 'b' }, { id: 'c' }],
  unions: [{ id: 'u', partners: ['a', 'b'], children: [{ person: 'c' }] }],
  sources: [{ id: 's', type: 'family', title: 'Mémoire familiale' }],
})

describe('parseTree', () => {
  it('accepts the demo tree', () => {
    const { tree, issues } = parseTree(demo)
    expect(issues).toEqual([])
    expect(tree?.persons.length).toBeGreaterThan(10)
  })

  it('fills the defaults', () => {
    const { tree } = parseTree(base())
    expect(tree?.persons[0]).toMatchObject({ given: [], living: false, events: [], notes: [], media: [] })
    expect(tree?.unions[0]).toMatchObject({ type: 'unknown', children: [{ person: 'c', relation: 'biological' }] })
    expect(tree?.sources[0]?.confidence).toBe('secondary')
  })

  it('rejects a malformed date', () => {
    const raw = base()
    Object.assign(raw.persons[0]!, { events: [{ type: 'birth', date: { value: '12/03/1880' } }] })
    expect(parseTree(raw).issues[0]).toContain('persons.0.events.0.date.value')
  })

  it('reports references that do not resolve', () => {
    const raw = base()
    raw.unions[0]!.partners = ['a', 'ghost']
    Object.assign(raw.persons[1]!, { events: [{ type: 'death', sources: ['nope'] }] })
    const { tree, issues } = parseTree(raw)
    expect(tree).toBeNull()
    expect(issues).toEqual(expect.arrayContaining([
      'unions.u: unknown partner "ghost"',
      'persons.b.events.0: unknown source "nope"',
    ]))
  })

  it('takes a portrait among the declared media only', () => {
    const raw = { ...base(), media: [{ id: 'm-portrait', file: 'portrait.jpg' }] }
    Object.assign(raw.persons[0]!, { portrait: 'm-portrait' })
    expect(parseTree(raw).issues).toEqual([])
    Object.assign(raw.persons[1]!, { portrait: 'm-ghost' })
    expect(parseTree(raw).issues).toContain('persons.b: unknown portrait "m-ghost"')
  })

  it('reports duplicate ids', () => {
    const raw = base()
    raw.persons.push({ id: 'a' })
    expect(parseTree(raw).issues).toContain('persons.a: duplicate id')
  })

  it('refuses someone who is their own ancestor', () => {
    const raw = base()
    raw.unions.push({ id: 'loop', partners: ['c'], children: [{ person: 'a' }] })
    expect(parseTree(raw).issues.some((i) => i.endsWith('is their own ancestor'))).toBe(true)
  })

  it('accepts a single-parent union and a child of two unions', () => {
    const raw = base()
    raw.unions.push({ id: 'solo', partners: ['b'], children: [{ person: 'c' }] })
    expect(parseTree(raw).issues).toEqual([])
  })
})
