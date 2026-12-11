<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useServerVersion } from '@/composables/useServerVersion'

/**
 * The running version of the home server and its update, in the settings: the commit served, the
 * commits waiting on origin/main, a button to update, and the progress. Hidden without that server.
 */
const props = defineProps<{ open: boolean }>()
const { t, locale } = useI18n()
const { info, status, refused, reloading, refresh, requestUpdate } = useServerVersion()

/** The first answer is awaited: its place is kept, so that nothing jumps when it comes. */
const pending = ref(true)
// On opening, the server is asked to look for something new.
watch(() => props.open, (open) => { if (open) void refresh(true).finally(() => { pending.value = false }) }, { immediate: true })

const sha = (v: string | null | undefined) => v?.slice(0, 7) ?? '?'
const running = computed(() => status.value?.state === 'running' || reloading.value)
const waiting = computed(() => (running.value ? [] : info.value?.available ?? []))
const date = computed(() => {
  const d = new Date(info.value?.running?.date ?? '')
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString(locale.value, { dateStyle: 'medium', timeStyle: 'short' })
})

/** One sentence on the update: what is happening, or what happened last time. */
const line = computed((): { text: string; tone: 'plain' | 'good' | 'bad' } => {
  const s = status.value
  if (refused.value) return { text: t('server.refused', { reason: refused.value }), tone: 'bad' }
  if (reloading.value) return { text: t('server.reloading'), tone: 'good' }
  if (s?.state === 'running') {
    const step = s.step ?? 'fetch'
    if (step === 'rollback') return { text: t('server.rollingBack'), tone: 'bad' }
    return { text: t('server.running', { step: t(`server.steps.${step}`), n: s.steps.indexOf(step) + 1, total: Math.max(s.steps.length, 3) }), tone: 'plain' }
  }
  if (s?.state === 'failed') {
    const text = [t('server.failed', { step: t(`server.steps.${s.failedStep ?? 'fetch'}`) }), s.rolledBack ? t('server.rolledBack') : '', s.error ?? ''].filter(Boolean).join(' ')
    return { text, tone: 'bad' }
  }
  if (info.value?.error) return { text: t('server.error', { reason: info.value.error }), tone: 'bad' }
  if (waiting.value.length) return { text: t('server.waiting', waiting.value.length), tone: 'plain' }
  return { text: t('server.upToDate'), tone: 'good' }
})
const log = computed(() => (status.value?.state === 'failed' ? status.value.log.slice(-4) : []))
</script>

<template>
  <section v-if="info || pending" class="version">
    <h2>{{ t('server.title') }}</h2>
    <template v-if="!info">
      <p v-for="i in 3" :key="i" class="blank" aria-hidden="true" />
    </template>
    <p v-if="info?.running" class="commit" :title="info.running.subject">
      <code>{{ sha(info.running.sha) }}</code> {{ info.running.subject }}
    </p>
    <p v-if="date" class="muted">{{ date }}</p>
    <p v-if="info" class="line" :class="line.tone" role="status">{{ line.text }}</p>
    <ul v-if="waiting.length" class="waiting">
      <li v-for="c in waiting.slice(0, 5)" :key="c.sha" :title="c.subject"><code>{{ sha(c.sha) }}</code> {{ c.subject }}</li>
    </ul>
    <pre v-if="log.length" class="log">{{ log.join('\n') }}</pre>
    <button v-if="waiting.length && info?.supervised" type="button" class="btn" :disabled="running" @click="requestUpdate">
      {{ t('server.update') }}
    </button>
    <p v-else-if="waiting.length" class="muted">{{ t('server.unsupervised') }}</p>
  </section>
</template>

<style scoped>
.version {
  display: grid;
  gap: 4px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  /* Less than the rest of the settings: toned down, smaller. */
  color: var(--muted);
  font-size: 12px;

  p { margin: 0; }
}
h2 { margin: 0; font-size: 12px; font-weight: 400; }
/* A line kept for what the server has yet to say. */
.blank { height: 1lh; }
.commit, .waiting li { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
code { color: color-mix(in oklab, var(--accent) 60%, var(--muted)); font-size: 11px; }
.muted { color: var(--muted); }
.line.bad { color: light-dark(#a8323c, #f08f97); }
.waiting { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
.log {
  max-height: 6lh;
  margin: 0;
  overflow: auto;
  padding: 6px;
  border-radius: 6px;
  background: var(--surface-2);
  font-size: 11px;
  white-space: pre-wrap;
}
</style>
