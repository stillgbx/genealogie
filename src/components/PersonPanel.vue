<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { useI18n } from 'vue-i18n'
import AppIcon from '@/components/AppIcon.vue'
import BadgeIcon from '@/components/BadgeIcon.vue'
import KindSign from '@/components/KindSign.vue'
import PersonCard from '@/components/PersonCard.vue'
import PlaceMap, { type MapPoint } from '@/components/PlaceMap.vue'
import { ageOf, displayName, formatAge, formatDate, formatPartial, formatPlace, initials, lifespan } from '@/lib/format'
import { badgesOf } from '@/lib/badges'
import { kindsAt, placesOfPerson } from '@/lib/geo'
import { sosaNumbers, sosaPlace } from '@/lib/lineage'
import { type Link, relationsOf } from '@/lib/relations'
import type { PartialDate, Person, Place, Source, Tree, Union } from '@/model/schema'
import { useSwipeToClose } from '@/composables/useSwipeToClose'
import { usePrefsStore } from '@/stores/prefs'
import { usePruneStore } from '@/stores/prune'
import { useTreeStore } from '@/stores/tree'
import { useViewStore } from '@/stores/view'

const props = defineProps<{ tree: Tree; person: Person }>()
const { t, locale } = useI18n()
const store = useTreeStore()
const view = useViewStore()
const prefs = usePrefsStore()
const prune = usePruneStore()
/**
 * Not offered for a person the reader's cuts or the unverified switch leave out: what a cut hides is
 * the side away from the reference, and a reference taken there would hide the reader's side instead.
 */
const canBeReference = computed(() => props.person.id !== store.tree?.root && !!prune.pruned?.tree.persons.some((p) => p.id === props.person.id))

// Closing the panel hides it and keeps the selection: the sides stay drawn, the toolbar's switch
// brings it back. On a small screen the panel is a bottom sheet: a swipe down closes it, as the cross does.
const sheet = ref<HTMLElement | null>(null)
const content = ref<HTMLElement | null>(null)
/** What lies beyond the content's edges: it fades out there, to show that it goes on. */
const more = ref({ above: false, below: false })
function measure() {
  const el = content.value
  if (el) more.value = { above: el.scrollTop > 0, below: el.scrollTop + el.clientHeight < el.scrollHeight - 1 }
}
onMounted(measure)
useResizeObserver(content, measure)
const closing = ref(false)
const { offset, dragging } = useSwipeToClose(sheet, () => {
  closing.value = true
  window.setTimeout(() => { view.panel = false }, 180)
}, { scroller: content })
const sheetStyle = computed(() => (closing.value ? { transform: 'translateY(100%)' } : offset.value ? { transform: `translateY(${offset.value}px)` } : undefined))

const relations = computed(() => relationsOf(props.tree, props.person.id))
/** Unions with a hidden partner go to a discreet section of their own, folded. */
const unions = computed(() => relations.value.unions.filter((u) => !u.partner?.hidden))
const otherUnions = computed(() => relations.value.unions.filter((u) => u.partner?.hidden))

/** Where the person stands from the root of the tree: "Grandmother · paternal side · Sosa 5". */
const KIN = ['root', 'parent', 'grand', 'great', 'great2'] as const
const kinship = computed(() => {
  const root = props.tree.root
  if (!root) return ''
  const n = sosaNumbers(props.tree, root).get(props.person.id)
  if (!n) return ''
  const { generation, side } = sosaPlace(n)
  const sex = props.person.sex ?? 'X'
  const kin = KIN[generation]
  const label = kin === 'root' ? t('kin.root') : kin ? t(`kin.${kin}.${sex}`) : t('kin.ancestor', { n: generation })
  return [label, side && t(`kin.${side}`), n > 1 && t('kin.sosa', { n })].filter(Boolean).join(' · ')
})

/** The usual given name, the other given names in a lighter weight, the surname in small capitals. */
const heading = computed(() => {
  const { given, usual, surname } = props.person
  const first = usual ?? given[0] ?? ''
  return { given: first, others: given.filter((g) => g !== first).join(' '), surname: surname || (first ? '' : t('person.unknown')) }
})

