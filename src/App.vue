<script setup lang="ts">
import { onMounted } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import { usePruneStore } from '@/stores/prune'
import { useTreeStore } from '@/stores/tree'

const store = useTreeStore()
const prune = usePruneStore()
onMounted(() => { void store.load(); void prune.load() })
</script>

<template>
  <div class="app">
    <AppHeader />
    <RouterView />
  </div>
</template>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
}
</style>
