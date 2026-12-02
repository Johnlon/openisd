// @vitest-environment jsdom
/* global document */
import {createApp, defineComponent, h, ref} from 'vue';
import {describe, expect, it} from 'vitest';
import {useProblemBar, useRadiatorCautions} from '../../src/hooks/problemBar.js';
import type {ProjectProblemAction} from '../../src/logic/projectProblemSummary.js';

describe('the radiator excursion caution', () => {
  it('is handed to the radiator count box as its note, and is no bar sentence', () => {
    const problems = ref<readonly ProjectProblemAction[]>([
      {kind: 'radiator-excursion', severity: 'caution', text: 'The radiator exceeds Xmax at this signal power.', area: 'enclosure', go: () => {}},
    ]);
    let cautions: readonly string[] = [];
    let barEntries = -1;
    const Child = defineComponent({setup() { cautions = useRadiatorCautions().value; return () => h('i'); }});
    const Parent = defineComponent({
      setup() {
        const bar = useProblemBar({problems, openCharts: ref([]), issues: ref([]), hasCurves: ref(false), hasMaxCurves: ref(false), onPhone: false, goToPlace: () => {}});
        barEntries = bar.entries.value.length;
        return () => h(Child);
      },
    });
    createApp(Parent).mount(document.createElement('div'));
    expect(cautions).toEqual(['The radiator exceeds Xmax at this signal power.']);
    expect(barEntries).toBe(0);
  });
});
