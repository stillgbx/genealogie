<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { usePanZoom } from '@/composables/usePanZoom'
import { displayName, formatDate, initials, lifespan } from '@/lib/format'
import { badgesOf } from '@/lib/badges'
import { CARD_H, CARD_W, type TreeLayout } from '@/lib/layout'
import { type Side, sidesOf } from '@/lib/lineage'
import type { Person, Tree } from '@/model/schema'
import { useViewStore } from '@/stores/view'

const props = defineProps<{ tree: Tree; layout: TreeLayout; selected?: string }>()
const { t, locale } = useI18n()
const view = useViewStore()

const viewport = ref<HTMLElement | null>(null)
const { x, y, k, dragging, zoomBy, fit, centerOn, shows } = usePanZoom(viewport)

const persons = computed(() => new Map(props.tree.persons.map((p) => [p.id, p])))
const unions = computed(() => new Map(props.tree.unions.map((u) => [u.id, u])))
/** The person the view is about: the one selected, else the root of the tree. */
const subject = computed(() => props.selected ?? props.tree.root)
const sides = computed(() => (view.sides && subject.value ? sidesOf(props.tree, subject.value) : null))
const lineageName = computed(() => {
  const p = view.lineage ? persons.value.get(view.lineage) : undefined
  return p && displayName(p, t('person.unknown'))
})

/** The distinctions of a card, one badge per kind, its tooltip listing them. */
function badges(person: Person) {
  return badgesOf(person).map((b) => ({
    ...b,
    title: b.events.map((e) => [t(`event.${b.type}`), e.detail, e.date && formatDate(e.date, locale.value, t)].filter(Boolean).join(' · ')).join('\n'),
  }))
}

const cards = computed(() => props.layout.persons.flatMap((n) => {
  const person = persons.value.get(n.id)
  return person ? [{
    ...n, person, side: sides.value?.persons.get(n.id), badges: badges(person),
    name: displayName(person, t('person.unknown')), years: lifespan(person), initials: initials(person),
  }] : []
}))
const edges = computed(() => props.layout.edges.map((e) => {
  const s = sides.value
  let side: Side | undefined
  // The union the person was born of: the father's link paternal, the mother's maternal, and the
  // person's own link both (not that of its brothers and sisters).
  if (s && e.union === s.birth) side = e.kind.startsWith('partner') ? s.persons.get(e.person) : e.person === subject.value ? 'both' : undefined
  // An edge of a side's union to one of the line: its partners and the child that carries the line
  // on (not the aunts and uncles).
  else if (s?.persons.has(e.person)) side = s.unions.get(e.union)
  return { ...e, side }
}))
const markers = computed(() => props.layout.unions.map((n) => {
  const union = unions.value.get(n.id)
  const dated = union?.events.find((e) => e.date)
  const label = [t(`union.${union?.type ?? 'unknown'}`), dated?.date && formatDate(dated.date, locale.value, t)].filter(Boolean).join(', ')
  return { ...n, label }
}))

function fitAll() { fit(props.layout.width, props.layout.height) }
function toggleLineage() { view.lineage = view.lineage ? null : (subject.value ?? null) }
/** The bottom of the canvas hidden by a panel laid over it (the person's, on a small screen); 0 beside it. */
function covered(): number {
  const panel = document.querySelector('[data-covers-canvas]')
  if (!viewport.value || !panel) return 0
  const a = viewport.value.getBoundingClientRect()
  const b = panel.getBoundingClientRect()
  return b.left < a.right && b.right > a.left && b.top > a.top && b.top < a.bottom ? a.bottom - b.top : 0
}
function focus(id: string | undefined, always = false) {
  const n = props.layout.persons.find((p) => p.id === id)
  if (!n) return false
  const hidden = covered()
  if (always || !shows(n.x, n.y, CARD_W, CARD_H, hidden)) centerOn(n.x + CARD_W / 2, n.y + CARD_H / 2, Math.max(k.value, 0.8), hidden)
  return true
}

// A new layout: the whole tree if it stays readable, otherwise the selected or root person up close.
watch(() => props.layout, async () => {
  await nextTick()
  fitAll()
  if (k.value < 0.55) focus(props.selected ?? props.tree.root ?? props.layout.persons[0]?.id, true)
}, { immediate: true })
// After the render: the person's panel that opens with the selection is then in place.
watch(() => props.selected, async (id) => { await nextTick(); focus(id) })
watch(() => view.focus, (req) => { if (req) focus(req.id, true) })

/** The card the view starts from, and how it is named on the card: the selection, or the root when a tool works from it. */
const marked = computed(() => {
  if (props.selected) return { id: props.selected, label: t('tree.selected') }
  if ((view.sides || view.lineage) && props.tree.root) return { id: props.tree.root, label: t('tree.reference') }
  return null
})
</script>

