import { ref, watch } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import type { Cut } from '@/lib/prune'
import { useSettingsStore, type DisplayPrefs } from '@/stores/settings'
import { useViewStore } from '@/stores/view'

const API = '/api/prefs'

/** What the account keeps (server/prefs.ts): the pruned links, its reference person, its switches, its settings. */
interface Prefs {
  cuts?: Cut[]
  root?: string
  view?: { lineage?: boolean; collaterals?: number; sides?: boolean; unverified?: boolean }
  display?: DisplayPrefs
}

// The choices of the reader. On the home server they belong to the account (/api/prefs) and follow
// it everywhere; without it (dev server, a static build) they stay in this browser.
export const usePrefsStore = defineStore('prefs', () => {
  const view = useViewStore()
  const settings = useSettingsStore()
  const localCuts = useLocalStorage<Cut[]>('genealogie.cuts', [])
  const localRoot = useLocalStorage('genealogie.root', '')
  const cuts = ref<Cut[]>([])
  /** The person the reader sees the tree from, in place of the file's root; null = the file's. */
  const root = ref<string | null>(null)
  /** Where the choices are kept, once known. */
  const backend = ref<'server' | 'local' | null>(null)

  async function load() {
    try {
      const res = await fetch(API, { cache: 'no-store' })
      // The dev server answers an unknown path with the app's page: only JSON counts.
      if (res.ok && res.headers.get('content-type')?.includes('json')) {
        const p = (await res.json()) as Prefs
        cuts.value = p.cuts ?? []
        root.value = p.root ?? null
        // The switches as the account last left them; this browser's own until it has any.
        const v = p.view ?? {}
        if (v.lineage !== undefined) view.lineageOn = v.lineage
        if (v.collaterals !== undefined) view.collaterals = v.collaterals
        if (v.sides !== undefined) view.sides = v.sides
        if (v.unverified !== undefined) view.unverified = v.unverified
        // The settings likewise; this browser keeps them too, for the first paint of the next visit.
        settings.applyDisplay(p.display ?? {})
        last = body()
        backend.value = 'server'
        return
      }
    } catch {
      // No server: this browser keeps them.
    }
    cuts.value = localCuts.value
    root.value = localRoot.value || null
    backend.value = 'local'
  }

  const body = () => JSON.stringify({
    cuts: cuts.value,
    root: root.value ?? undefined,
    view: { lineage: view.lineageOn, collaterals: view.collaterals, sides: view.sides, unverified: view.unverified },
    display: settings.display,
  } satisfies Prefs)
  /** The last state sent; the writes go one after the other, so the latest wins. */
  let last = ''
  let queue = Promise.resolve()
  function save() {
    if (backend.value !== 'server') {
      localCuts.value = cuts.value
      localRoot.value = root.value ?? ''
      return queue
    }
    const next = body()
    if (next === last) return queue
    last = next
    queue = queue.then(async () => {
      const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: next }).catch(() => null)
      if (!res?.ok) console.warn('[prefs] the choices could not be saved on the server')
    })
    return queue
  }
  // The switches are kept by this browser already (view store); the account's copy follows them.
  watch(() => [view.lineageOn, view.collaterals, view.sides, view.unverified, settings.display], () => { if (backend.value === 'server') void save() })

  const setCuts = (next: Cut[]) => {
    cuts.value = next
    return save()
  }
  const setRoot = (id: string | null) => {
    root.value = id
    return save()
  }

  /** On signing out: nothing of the tree stays in this browser. */
  function forget() {
    localCuts.value = []
    localRoot.value = ''
    cuts.value = []
    root.value = null
  }

  return { cuts, root, backend, load, setCuts, setRoot, forget }
})
