<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { COLLATERALS_MAX, useViewStore } from '@/stores/view'

// The direct-line switch and, beside it, how far the line reaches into the collateral lines: one
// stop per generation of common ancestors. Always drawn, greyed while the line is off, so the
// toolbar does not move when it is turned on.
defineProps<{ disabled: boolean }>()
const { t } = useI18n()
const view = useViewStore()
const levels = Array.from({ length: COLLATERALS_MAX + 1 }, (_, n) => n)
</script>

<template>
  <div class="toolbar-group lineage-tool">
    <button
      type="button" class="tool" :aria-pressed="!!view.lineage" :disabled="disabled && !view.lineage"
      :title="t('tree.lineage')" @click="view.toggleLineage()"
    >
      <span class="switch" aria-hidden="true" /><span class="label">{{ t('tree.lineageShort') }}</span><span class="label-tiny">{{ t('tree.lineageTiny') }}</span>
    </button>
    <fieldset class="collaterals" :disabled="!view.lineage" :title="t(`tree.collateralHint.${view.collaterals}`)">
      <legend class="visually-hidden">{{ t('tree.collaterals') }}</legend>
      <span class="stops" :style="{ '--reach': view.collaterals / COLLATERALS_MAX }">
        <label v-for="n in levels" :key="n" class="stop" :class="{ reached: n <= view.collaterals, current: n === view.collaterals }" :title="t(`tree.collateralHint.${n}`)">
          <input v-model.number="view.collaterals" class="visually-hidden" type="radio" name="collaterals" :value="n" :aria-label="t(`tree.collateralHint.${n}`)">
          <span class="dot" aria-hidden="true" />
        </label>
      </span>
      <!-- Every name in one cell, only the current one visible: the widest sets the width. -->
      <span class="level" aria-hidden="true">
        <span v-for="n in levels" :key="n" :class="{ shown: n === view.collaterals }">{{ t(`tree.collateral.${n}`) }}</span>
      </span>
    </fieldset>
  </div>
</template>

<style scoped>
.collaterals {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  margin: 0;
  padding: 0 14px 0 6px;
  border: 0;
  border-left: 1px solid var(--border);

  &:disabled { opacity: 0.45; }
}

/* The stops on a rail, rail and stops filled up to the chosen one, which is ringed. */
.stops {
  position: relative;
  display: flex;

  &::before {
    position: absolute;
    top: 50%;
    right: 11px;
    left: 11px;
    height: 2px;
    background: linear-gradient(to right, var(--accent) calc(var(--reach) * 100%), var(--border) 0);
    content: '';
    translate: 0 -50%;
  }
}
.stop {
  position: relative;
  display: grid;
  place-items: center;
  width: 22px;
  height: 44px;
  cursor: pointer;

  :disabled & { cursor: default; }
}
.dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--surface);
  box-shadow: 0 0 0 2px var(--border);
  transition: background 0.15s, box-shadow 0.15s, scale 0.15s;

  .reached & { background: var(--accent); box-shadow: 0 0 0 2px var(--accent); }
  .current & { scale: 1.4; box-shadow: 0 0 0 2px var(--accent), 0 0 0 4px var(--surface); }
  .stop:hover:not(.current) & { scale: 1.25; }
  .stop:has(:focus-visible) & { outline: 2px solid var(--accent); outline-offset: 4px; }
}

.level {
  display: grid;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;

  > span { grid-area: 1 / 1; visibility: hidden; }
  > .shown { visibility: visible; }
}

@media (prefers-reduced-motion: reduce) {
  .dot { transition: none; }
}
</style>
