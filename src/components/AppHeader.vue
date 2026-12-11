<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { useFullscreen } from '@vueuse/core'
import { LOCALE_LABELS, LOCALES } from '@/i18n'
import { displayName, lifespan } from '@/lib/format'
import { LAYOUT_DIRECTIONS, LAYOUT_ORDERS } from '@/lib/layout'
import { clearLayouts } from '@/lib/layoutCache'
import { quartiers } from '@/lib/lineage'
import { searchPersons } from '@/lib/search'
import { treeStats } from '@/lib/stats'
import { useSettingsStore } from '@/stores/settings'
import { usePrefsStore } from '@/stores/prefs'
import { usePruneStore } from '@/stores/prune'
import { useViewStore } from '@/stores/view'
import { useTreeStore } from '@/stores/tree'
import { APPEARANCES, THEMES } from '@/themes'
import AppIcon from './AppIcon.vue'
import ServerVersion from './ServerVersion.vue'

const { t } = useI18n()
const router = useRouter()
const route = useRoute()
const settings = useSettingsStore()
const store = useTreeStore()
const view = useViewStore()
const prune = usePruneStore()
const prefs = usePrefsStore()

/** Signing out also empties what this browser keeps of the tree (layouts, pruned links). */
async function signOut(e: Event) {
  const form = e.target as HTMLFormElement
  prefs.forget()
  await clearLayouts().catch(() => undefined)
  form.submit()
}

/** The file's title (one for every reader: the tree gathers many families), else the app's name. */
const title = computed(() => store.tree?.title || t('app.title'))
/**
 * The families of the person the view is about, as the paternal and maternal sides are: the one
 * selected, else the reader's reference person. The surnames of their grandparents.
 */
const families = computed(() => {
  const tree = store.tree
  const selected = typeof route.params.id === 'string' ? route.params.id : undefined
  const subject = (selected && store.persons.get(selected)) || (tree?.root && store.persons.get(tree.root))
  return tree && subject ? { names: quartiers(tree, subject.id), of: displayName(subject, '') } : null
})
/** Persons, generations and the span of years, under the title. */
const stats = computed(() => {
  if (!store.tree) return []
  const s = treeStats(store.tree)
  // What is drawn out of what the file holds, once filters, cuts or the direct line leave some out.
  const d = prune.shown ? treeStats(prune.shown) : s
  return [
    d.persons < s.persons ? t('app.personsShown', { shown: d.persons, n: s.persons }, s.persons) : t('app.persons', s.persons),
    !s.generations ? '' : d.generations < s.generations
      ? t('app.generationsShown', { shown: d.generations, n: s.generations }, s.generations)
      : t('app.generations', s.generations),
    // The span of what is drawn.
    d.years ? (d.years.from === d.years.to ? String(d.years.from) : `${d.years.from} – ${d.years.to}`) : '',
  ].filter(Boolean)
})

// The whole page in full screen, on demand: an installed app is not on every device. Not offered
// where the browser cannot (an iPhone's Safari).
const { isSupported: canFullscreen, isFullscreen, toggle: toggleFullscreen } = useFullscreen()

const query = ref('')
// Neither the hidden persons nor those the reader pruned.
const results = computed(() => (prune.pruned ? searchPersons(prune.pruned.tree.persons, query.value).slice(0, 8) : []))
/** The signed-in account, when the app is served by the home server (server/); none in dev. */
const account = ref<string | null>(null)
const settingsOpen = ref(false)
onMounted(async () => {
  try {
    const res = await fetch('/auth/me', { cache: 'no-store' })
    if (res.ok && res.headers.get('content-type')?.includes('json')) account.value = ((await res.json()) as { name?: string }).name ?? null
  } catch {
    // No server behind the app: nothing to show.
  }
})

function open(id: string) {
  query.value = ''
  void router.push({ name: 'person', params: { id } })
}
</script>