// Sources are numbered in order of first appearance; every fact shows the numbers that back it.
const cited = computed(() => {
  const ids = [
    ...props.person.events.flatMap((e) => e.sources),
    ...relations.value.unions.flatMap((u) => [...u.union.events.flatMap((e) => e.sources), ...u.union.children.flatMap((c) => c.sources)]),
    ...props.tree.unions.flatMap((u) => u.children.filter((c) => c.person === props.person.id).flatMap((c) => c.sources)),
    ...props.person.notes.flatMap((n) => n.sources),
  ]
  return [...new Set(ids)].flatMap((id) => {
    const source = store.sources.get(id)
    return source ? [source] : []
  })
})
const numbers = (ids: string[]) => ids.map((id) => cited.value.findIndex((s) => s.id === id) + 1).filter((n) => n > 0)

const when = (date?: PartialDate) => (date ? formatDate(date, locale.value, t) : '')
const where = (place?: Place) => (place ? formatPlace(place) : '')
const facts = (e: { date?: PartialDate; place?: Place; detail?: string }) => [when(e.date), where(e.place), e.detail].filter(Boolean).join(' · ')
/** The kind of union, said on its own line when no event of the union records it (a PACS known without its date). */
const unrecorded = (u: Union) => u.type !== 'unknown' && !u.events.some((e) => e.type === u.type)
/** Under the name: the years on the left, the age at death or today on the right. */
const life = computed(() => {
  const a = ageOf(props.person)
  return { years: lifespan(props.person), age: a && formatAge(a, t) }
})
/** A death not recorded for someone not marked living: said, rather than left out. */
const deathUnknown = computed(() => !props.person.living && !props.person.events.some((e) => e.type === 'death'))

const mediaItem = (id: string) => {
  const m = store.media.get(id)
  return m && { ...m, url: `/data/media/${m.file.split('/').map(encodeURIComponent).join('/')}`, image: /\.(jpe?g|png|webp|gif)$/i.test(m.file) }
}
const media = computed(() => props.person.media.flatMap((id) => mediaItem(id) ?? []))
/** Only the photo chosen as the portrait heads the panel, never a document that happens to be an image. */
const portrait = computed(() => {
  const m = props.person.portrait === undefined ? undefined : mediaItem(props.person.portrait)
  return m?.image ? m : undefined
})

const sourceMeta = (s: Source) => [t(`source.type.${s.type}`), s.repository, s.reference].filter(Boolean).join(' · ')
const host = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}
/** The located places of the person, a place used twice (born and died there) being one point. */
const mapPoints = computed<MapPoint[]>(() => placesOfPerson(props.tree, props.person.id).map((s) => ({
  key: s.key, lat: s.place.lat, lon: s.place.lon, label: s.place.name, kinds: kindsAt(s.visits), tone: 'active',
})))
function openMap() {
  view.mode = 'map'
  view.centerOn(props.person.id)
}
/** One pill per distinction: what it is (the decoration's name), and when. */
const distinctions = computed(() => badgesOf(props.person).flatMap((b) => b.events.map((e) => ({
  type: b.type,
  label: b.type === 'decoration' && e.detail ? e.detail : t(`event.${b.type}`),
  date: e.date ? formatDate(e.date, locale.value, t) : '',
}))))
/** The qualifier of a parent or child: adopted, fostered…, and "to confirm" when the records disagree. */
const linkTag = (l: Link) => [t(`relation.${l.relation}`), l.uncertain && t('relation.uncertain')].filter(Boolean).join(' · ') || undefined
const inLineage = computed(() => view.lineage === props.person.id)
</script>

