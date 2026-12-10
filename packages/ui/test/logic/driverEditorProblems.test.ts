// @vitest-environment jsdom
/* global document */
import {createApp, defineComponent, h, ref} from 'vue';
import {describe, expect, it} from 'vitest';
import {useProblemBar} from '../../src/hooks/problemBar.js';
import {driverEditorBoxId, driverEditorProblems} from '../../src/logic/driverEditorProblems.js';

const MMS = {field: 'Mms_kg', text: 'Mms must be greater than 0'};
const VAS = {field: 'Vas_m3', text: 'Vas is blank. Enter Vas to draw the charts.'};
const RMS = {field: 'Rms_kg_per_s', text: 'Rms must be greater than 0'};

describe('driverEditorProblems', () => {
  it('has no entry for a driver with nothing wrong', () => {
    expect(driverEditorProblems([], [], () => undefined)).toEqual([]);
  });

  it('lists impossible values first, then blanks, each an error with its own box', () => {
    const entries = driverEditorProblems([MMS], [VAS], () => undefined);
    expect(entries.map(entry => entry.text)).toEqual([MMS.text, VAS.text]);
    expect(entries.map(entry => entry.boxId)).toEqual([driverEditorBoxId('Mms_kg'), driverEditorBoxId('Vas_m3')]);
    expect(entries.every(entry => entry.severity === 'error')).toBe(true);
  });

  it('asks for a figure once when it is both impossible and needed', () => {
    const entries = driverEditorProblems([{field: 'Vas_m3', text: 'Vas must be greater than 0'}], [VAS], () => undefined);
    expect(entries.map(entry => entry.text)).toEqual(['Vas must be greater than 0']);
  });

  it('goes to the figure the entry is about', () => {
    const visited: string[] = [];
    driverEditorProblems([MMS], [VAS], field => visited.push(field)).forEach(entry => entry.go());
    expect(visited).toEqual(['Mms_kg', 'Vas_m3']);
  });
});

describe('the dialog bar over driverEditorProblems', () => {
  function barOver(invalid: typeof MMS[], blanks: typeof VAS[], visited: string[]) {
    let bar!: ReturnType<typeof useProblemBar>;
    const problems = ref(driverEditorProblems(invalid, blanks, field => visited.push(field)));
    createApp(defineComponent({
      setup() {
        bar = useProblemBar({problems, openCharts: ref([]), issues: ref([]), hasCurves: ref(false), hasMaxCurves: ref(false), onPhone: false, goToPlace: () => undefined});
        return () => h('i');
      },
    })).mount(document.createElement('div'));
    return bar;
  }

  it('shows nothing when there is no error', () => {
    const bar = barOver([], [], []);
    expect(bar.shown.value).toBeNull();
    expect(bar.more.value).toBe(0);
  });

  it('shows the first sentence and how many more there are', () => {
    const bar = barOver([MMS, RMS], [VAS], []);
    expect(bar.shown.value?.text).toBe(MMS.text);
    expect(bar.more.value).toBe(2);
  });

  it('browses without jumping and opens just the selected field on request', () => {
    const visited: string[] = [];
    const bar = barOver([MMS], [VAS], visited);
    bar.move(1);
    expect(bar.shown.value?.text).toBe(VAS.text);
    bar.move(-1);
    expect(bar.shown.value?.text).toBe(MMS.text);
    expect(visited).toEqual([]);
    const selected = bar.shown.value;
    if (selected === null) throw new Error('Expected a selected problem');
    bar.open(selected);
    expect(visited).toEqual(['Mms_kg']);
  });

  it('outlines only the boxes of the sentences it holds', () => {
    const bar = barOver([], [VAS], []);
    expect([...bar.boxIds.value]).toEqual([driverEditorBoxId('Vas_m3')]);
  });
});
