import { computed, ref } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'
import { useTreeStore } from '@/stores/tree'

/** The last position of the collaterals slider: every blood relative. */
export const COLLATERALS_MAX = 5

// How the tree is shown. The direct line, once on, follows the person opened (the root before any).
export const useViewStore = defineStore('view', () => {
  /** Whether only a direct line is shown; kept across reloads. */
  const lineageOn = useLocalStorage('genealogie.lineage', false)
  /** The last person opened: whose line is shown. */
  const anchor = ref<string | null>(null)
  /** Id of the person whose direct line alone is shown; null = the whole tree. */
  const lineage = computed(() => (lineageOn.value ? anchor.value ?? useTreeStore().tree?.root ?? null : null))
  const toggleLineage = () => { lineageOn.value = !lineageOn.value }
  /**
   * How far the direct line reaches into the collateral lines: 0 none, 1 the siblings, 2 the
   * uncles and first cousins… up to COLLATERALS_MAX, every blood relative.
   */
  const collaterals = useLocalStorage('genealogie.collaterals', 0)
  /** What the main area shows: the tree, or the places on a map. */
  const mode = useLocalStorage<'tree' | 'map'>('genealogie.mode', 'tree')
  /** Colour the paternal and maternal ancestors of the selected person. */
  const sides = useLocalStorage('genealogie.sides', false)
  /** Show the detail panel of the selected person; hiding it keeps the selection (and its sides). */
  const panel = useLocalStorage('genealogie.panel', true)
  /** Show the persons known only from unverified sources (other people's online trees). */
  const unverified = useLocalStorage('genealogie.unverified', false)
  /** The last request to bring a person into view, on the tree or on the map (from the person panel). */
  const focus = ref<{ id: string; at: number } | null>(null)
  const centerOn = (id: string) => { focus.value = { id, at: Date.now() } }
  return { lineageOn, anchor, lineage, toggleLineage, collaterals, mode, sides, panel, unverified, focus, centerOn }
})