<template>
  <aside ref="sheet" class="panel" :class="{ dragging }" :style="sheetStyle" data-covers-canvas :aria-label="displayName(person, t('person.unknown'))">
    <span class="grip" aria-hidden="true" />
    <button type="button" class="close btn" :aria-label="t('person.close')" :title="t('person.close')" @click="view.panel = false"><AppIcon name="close" /></button>

    <header :class="`sex-${person.sex ?? 'X'}`">
      <img v-if="portrait" class="portrait" :src="portrait.url" :alt="portrait.title ?? ''">
      <span v-else class="portrait" aria-hidden="true">{{ initials(person) }}</span>
      <p v-if="kinship" class="kicker">{{ kinship }}</p>
      <h2>
        {{ heading.given }}<span v-if="heading.others" class="more-given">{{ ' ' + heading.others }}</span><span class="surname">{{ ' ' + heading.surname }}</span>
      </h2>
      <p v-if="life.years || life.age" class="life"><span>{{ life.years }}</span><span v-if="life.age">{{ life.age }}</span></p>
      <ul v-if="distinctions.length" class="distinctions">
        <li v-for="(d, i) in distinctions" :key="i" class="distinction" :class="d.type">
          <span class="distinction-icon" :class="{ cockade: d.type === 'died-for-france' }" aria-hidden="true"><BadgeIcon :type="d.type" /></span>
          <span>{{ d.label }}<span v-if="d.date" class="muted date"> · {{ d.date }}</span></span>
        </li>
      </ul>
      <!-- Beside the portrait, in the header that does not scroll: at hand, in no one's way. -->
      <div v-if="!person.hidden" class="actions">
        <button type="button" class="action primary" :title="view.mode === 'map' ? t('person.centerMapHint') : t('person.centerHint')" @click="view.centerOn(person.id)">
          {{ view.mode === 'map' ? t('person.centerMap') : t('person.center') }}
        </button>
        <button type="button" class="action" :aria-pressed="inLineage" :title="inLineage ? t('tree.showAll') : t('person.lineageHint')" @click="view.toggleLineage()">
          {{ t('person.lineage') }}
        </button>
        <button v-if="canBeReference" type="button" class="action" :title="t('person.makeReferenceHint')" @click="prefs.setRoot(person.id)">
          {{ t('person.makeReference') }}
        </button>
      </div>
    </header>

    <!-- Only the content scrolls: the name and the grip of the sheet stay in view. -->
    <div ref="content" class="content" :class="{ 'more-above': more.above, 'more-below': more.below }" @scroll="measure">
    <dl v-if="person.events.length || deathUnknown" class="facts">
      <template v-for="(e, i) in person.events" :key="i">
        <dt>{{ t(`event.${e.type}`) }}</dt>
        <dd>
          <span v-if="e.type === 'birth'" class="sign">°</span>
          <span v-else-if="e.type === 'death'" class="sign">†</span>
          {{ facts(e) }}
          <sup v-if="numbers(e.sources).length" class="refs">
            <a v-for="n in numbers(e.sources)" :key="n" :href="`#source-${n}`">[{{ n }}]</a>
          </sup>
          <span v-else class="unsourced" :title="t('person.noSource')"><AppIcon name="unsourced" /></span>
        </dd>
      </template>
      <template v-if="deathUnknown">
        <dt>{{ t('event.death') }}</dt>
        <dd class="muted"><span class="sign">†</span> {{ t('person.dateUnknown') }}</dd>
      </template>
    </dl>

    <figure v-if="mapPoints.length" class="places">
      <PlaceMap class="minimap" :points="mapPoints" :route="mapPoints.length > 1 ? mapPoints.map((p) => p.key) : []" />
      <figcaption>
        <i18n-t keypath="map.signs" tag="span" class="muted">
          <template #birth><KindSign kind="birth" /></template>
          <template #union><KindSign kind="union" /></template>
          <template #death><KindSign kind="death" /></template>
        </i18n-t>
        <button v-if="view.mode !== 'map'" type="button" class="link" @click="openMap">{{ t('person.seeOnMap') }}</button>
      </figcaption>
    </figure>


    <blockquote v-for="(n, i) in person.notes" :key="i" class="note">
      <h4 v-if="n.title">{{ n.title }}</h4>
      <p>
        {{ n.text }}
        <sup v-if="numbers(n.sources).length" class="refs">
          <a v-for="k in numbers(n.sources)" :key="k" :href="`#source-${k}`">[{{ k }}]</a>
        </sup>
      </p>
    </blockquote>

    <section v-if="relations.parents.length">
      <h3>{{ t('person.parents') }}</h3>
      <div class="list">
        <PersonCard v-for="p in relations.parents" :key="p.person.id" :person="p.person" :tag="linkTag(p)" :doubt="p.uncertain" />
      </div>
    </section>

    <!-- One section for the unions, the present one first (lib/relations.ts), then the unions with a
         hidden partner, folded. Each is a block: what the union is and when, the partner, then
         their children, set in. -->
    <template v-for="group in [{ list: unions, other: false }, { list: otherUnions, other: true }]" :key="String(group.other)">
    <component :is="group.other ? 'details' : 'section'" v-if="group.list.length" :class="{ 'other-unions': group.other }">
      <summary v-if="group.other">{{ t('person.otherUnions', { n: group.list.length }) }}</summary>
      <h3 v-else>{{ t('person.unions') }}</h3>
      <div v-for="u in group.list" :key="u.union.id" class="union">
        <ul v-if="u.union.events.length || unrecorded(u.union)" class="union-events">
          <li v-if="unrecorded(u.union)">{{ t(`union.${u.union.type}`) }}</li>
          <li v-for="(e, i) in u.union.events" :key="i">
            {{ t(`event.${e.type}`) }}<span v-if="facts(e)"> : {{ facts(e) }}</span>
            <sup v-if="numbers(e.sources).length" class="refs">
              <a v-for="n in numbers(e.sources)" :key="n" :href="`#source-${n}`">[{{ n }}]</a>
            </sup>
          </li>
        </ul>
        <PersonCard v-if="u.partner" :person="u.partner" />
        <p v-else class="muted">{{ t('person.unknownPartner') }}</p>
        <div v-if="u.children.length" class="offspring">
          <h4>{{ t('person.children') }}</h4>
          <div class="list">
            <PersonCard v-for="c in u.children" :key="c.person.id" :person="c.person" :tag="linkTag(c)" :doubt="c.uncertain" />
          </div>
        </div>
      </div>
    </component>
    </template>

    <section v-if="relations.siblings.length">
      <h3>{{ t('person.siblings') }}</h3>
      <div class="list">
        <PersonCard v-for="s in relations.siblings" :key="s.person.id" :person="s.person" :tag="s.half ? t('person.half') : undefined" />
      </div>
    </section>

    <section v-if="media.length">
      <h3>{{ t('person.media') }}</h3>
      <figure v-for="m in media" :key="m.id">
        <img v-if="m.image" :src="m.url" :alt="m.title ?? ''" loading="lazy">
        <a v-else :href="m.url" target="_blank" rel="noopener">{{ m.title ?? m.file }}</a>
        <figcaption v-if="m.image && (m.title || m.date)">{{ [m.title, when(m.date)].filter(Boolean).join(' · ') }}</figcaption>
      </figure>
    </section>

    <section v-if="cited.length">
      <h3>{{ t('person.sources') }} ({{ cited.length }})</h3>
      <ol class="sources">
        <li v-for="(s, i) in cited" :id="`source-${i + 1}`" :key="s.id" class="source">
          <span class="number">{{ i + 1 }}</span>
          <div>
            <a v-if="s.url" class="source-title" :href="s.url" target="_blank" rel="noopener noreferrer">{{ s.title }}</a>
            <span v-else class="source-title">{{ s.title }}</span>
            <p class="muted">{{ sourceMeta(s) }}</p>
            <p class="muted">
              <span class="confidence" :class="s.confidence">{{ t(`source.confidence.${s.confidence}`) }}</span>
              <template v-if="s.url && host(s.url)"> · {{ host(s.url) }}</template>
              <template v-if="s.accessed"> · {{ t('source.accessed', { date: formatPartial(s.accessed, locale) }) }}</template>
            </p>
            <p v-if="s.note" class="muted">{{ s.note }}</p>
            <details v-if="s.transcription">
              <summary>{{ t('source.transcription') }}</summary>
              <p>{{ s.transcription }}</p>
            </details>
          </div>
        </li>
      </ol>
    </section>
    </div>
  </aside>
