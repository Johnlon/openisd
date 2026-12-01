<script setup lang="ts">
// The colour key under the phone header: what the three value colours mean.
import {ChartInputs, KeyStripText} from '@openisd/design/fields';
import {CellClass} from '../../../logic/driverCells.js';

const ITEMS = [
  {cell: CellClass.Entered, label: KeyStripText.ENTERED},
  {cell: CellClass.Calculated, label: KeyStripText.CALCULATED},
  {cell: CellClass.NotAvailable, label: KeyStripText.NOT_AVAILABLE},
] as const;
</script>

<template>
  <div class="mob-key-strip" role="note" aria-label="Value colours">
    <span v-for="item in ITEMS" :key="item.cell" class="mob-key-item" :class="item.cell"><i class="mob-key-sw"></i>{{ item.label }}</span>
    <span class="mob-key-item chart-key"><i class="chart-key-dot" :style="{background: ChartInputs.DOT_COLOUR}"></i>{{ ChartInputs.KEY_TEXT }}</span>
  </div>
</template>

<style scoped>
.mob-key-strip { flex: none; height: 24px; box-sizing: border-box; display: flex; gap: 10px; justify-content: center; align-items: center; padding: 0 8px; border-bottom: 1px solid var(--line); background: #ececec; font-size: 13px; white-space: nowrap; overflow: hidden; }
/* The swatch is a drawn square in the item's colour, not the glyph ■ (U+25A0): no bundled face has it, so it fell to a device font. */
.mob-key-sw { display: inline-block; width: 9px; height: 9px; background: currentColor; margin-right: 4px; vertical-align: -1px; }
.mob-key-item.value-e { color: var(--good); }
.mob-key-item.value-c { color: var(--acc); }
.mob-key-item.value-n { color: var(--mut); }
</style>
