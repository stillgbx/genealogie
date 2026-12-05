import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import { cutKey, cutsToReveal, pruneTree, type Cut } from '@/lib/prune'
import { visibleTree } from '@/lib/relations'
import { useTreeStore } from '@/stores/tree'

const API = '/api/prefs'

// The links the reader pruned. On the home server they belong to the account (/api/prefs) and follow
// it everywhere; without it (dev server, a static build) they stay in this browser.
export const usePruneStore = defineStore('prune', () => {
  const store = useTreeStore()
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

  const hide = (cut: Cut) => save([...cuts.value.filter((c) => cutKey(c) !== cutKey(cut)), cut])
  const restore = (...lift: Cut[]) => {
    const keys = new Set(lift.map(cutKey))
    return save(cuts.value.filter((c) => !keys.has(cutKey(c))))
  }

  /** The tree as everyone may see it (no hidden persons), before pruning. */
  const visible = computed(() => (store.tree ? visibleTree(store.tree) : null))
  /** The tree once pruned: what the canvas, the map and the search show. */
  const pruned = computed(() => (visible.value ? pruneTree(visible.value, cuts.value) : null))
  /** The cuts to lift to show a person again (none when they are shown). */
  const toReveal = (id: string) => (visible.value && pruned.value?.hidden.has(id) ? cutsToReveal(visible.value, cuts.value, id) : [])

  return { cuts, backend, editing, load, hide, restore, pruned, toReveal }
})