<template>
  <header class="bar">
    <div class="heading">
      <h1>{{ title }}</h1>
      <!-- Always there, one line high even empty: the header keeps its height while the tree loads. -->
      <p class="stats">
        <span v-if="families?.names.length" class="families" :title="t('app.families', { name: families.of })">{{ families.names.join(' · ') }}</span>
        <template v-if="families?.names.length && stats.length"> — </template>{{ stats.join(' · ') }}
      </p>
    </div>
    <span v-if="store.origin === 'demo'" class="demo" :title="t('app.demoHint')">{{ t('app.demo') }}</span>

    <div class="modes" role="group" :aria-label="t('map.mode')">
      <button type="button" :aria-pressed="view.mode === 'tree'" @click="view.mode = 'tree'">{{ t('map.tree') }}</button>
      <button type="button" :aria-pressed="view.mode === 'map'" @click="view.mode = 'map'">{{ t('map.map') }}</button>
    </div>

    <!-- Over the person panel: the search starts where the panel does. -->
    <div class="tail">
    <form class="search" role="search" @submit.prevent="results[0] && open(results[0].id)">
      <label class="visually-hidden" for="search">{{ t('app.search') }}</label>
      <input id="search" v-model="query" class="field" type="search" autocomplete="off" :placeholder="t('app.search')" @keydown.esc="query = ''">
      <ul v-if="query.trim()" class="results">
        <li v-for="p in results" :key="p.id">
          <button type="button" @click="open(p.id)">
            {{ displayName(p, t('person.unknown')) }} <span class="muted">{{ lifespan(p) }}</span>
          </button>
        </li>
        <li v-if="!results.length" class="muted empty">{{ t('app.noResult') }}</li>
      </ul>
    </form>

    <div class="buttons">
      <button
        v-if="canFullscreen" type="button" class="btn" :aria-pressed="isFullscreen"
        :aria-label="isFullscreen ? t('app.exitFullscreen') : t('app.fullscreen')" :title="isFullscreen ? t('app.exitFullscreen') : t('app.fullscreen')"
        @click="toggleFullscreen()"
      >
        <!-- Drawn rather than a character: the fonts' arrows are too faint at this size. -->
        <svg class="icon" viewBox="0 0 24 24" aria-hidden="true">
          <path v-if="isFullscreen" d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
          <path v-else d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
        </svg>
      </button>
      <button type="button" class="btn" popovertarget="settings" :aria-label="t('app.settings')" :title="t('app.settings')"><AppIcon name="settings" /></button>
    </div>
    </div>
    <div id="settings" popover class="settings" @toggle="settingsOpen = ($event as ToggleEvent).newState === 'open'">
      <label>
        {{ t('settings.language') }}
        <select v-model="settings.localeChoice" class="field">
          <option value="">{{ t('settings.languageAuto') }}</option>
          <option v-for="l in LOCALES" :key="l" :value="l">{{ LOCALE_LABELS[l] }}</option>
        </select>
      </label>
      <label>
        {{ t('settings.appearance') }}
        <select v-model="settings.appearance" class="field">
          <option v-for="a in APPEARANCES" :key="a" :value="a">{{ t(`appearance.${a}`) }}</option>
        </select>
      </label>
      <label>
        {{ t('settings.layoutOrder') }}
        <select v-model="settings.layoutOrder" class="field">
          <option v-for="o in LAYOUT_ORDERS" :key="o" :value="o">{{ t(`layoutOrder.${o}`) }}</option>
        </select>
      </label>
      <label>
        {{ t('settings.layoutDirection') }}
        <select v-model="settings.layoutDirection" class="field">
          <option v-for="d in LAYOUT_DIRECTIONS" :key="d" :value="d">{{ t(`layoutDirection.${d}`) }}</option>
        </select>
      </label>
      <label>
        {{ t('settings.theme') }}
        <select v-model="settings.theme" class="field">
          <option v-for="th in THEMES" :key="th" :value="th">{{ t(`theme.${th}`) }}</option>
        </select>
      </label>
      <form v-if="account" class="account" method="post" action="/logout" @submit.prevent="signOut">
        <span>{{ t('settings.signedIn', { name: account }) }}</span>
        <button class="btn">{{ t('settings.signOut') }}</button>
      </form>
      <!-- Last: it comes once the server has answered, and must not push the button down. -->
      <ServerVersion v-if="account" :open="settingsOpen" />

    </div>
  </header>
</template>

<style scoped>
.bar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 14px;
  border-bottom: 1px solid var(--border);
  background: var(--surface);
}

.heading { min-width: 0; }

h1 {
  margin: 0;
  overflow: hidden;
  font-family: var(--font-title);
  font-size: 20px;
  line-height: 1.2;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.stats {
  min-height: 1lh;
  margin: 0;
  overflow: hidden;
  color: var(--muted);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.families {
  color: var(--text);
  font-variant: small-caps;
  letter-spacing: 0.02em;
}

.buttons { display: flex; flex: none; gap: 6px; }
.icon { width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }

.demo {
  padding: 1px 9px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  color: var(--accent);
  font-size: 12px;
  white-space: nowrap;
}

/* Tree or map: a segmented control. */
.modes {
  display: flex;
  margin-left: auto;
  padding: 3px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--bg);

  button {
    min-height: 30px;
    padding: 0 14px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--muted);
    font-weight: 600;

    &[aria-pressed='true'] { background: var(--surface); color: var(--text); box-shadow: 0 1px 3px rgb(0 0 0 / 20%); }
  }
}

/* The panel's border falls in the middle of the gap between the modes and the search: the
   header's right padding and half the gap taken off. */
.tail {
  display: flex;
  flex: none;
  gap: 12px;
  width: calc(var(--panel-width) - 14px - 6px);
}
.search {
  position: relative;
  flex: 1;
  min-width: 0;

  input { width: 100%; }
}

.results {
  position: absolute;
  z-index: 10;
  top: calc(100% + 4px);
  right: 0;
  left: 0;
  margin: 0;
  padding: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  box-shadow: 0 6px 20px rgb(0 0 0 / 20%);
  list-style: none;

  button {
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    text-align: left;

    &:hover, &:focus-visible { background: var(--surface-2); }
  }
}
.empty { padding: 6px 8px; }
.muted { color: var(--muted); font-size: 13px; }

.settings {
  inset: 54px 12px auto auto;
  width: 280px;
  margin: 0;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 6px 20px rgb(0 0 0 / 20%);

  &:popover-open { display: grid; gap: 12px; }

  label { display: grid; gap: 4px; color: var(--muted); font-size: 13px; }
  select { color: var(--text); font-size: 15px; }
}
/* A narrow screen: the title and the settings on a first row, the mode and the search on a second. */
@media (width < 760px) {
  .bar {
    display: grid;
    grid-template-areas: 'heading heading demo settings' 'modes search search search';
    /* The demo pill gives way first: the buttons stay on screen. */
    grid-template-columns: auto 1fr minmax(0, auto) auto;
    gap: 8px 10px;
    padding: 8px 10px;
  }
  .heading { grid-area: heading; }
  .demo { grid-area: demo; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
  .buttons { grid-area: settings; }
  .modes { grid-area: modes; margin-left: 0; }
  .tail { display: contents; }
  .search { grid-area: search; width: auto; min-width: 0; }
  .settings { inset-block-start: 100px; }
}
/* On its side, a phone keeps one row but a slimmer one. */
@media (height < 500px) {
  .bar { padding-block: 4px; }
  .stats { display: none; }
}

.account {
  display: grid;
  gap: 6px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 13px;
}
</style>
