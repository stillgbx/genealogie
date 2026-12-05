import { ref } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'

// How the tree is shown. `lineage` stays on the person it was asked for while others are opened.
export const useViewStore = defineStore('view', () => {
  /** Id of the person whose direct line alone is shown; null = the whole tree. */
  const lineage = ref<string | null>(null)
  /** Colour the paternal and maternal ancestors of the selected person. */
  const sides = useLocalStorage('genealogie.sides', false)
  /** The last request to bring a person to the centre of the canvas (from the person panel). */
  const focus = ref<{ id: string; at: number } | null>(null)
  const centerOn = (id: string) => { focus.value = { id, at: Date.now() } }
  return { lineage, sides, focus, centerOn }
})