</template>

<style scoped>
.panel {
  position: relative;
  display: flex;
  flex-direction: column;
  width: min(var(--panel-width), 100%);
  overflow: hidden;
  border-left: 1px solid var(--border);
  background: var(--surface);
}
.content {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 0 22px 40px;
  /* A scroll that reaches the end must not scroll the page behind, nor pull the sheet. */
  overscroll-behavior: contain;
  /* The text fades out at an edge it goes on beyond. */
  --fade-top: 0px;
  --fade-bottom: 0px;
  mask-image: linear-gradient(transparent, #000 var(--fade-top), #000 calc(100% - var(--fade-bottom)), transparent);

  &.more-above { --fade-top: 28px; }
  &.more-below { --fade-bottom: 28px; }
}

.close { position: absolute; top: 12px; right: 12px; text-decoration: none; }
.grip { display: none; }

header {
  --tint: var(--other);

  display: grid;
  flex: none;
  grid-template-columns: auto 1fr;
  justify-items: start;
  gap: 6px;
  padding: 24px 62px 14px 22px;

  /* The portrait and the actions share the first row; the rest spans it. */
  > * { grid-column: 1 / -1; }
  > .portrait { grid-column: 1; }

  &.sex-M { --tint: var(--male); }
  &.sex-F { --tint: var(--female); }
}

.portrait {
  display: grid;
  place-items: center;
  width: 96px;
  height: 96px;
  margin-bottom: 10px;
  border: 2px solid color-mix(in oklab, var(--tint) 60%, var(--border));
  border-radius: 50%;
  background: color-mix(in oklab, var(--tint) 12%, var(--surface));
  color: var(--tint);
  font-family: var(--font-title);
  font-size: 32px;
  object-fit: cover;
}

.kicker {
  margin: 0;
  color: var(--accent);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}

h2 {
  margin: 0;
  font-family: var(--font-title);
  font-size: 28px;
  font-weight: 600;
  line-height: 1.15;
}
.more-given { font-weight: 400; }
/* The years on the left, the age on the right: the line reaches past the room kept for the close button, to the panel's own 22px inset. */
.life {
  display: flex;
  justify-self: stretch;
  justify-content: space-between;
  gap: 12px;
  margin: 2px -40px 0 0;
  color: var(--muted);
  font-variant-numeric: tabular-nums;
}
.surname { font-variant: small-caps; letter-spacing: 0.03em; }

.distinctions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 6px 0 0;
  padding: 0;
  list-style: none;
}
.distinction {
  display: inline-flex;
  align-items: flex-start;
  gap: 7px;
  padding: 3px 11px 3px 4px;
  border: 1px solid var(--border);
  /* A pill on one line; a long name wraps into a rounded box, not a lens. */
  border-radius: 14px;
  background: var(--surface-2);
  font-size: 13px;
  font-weight: 600;
}
.distinction > span:last-child { padding-block: 1px; line-height: 1.35; }
.distinction .date { font-weight: 400; white-space: nowrap; }
.distinction-icon {
  flex: none;
  display: grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border: 1px solid var(--border);
  border-radius: 50%;
  background-color: var(--surface);
  font-size: 11px;
  line-height: 1;
}
.ward .distinction-icon { color: var(--accent); }
.convict .distinction-icon { color: var(--text); }

.facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 8px 18px;
  margin: 22px 0 0;

  dt { color: var(--muted); font-size: 13.5px; }
  dd { margin: 0; }
}
.sign { color: var(--muted); }

.places {
  margin: 20px 0 0;

  figcaption {
    display: flex;
    justify-content: space-between;
    gap: 8px;
    margin-top: 6px;
  }
}
.minimap { height: 190px; border: 1px solid var(--border); }
.link { padding: 0; border: 0; background: none; color: var(--accent); font-size: 13.5px; text-decoration: underline; }

.actions {
  display: flex;
  grid-row: 1;
  grid-column: 2;
  /* On the portrait's bottom line, clear of the close button. */
  align-self: end;
  gap: 6px;
  /* Out to the close button's right edge, under it. */
  justify-self: stretch;
  margin: 0 -50px 10px 10px;
}
.action {
  flex: 1;
  min-width: 0;
  min-height: 34px;
  padding: 4px 6px;
  font-size: 13.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-2);
  font-weight: 600;

  &:hover { border-color: var(--accent); }
  &.primary { border-color: var(--accent); background: var(--accent); color: var(--accent-text); }
  &[aria-pressed='true'] { border-color: var(--accent); color: var(--accent); }
}

/* A story: a quotation, opened by a large quotation mark rather than a coloured edge. */
.note {
  position: relative;
  margin: 18px 0 0;
  padding: 14px 16px 14px 44px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  font-family: var(--font-title);
  font-style: italic;
  line-height: 1.55;

  &::before {
    position: absolute;
    top: 6px;
    left: 12px;
    color: color-mix(in oklab, var(--accent) 70%, transparent);
    font-family: var(--font-title);
    font-size: 40px;
    font-style: normal;
    line-height: 1;
    content: '“';
  }

  h4 { margin: 0 0 4px; font-style: normal; }
  p { margin: 0; }
}

