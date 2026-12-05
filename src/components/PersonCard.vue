<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { displayName, initials, lifespan } from '@/lib/format'
import type { Person } from '@/model/schema'

// A relative in the person panel: medallion, name, years, and an optional qualifier (half, adopted…).
defineProps<{ person: Person; tag?: string }>()
const { t } = useI18n()
</script>

<template>
  <RouterLink class="relative" :class="`sex-${person.sex ?? 'X'}`" :to="{ name: 'person', params: { id: person.id } }">
    <span class="medal" aria-hidden="true">{{ initials(person) }}</span>
    <span class="text">
      <span class="name">{{ displayName(person, t('person.unknown')) }}</span>
      <span class="years">{{ lifespan(person) }}</span>
    </span>
    <span v-if="tag" class="tag">{{ tag }}</span>
  </RouterLink>
</template>

<style scoped>
.relative {
  --tint: var(--other);

  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  color: var(--text);
  text-decoration: none;

  &.sex-M { --tint: var(--male); }
  &.sex-F { --tint: var(--female); }
  &:hover { border-color: var(--tint); }
}

.medal {
  display: grid;
  flex: none;
  place-items: center;
  width: 36px;
  height: 36px;
  border: 1.5px solid var(--tint);
  border-radius: 50%;
  background: color-mix(in oklab, var(--tint) 14%, var(--surface));
  color: var(--tint);
  font-family: var(--font-title);
  font-size: 13px;
  font-weight: 600;
}

.text { display: flex; flex: 1; flex-direction: column; min-width: 0; }
.name { overflow: hidden; font-family: var(--font-title); font-size: 16px; font-weight: 600; white-space: nowrap; text-overflow: ellipsis; }
.years { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }

.tag {
  flex: none;
  padding: 0 8px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--muted);
  font-size: 12px;
}
</style>
