<script setup lang="ts">
import { computed, nextTick, ref, shallowRef, watch } from 'vue'
import { useElementSize } from '@vueuse/core'
import { geoMercator, geoPath } from 'd3-geo'
import type { FeatureCollection } from 'geojson'
import { useI18n } from 'vue-i18n'
import { usePanZoom } from '@/composables/usePanZoom'
import KindSign from '@/components/KindSign.vue'
import { loadWorld, type EventKind } from '@/lib/geo'

// A map of places, drawn with the colours of the theme: the countries in SVG, the places as an
// HTML layer of buttons over it. Interactive (pan, zoom, pick) or a still thumbnail.

export interface MapPoint {
  key: string
  lat: number
  lon: number
  /** Accessible name, and the label shown beside an active point. */
  label: string
  /** The signs inside the point (° †), for the thumbnail. */
  kinds?: EventKind[]
  /** Number of events there: the size of the point. */
  weight?: number
  tone?: 'normal' | 'active' | 'muted'
}

const props = withDefaults(defineProps<{
  points: MapPoint[]
  /** Keys joined by a line, in order (the stages of a life). */
  route?: string[]
  /** Keys to frame; all the points when empty. */
  frame?: string[]
  interactive?: boolean
}>(), { route: () => [], frame: () => [], interactive: false })
const emit = defineEmits<{ pick: [key: string] }>()
const { t } = useI18n()

const viewport = ref<HTMLElement | null>(null)
const { width, height } = useElementSize(viewport)
const panZoom = usePanZoom(props.interactive ? viewport : ref(null), { min: 0.5, max: 60 })
const { x, y, k, dragging, zoomBy } = panZoom

const world = shallowRef<FeatureCollection | null>(null)
void loadWorld().then((w) => { world.value = w })

/** France, when nothing is located yet. */
const DEFAULT_BOX: [[number, number], [number, number]] = [[-5, 42], [9, 51]]
/** The smallest span shown around the points, in degrees: one village alone is not a whole screen. */
const MIN_SPAN = 1.6

// The projection is fitted once to all the points (and to the size of the map); framing a subset
// afterwards is a pan and zoom of the drawing, not a new projection.
const projection = computed(() => {
  const lons = props.points.map((p) => p.lon)
  const lats = props.points.map((p) => p.lat)
  let [[w, s], [e, n]] = lons.length ? [[Math.min(...lons), Math.min(...lats)], [Math.max(...lons), Math.max(...lats)]] : DEFAULT_BOX
  const grow = (lo: number, hi: number) => (hi - lo < MIN_SPAN ? [(lo + hi - MIN_SPAN) / 2, (lo + hi + MIN_SPAN) / 2] : [lo, hi])
  ;[w, e] = grow(w, e) as [number, number]
  ;[s, n] = grow(s, n) as [number, number]
  // Room for the labels beside the points of the thumbnail.
  const [padX, padY] = props.interactive ? [60, 60] : [115, 30]
  const box = { type: 'MultiPoint' as const, coordinates: [[w, s], [e, n], [w, n], [e, s]] }
  return geoMercator().fitExtent([[padX, padY], [Math.max(width.value - padX, padX + 1), Math.max(height.value - padY, padY + 1)]], box)
})

const countries = computed(() => {
  if (!world.value || !width.value) return []
  const path = geoPath(projection.value)
  return world.value.features.map((f, i) => ({ id: String(f.id ?? i), d: path(f) ?? '' }))
})

const projected = computed(() => props.points.flatMap((p) => {
  const at = projection.value([p.lon, p.lat])
  return at ? [{ ...p, px: at[0], py: at[1] }] : []
}))
/** On screen, after pan and zoom; the points keep their size whatever the zoom. */
const screen = computed(() => projected.value.map((p) => ({
  ...p,
  sx: p.px * k.value + x.value,
  sy: p.py * k.value + y.value,
  size: Math.round(14 + Math.min(16, Math.sqrt(p.weight ?? 1) * 4)),
})))
const routeLine = computed(() => {
  const at = new Map(screen.value.map((p) => [p.key, p]))
  return props.route.flatMap((key) => {
    const p = at.get(key)
    return p ? [`${p.sx},${p.sy}`] : []
  }).join(' ')
})

