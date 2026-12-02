// @vitest-environment jsdom
/* global document */
import {createApp, defineComponent, h, ref} from 'vue';
import {describe, expect, it} from 'vitest';
import {useProblemBar, useRadiatorCautions} from '../../src/hooks/problemBar.js';
import {useRefusedChart} from '../../src/hooks/RefusedChart-hooks.js';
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

/** The refused chart's rows as the component draws them: a button per row, plain text for the rest, else the reason. */
const RefusedChart = defineComponent({
  props: {sentences: {type: Array<string>, default: undefined}, reason: {type: String, default: ''}},
  setup(props) {
    const chart = useRefusedChart(props);
    return () => chart.listed.value
      ? h('ul', [...chart.rows.value.map(row => h('li', [h('button', {onClick: () => chart.open(row)}, row.text)])), ...chart.plain.value.map(text => h('li', text))])
      : h('p', props.reason);
  },
});

describe('the list in a refused chart', () => {
  it('has one button per bar sentence, in the bar order, none for a note, and a click goes where the bar goes', async () => {
    const went: string[] = [];
    const problems = ref<readonly ProjectProblemAction[]>([
      {severity: 'error', text: 'Num. of drivers is 0.', boxId: 'og-ndrivers', go: () => { went.push('drivers'); }},
      {severity: 'note', text: 'Driver brand is not set.', go: () => {}},
      {severity: 'error', text: 'Air pressure is 0 Pa.', boxId: 'og-air-pressure', go: () => { went.push('air'); }},
    ]);
    let entries: readonly string[] = [];
    const Parent = defineComponent({
      setup() {
        const bar = useProblemBar({problems, openCharts: ref([]), issues: ref([]), hasCurves: ref(false), hasMaxCurves: ref(false), onPhone: false, goToPlace: () => {}});
        entries = bar.entries.value.map(entry => entry.text);
        return () => h(RefusedChart);
      },
    });
    const root = document.createElement('div');
    createApp(Parent).mount(root);
    const rows = [...root.querySelectorAll('button')];
    expect(entries).toEqual(['Num. of drivers is 0.', 'Air pressure is 0 Pa.']);
    expect(rows.map(row => row.textContent)).toEqual(entries);
    expect(root.textContent).not.toContain('brand');
    rows[1]!.click();
    rows[0]!.click();
    expect(went).toEqual(['air', 'drivers']);
  });

  it('says why in one sentence when nothing is listed', () => {
    const root = document.createElement('div');
    createApp(defineComponent({setup: () => () => h(RefusedChart, {reason: 'There is nothing to draw yet.'})})).mount(root);
    expect(root.textContent).toBe('There is nothing to draw yet.');
    expect(root.querySelectorAll('button')).toHaveLength(0);
  });
});
