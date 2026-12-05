import { LAYOUT_VERSION, layoutTree, type LayoutOptions, type TreeLayout } from '@/lib/layout'
import type { Tree } from '@/model/schema'

// The last layouts computed, kept by the browser (IndexedDB): a large tree takes seconds to lay out,
// and is shown at once when the same tree comes back with the same choices (a reload, a switch
// turned off again). The key is a hash of everything the layout depends on.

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
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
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

interface Entry { layout: TreeLayout; at: number }

/** The layout of the tree with these choices: the one kept if any, else computed and kept. */
export async function cachedLayout(tree: Tree, options: LayoutOptions): Promise<TreeLayout> {
  const key = hash(JSON.stringify([LAYOUT_VERSION, options, tree]))
  const db = await open()
  const kept = db ? await request<Entry>(db, 'readonly', (s) => s.get(key)) : undefined
  if (kept) {
    void request(db!, 'readwrite', (s) => s.put({ ...kept, at: Date.now() }, key))
    return kept.layout
  }
  const layout = await layoutTree(tree, options)
  if (db) {
    await request(db, 'readwrite', (s) => s.put({ layout, at: Date.now() } satisfies Entry, key))
    // Only the most recent ones.
    const all = (await request<Entry[]>(db, 'readonly', (s) => s.getAll())) ?? []
    const keys = (await request<IDBValidKey[]>(db, 'readonly', (s) => s.getAllKeys())) ?? []
    const old = keys.map((k, i) => ({ k, at: all[i]?.at ?? 0 })).sort((a, b) => b.at - a.at).slice(KEEP)
    for (const o of old) void request(db, 'readwrite', (s) => s.delete(o.k))
  }
  return layout
}
