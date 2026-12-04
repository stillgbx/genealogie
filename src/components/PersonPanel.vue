<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { displayName, formatDate, formatPartial, formatPlace, lifespan } from '@/lib/format'
import { relationsOf } from '@/lib/relations'
import type { PartialDate, Person, Place, Source, Tree } from '@/model/schema'
import { useTreeStore } from '@/stores/tree'

const props = defineProps<{ tree: Tree; person: Person }>()
const { t, locale } = useI18n()
const store = useTreeStore()

const name = (p: Person) => displayName(p, t('person.unknown'))
const relations = computed(() => relationsOf(props.tree, props.person.id))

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
const media = computed(() => props.person.media.flatMap((id) => {
  const m = store.media.get(id)
  return m ? [{ ...m, url: `/data/media/${m.file.split('/').map(encodeURIComponent).join('/')}`, image: /\.(jpe?g|png|webp|gif)$/i.test(m.file) }] : []
}))
const sourceMeta = (s: Source) => [t(`source.type.${s.type}`), s.repository, s.reference].filter(Boolean).join(' · ')
</script>

<template>
  <aside class="panel" :aria-label="name(person)">
    <header>
      <div>
        <h2>{{ name(person) }}</h2>
        <p class="muted">
          {{ lifespan(person) }}
          <span v-if="person.living" class="badge">{{ t('person.living') }}</span>
        </p>
      </div>
      <RouterLink class="btn" :to="{ name: 'tree' }" :aria-label="t('person.close')" :title="t('person.close')">✕</RouterLink>
    </header>

    <p v-if="person.given.length > 1" class="muted">{{ t('person.givenNames') }} : {{ person.given.join(', ') }}</p>

    <section v-if="person.events.length">
      <h3>{{ t('person.events') }}</h3>
      <ul>
        <li v-for="(e, i) in person.events" :key="i">
          <strong>{{ t(`event.${e.type}`) }}</strong>
          <span v-if="facts(e)"> : {{ facts(e) }}</span>
          <sup v-if="numbers(e.sources).length" class="refs">
            <a v-for="n in numbers(e.sources)" :key="n" :href="`#source-${n}`">[{{ n }}]</a>
          </sup>
          <span v-else class="unsourced" :title="t('person.noSource')">∅</span>
        </li>
      </ul>
    </section>

    <section v-if="relations.parents.length">
      <h3>{{ t('person.parents') }}</h3>
      <ul>
        <li v-for="p in relations.parents" :key="p.person.id">
          <RouterLink :to="{ name: 'person', params: { id: p.person.id } }">{{ name(p.person) }}</RouterLink>
          <span class="muted"> {{ lifespan(p.person) }}</span>
          <span v-if="t(`relation.${p.relation}`)" class="badge">{{ t(`relation.${p.relation}`) }}</span>
        </li>
      </ul>
    </section>

    <section v-if="relations.unions.length">
      <h3>{{ t('person.unions') }}</h3>
      <div v-for="u in relations.unions" :key="u.union.id" class="union">
        <p>
          <strong>{{ t(`union.${u.union.type}`) }}</strong>
          <template v-if="u.partner">
            <i18n-t keypath="person.with" tag="span" scope="global">
              <template #name><RouterLink :to="{ name: 'person', params: { id: u.partner.id } }">{{ name(u.partner) }}</RouterLink></template>
            </i18n-t>
          </template>
          <span v-else class="muted">{{ t('person.unknownPartner') }}</span>
        </p>
        <ul>
          <li v-for="(e, i) in u.union.events" :key="i">
            {{ t(`event.${e.type}`) }}<span v-if="facts(e)"> : {{ facts(e) }}</span>
            <sup v-if="numbers(e.sources).length" class="refs">
              <a v-for="n in numbers(e.sources)" :key="n" :href="`#source-${n}`">[{{ n }}]</a>
            </sup>
          </li>
        </ul>
        <template v-if="u.children.length">
          <h4>{{ t('person.children') }}</h4>
          <ul>
            <li v-for="c in u.children" :key="c.person.id">
              <RouterLink :to="{ name: 'person', params: { id: c.person.id } }">{{ name(c.person) }}</RouterLink>
              <span class="muted"> {{ lifespan(c.person) }}</span>
              <span v-if="t(`relation.${c.relation}`)" class="badge">{{ t(`relation.${c.relation}`) }}</span>
            </li>
          </ul>
        </template>
      </div>
    </section>

    <section v-if="relations.siblings.length">
      <h3>{{ t('person.siblings') }}</h3>
      <ul>
        <li v-for="s in relations.siblings" :key="s.person.id">
          <RouterLink :to="{ name: 'person', params: { id: s.person.id } }">{{ name(s.person) }}</RouterLink>
          <span class="muted"> {{ lifespan(s.person) }}</span>
          <span v-if="s.half" class="badge">{{ t('person.half') }}</span>
        </li>
      </ul>
    </section>

    <section v-if="person.notes.length">
      <h3>{{ t('person.notes') }}</h3>
      <article v-for="(n, i) in person.notes" :key="i" class="note">
        <h4 v-if="n.title">{{ n.title }}</h4>
        <p>
          {{ n.text }}
          <sup v-if="numbers(n.sources).length" class="refs">
            <a v-for="k in numbers(n.sources)" :key="k" :href="`#source-${k}`">[{{ k }}]</a>
          </sup>
        </p>
      </article>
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
      <h3>{{ t('person.sources') }}</h3>
      <ol class="sources">
        <li v-for="(s, i) in cited" :id="`source-${i + 1}`" :key="s.id">
          <span class="source-title">{{ s.title }}</span>
          <span class="badge" :class="s.confidence">{{ t(`source.confidence.${s.confidence}`) }}</span>
          <p class="muted">{{ sourceMeta(s) }}</p>
          <p v-if="s.note" class="muted">{{ s.note }}</p>
          <p v-if="s.url || s.accessed" class="muted">
            <a v-if="s.url" :href="s.url" target="_blank" rel="noopener noreferrer">{{ t('source.open') }}</a>
            <span v-if="s.url && s.accessed"> · </span>
            <span v-if="s.accessed">{{ t('source.accessed', { date: formatPartial(s.accessed, locale) }) }}</span>
          </p>
          <details v-if="s.transcription">
            <summary>{{ t('source.transcription') }}</summary>
            <p>{{ s.transcription }}</p>
          </details>
        </li>
      </ol>
    </section>
  </aside>
