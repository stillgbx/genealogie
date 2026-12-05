<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PersonPanel from '@/components/PersonPanel.vue'
import PlacesView from '@/components/PlacesView.vue'
import TreeCanvas from '@/components/TreeCanvas.vue'
import { layoutTree, type TreeLayout } from '@/lib/layout'
import { lineageTree } from '@/lib/lineage'
import { visibleTree } from '@/lib/relations'
import { useSettingsStore } from '@/stores/settings'
import { useTreeStore } from '@/stores/tree'
import { useViewStore } from '@/stores/view'

const props = defineProps<{ id?: string }>()
const { t } = useI18n()
const store = useTreeStore()
const view = useViewStore()
const settings = useSettingsStore()

/** The tree as drawn, on the canvas and the map: whole, or the direct line of one person; never the hidden persons. */
const visible = computed(() => (store.tree ? visibleTree(store.tree) : null))
const shown = computed(() => {
  const tree = visible.value
  return tree && view.lineage && store.persons.has(view.lineage) ? lineageTree(tree, view.lineage) : tree
})
const layout = shallowRef<TreeLayout | null>(null)
const options = computed(() => ({ order: settings.layoutOrder, direction: settings.layoutDirection }))
watch([shown, options], async ([tree, opts]) => {
  const next = tree ? await layoutTree(tree, opts) : null
  // A slower layout of an earlier tree or choice must not replace the one of the latest.
  if (tree === shown.value && opts === options.value) layout.value = next
}, { immediate: true })

const person = computed(() => (props.id ? store.persons.get(props.id) : undefined))
// Opening someone outside the line shown (from the search, a link of the panel) shows the whole tree again.
watch(person, (p) => {
  if (p && shown.value && !shown.value.persons.some((q) => q.id === p.id)) view.lineage = null
})
</script>

<template>
  <main class="view">
    <template v-if="store.tree && layout">
      <template v-if="shown">
        <PlacesView v-if="view.mode === 'map'" :tree="shown" :selected="person?.id" />
        <TreeCanvas v-else :tree="shown" :layout="layout" :selected="person?.id" />
      </template>
      <PersonPanel v-if="person" :key="person.id" :tree="store.tree" :person="person" />
    </template>
    <div v-else-if="store.status === 'error'" class="state" role="alert">
      <p>{{ store.issues.length ? t('app.invalid') : t('app.loadError') }}</p>
      <ul v-if="store.issues.length">
        <li v-for="issue in store.issues" :key="issue"><code>{{ issue }}</code></li>
      </ul>
    </div>
    <p v-else class="state">{{ t('app.loading') }}</p>
  </main>
</template>

<style scoped>
.view {
  position: relative;
  display: flex;
  flex: 1;
  min-height: 0;
}
.state { margin: auto; padding: 24px; color: var(--muted); }
</style>
