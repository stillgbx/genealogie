<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useElementSize, useEventListener } from '@vueuse/core'
import BadgeIcon from '@/components/BadgeIcon.vue'
import LineageTool from '@/components/LineageTool.vue'
import { usePanZoom } from '@/composables/usePanZoom'
import { ageOf, displayName, formatAge, formatDate, initials, lifespan } from '@/lib/format'
import { badgesOf } from '@/lib/badges'
import { CARD_H, CARD_W, type TreeLayout } from '@/lib/layout'
import type { Stub } from '@/lib/prune'
import { type Side, sidesOf } from '@/lib/lineage'
import type { Person, Tree } from '@/model/schema'
import { usePruneStore } from '@/stores/prune'
import { useSettingsStore } from '@/stores/settings'
import { useViewStore } from '@/stores/view'

const props = defineProps<{ tree: Tree; layout: TreeLayout; selected?: string; stubs: Stub[] }>()
const { t, locale } = useI18n()
const view = useViewStore()
const prune = usePruneStore()
const settings = useSettingsStore()

const viewport = ref<HTMLElement | null>(null)
/**
 * The focus came from the mouse or a finger (a card clicked, the canvas grabbed): no focus ring
 * then, even once a key is pressed (Esc to deselect); Tab, the keyboard's way in, brings it back.
 */
const byPointer = ref(false)
useEventListener(viewport, 'pointerdown', () => { byPointer.value = true }, { capture: true })
useEventListener(viewport, 'keydown', (e: KeyboardEvent) => { if (e.key === 'Tab') byPointer.value = false })
const { x, y, k, dragging, zoomBy, fit, centerOn, shows } = usePanZoom(viewport)
const { width: vw, height: vh } = useElementSize(viewport)

