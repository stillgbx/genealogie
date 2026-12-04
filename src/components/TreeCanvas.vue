<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePanZoom } from '@/composables/usePanZoom'
import { displayName, formatDate, initials, lifespan } from '@/lib/format'
import { CARD_H, CARD_W, type TreeLayout } from '@/lib/layout'
import type { Tree } from '@/model/schema'

const props = defineProps<{ tree: Tree; layout: TreeLayout; selected?: string }>()
const { t, locale } = useI18n()

const viewport = ref<HTMLElement | null>(null)
const { x, y, k, dragging, zoomBy, fit, centerOn, shows } = usePanZoom(viewport)

const persons = computed(() => new Map(props.tree.persons.map((p) => [p.id, p])))
const unions = computed(() => new Map(props.tree.unions.map((u) => [u.id, u])))
const cards = computed(() => props.layout.persons.flatMap((n) => {
  const person = persons.value.get(n.id)
  return person ? [{ ...n, person, name: displayName(person, t('person.unknown')), years: lifespan(person), initials: initials(person) }] : []
}))
const markers = computed(() => props.layout.unions.map((n) => {
  const union = unions.value.get(n.id)
  const dated = union?.events.find((e) => e.date)
  const label = [t(`union.${union?.type ?? 'unknown'}`), dated?.date && formatDate(dated.date, locale.value, t)].filter(Boolean).join(', ')
  return { ...n, label }
}))

function fitAll() { fit(props.layout.width, props.layout.height) }
function focus(id: string | undefined, always = false) {
  const n = props.layout.persons.find((p) => p.id === id)
  if (!n) return false
  if (always || !shows(n.x, n.y, CARD_W, CARD_H)) centerOn(n.x + CARD_W / 2, n.y + CARD_H / 2, Math.max(k.value, 0.8))
  return true
}

// A new layout: the whole tree if it stays readable, otherwise the selected or root person up close.
watch(() => props.layout, async () => {
  await nextTick()
  fitAll()
  if (k.value < 0.55) focus(props.selected ?? props.tree.root ?? props.layout.persons[0]?.id, true)
}, { immediate: true })
watch(() => props.selected, (id) => focus(id))
</script>

<template>
  <div ref="viewport" class="viewport" :class="{ dragging }" tabindex="0" role="group" :aria-label="t('tree.label')">
    <div class="world" :style="{ transform: `translate(${x}px, ${y}px) scale(${k})`, width: `${layout.width}px`, height: `${layout.height}px` }">
      <svg class="edges" :width="layout.width" :height="layout.height" aria-hidden="true">
        <path v-for="e in layout.edges" :key="e.id" :d="e.d" :class="e.kind" />
      </svg>
      <span v-for="m in markers" :key="m.id" class="union" :class="{ ended: m.ended }" :style="{ left: `${m.x}px`, top: `${m.y}px` }" :title="m.label" />
      <RouterLink
        v-for="c in cards" :key="c.id" class="card" :class="[`sex-${c.person.sex ?? 'X'}`, { selected: c.id === selected }]"
        :to="{ name: 'person', params: { id: c.id } }" draggable="false"
        :aria-current="c.id === selected ? 'true' : undefined"
        :style="{ left: `${c.x}px`, top: `${c.y}px`, width: `${CARD_W}px`, height: `${CARD_H}px` }"
      >
        <span class="medal" aria-hidden="true">{{ c.initials }}</span>
        <span class="text">
          <span class="name">{{ c.name }}</span>
          <span class="years">{{ c.years }}</span>
        </span>
      </RouterLink>
    </div>
    <div class="controls">
      <button type="button" class="btn" :title="t('tree.zoomIn')" :aria-label="t('tree.zoomIn')" @click="zoomBy(1.25)">+</button>
      <button type="button" class="btn" :title="t('tree.zoomOut')" :aria-label="t('tree.zoomOut')" @click="zoomBy(0.8)">−</button>
      <button type="button" class="btn" :title="t('tree.fit')" :aria-label="t('tree.fit')" @click="fitAll">⤢</button>
    </div>
  </div>
</template>

<style scoped>
.viewport {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  cursor: grab;
  /* Pan and pinch are handled here, not by the browser. */
  touch-action: none;
  user-select: none;
  background-image: radial-gradient(var(--border) 1px, transparent 1px);
  background-size: 24px 24px;

  &.dragging { cursor: grabbing; }
  &:focus-visible { outline-offset: -2px; }
}

.world {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: 0 0;
}

.edges {
  position: absolute;
  inset: 0;
  overflow: visible;

  path {
    fill: none;
    stroke: var(--line);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .partner-ended, .child-other { stroke-dasharray: 5 4; }
}

.union {
  position: absolute;
  width: 12px;
  height: 12px;
  margin: -6px 0 0 -6px;
  border: 2px solid var(--line);
  border-radius: 50%;
  background: var(--line);

  &.ended { background: var(--bg); }
}

.card {
  --tint: var(--other);

  position: absolute;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 10px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  text-decoration: none;
  box-shadow: 0 1px 2px rgb(0 0 0 / 12%);
  -webkit-user-drag: none;

  &.sex-M { --tint: var(--male); }
  &.sex-F { --tint: var(--female); }
  &:hover { background: var(--surface-2); }
  &.selected { border-color: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
}

/* Initials today, the portrait once photos are attached. */
.medal {
  display: grid;
  flex: none;
  place-items: center;
  width: 38px;
  height: 38px;
  border: 1.5px solid var(--tint);
  border-radius: 50%;
  background: color-mix(in oklab, var(--tint) 16%, var(--surface));
  color: var(--tint);
  font-family: var(--font-title);
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.name, .years {
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}
.name { font-weight: 600; }
.years { color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }

.controls {
  position: absolute;
  right: 12px;
  bottom: 12px;
  display: flex;
  flex-direction: column;
  gap: 6px;
}
</style>