/** Frames the given points, or all of them. */
function frameOn(keys: string[]) {
  const pts = projected.value.filter((p) => !keys.length || keys.includes(p.key))
  if (!pts.length || !props.interactive) return
  const xs = pts.map((p) => p.px)
  const ys = pts.map((p) => p.py)
  const left = Math.min(...xs)
  const top = Math.min(...ys)
  panZoom.fitBox(left, top, Math.max(...xs) - left, Math.max(...ys) - top, 8, 80)
}
function reset() {
  x.value = 0
  y.value = 0
  k.value = 1
}
watch([projection, () => props.frame.join()], async () => {
  await nextTick()
  if (props.frame.length) frameOn(props.frame)
  else reset()
}, { immediate: true })

defineExpose({ zoomBy, reset, frameOn })
</script>

<template>
  <div ref="viewport" class="map" :class="{ interactive, dragging }" :tabindex="interactive ? 0 : undefined" role="group" :aria-label="t('map.label')">
    <svg class="land" :width="width" :height="height" aria-hidden="true">
      <g :transform="`translate(${x} ${y}) scale(${k})`">
        <path v-for="c in countries" :key="c.id" :d="c.d" />
      </g>
      <polyline v-if="routeLine" class="route" :points="routeLine" />
    </svg>
    <template v-for="p in screen" :key="p.key">
      <button
        v-if="interactive" type="button" class="point" :class="p.tone ?? 'normal'"
        :style="{ left: `${p.sx}px`, top: `${p.sy}px`, width: `${p.size}px`, height: `${p.size}px` }"
        :title="p.label" :aria-label="p.label" @click="emit('pick', p.key)"
      ><span><KindSign v-for="kind in p.kinds" :key="kind" :kind="kind" /></span></button>
      <span
        v-else class="point" :class="p.tone ?? 'normal'" role="img" :aria-label="p.label" :title="p.label"
        :style="{ left: `${p.sx}px`, top: `${p.sy}px`, width: `${p.size + 6}px`, height: `${p.size + 6}px` }"
      ><span><KindSign v-for="kind in p.kinds" :key="kind" :kind="kind" /></span></span>
      <span
        v-if="p.tone === 'active' || !interactive" class="label" :class="{ before: p.sx < width / 2 }"
        :style="{ left: `${p.sx}px`, top: `${p.sy}px` }" aria-hidden="true"
      >{{ p.label }}</span>
    </template>
  </div>
</template>

<style scoped>
.map {
  position: relative;
  overflow: clip;
  border-radius: var(--radius);
  background-color: var(--bg);
  background-image: radial-gradient(var(--border) 1px, transparent 1px);
  background-size: 18px 18px;
  user-select: none;

  &.interactive { cursor: grab; touch-action: none; }
  &.dragging { cursor: grabbing; }
  &:focus-visible { outline-offset: -2px; }
}

.land {
  position: absolute;
  inset: 0;

  path {
    fill: var(--surface-2);
    stroke: var(--border);
    stroke-width: 1;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
  }
}

.route {
  fill: none;
  stroke: var(--accent);
  stroke-width: 2;
  stroke-dasharray: 6 5;
  stroke-linejoin: round;
}

.point {
  position: absolute;
  display: grid;
  place-items: center;
  padding: 0;
  translate: -50% -50%;
  border: 2px solid var(--surface);
  border-radius: 50%;
  background: var(--line);
  color: var(--surface);
  font-family: var(--font-title);
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 1px 4px rgb(0 0 0 / 35%);

  &.active { z-index: 2; background: var(--accent); color: var(--accent-text); }
  &.muted { opacity: 0.4; }
}
button.point:hover { z-index: 3; background: var(--accent); }

.label {
  position: absolute;
  z-index: 2;
  translate: 14px -50%;
  padding: 1px 7px;
  border-radius: 6px;
  background: color-mix(in oklab, var(--surface) 88%, transparent);
  color: var(--text);
  font-size: 12.5px;
  font-weight: 600;
  white-space: nowrap;
  pointer-events: none;

  /* Left half of the map: the label goes on the left of its point, away from the others. */
  &.before { translate: calc(-100% - 14px) -50%; }
}
</style>