// Only what is on screen, or next to it, is in the page: a large tree has hundreds of cards and
// links, and moving them all made panning slow. The area is counted in cells, so the lists change
// only when the view crosses one.
const CELL = 400
const area = computed(() => {
  const cell = (v: number) => Math.floor(v / CELL)
  return [cell(-x.value / k.value) - 1, cell(-y.value / k.value) - 1, cell((vw.value - x.value) / k.value) + 1, cell((vh.value - y.value) / k.value) + 1].join(',')
})
const inArea = computed(() => {
  const [l = 0, t = 0, r = 0, b = 0] = area.value.split(',').map(Number)
  return (x0: number, y0: number, x1 = x0, y1 = y0) => x1 >= l * CELL && x0 <= (r + 1) * CELL && y1 >= t * CELL && y0 <= (b + 1) * CELL
})
/** The box around each link, to tell whether it crosses the area. */
const boxes = computed(() => new Map(props.layout.edges.map((e) => {
  const n = e.d.match(/-?[\d.]+/g)?.map(Number) ?? []
  const xs = n.filter((_, i) => i % 2 === 0)
  const ys = n.filter((_, i) => i % 2 === 1)
  return [e.id, [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const]
})))
const onScreen = (id: string) => {
  const box = boxes.value.get(id)
  return !!box && inArea.value(...box)
}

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

const age = (person: Person) => {
  const a = ageOf(person)
  return a && formatAge(a, t)
}

const cards = computed(() => props.layout.persons.flatMap((n) => {
  const person = persons.value.get(n.id)
  return person ? [{
    ...n, person, side: sides.value?.persons.get(n.id), badges: badges(person),
    name: displayName(person, t('person.unknown')), years: lifespan(person), age: age(person), initials: initials(person),
  }] : []
}))
/** The child links the records do not all agree on (schema `uncertain`), as edge ids. */
const uncertain = computed(() => new Set(props.tree.unions.flatMap((u) => u.children.filter((c) => c.uncertain).map((c) => `${u.id}>${c.person}`))))
const edges = computed(() => props.layout.edges.map((e) => {
  const s = sides.value
  let side: Side | undefined
  // The union the person was born of: the father's link paternal, the mother's maternal, and the
  // person's own link both (not that of its brothers and sisters).
  if (s && e.union === s.birth) side = e.kind.startsWith('partner') ? s.persons.get(e.person) : e.person === subject.value ? 'both' : undefined
  // An edge of a side's union to one of the line: its partners and the child that carries the line
  // on (not the aunts and uncles).
  else if (s?.persons.has(e.person)) side = s.unions.get(e.union)
  return { ...e, side, uncertain: uncertain.value.has(e.id) }
}))
const markers = computed(() => props.layout.unions.map((n) => {
  const union = unions.value.get(n.id)
  const dated = union?.events.find((e) => e.date)
  const label = [t(`union.${union?.type ?? 'unknown'}`), dated?.date && formatDate(dated.date, locale.value, t)].filter(Boolean).join(', ')
  return { ...n, label }
}))

/** The point halfway along a path drawn as `M x y L x y …`. */
function midpoint(d: string): { x: number; y: number } {
  const n = d.match(/-?[\d.]+/g)?.map(Number) ?? []
  const pts = Array.from({ length: n.length >> 1 }, (_, i) => ({ x: n[2 * i]!, y: n[2 * i + 1]! }))
  const segs = pts.slice(1).map((p, i) => ({ a: pts[i]!, b: p, len: Math.hypot(p.x - pts[i]!.x, p.y - pts[i]!.y) }))
  let rest = segs.reduce((s, g) => s + g.len, 0) / 2
  for (const g of segs) {
    if (rest <= g.len && g.len) return { x: g.a.x + ((g.b.x - g.a.x) * rest) / g.len, y: g.a.y + ((g.b.y - g.a.y) * rest) / g.len }
    rest -= g.len
  }
  return pts[0] ?? { x: 0, y: 0 }
}

// Pruning: with the tool on, an eye halfway along each link hides what lies behind it; the trace of
// a cut (dots and a struck eye) shows it back, tool on or off.
const hot = ref<string | null>(null)
const nameOf = (id: string) => {
  const p = persons.value.get(id)
  return p ? displayName(p, t('person.unknown')) : t('person.unknown')
}
const eyes = computed(() => (prune.editing ? props.layout.edges.map((e) => {
  const others = unions.value.get(e.union)?.partners.filter((p) => p !== e.person) ?? []
  const label = e.kind.startsWith('child') ? t('prune.hideChild', { name: nameOf(e.person) })
    : others.length ? t('prune.hidePartner', { name: nameOf(e.person), other: others.map(nameOf).join(', ') })
      : t('prune.hideAlone', { name: nameOf(e.person) })
  return { id: e.id, cut: { person: e.person, union: e.union }, label, ...midpoint(e.d) }
}) : []))

const STUB = 30
const traces = computed(() => {
  const cardsAt = new Map(props.layout.persons.map((p) => [p.id, p]))
  const marks = new Map(props.layout.unions.map((u) => [u.id, u]))
  const right = settings.layoutDirection === 'right'
  const groups = new Map<string, { stub: Stub; x: number; y: number; dx: number; dy: number }[]>()
  for (const stub of props.stubs) {
    // Parents lie before (above, or to the left); a person's unions and a union's children after.
    const before = stub.at === 'person' ? stub.kind === 'child' : stub.kind === 'partner'
    const sign = before ? -1 : 1
    let x: number
    let y: number
    if (stub.at === 'person') {
      const c = cardsAt.get(stub.person)
      if (!c) continue
      // Off the middle, where the links still drawn leave the card.
      x = right ? c.x + (before ? 0 : CARD_W) : c.x + CARD_W * 0.75
      y = right ? c.y + CARD_H * 0.75 : c.y + (before ? 0 : CARD_H)
    } else {
      const u = marks.get(stub.union)
      if (!u) continue
      x = u.x
      y = u.y
    }
    const key = `${stub.at}:${stub.at === 'person' ? stub.person : stub.union}:${sign}`
    groups.set(key, [...(groups.get(key) ?? []), { stub, x, y, dx: right ? sign : 0, dy: right ? 0 : sign }])
  }
  // Several cuts on one side of a card or a marker: side by side.
  return [...groups.values()].flatMap((list) => list.map((g, i) => {
    const shift = (i - (list.length - 1) / 2) * 40
    const x0 = g.x + (g.dy ? shift : 0)
    const y0 = g.y + (g.dx ? shift : 0)
    const x1 = x0 + g.dx * STUB
    const y1 = y0 + g.dy * STUB
    const label = t('prune.restore', { n: g.stub.hidden }, g.stub.hidden)
    return { key: `${g.stub.person}>${g.stub.union}`, stub: g.stub, d: `M${x0} ${y0} L${x1} ${y1}`, x: x1, y: y1, label }
  }))
})

const shownCards = computed(() => cards.value.filter((c) => inArea.value(c.x, c.y, c.x + CARD_W, c.y + CARD_H)))
const shownEdges = computed(() => edges.value.filter((e) => onScreen(e.id)))
const shownMarkers = computed(() => markers.value.filter((m) => inArea.value(m.x, m.y)))
/** A question mark halfway along each link to confirm; the eyes of the pruning tool take its place. */
const doubts = computed(() => (prune.editing ? [] : edges.value.filter((e) => e.uncertain).map((e) => ({ id: e.id, label: t('tree.uncertainLink', { name: nameOf(e.person) }), ...midpoint(e.d) }))))
const shownDoubts = computed(() => doubts.value.filter((d) => onScreen(d.id)))
const shownEyes = computed(() => eyes.value.filter((e) => onScreen(e.id)))
const shownTraces = computed(() => traces.value.filter((t) => inArea.value(t.x, t.y)))

function fitAll() { fit(props.layout.width, props.layout.height) }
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
watch(() => props.layout, async (next, prev) => {
  await nextTick()
  // The same person still on the canvas (the hourglass laid out again around them): they stay
  // where they were on screen, and the rest moves around them.
  const before = prev?.persons.find((p) => p.id === props.selected)
  const after = next.persons.find((p) => p.id === props.selected)
  if (before && after && settings.layoutOrder === 'hourglass') {
    x.value -= (after.x - before.x) * k.value
    y.value -= (after.y - before.y) * k.value
    return
  }
  fitAll()
  if (k.value < 0.55) focus(props.selected ?? props.tree.root ?? props.layout.persons[0]?.id, true)
}, { immediate: true })
// After the render: the person's panel that opens with the selection is then in place.
watch(() => props.selected, async (id) => { await nextTick(); focus(id) })
watch(() => view.focus, (req) => { if (req) focus(req.id, true) })

/** The card the view starts from, and how it is named on the card: the selection, or the root when a tool works from it. */
const marked = computed(() => {
  if (props.selected) return { id: props.selected, label: t('tree.selected') }
  if (view.lineage) return { id: view.lineage, label: t('tree.reference') }
  if (view.sides && props.tree.root) return { id: props.tree.root, label: t('tree.reference') }
  return null
})
</script>

<template>
  <div class="tree-canvas">
    <div ref="viewport" class="viewport" :class="{ dragging, 'by-pointer': byPointer }" tabindex="0" role="group" :aria-label="t('tree.label')">
      <div class="world" :style="{ transform: `translate(${x}px, ${y}px) scale(${k})`, width: `${layout.width}px`, height: `${layout.height}px`, '--k': k }">
        <svg class="edges" :width="layout.width" :height="layout.height" aria-hidden="true">
          <path v-for="e in shownEdges" :key="e.id" :d="e.d" :class="[e.kind, e.side && `side-${e.side}`, { hot: e.id === hot, uncertain: e.uncertain }]" />
          <path v-for="s in shownTraces" :key="s.key" :d="s.d" class="trace" />
          <template v-if="prune.editing">
            <path v-for="e in shownEdges" :key="e.id" :d="e.d" class="hit" @pointerenter="hot = e.id" @pointerleave="hot = null" />
          </template>
        </svg>
        <span v-for="m in shownMarkers" :key="m.id" class="union" :class="{ ended: m.ended }" :style="{ left: `${m.x}px`, top: `${m.y}px` }" :title="m.label" />
        <RouterLink
          v-for="c in shownCards" :key="c.id" class="card" :class="[`sex-${c.person.sex ?? 'X'}`, c.side && `side-${c.side}`, { selected: c.id === selected, marked: c.id === marked?.id, unverified: prune.unverified.has(c.id) }]"
          :to="{ name: 'person', params: { id: c.id } }" draggable="false"
          :aria-current="c.id === selected ? 'true' : undefined"
          :style="{ left: `${c.x}px`, top: `${c.y}px`, width: `${CARD_W}px`, height: `${CARD_H}px` }"
        >
          <span v-if="c.id === marked?.id" class="mark">{{ marked.label }}</span>
          <span class="medal" aria-hidden="true">{{ c.initials }}</span>
          <span class="text">
            <span class="name">{{ c.name }}</span>
            <span class="years"><span class="span">{{ c.years }}</span><span v-if="c.age" class="age">{{ c.age }}</span></span>
          </span>
          <span v-if="c.badges.length" class="badges">
            <span v-for="b in c.badges" :key="b.type" class="badge" :class="[b.type, { cockade: b.type === 'died-for-france' }]" :title="b.title" role="img" :aria-label="b.title"><BadgeIcon :type="b.type" /><span v-if="b.events.length > 1" class="count" aria-hidden="true">{{ b.events.length }}</span></span>
          </span>
        </RouterLink>
        <span v-for="d in shownDoubts" :key="d.id" class="doubt" :style="{ left: `${d.x}px`, top: `${d.y}px` }" :title="d.label" role="img" :aria-label="d.label">?</span>
        <button
          v-for="e in shownEyes" :key="e.id" type="button" class="eye" :class="{ hot: e.id === hot }" :style="{ left: `${e.x}px`, top: `${e.y}px` }"
          :title="e.label" :aria-label="e.label" @click="prune.hide(e.cut)" @pointerenter="hot = e.id" @pointerleave="hot = null"
        >
          <svg class="eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" /><circle cx="12" cy="12" r="3" /></svg>
        </button>
        <button
          v-for="s in shownTraces" :key="s.key" type="button" class="restore" :style="{ left: `${s.x}px`, top: `${s.y}px` }"
          :title="s.label" :aria-label="s.label" @click="prune.restore(s.stub)"
        >
          <svg class="eye-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.6-7 10-7c2 0 3.7.7 5.1 1.6M22 12s-3.6 7-10 7c-2 0-3.7-.7-5.1-1.6" /><path d="M9.9 14.1a3 3 0 0 1 4.2-4.2" /><path d="M3 3l18 18" /></svg><span v-if="s.stub.hidden">+{{ s.stub.hidden }}</span>
        </button>
      </div>
      <div class="overlays">
        <p v-if="lineageName" class="chip">
          {{ t('tree.lineageOf', { name: lineageName }) }}
          <button type="button" class="link" @click="view.lineageOn = false">{{ t('tree.showAll') }}</button>
        </p>
        <p v-if="sides?.persons.size" class="legend" aria-hidden="true">
          <span class="side-paternal">{{ t('tree.paternal') }}</span>
          <span class="side-maternal">{{ t('tree.maternal') }}</span>
        </p>
      </div>
    </div>
    <div class="toolbar" role="toolbar" :aria-label="t('tree.tools')">
      <div class="toolbar-group">
        <button type="button" class="tool zoom" :title="t('tree.zoomOut')" :aria-label="t('tree.zoomOut')" @click="zoomBy(0.8)">−</button>
        <button type="button" class="tool zoom" :title="t('tree.zoomIn')" :aria-label="t('tree.zoomIn')" @click="zoomBy(1.25)">+</button>
        <button type="button" class="tool" :title="t('tree.fit')" @click="fitAll">
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></svg><span class="label">{{ t('tree.fitShort') }}</span>
        </button>
        <button type="button" class="tool" :title="t('tree.center')" :disabled="!subject" @click="focus(subject, true)">
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg><span class="label">{{ t('tree.centerShort') }}</span>
        </button>
      </div>
      <div class="toolbar-group">
        <button type="button" class="tool" :aria-pressed="prune.editing" :title="t('tree.prune')" @click="prune.editing = !prune.editing">
          <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.pruneShort') }}</span><span class="label-tiny">{{ t('tree.pruneTiny') }}</span>
        </button>
        <button type="button" class="tool" :aria-pressed="view.unverified" :title="t('tree.unverified')" @click="view.unverified = !view.unverified">
          <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.unverifiedShort') }}</span><span class="label-tiny">{{ t('tree.unverifiedTiny') }}</span>
        </button>
        <button type="button" class="tool" :aria-pressed="view.sides" :title="t('tree.sides')" @click="view.sides = !view.sides">
          <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.sidesShort') }}</span><span class="label-tiny">{{ t('tree.sidesTiny') }}</span>
        </button>
      </div>
      <LineageTool :disabled="!subject" />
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
  &.by-pointer:focus-visible, &.by-pointer :focus-visible { outline: none; }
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
  .uncertain { stroke-dasharray: 1 4; stroke-linecap: round; }
  .side-paternal, .side-maternal, .side-both { stroke-width: 3; }
  .side-paternal { stroke: var(--paternal); }
  .side-maternal { stroke: var(--maternal); }
  .side-both { stroke: var(--both-sides); }
  .hot { stroke: var(--accent); stroke-width: 3; }
  .trace { stroke: var(--muted); stroke-width: 1.5; stroke-dasharray: 2 4; stroke-linecap: round; }
  /* A wide invisible band along each link: easier to point at than the line. */
  .hit { stroke: transparent; stroke-width: 14; pointer-events: stroke; cursor: pointer; }
}