<template>
  <div class="tree-canvas">
    <div ref="viewport" class="viewport" :class="{ dragging }" tabindex="0" role="group" :aria-label="t('tree.label')">
      <div class="world" :style="{ transform: `translate(${x}px, ${y}px) scale(${k})`, width: `${layout.width}px`, height: `${layout.height}px` }">
        <svg class="edges" :width="layout.width" :height="layout.height" aria-hidden="true">
          <path v-for="e in edges" :key="e.id" :d="e.d" :class="[e.kind, e.side && `side-${e.side}`]" />
        </svg>
        <span v-for="m in markers" :key="m.id" class="union" :class="{ ended: m.ended }" :style="{ left: `${m.x}px`, top: `${m.y}px` }" :title="m.label" />
        <RouterLink
          v-for="c in cards" :key="c.id" class="card" :class="[`sex-${c.person.sex ?? 'X'}`, c.side && `side-${c.side}`, { selected: c.id === selected, marked: c.id === marked?.id }]"
          :to="{ name: 'person', params: { id: c.id } }" draggable="false"
          :aria-current="c.id === selected ? 'true' : undefined"
          :style="{ left: `${c.x}px`, top: `${c.y}px`, width: `${CARD_W}px`, height: `${CARD_H}px` }"
        >
          <span v-if="c.id === marked?.id" class="mark">{{ marked.label }}</span>
          <span class="medal" aria-hidden="true">{{ c.initials }}</span>
          <span class="text">
            <span class="name">{{ c.name }}</span>
            <span class="years">{{ c.years }}</span>
          </span>
          <span v-if="c.badges.length" class="badges">
            <span v-for="b in c.badges" :key="b.type" class="badge" :class="[b.type, { cockade: b.type === 'died-for-france' }]" :title="b.title" role="img" :aria-label="b.title">{{ b.icon }}</span>
          </span>
        </RouterLink>
      </div>
      <p v-if="lineageName" class="chip">
        {{ t('tree.lineageOf', { name: lineageName }) }}
        <button type="button" class="link" @click="view.lineage = null">{{ t('tree.showAll') }}</button>
      </p>
      <p v-if="sides?.persons.size" class="legend" aria-hidden="true">
        <span class="side-paternal">{{ t('tree.paternal') }}</span>
        <span class="side-maternal">{{ t('tree.maternal') }}</span>
      </p>
    </div>
    <div class="toolbar" role="toolbar" :aria-label="t('tree.tools')">
      <div class="toolbar-group">
        <button type="button" class="tool" :title="t('tree.zoomOut')" :aria-label="t('tree.zoomOut')" @click="zoomBy(0.8)">−</button>
        <button type="button" class="tool" :title="t('tree.zoomIn')" :aria-label="t('tree.zoomIn')" @click="zoomBy(1.25)">+</button>
        <button type="button" class="tool" :title="t('tree.fit')" @click="fitAll">
          <span class="icon" aria-hidden="true">⤢</span><span class="label">{{ t('tree.fitShort') }}</span>
        </button>
        <button type="button" class="tool" :title="t('tree.center')" :disabled="!subject" @click="focus(subject, true)">
          <span class="icon" aria-hidden="true">⌖</span><span class="label">{{ t('tree.centerShort') }}</span>
        </button>
      </div>
      <div class="toolbar-group">
        <button
          type="button" class="tool" :aria-pressed="!!view.lineage" :disabled="!view.lineage && !subject"
          :title="t('tree.lineage')" @click="toggleLineage"
        >
          <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.lineageShort') }}</span><span class="label-tiny">{{ t('tree.lineageTiny') }}</span>
        </button>
        <button type="button" class="tool" :aria-pressed="view.sides" :title="t('tree.sides')" @click="view.sides = !view.sides">
          <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.sidesShort') }}</span><span class="label-tiny">{{ t('tree.sidesTiny') }}</span>
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* The pan area and, beside it, the toolbar: over it on a large screen, docked below on a small one. */
.tree-canvas {
  position: relative;
  display: flex;
  flex: 1;
  flex-direction: column;
  min-width: 0;
}

.viewport {
  position: relative;
  flex: 1;
  min-height: 0;
  /* clip, not hidden: focusing a card half out of view must not scroll the viewport itself. */
  overflow: clip;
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
  .side-paternal, .side-maternal, .side-both { stroke-width: 3; }
  .side-paternal { stroke: var(--paternal); }
  .side-maternal { stroke: var(--maternal); }
  .side-both { stroke: var(--both-sides); }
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
  &.side-paternal, &.side-maternal, &.side-both {
    border-width: 2px;
    border-color: var(--side);
    background: color-mix(in oklab, var(--side) 10%, var(--surface));
  }
  &.side-paternal { --side: var(--paternal); }
  &.side-maternal { --side: var(--maternal); }
  &.side-both { --side: var(--both-sides); }
  /* The card the view starts from: ringed, lifted, named, whatever the side colours. */
  &.marked {
    z-index: 1;
    border: 2px solid var(--accent);
    box-shadow: 0 0 0 5px color-mix(in oklab, var(--accent) 28%, transparent), 0 8px 22px rgb(0 0 0 / 30%);
  }
  &.selected { background: color-mix(in oklab, var(--accent) 14%, var(--surface)); }
}

.mark {
  position: absolute;
  top: -10px;
  left: 10px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--accent);
  color: var(--accent-text);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.06em;
  line-height: 18px;
  text-transform: uppercase;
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

.badges {
  position: absolute;
  top: -9px;
  right: 8px;
  display: flex;
  gap: 3px;
}
.badge {
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid var(--border);
  border-radius: 50%;
  background-color: var(--surface);
  font-size: 11px;
  line-height: 1;
  cursor: help;

  &.ward { color: var(--accent); }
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


.chip, .legend {
  position: absolute;
  top: 12px;
  left: 12px;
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
}
.chip + .legend { top: 52px; }
.link { padding: 0; border: 0; background: none; color: var(--accent); text-decoration: underline; }

.legend span {
  display: inline-flex;
  align-items: center;
  gap: 6px;

  &::before { width: 18px; height: 4px; border-radius: 2px; background: var(--side); content: ''; }
}
.legend .side-paternal { --side: var(--paternal); }
.legend .side-maternal { --side: var(--maternal); }
</style>
