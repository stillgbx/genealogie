<script setup lang="ts">
import { computed, reactive, ref, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AppIcon from '@/components/AppIcon.vue'
import KindSign from '@/components/KindSign.vue'
import LineageTool from '@/components/LineageTool.vue'
import PlaceMap, { type MapPoint } from '@/components/PlaceMap.vue'
import { displayName, formatPlace } from '@/lib/format'
import { kindOf, placesOf, placesOfPerson, type EventKind } from '@/lib/geo'
import type { Tree } from '@/model/schema'
import { useViewStore } from '@/stores/view'

// The tree as places: every place where something happened, the selected person's in the accent
// colour and joined in the order of their life, the others dimmed. A place opens the list of the
// people and events there.

const props = defineProps<{ tree: Tree; selected?: string }>()
const { t } = useI18n()
const router = useRouter()
const view = useViewStore()
const map = useTemplateRef<InstanceType<typeof PlaceMap>>('map')

const KINDS: EventKind[] = ['birth', 'death', 'union', 'other']
const shownKinds = reactive(new Set<EventKind>(KINDS))
function toggleKind(kind: EventKind) {
  if (shownKinds.has(kind)) shownKinds.delete(kind)
  else shownKinds.add(kind)
}

const all = computed(() => placesOf(props.tree))
const stops = computed(() => all.value.stops
  .map((s) => ({ ...s, visits: s.visits.filter((v) => shownKinds.has(kindOf(v.type))) }))
  .filter((s) => s.visits.length))
const mine = computed(() => (props.selected ? placesOfPerson(props.tree, props.selected).filter((s) => s.visits.some((v) => shownKinds.has(kindOf(v.type)))) : []))
const mineKeys = computed(() => new Set(mine.value.map((s) => s.key)))

const points = computed<MapPoint[]>(() => stops.value.map((s) => ({
  key: s.key,
  lat: s.place.lat,
  lon: s.place.lon,
  label: s.place.name,
  weight: s.visits.length,
  tone: !props.selected ? 'normal' : mineKeys.value.has(s.key) ? 'active' : 'muted',
})))
const route = computed(() => (mine.value.length > 1 ? mine.value.map((s) => s.key) : []))

/** The points to frame: the selected person's places once asked (selection, "centre here"), else all. */
const frame = ref<string[]>([])
const frameMine = () => { frame.value = mine.value.map((s) => s.key) }
watch(() => props.selected, frameMine, { immediate: true })
watch(() => view.focus, (req) => {
  if (req?.id !== props.selected) return
  frame.value = []
  frameMine()
  map.value?.frameOn(frame.value)
})
function showAll() {
  frame.value = []
  map.value?.reset()
}

/** The place opened from the map, with its people. */
const openKey = ref<string | null>(null)
const open = computed(() => stops.value.find((s) => s.key === openKey.value))
const openPeople = computed(() => {
  const byPerson = new Map<string, { id: string; name: string; events: string[] }>()
  for (const v of open.value?.visits ?? []) {
    const entry = byPerson.get(v.person.id) ?? { id: v.person.id, name: displayName(v.person, t('person.unknown')), events: [] }
    entry.events.push([t(`event.${v.type}`), v.date?.value.slice(0, 4)].filter(Boolean).join(' '))
    byPerson.set(v.person.id, entry)
  }
  return [...byPerson.values()].sort((a, b) => a.name.localeCompare(b.name))
})
function pick(id: string) {
  void router.push({ name: 'person', params: { id } })
}

const subject = computed(() => props.selected ?? props.tree.root)
</script>

<template>
  <div class="places-view">
    <PlaceMap ref="map" class="map" :points="points" :route="route" :frame="frame" interactive @pick="openKey = $event" />

    <p v-if="!all.stops.length" class="empty">{{ t('map.empty') }}</p>
    <p v-else-if="all.unlocated" class="chip">{{ t('map.unlocated', all.unlocated) }}</p>

    <section v-if="open" class="place-card" :class="{ 'under-open': selected && !view.panel }" :aria-label="open.place.name">
      <header>
        <div>
          <h2>{{ open.place.name }}</h2>
          <p class="muted">{{ formatPlace(open.place) }} · {{ t('map.events', open.visits.length) }}</p>
        </div>
        <button type="button" class="btn" :aria-label="t('person.close')" :title="t('person.close')" @click="openKey = null"><AppIcon name="close" /></button>
      </header>
      <ul>
        <li v-for="p in openPeople" :key="p.id">
          <button type="button" :class="{ current: p.id === selected }" @click="pick(p.id)">
            <span class="name">{{ p.name }}</span>
            <span class="muted">{{ p.events.join(', ') }}</span>
          </button>
        </li>
      </ul>
    </section>

    <div class="toolbar" role="toolbar" :aria-label="t('map.tools')">
      <div class="toolbar-group">
        <button type="button" class="tool zoom" :title="t('tree.zoomOut')" :aria-label="t('tree.zoomOut')" @click="map?.zoomBy(0.8)">−</button>
        <button type="button" class="tool zoom" :title="t('tree.zoomIn')" :aria-label="t('tree.zoomIn')" @click="map?.zoomBy(1.25)">+</button>
        <button type="button" class="tool" :title="t('map.fit')" @click="showAll">
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7" /></svg><span class="label">{{ t('tree.fitShort') }}</span>
        </button>
        <button type="button" class="tool" :title="t('map.center')" :disabled="!mine.length" @click="frameMine(); map?.frameOn(frame)">
          <svg class="glyph" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="6" /><path d="M12 2v4M12 18v4M2 12h4M18 12h4" /></svg><span class="label">{{ t('tree.centerShort') }}</span>
        </button>
      </div>
      <div class="toolbar-group">
        <button
          v-for="kind in KINDS" :key="kind" type="button" class="tool kind" :aria-pressed="shownKinds.has(kind)"
          :title="t(`map.kind.${kind}`)" @click="toggleKind(kind)"
        >
          <span class="icon" aria-hidden="true"><KindSign :kind="kind" /></span><span class="label">{{ t(`map.kind.${kind}`) }}</span>
        </button>
      </div>
      <LineageTool :disabled="!subject" />
    </div>
  </div>
</template>

<style scoped>
.places-view {
  position: relative;
  display: flex;
  flex: 1;
  min-width: 0;
}
.map { flex: 1; min-height: 0; border-radius: 0; }

.chip, .empty {
  position: absolute;
  top: 12px;
  left: 12px;
  margin: 0;
  padding: 4px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--muted);
  font-size: 13px;
  box-shadow: 0 1px 3px rgb(0 0 0 / 15%);
}
.empty { right: 12px; border-radius: var(--radius); color: var(--text); text-align: center; }

