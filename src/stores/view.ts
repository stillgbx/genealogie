import { ref } from 'vue'
import { defineStore } from 'pinia'
import { useLocalStorage } from '@vueuse/core'

// How the tree is shown. `lineage` stays on the person it was asked for while others are opened.
export const useViewStore = defineStore('view', () => {
  /** Id of the person whose direct line alone is shown; null = the whole tree. */
  const lineage = ref<string | null>(null)
  /** Colour the paternal and maternal ancestors of the selected person. */
  const sides = useLocalStorage('genealogie.sides', false)
  return { lineage, sides }
})
