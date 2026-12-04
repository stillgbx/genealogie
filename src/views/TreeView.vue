<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import PersonPanel from '@/components/PersonPanel.vue'
import TreeCanvas from '@/components/TreeCanvas.vue'
import { layoutTree, type TreeLayout } from '@/lib/layout'
import { useTreeStore } from '@/stores/tree'

const props = defineProps<{ id?: string }>()
const { t } = useI18n()
const store = useTreeStore()

const layout = shallowRef<TreeLayout | null>(null)
watch(() => store.tree, async (tree) => {
  layout.value = tree ? await layoutTree(tree) : null
}, { immediate: true })

const person = computed(() => (props.id ? store.persons.get(props.id) : undefined))
</script>

<template>
  <main class="view">
    <template v-if="store.tree && layout">
      <TreeCanvas :tree="store.tree" :layout="layout" :selected="person?.id" />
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
