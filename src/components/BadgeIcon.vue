<script setup lang="ts">
import type { BadgeType } from '@/lib/badges'

// The drawing of a distinction, inside its round badge. Drawn rather than an emoji: an emoji sits
// off the centre of its box, by an amount that depends on the font. Mort pour la France has none:
// the badge itself is the tricolour cockade (`.cockade`, styles/app.css).
defineProps<{ type: BadgeType }>()
</script>

<template>
  <svg v-if="type === 'decoration'" class="badge-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M7 2h4l2 7H9z" fill="#3a6fb5" />
    <path d="M13 2h4l-2 7h-4z" fill="#c8363d" />
    <circle cx="12" cy="15.5" r="6" fill="#d9a521" stroke="#9c7412" stroke-width="1.2" />
    <path d="m12 12.3 1 2 2.2.3-1.6 1.5.4 2.2-2-1-2 1 .4-2.2-1.6-1.5 2.2-.3z" fill="#fff3c4" />
  </svg>
  <svg v-else-if="type === 'ward'" class="badge-icon" viewBox="0 0 24 24" aria-hidden="true">
    <path d="M6 3v18" stroke="currentcolor" stroke-width="2" stroke-linecap="round" />
    <path d="M7 4h11l-3 4.5 3 4.5H7z" fill="currentcolor" />
  </svg>
  <svg v-else-if="type === 'convict'" class="badge-icon" viewBox="0 0 24 24" aria-hidden="true">
    <circle cx="5.5" cy="5.5" r="3" fill="none" stroke="currentcolor" stroke-width="1.8" />
    <ellipse cx="9.4" cy="9.4" rx="1.9" ry="1.1" transform="rotate(45 9.4 9.4)" fill="none" stroke="currentcolor" stroke-width="1.3" />
    <ellipse cx="12" cy="12" rx="1.9" ry="1.1" transform="rotate(45 12 12)" fill="none" stroke="currentcolor" stroke-width="1.3" />
    <circle cx="16.5" cy="16.5" r="5" fill="currentcolor" />
  </svg>
  <svg v-else-if="type === 'canonization'" class="badge-icon" viewBox="0 0 24 24" aria-hidden="true">
    <ellipse cx="12" cy="5.5" rx="7" ry="2.6" fill="none" stroke="#d9a521" stroke-width="2" />
    <circle cx="12" cy="13" r="4" fill="currentcolor" />
    <path d="M4.5 23c.6-4.2 3.6-6.5 7.5-6.5s6.9 2.3 7.5 6.5z" fill="currentcolor" />
  </svg>
</template>

<style scoped>
.badge-icon {
  display: block;
  width: 70%;
  height: 70%;
}
</style>
