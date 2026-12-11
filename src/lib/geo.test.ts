import { describe, expect, it } from 'vitest'
import demo from '../../public/demo/tree.json'
import { parseTree, type Tree } from '@/model/schema'
import { kindOf, kindsAt, placeKey, placesOf, placesOfPerson } from './geo'

const tree = parseTree(demo).tree as Tree

describe('geo', () => {
  it('keys a place by its INSEE code, else its coordinates, else its name', () => {
    expect(placeKey({ name: 'Villefictive', insee: '99999', lat: 1, lon: 2 })).toBe('insee:99999')
    expect(placeKey({ name: 'Villefictive', lat: 47.2201, lon: 2.4104 })).toBe('at:47.220,2.410')
    expect(placeKey({ name: 'Villefictive', region: '00' })).toBe('name:villefictive|00')
  })

  it('gathers the events of the tree by place, union events for both partners', () => {
    const { stops, unlocated } = placesOf(tree)
    expect(unlocated).toBe(0)
    const village = stops.find((s) => s.place.name === 'Saint-Modèle')!
    const people = village.visits.map((v) => `${v.person.id}:${v.type}`).sort()
    expect(people).toEqual(['emile:birth', 'marcel:marriage', 'suzanne:birth', 'suzanne:marriage'])
  })

  it('lists the places of a person in the order of their dates', () => {
    expect(placesOfPerson(tree, 'emile').map((s) => s.place.name)).toEqual(['Saint-Modèle', 'Front fictif'])
  })

  it('signs a place with the kinds of event that happened there', () => {
    expect(kindOf('baptism')).toBe('birth')
    expect(kindOf('pacs')).toBe('union')
    const born = { person: tree.persons[0]!, type: 'birth' }
    const died = { person: tree.persons[0]!, type: 'death' }
    expect(kindsAt([died, born, born])).toEqual(['birth', 'death'])
  })
})