.place-card {
  position: absolute;
  z-index: 5;
  top: 12px;
  /* Below the button that reopens the person's panel (views/TreeView.vue). */
  &.under-open { top: 60px; }
  right: 12px;
  width: min(320px, calc(100% - 24px));
  max-height: calc(100% - 100px);
  overflow-y: auto;
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  box-shadow: 0 8px 24px rgb(0 0 0 / 30%);

  header { display: flex; align-items: flex-start; justify-content: space-between; gap: 10px; }
  header .btn { flex: none; }
  h2 { margin: 0; font-family: var(--font-title); font-size: 20px; }
  ul { display: grid; gap: 4px; margin: 12px 0 0; padding: 0; list-style: none; }
  li button {
    display: grid;
    width: 100%;
    padding: 6px 10px;
    border: 1px solid transparent;
    border-radius: 8px;
    background: var(--surface-2);
    text-align: left;

    &:hover { border-color: var(--accent); }
    &.current { border-color: var(--accent); }
  }
  .name { font-weight: 600; }
}
.muted { color: var(--muted); font-size: 13px; }

/* The toolbar itself is shared with the tree (styles/app.css). A filter that is off stays grey. */
.kind[aria-pressed='false'] { color: var(--muted); }

/* The toolbar docks below the map (styles/app.css). */
@media (width < 760px), (height < 500px) {
  .places-view { flex-direction: column; }
}
</style>