</template>

<style scoped>
.panel {
  width: min(400px, 100%);
  overflow-y: auto;
  padding: 16px 18px 32px;
  border-left: 1px solid var(--border);
  background: var(--surface);
}

header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

h2 { margin: 0; font-family: var(--font-title); font-size: 24px; line-height: 1.2; }
h3 {
  margin: 22px 0 6px;
  color: var(--muted);
  font-size: 12px;
  letter-spacing: 0.06em;
  text-transform: uppercase;
}
h4 { margin: 8px 0 2px; font-size: 14px; }
p { margin: 2px 0; }
ul, ol { margin: 0; padding-left: 18px; }
li { margin: 3px 0; }

.muted { color: var(--muted); font-size: 13.5px; }
li > .muted { margin-left: 6px; }
.union { margin-bottom: 10px; }
.union > p > span { margin-left: 5px; }

.badge {
  display: inline-block;
  margin-left: 6px;
  padding: 0 7px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--muted);
  font-size: 12px;
  white-space: nowrap;

  &.primary { border-color: var(--accent); color: var(--accent); }
}

.refs a { margin-left: 2px; text-decoration: none; }
.unsourced { margin-left: 4px; color: var(--muted); cursor: help; }

.note { margin-bottom: 8px; }
.sources li { margin-bottom: 10px; scroll-margin-top: 12px; }
.sources li:target { outline: 2px solid var(--accent); outline-offset: 4px; border-radius: 4px; }
.source-title { font-weight: 600; }
figure { margin: 8px 0; }
img { max-width: 100%; border-radius: 6px; }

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
  }
}
</style>
