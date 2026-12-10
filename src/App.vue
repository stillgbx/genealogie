<script setup lang="ts">
import { onMounted } from 'vue'
import AppHeader from '@/components/AppHeader.vue'
import { usePrefsStore } from '@/stores/prefs'
import { useTreeStore } from '@/stores/tree'

const store = useTreeStore()
const prefs = usePrefsStore()
onMounted(() => { void store.load(); void prefs.load() })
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