h3 {
  margin: 28px 0 8px;
  color: var(--muted);
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.08em;
  text-transform: uppercase;
}
h4 { margin: 12px 0 6px; color: var(--muted); font-size: 13px; font-weight: 600; }
p { margin: 2px 0; }
.list { display: grid; gap: 6px; }

/* Unions apart from one another; within one, the children set in under the partner. */
.union + .union {
  margin-top: 18px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
}
.offspring { padding-left: 22px; }

/* Unions with a hidden partner: folded under a quiet line, opened on demand. */
.other-unions {
  margin-top: 24px;
  font-size: 14px;

  > summary {
    color: var(--muted);
    font-size: 13px;
    cursor: pointer;
  }
  > summary + .union { margin-top: 10px; }
}

/* What the union is and when, above the partner: "Mariage : 19 août 2023 · Divorce : 1970". */
.union-events {
  display: flex;
  flex-wrap: wrap;
  gap: 2px 0;
  margin: 0 0 8px;
  padding: 0;
  color: var(--muted);
  font-size: 13.5px;
  list-style: none;

  li + li::before { content: ' · '; white-space: pre; }
}

.muted { color: var(--muted); font-size: 13.5px; }
.refs a { margin-left: 2px; text-decoration: none; }
.unsourced { margin-left: 4px; color: var(--muted); cursor: help; }

.sources { display: grid; gap: 8px; margin: 0; padding: 0; list-style: none; }
.source {
  display: flex;
  gap: 12px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface-2);
  scroll-margin-top: 12px;

  &:target { border-color: var(--accent); box-shadow: 0 0 0 1px var(--accent); }
  > div { min-width: 0; }
}
.number { flex: none; color: var(--muted); font-size: 13px; font-variant-numeric: tabular-nums; }
.source-title { font-weight: 600; overflow-wrap: anywhere; }
.confidence {
  font-weight: 600;

  &.primary { color: var(--accent); }
}
details { margin-top: 4px; font-size: 14px; }

figure { margin: 8px 0; }
figure img { max-width: 100%; border-radius: 6px; }

@media (width < 760px) {
  .panel {
    position: absolute;
    inset: auto 0 0;
    width: 100%;
    max-height: 65%;
    border-top: 1px solid var(--border);
    border-left: 0;
    border-radius: 14px 14px 0 0;
    box-shadow: 0 -6px 24px rgb(0 0 0 / 25%);
    /* A swipe that pulls the sheet down must not scroll the page behind or reload it. */
    overscroll-behavior: contain;
    transition: transform 0.18s ease-out;

    &.dragging { transition: none; }
  }
  /* The header stays: a smaller portrait leaves room for the content. */
  header { padding: 22px 22px 14px; }
  .portrait { width: 64px; height: 64px; margin-bottom: 4px; font-size: 22px; }
  /* The sheet closes with a swipe down: no close button, the header takes its room. */
  .actions { margin-right: 0; margin-bottom: 4px; }
  .life { margin-right: 0; }
  .close { display: none; }
  /* The sign that the sheet can be pulled down. */
  .grip {
    position: absolute;
    top: 7px;
    left: 50%;
    display: block;
    width: 40px;
    height: 4px;
    border-radius: 2px;
    background: var(--border);
    translate: -50% 0;
  }
}
@media (width < 760px) and (prefers-reduced-motion: reduce) {
  .panel { transition: none; }
}
</style>
