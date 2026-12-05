<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PersonPanel from '@/components/PersonPanel.vue'
import PlacesView from '@/components/PlacesView.vue'
import TreeCanvas from '@/components/TreeCanvas.vue'
import { layoutTree, type TreeLayout } from '@/lib/layout'
import { lineageTree } from '@/lib/lineage'
import { displayName } from '@/lib/format'
import { usePruneStore } from '@/stores/prune'
import { useSettingsStore } from '@/stores/settings'
import { useTreeStore } from '@/stores/tree'
import { useViewStore } from '@/stores/view'

const props = defineProps<{ id?: string }>()
const { t } = useI18n()
const store = useTreeStore()
const view = useViewStore()
const settings = useSettingsStore()
const prune = usePruneStore()

/**
 * The tree as drawn, on the canvas and the map: pruned by the reader (never the hidden persons),
 * whole or the direct line of one person. Nothing until the pruned links are known: no flash of
 * the whole tree.
 */
const pruned = computed(() => (prune.backend ? prune.pruned : null))
const shown = computed(() => {
  const tree = pruned.value?.tree
  const id = view.lineage
  return tree && id && tree.persons.some((p) => p.id === id) ? lineageTree(tree, id) : tree ?? null
})
const layout = shallowRef<TreeLayout | null>(null)
const options = computed(() => ({ order: settings.layoutOrder, direction: settings.layoutDirection }))
watch([shown, options], async ([tree, opts]) => {
  const next = tree ? await layoutTree(tree, opts) : null
  // A slower layout of an earlier tree or choice must not replace the one of the latest.
  if (tree === shown.value && opts === options.value) layout.value = next
}, { immediate: true })

const person = computed(() => (props.id ? store.persons.get(props.id) : undefined))
// The direct line follows the person opened; closing the panel keeps the line of the last one.
watch(() => props.id, (id) => { if (id) view.anchor = id }, { immediate: true })
/** The person opened lies in a pruned part (from a link of the panel): the cuts that hide them. */
const reveal = computed(() => (person.value ? prune.toReveal(person.value.id) : []))
</script>

<template>
  <main class="view">
    <template v-if="store.tree && layout">
      <div v-if="shown" class="stage">
        <PlacesView v-if="view.mode === 'map'" :tree="shown" :selected="person?.id" />
        <TreeCanvas v-else :tree="shown" :layout="layout" :selected="person?.id" :stubs="pruned?.stubs ?? []" />
        <p v-if="person && reveal.length" class="pruned-note" role="status">
          {{ t('prune.hiddenPerson', { name: displayName(person, t('person.unknown')) }) }}
          <button type="button" class="link" @click="prune.restore(...reveal)">{{ t('prune.reveal') }}</button>
        </p>
      </div>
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
.stage {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
.pruned-note {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 2;
  display: flex;
  align-items: center;
  gap: 10px;
  margin: 0;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  font-size: 13px;
  box-shadow: 0 1px 3px rgb(0 0 0 / 15%);
  width: max-content;
  max-width: calc(100% - 24px);
  transform: translateX(-50%);
}
.link { padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }
</style>
