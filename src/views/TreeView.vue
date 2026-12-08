<script setup lang="ts">
import { computed, ref, shallowRef, watch } from 'vue'
import { useEventListener } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import PersonPanel from '@/components/PersonPanel.vue'
import PlacesView from '@/components/PlacesView.vue'
import TreeCanvas from '@/components/TreeCanvas.vue'
import type { TreeLayout } from '@/lib/layout'
import { cachedLayout } from '@/lib/layoutCache'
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
const router = useRouter()

/** The tree as drawn (prune store), and the traces of the cuts. */
const shown = computed(() => prune.shown)
const pruned = computed(() => (prune.backend ? prune.pruned : null))
const layout = shallowRef<TreeLayout | null>(null)
const options = computed(() => ({ order: settings.layoutOrder, direction: settings.layoutDirection }))
/** A layout is being computed (in a web worker: the page stays usable). */
const computing = ref(false)
watch([shown, options], async ([tree, opts]) => {
  computing.value = true
  const next = tree ? await cachedLayout(tree, opts) : null
  // A slower layout of an earlier tree or choice must not replace the one of the latest.
  if (tree !== shown.value || opts !== options.value) return
  layout.value = next
  computing.value = false
}, { immediate: true })

const person = computed(() => (props.id ? store.persons.get(props.id) : undefined))
// The direct line follows the person opened; closing the panel keeps the line of the last one.
watch(() => props.id, (id) => { if (id) view.anchor = id }, { immediate: true })
// Esc deselects, unless it is already closing something (a dialog, the settings) or editing a field.
useEventListener(document, 'keydown', (e: KeyboardEvent) => {
  if (e.key !== 'Escape' || e.defaultPrevented || !props.id) return
  if ((e.target as Element).closest('input, textarea, select, [contenteditable]')) return
  if (document.querySelector('dialog:modal, :popover-open')) return
  void router.push({ name: 'tree' })
})
/** The person opened lies in a pruned part (from a link of the panel): the cuts that hide them. */
const reveal = computed(() => (person.value ? prune.toReveal(person.value.id) : []))
</script>

<template>
  <main class="view">
    <template v-if="store.tree && layout">
      <div v-if="shown" class="stage">
        <PlacesView v-if="view.mode === 'map'" :tree="shown" :selected="person?.id" />
        <TreeCanvas v-else :tree="shown" :layout="layout" :selected="person?.id" :stubs="pruned?.stubs ?? []" />
        <div class="notes">
          <p v-if="computing" class="note muted" role="status">{{ t('tree.computing') }}</p>
          <p v-if="person && prune.filtered(person.id)" class="note" role="status">
            {{ t('tree.unverifiedPerson', { name: displayName(person, t('person.unknown')) }) }}
            <button type="button" class="link" @click="view.unverified = true">{{ t('tree.showUnverified') }}</button>
          </p>
          <p v-else-if="person && reveal.length" class="note" role="status">
            {{ t('prune.hiddenPerson', { name: displayName(person, t('person.unknown')) }) }}
            <button type="button" class="link" @click="prune.restore(...reveal)">{{ t('prune.reveal') }}</button>
          </p>
        </div>
      </div>
      <PersonPanel v-if="person && view.panel" :key="person.id" :tree="store.tree" :person="person" />
      <!-- The panel hidden, the selection kept: it comes back from where its close button was. -->
      <button
        v-else-if="person" type="button" class="open btn" :aria-label="t('person.open')" :title="t('person.open')"
        @click="view.panel = true"
      >
        <span aria-hidden="true">ⓘ</span>
      </button>
    </template>
    <div v-else-if="store.status === 'error'" class="state" role="alert">
      <p>{{ store.issues.length ? t('app.invalid') : t('app.loadError') }}</p>
      <ul v-if="store.issues.length">
        <li v-for="issue in store.issues" :key="issue"><code>{{ issue }}</code></li>
      </ul>
    </div>
    <p v-else class="state">{{ store.tree ? t('tree.computing') : t('app.loading') }}</p>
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
  /* Its own stacking: nothing of the canvas or the map (points, place card) rises over the panel. */
  isolation: isolate;
  display: flex;
  flex: 1;
  min-width: 0;
  min-height: 0;
}
/* Notes over the canvas, at the top: the layout under way, a person opened that the view leaves out. */
.notes {
  position: absolute;
  top: 12px;
  left: 50%;
  z-index: 2;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  max-width: calc(100% - 24px);
  transform: translateX(-50%);
  pointer-events: none;
}
.note {
  display: flex;
  align-items: center;
  gap: 10px;
  width: max-content;
  max-width: 100%;
  margin: 0;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  font-size: 13px;
  box-shadow: 0 1px 3px rgb(0 0 0 / 15%);
  pointer-events: auto;

  &.muted { color: var(--muted); }
}
/* Where the panel's close button stands: top right, over the canvas or the map. */
.open {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  width: 36px;
  padding: 0;
  font-size: 18px;
  box-shadow: 0 1px 3px rgb(0 0 0 / 15%);
}
.link { padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }
</style>
