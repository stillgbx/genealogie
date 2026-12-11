<script setup lang="ts">
import AppIcon from '@/components/AppIcon.vue'
import { KIND_SIGN, type EventKind } from '@/lib/geo'

// The sign of a kind of event: ° † • are in every font, the rings of a union are drawn.
defineProps<{ kind: EventKind }>()
</script>

<template>
  <AppIcon v-if="kind === 'union'" name="union" /><template v-else>{{ KIND_SIGN[kind] }}</template>
</template>