/* The eye of a link (tool on) and the trace of a cut: as large on screen whatever the zoom. */
.eye, .restore {
  position: absolute;
  z-index: 2;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  height: 24px;
  padding: 0 5px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  translate: -50% -50%;
  scale: max(1, calc(0.8 / var(--k)));
  box-shadow: 0 1px 2px rgb(0 0 0 / 15%);

  &:hover, &:focus-visible { color: var(--accent); border-color: var(--accent); }
}
.eye {
  opacity: 0;
  transition: opacity 0.12s;

  &.hot, &:hover, &:focus-visible { opacity: 1; }
  /* No hover on a touch screen: every eye shows while the tool is on. */
  @media (hover: none) { opacity: 1; }
}
.restore { border-style: dashed; }
/* The mark of a link to confirm: not a button, it only says so (its tooltip names the child). */
.doubt {
  position: absolute;
  z-index: 1;
  display: grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border: 1px solid var(--accent);
  border-radius: 50%;
  background: color-mix(in oklab, var(--accent) 12%, var(--surface));
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  translate: -50% -50%;
  scale: max(1, calc(0.8 / var(--k)));
}
.eye-icon {
  width: 15px;
  height: 15px;
  fill: none;
  stroke: currentcolor;
  stroke-width: 2;
  stroke-linecap: round;
  stroke-linejoin: round;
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
  /* Known only from other people's trees: a dashed outline, at a glance. */
  &.unverified { border-style: dashed; border-color: var(--muted); }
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
  &.convict { color: var(--text); }
}
/* How many of one kind (two decorations, say), on the badge's corner. */
.badge { position: relative; }
.count {
  position: absolute;
  right: -5px;
  bottom: -4px;
  min-width: 13px;
  padding: 0 3px;
  border-radius: 7px;
  background: var(--text);
  color: var(--surface);
  font-size: 9px;
  font-weight: 700;
  line-height: 13px;
  text-align: center;
}

.text {
  display: flex;
  flex: 1;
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
/* The years on the left, the age pushed to the right of the same line. */
.years { display: flex; gap: 8px; }
.span { overflow: hidden; text-overflow: ellipsis; }
.age { flex: none; margin-left: auto; }


/* The notes over the top left corner of the tree, one under the other. */
.overlays {
  position: absolute;
  top: 12px;
  left: 12px;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  max-width: calc(100% - 24px);
  pointer-events: none;

  > * { pointer-events: auto; }
}

.chip, .legend {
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
