<script setup lang="ts">
import {useRefusedChart, type RefusedChartProps} from '../../hooks/RefusedChart-hooks.js';

const props = defineProps<RefusedChartProps>();
const {problems, heading} = useRefusedChart(props);
</script>

<template>
  <div class="refused" :class="{ phone }" aria-live="polite">
    <div class="refused-box">
      <p v-if="problems.length" class="refused-head">{{ heading }}</p>
      <ul v-if="problems.length" class="refused-list">
        <li v-for="problem in problems" :key="problem.title" class="refused-problem">
          <component :is="problems.length > 1 && problem.action ? 'details' : 'div'">
            <component :is="problems.length > 1 && problem.action ? 'summary' : 'p'" class="refused-row">
              <span class="refused-mark" :class="{'refused-mark-caution': problem.caution}" aria-hidden="true"></span>
              <span class="refused-text" :title="problem.fieldName">{{ problem.title }}</span>
            </component>
            <div v-if="problem.routes?.length" class="refused-options">
              <p class="refused-alternatives">Or calculate it from</p>
              <ul class="refused-routes">
                <li v-for="route in problem.routes" :key="route">{{ route }}</li>
              </ul>
            </div>
          </component>
          <button v-if="problem.action" type="button" class="refused-action" @click="problem.open?.()">{{ problem.action }}</button>
        </li>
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
.refused:not(.phone) .refused-box { max-width: 420px; padding-inline: clamp(24px, 6%, 48px); }
.refused-head { margin: 0 0 4px; font-size: 1.15em; font-weight: 700; text-align: center; }
.refused-options { margin: 0 4px 8px 24px; }
.refused-action { cursor: pointer; border: 0; background: transparent; color: var(--acc); font: inherit; text-decoration: underline; padding: 0 4px; min-height: calc(1.3em + 10px); }
.refused-problem > details:not([open]) + .refused-action { display: none; }
.refused-alternatives { margin: 2px 0; }
.refused-routes { margin: 2px 0 0; padding-inline-start: 1.25em; list-style: disc; }
.refused-reason { margin: 0; text-align: center; }
.refused-list { width: fit-content; max-width: 100%; margin: 0 auto; padding: 0; list-style: none; display: flex; flex-direction: column; gap: 4px; }
.refused-problem { display: grid; grid-template-columns: minmax(0, 1fr) fit-content(45%); align-items: start; }
.refused-row {
  display: flex; align-items: flex-start; gap: 10px; width: 100%; box-sizing: border-box; margin: 0; padding: 5px 4px;
  border: 0; border-radius: 0; background: transparent; color: inherit; font: inherit; text-align: left;
}
summary.refused-row { cursor: pointer; color: var(--acc); list-style: none; }
summary.refused-row::-webkit-details-marker { display: none; }
summary.refused-row::after { content: ''; flex: none; width: .45em; height: .45em; margin: .3em 4px 0 0; border: solid currentColor; border-width: 0 2px 2px 0; transform: rotate(-45deg); }
details[open] > summary.refused-row::after { transform: rotate(45deg); }
summary.refused-row:focus-visible, .refused-action:focus-visible { outline: 2px solid currentColor; outline-offset: 1px; }
.phone .refused-action { min-height: 44px; }
.phone .refused-row { min-height: 44px; padding-block: 12px; }
.refused-mark { flex: none; width: 10px; height: 10px; margin-top: 0.35em; border-radius: 50%; background: #b3261e; }
.refused-mark-caution { background: #b8790f; }
.refused-text { min-width: 0; overflow-wrap: anywhere; }
</style>
