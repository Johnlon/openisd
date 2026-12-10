<script setup lang="ts">
import {useRefusedChart, type RefusedChartProps} from '../../hooks/RefusedChart-hooks.js';

const props = defineProps<RefusedChartProps>();
const { rows, plain, listed, cautionRow, driverRows, driverIntro, openEntry, open, openCaution } = useRefusedChart(props);
</script>

<template>
  <div class="refused" :class="{ phone }" aria-live="polite">
    <div class="refused-box">
      <p v-if="driverIntro" class="refused-head">This chart needs more driver information.</p>
      <p v-else-if="listed" class="refused-head">Can’t draw this chart</p>
      <p v-if="driverIntro" class="refused-intro">{{ driverIntro }}</p>
      <ul v-if="listed" class="refused-list">
        <li v-for="row in rows" :key="row.text">
          <button type="button" class="refused-row" @click="open(row)"><span class="refused-mark" aria-hidden="true"></span><span class="refused-text">{{ row.text }}</span></button>
        </li>
        <li v-if="cautionRow">
          <button type="button" class="refused-row" @click="openCaution()"><span class="refused-mark refused-mark-caution" aria-hidden="true"></span><span class="refused-text">{{ cautionRow }}</span></button>
        </li>
        <li v-for="row in driverRows" :key="row.entry.boxId ?? row.title">
          <button type="button" class="refused-row" @click="openEntry(row.entry)">
            <span class="refused-mark" aria-hidden="true"></span>
            <span class="refused-text">
              <strong v-if="row.detail" class="refused-title">{{ row.title }}</strong>
              <span v-else>{{ row.title }}</span>
              <span v-if="row.detail">{{ row.detail }}</span>
            </span>
          </button>
        </li>
        <li v-for="text in plain" :key="text" class="refused-row refused-plain"><span class="refused-mark" aria-hidden="true"></span><span class="refused-text">{{ text }}</span></li>
      </ul>
      <p v-else class="refused-reason">{{ reason }}</p>
    </div>
  </div>
</template>

<style scoped>
.refused { position: absolute; inset: 0; display: flex; overflow: auto; background: transparent; color: var(--chart-text, var(--fg)); font-size: 14px; line-height: 1.3; }
.refused.phone { font-size: 16px; }
/* margin:auto centres the column and still lets a long list scroll from its top. */
.refused-box { margin: auto; box-sizing: border-box; width: 100%; max-width: 560px; padding: 6px 16px; }
.refused-head { margin: 0 0 4px; font-size: 1.15em; font-weight: 700; text-align: center; }
.refused-intro { margin: 0 0 6px; text-align: center; }
.refused-title { display: block; }
.refused-reason { margin: 0; text-align: center; }
.refused-list { margin: 0; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.refused-row {
  display: flex; align-items: flex-start; gap: 10px; width: 100%; box-sizing: border-box; margin: 0; padding: 5px 4px;
  border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left;
}
button.refused-row { cursor: pointer; color: var(--acc); }
button.refused-row:hover .refused-text { text-decoration: underline; }
button.refused-row:focus-visible { outline: 2px solid #b3261e; outline-offset: 1px; }
.phone .refused-row { min-height: 44px; padding-block: 12px; }
.refused-mark { flex: none; width: 10px; height: 10px; margin-top: 0.35em; border-radius: 50%; background: #b3261e; }
.refused-mark-caution { background: #b8790f; }
.refused-text { min-width: 0; overflow-wrap: anywhere; }
</style>
