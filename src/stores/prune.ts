import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import { cutKey, cutsToReveal, pruneTree, unverifiedPersons, withoutPersons, type Cut } from '@/lib/prune'
import { lineageTree } from '@/lib/lineage'
import { visibleTree } from '@/lib/relations'
import { useTreeStore } from '@/stores/tree'
import { COLLATERALS_MAX, useViewStore } from '@/stores/view'

const API = '/api/prefs'

// The links the reader pruned. On the home server they belong to the account (/api/prefs) and follow
// it everywhere; without it (dev server, a static build) they stay in this browser.
export const usePruneStore = defineStore('prune', () => {
  const store = useTreeStore()
  const view = useViewStore()
  const local = useLocalStorage<Cut[]>('genealogie.cuts', [])
  const cuts = ref<Cut[]>([])
  /** Where the cuts are kept, once known. */
  const backend = ref<'server' | 'local' | null>(null)
  /** The pruning tool is on: every link offers to be hidden. */
  const editing = ref(false)

  async function load() {
    try {
      const res = await fetch(API, { cache: 'no-store' })
      // The dev server answers an unknown path with the app's page: only JSON counts.
      if (res.ok && res.headers.get('content-type')?.includes('json')) {
        cuts.value = ((await res.json()) as { cuts?: Cut[] }).cuts ?? []
        backend.value = 'server'
        return
      }
    } catch {
      // No server: this browser keeps them.
    }
    cuts.value = local.value
    backend.value = 'local'
  }

  async function save(next: Cut[]) {
    cuts.value = next
    if (backend.value !== 'server') {
      local.value = next
      return
    }
    const res = await fetch(API, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cuts: next }) }).catch(() => null)
    if (!res?.ok) console.warn('[prune] the pruned links could not be saved on the server')
  }

  /** On signing out: nothing of the tree stays in this browser. */
  function forget() {
    local.value = []
    cuts.value = []
  }

  const hide = (cut: Cut) => save([...cuts.value.filter((c) => cutKey(c) !== cutKey(cut)), cut])
  const restore = (...lift: Cut[]) => {
    const keys = new Set(lift.map(cutKey))
    return save(cuts.value.filter((c) => !keys.has(cutKey(c))))
  }

  /** The tree as everyone may see it (no hidden persons), before pruning. */
  const visible = computed(() => (store.tree ? visibleTree(store.tree) : null))
  /** The persons known only from unverified sources (other people's online trees). */
  const unverified = computed(() => (visible.value ? unverifiedPersons(visible.value) : new Set<string>()))
  /** Without them, and what hangs from them, when the reader asked so. */
  const checked = computed(() => (visible.value && !view.unverified ? withoutPersons(visible.value, unverified.value) : visible.value))
  /** The tree once pruned: what the canvas, the map and the search show. */
  const pruned = computed(() => (checked.value ? pruneTree(checked.value, cuts.value) : null))
  /** The cuts to lift to show a person again (none when they are shown). */
  const toReveal = (id: string) => (checked.value && pruned.value?.hidden.has(id) ? cutsToReveal(checked.value, cuts.value, id) : [])
  /** The person is left out with the unverified ones. */
  const filtered = (id: string) => !!visible.value?.persons.some((p) => p.id === id) && !checked.value?.persons.some((p) => p.id === id)

  /**
   * The tree as drawn, on the canvas and the map: pruned (never the hidden persons), whole or the
   * direct line of one person. Nothing until the cuts are known: no flash of the whole tree.
   */
  const shown = computed(() => {
    const tree = backend.value ? pruned.value?.tree : undefined
    const id = view.lineage
    return tree && id && tree.persons.some((p) => p.id === id) ? lineageTree(tree, id, view.collaterals >= COLLATERALS_MAX ? Infinity : view.collaterals) : tree ?? null
  })

  return { cuts, backend, editing, load, forget, hide, restore, unverified, pruned, shown, toReveal, filtered }
})
