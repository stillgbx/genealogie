<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'

// A link of the panel (a source, a document) shown over the app rather than in another tab. Many
// archive sites refuse to be framed (X-Frame-Options, CSP): the page then stays blank, which the
// script cannot detect across origins, so the way out to a tab is always at hand.
const props = defineProps<{ url: string; title: string }>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()

const dialog = ref<HTMLDialogElement | null>(null)
onMounted(() => dialog.value?.showModal())
/** Another site is sandboxed: it must not navigate the app away. Our own files are not (Chrome
 *  shows no PDF in a sandboxed frame). */
const external = computed(() => new URL(props.url, location.href).origin !== location.origin)
</script>

<template>
  <dialog ref="dialog" class="viewer" closedby="any" aria-labelledby="viewer-title" @close="emit('close')">
    <header>
      <h1 id="viewer-title">{{ title }}</h1>
      <a class="btn" :href="url" target="_blank" rel="noopener noreferrer" @click="dialog?.close()">{{ t('source.newTab') }} ↗</a>
      <button type="button" class="btn" :aria-label="t('person.close')" :title="t('person.close')" autofocus @click="dialog?.close()">✕</button>
    </header>
    <p v-if="external" class="hint">{{ t('source.blocked') }}</p>
    <iframe
      :src="url" :title="title" referrerpolicy="no-referrer"
      :sandbox="external ? 'allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox allow-downloads' : undefined"
    />
  </dialog>
</template>

<style scoped>
.viewer {
  width: min(1200px, 100vw - 24px);
  height: calc(100dvh - 24px);
  max-width: none;
  max-height: none;
  padding: 0;
  overflow: hidden;
  border: 1px solid var(--border);
  border-radius: var(--radius);
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 10px 40px rgb(0 0 0 / 35%);
  overscroll-behavior: contain;

  &[open] { display: flex; flex-direction: column; }
  &::backdrop { overflow: hidden; overscroll-behavior: contain; background: rgb(0 0 0 / 50%); }
}
header {
  display: flex;
  flex: none;
  align-items: center;
  gap: 8px;
  padding: 8px 8px 8px 16px;
  border-bottom: 1px solid var(--border);
}
h1 {
  flex: 1;
  min-width: 0;
  margin: 0;
  overflow: hidden;
  font-size: 15px;
  font-weight: 600;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.btn { flex: none; text-decoration: none; white-space: nowrap; }
.hint { flex: none; margin: 0; padding: 4px 16px; color: var(--muted); font-size: 12.5px; }
iframe { flex: 1; width: 100%; min-height: 0; border: 0; background: #fff; }

@media (width < 760px) {
  .viewer { width: 100vw; height: 100dvh; border: 0; border-radius: 0; }
  header { padding-top: calc(8px + env(safe-area-inset-top)); }
}
</style>
