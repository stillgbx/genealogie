import { LAYOUT_VERSION, layoutTree, type LayoutOptions, type TreeLayout } from '@/lib/layout'
import type { Tree } from '@/model/schema'

// The last layouts computed, kept by the browser (IndexedDB): a large tree takes seconds to lay out,
// and is shown at once when the same tree comes back with the same choices (a reload, a switch
// turned off again). The key is a hash of everything the layout depends on. Nothing of the tree is
// stored: a person or a union is named by its index in the tree, which the key fixes. Signing out
// empties it all the same (clearLayouts).

const DB = 'genealogie'
const STORE = 'layouts'
const KEEP = 8

/** A 53-bit hash of a string (cyrb53): fast, and enough to tell two inputs apart here. */
function hash(text: string): string {
  let h1 = 0xdeadbeef
  let h2 = 0x41c6ce57
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i)
    h1 = Math.imul(h1 ^ c, 2654435761)
    h2 = Math.imul(h2 ^ c, 1597334677)
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909)
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909)
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36)
}

let opened: Promise<IDBDatabase | null> | null = null
function open(): Promise<IDBDatabase | null> {
  opened ??= new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') return resolve(null)
    // Version 2 stores no id: the layouts kept by version 1 (with the ids) are dropped.
    const req = indexedDB.open(DB, 2)
    req.onupgradeneeded = () => {
      if (req.result.objectStoreNames.contains(STORE)) req.result.deleteObjectStore(STORE)
      req.result.createObjectStore(STORE)
    }
    req.onsuccess = () => resolve(req.result)
    // A private window may refuse it: the layout is then computed each time.
    req.onerror = () => resolve(null)
  })
  return opened
}

function request<T>(db: IDBDatabase, mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T | undefined> {
  return new Promise((resolve) => {
    const req = run(db.transaction(STORE, mode).objectStore(STORE))
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => resolve(undefined)
  })
}

/** A layout as stored: indexes into the tree's persons and unions in place of their ids. */
interface Stored {
  width: number
  height: number
  persons: [number, number, number][]
  unions: [number, number, number, boolean][]
  edges: [TreeLayout['edges'][number]['kind'], number, number, string][]
}
interface Entry { layout: Stored; at: number }

export function encode(tree: Tree, layout: TreeLayout): Stored {
  const p = new Map(tree.persons.map((q, i) => [q.id, i]))
  const u = new Map(tree.unions.map((q, i) => [q.id, i]))
  return {
    width: layout.width,
    height: layout.height,
    persons: layout.persons.map((n) => [p.get(n.id)!, n.x, n.y]),
    unions: layout.unions.map((n) => [u.get(n.id)!, n.x, n.y, n.ended]),
    edges: layout.edges.map((e) => [e.kind, p.get(e.person)!, u.get(e.union)!, e.d]),
  }
}

export function decode(tree: Tree, s: Stored): TreeLayout | null {
  const p = (i: number) => tree.persons[i]?.id
  const u = (i: number) => tree.unions[i]?.id
  const layout: TreeLayout = { width: s.width, height: s.height, persons: [], unions: [], edges: [] }
  for (const [i, x, y] of s.persons) { const id = p(i); if (!id) return null; layout.persons.push({ id, x, y }) }
  for (const [i, x, y, ended] of s.unions) { const id = u(i); if (!id) return null; layout.unions.push({ id, x, y, ended }) }
  for (const [kind, pi, ui, d] of s.edges) {
    const person = p(pi)
    const union = u(ui)
    if (!person || !union) return null
    // The ids layoutTree gives: a partner's link, then a child's.
    layout.edges.push({ id: kind.startsWith('partner') ? `${person}>${union}` : `${union}>${person}`, kind, person, union, d })
  }
  return layout
}

/** Forget every layout kept (on signing out). */
export async function clearLayouts(): Promise<void> {
  const db = await open()
  if (db) await request(db, 'readwrite', (s) => s.clear())
}

/** The layout of the tree with these choices: the one kept if any, else computed and kept. */
export async function cachedLayout(tree: Tree, options: LayoutOptions): Promise<TreeLayout> {
  const key = hash(JSON.stringify([LAYOUT_VERSION, options, tree]))
  const db = await open()
  const kept = db ? await request<Entry>(db, 'readonly', (s) => s.get(key)) : undefined
  const restored = kept && decode(tree, kept.layout)
  if (restored) {
    void request(db!, 'readwrite', (s) => s.put({ ...kept, at: Date.now() }, key))
    return restored
  }
  const layout = await layoutTree(tree, options)
  if (db) {
    await request(db, 'readwrite', (s) => s.put({ layout: encode(tree, layout), at: Date.now() } satisfies Entry, key))
    // Only the most recent ones.
    const all = (await request<Entry[]>(db, 'readonly', (s) => s.getAll())) ?? []
    const keys = (await request<IDBValidKey[]>(db, 'readonly', (s) => s.getAllKeys())) ?? []
    const old = keys.map((k, i) => ({ k, at: all[i]?.at ?? 0 })).sort((a, b) => b.at - a.at).slice(KEEP)
    for (const o of old) void request(db, 'readwrite', (s) => s.delete(o.k))
  }
  return layout
}
