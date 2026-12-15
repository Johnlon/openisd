import {describe, expect, it, vi, beforeEach} from 'vitest';
import {computed, defineComponent, h, nextTick, provide} from 'vue';
import {renderToString} from 'vue/server-renderer';
import {createEngine} from '@openisd/design/engine';
import {OpenISDProject, ProjectBuilder} from '@openisd/design';
import {provideFocusedProject} from '../../src/logic/focusedProjectContext.js';
import {
  useGraphPanel,
  type GraphPanelAPI,
  type GraphPanelProps,
} from '../../src/hooks/GraphPanel-hooks.js';
import {DPAL, TAB_META, rangeStatsOf, snapFrequency} from '@openisd/design/chart';
import {runHook} from './runHook.js';
import {testAppLogic} from './testAppLogic.js';
import {APP_LOGIC, type AppLogic} from '../../src/logic/app.js';
import type {AppState} from '../../src/logic/appState.js';
import type {PresentationState} from '../../src/logic/presentationState.js';
import {openISDProjectSessionJsonSchema} from '../../../design/domain/openisdSchema.js';
import {readSampleProject} from '../fixtures/sampleProject.js';

let logic: AppLogic;
let appState: AppState;
let presentationState: PresentationState;

beforeEach(() => {
  logic = testAppLogic();
  appState = logic.appState;
  presentationState = logic.presentation;
});

function createTestProject(): OpenISDProject {
  const engine = createEngine();
  const project = ProjectBuilder.empty(engine);
  project.driver.specs.Fs_hz.set(40);
  project.driver.specs.Qts.set(0.38);
  project.driver.specs.Qes.set(0.45);
  project.driver.specs.Vas_m3.set(0.03);
  project.box.sealed.volume_m3.set(0.012);
  project.name.set('W5 sealed');
  return project;
}

async function renderHook(props: GraphPanelProps, project = createTestProject()): Promise<GraphPanelAPI> {
  let api!: GraphPanelAPI;
  const Child = defineComponent({
    setup() {
      api = useGraphPanel(props, createEngine());
      return () => null;
    },
  });
  const Root = defineComponent({
    setup() {
      provide(APP_LOGIC, logic);
      provideFocusedProject(computed(() => project));
      return () => h(Child);
    },
  });
  await renderToString(h(Root));
  return api;
}

describe('GraphPanel-hooks', () => {
  describe('useGraphPanel', () => {
    it('reports the saved negative port length while drawing the SPL curve', async () => {
      const raw: unknown = JSON.parse(readSampleProject().toString('utf8'));
      const session = openISDProjectSessionJsonSchema.parse(raw);
      const savedTuning = session.saved.box.vented.chamber.tuning_goal_hz;
      if (savedTuning?.state !== 'E') throw new Error('The sample project must have an entered tuning');
      session.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      vi.stubGlobal('FileReader', class {
        result: ArrayBuffer | null = null;
        onload?: () => void;

        async readAsArrayBuffer(file: File) {
          this.result = await file.arrayBuffer();
          this.onload?.();
        }
      });
      await logic.designIO.importFile(new File([JSON.stringify(session)], 'negative-port-length.owpr'));

      const [project] = appState.openProjects();
      if (!project) throw new Error('The sample project did not open');
      const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, logic.engine), logic);
      await vi.waitFor(() => expect(appState.curvesData.value).not.toBeNull());
      const {vent, tuning_goal_hz: tuning} = project.box.vented;
      const length = vent.length_m;
      expect(length.value).toBe(-0.01);
      expect(length.entered).toBe(true);
      expect(length.dq.length).toBeGreaterThan(0);
      expect(tuning.entered).toBe(true);
      expect(tuning.value).toBe(savedTuning.value);
      const problem = project.problems().find(item => item.kind === 'negative-port-length');
      expect(problem?.text).toMatch(/Vent length -1\.00 cm is below zero\./);
      expect(problem?.destinations).toContainEqual({area: 'enclosure', field: 'Vent.length_m'});
      expect(api.warnings.value[0]?.message).toMatch(/^Vent length is -\d+(\.\d+)? cm\. The dashed curve is for the port length that gives [\d.]+ Hz\. Change it to 0 or more\.$/);
      expect(api.blocked.value).toBe(false);
      expect(api.viewPlot.value?.series.some(series =>
        !series.reference && !series.phantom && series.ys.some(Number.isFinite))).toBe(true);

      const saved: unknown = JSON.parse(project.toOwprText());
      expect(openISDProjectSessionJsonSchema.parse(saved).saved.box.vented.vent.length_m)
        .toMatchObject({state: 'E', value: -0.01});
    });

    it('currentDesign follows the box type when it changes after the first read', () => {
      const project = createTestProject();
      appState.addProject(project);   // the change tick only fires for a project appState holds
      const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, createEngine()), logic);
      expect(api.currentDesign.value.box).toBe('sealed');
      project.box.boxType.set('vented');
      expect(api.currentDesign.value.box).toBe('vented');
    });

    it('band statistics and snap selection use the focused trace when an overlay sorts before it', async () => {
      const focused = createTestProject();
      focused.driver.specs.Sd_m2.set(0.0094);
      focused.driver.specs.Re_ohm.set(3.4);
      focused.driver.specs.Le_H.set(0.34e-3);
      focused.driver.specs.Xmax_m.set(0.00925);
      focused.driver.specs.Pe_W.set(80);
      focused.name.set('focused');
      const before = appState.curvesData.value;
      appState.addProject(focused);
      await vi.waitFor(() => expect(appState.curvesData.value).not.toBe(before), {timeout: 30_000});
      const source = appState.curvesData.value!;
      const overlayCurves = {...source, spl: source.spl.map(value => value + 20)};
      const base = runHook(computed(() => focused), () => useGraphPanel({chartId: 'SPL'}, logic.engine), logic);
      const overlay = {...base.currentDesign.value, curves: overlayCurves, sortIndex: -1};
      const graph = runHook(computed(() => focused), () => useGraphPanel({chartId: 'SPL', overlays: [overlay]}, logic.engine), logic);
      const plotted = graph.plotData.value!;
      const expected = plotted.series.find(s => s.current && !s.dash && !s.phantom)!;
      expect(plotted.series[0]!.current).not.toBe(true);
      expect(graph.rangeStats(100, 1000)).toEqual(rangeStatsOf(expected, 100, 1000));
      expect(graph.snapFrequency(100, 'left', 'max')).toBe(snapFrequency(expected.xs, expected.ys, 100, 'left', 'max'));
    });

    it('the All button exports every chart through the one IO function', () => {
      const project = createTestProject();
      appState.addProject(project);
      const exportAll = vi.spyOn(logic.designIO, 'downloadAllChartData').mockImplementation(() => undefined);
      const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, createEngine()), logic);
      api.exportAllChartData();
      expect(exportAll).toHaveBeenCalledTimes(1);
    });

    it('computes tab metadata corresponding to requested chartId', async () => {
      const apiSpl = await renderHook({chartId: 'SPL'});
      expect(apiSpl.meta.value).toEqual(TAB_META['SPL']);

      const apiPhase = await renderHook({chartId: 'Phase'});
      expect(apiPhase.meta.value).toEqual(TAB_META['Phase']);
    });

    it('builds currentDesign with focused project solverParams and box type', async () => {
      const project = createTestProject();
      const api = await renderHook({chartId: 'SPL'}, project);
      expect(api.currentDesign.value.box).toBe('sealed');
      expect(api.currentDesign.value.color).toBe(DPAL[0]);
      expect(api.currentDesign.value.name).toBe('W5 sealed');
      expect(api.currentDesign.value.driver?.values.Fs_hz).toBe(40);
    });

    it('honours custom primaryColor when provided in props', async () => {
      const api = await renderHook({chartId: 'SPL', primaryColor: '#ff0000'});
      expect(api.currentDesign.value.color).toBe('#ff0000');
    });

    it('tracks warningsDismissed state and resets when dismissWarnings is called', async () => {
      const api = await renderHook({chartId: 'SPL'});
      expect(api.warningsDismissed.value).toBe(false);
      api.dismissWarnings();
      expect(api.warningsDismissed.value).toBe(true);
    });

    it('keeps a warning dismissed when the chart redraws with the same warning', async () => {
      const saved = openISDProjectSessionJsonSchema.parse(JSON.parse(readSampleProject().toString('utf8')));
      saved.saved.box.vented.vent.length_m = {state: 'E', value: -0.01};
      vi.stubGlobal('FileReader', class {
        result: ArrayBuffer | null = null;
        onload?: () => void;

        async readAsArrayBuffer(file: File) {
          this.result = await file.arrayBuffer();
          this.onload?.();
        }
      });
      await logic.designIO.importFile(new File([JSON.stringify(saved)], 'negative-port-length.owpr'));
      const [project] = appState.openProjects();
      if (!project) throw new Error('The sample project did not open');
      const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, logic.engine), logic);
      await vi.waitFor(() => expect(api.viewPlot.value).not.toBeNull());
      const warnings = api.warnings.value;
      expect(warnings[0]?.message).toMatch(/^Vent length is -1 cm/);
      api.dismissWarnings();

      const plotBefore = api.viewPlot.value;
      project.name.set('Renamed project');
      await nextTick();
      expect(api.viewPlot.value).not.toBe(plotBefore);
      expect(api.warnings.value).toEqual(warnings);
      expect(api.warningsDismissed.value).toBe(true);
    });
    describe('Auto Y', () => {
      // Waits for the condition, never a fixed sleep: the store's sweep has landed the curves for
      // the last edit once `appState.curvesData` holds a new value.
      const curvesLanded = (before: unknown) => vi.waitFor(() => expect(appState.curvesData.value).not.toBe(before), {timeout: 30_000});

      it('off freezes the shown Y range as the chart override; a data change keeps it; on clears it', async () => {
        presentationState.yRanges = {};
        const project = createTestProject();
        project.driver.specs.Sd_m2.set(0.0094);
        project.driver.specs.Re_ohm.set(3.4);
        project.driver.specs.Le_H.set(0.34e-3);
        project.driver.specs.Xmax_m.set(0.00925);
        project.driver.specs.Pe_W.set(80);
        const beforeAdd = appState.curvesData.value;
        appState.addProject(project);
        const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, createEngine()), logic);
        await curvesLanded(beforeAdd);
        await vi.waitFor(() => expect(api.viewPlot.value).not.toBeNull(), {timeout: 30_000});
        expect(api.autoY.value).toBe(true);
        const shown = api.viewPlot.value!.levelAxis;
        const label = api.yRangeLabel.value;

        api.setAutoY(false);
        expect(api.autoY.value).toBe(false);
        expect(presentationState.yRanges.SPL).toEqual({min: shown.min, max: shown.max});

        const beforeEdit = appState.curvesData.value;
        project.box.sealed.volume_m3.set(0.002);
        await curvesLanded(beforeEdit);
        expect(presentationState.yRanges.SPL).toEqual({min: shown.min, max: shown.max});
        expect(api.viewPlot.value!.levelAxis.min).toBe(shown.min);
        expect(api.viewPlot.value!.levelAxis.max).toBe(shown.max);
        expect(api.yRangeLabel.value).toBe(label);

        api.setAutoY(true);
        expect(api.autoY.value).toBe(true);
        expect(presentationState.yRanges.SPL).toBeUndefined();
      });

      it('Reset to auto-scale (the override removed elsewhere) turns Auto Y back on', () => {
        presentationState.yRanges = {SPL: {min: 0, max: 100}};
        const project = createTestProject();
        const api = runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, createEngine()), logic);
        expect(api.autoY.value).toBe(false);
        delete presentationState.yRanges.SPL;
        expect(api.autoY.value).toBe(true);
      });
    });

    describe('F3 and F10 on the transfer function chart', () => {
      function hookOn(project: OpenISDProject, chartId: 'TFMag' | 'SPL') {
        return runHook(computed(() => project), () => useGraphPanel({chartId}, createEngine()), logic);
      }

      it('jumpCursorTo pins and locks the cursor at the frequency, also when already locked elsewhere', () => {
        const project = createTestProject();
        const api = hookOn(project, 'TFMag');
        api.clickCursorAt(200);
        api.jumpCursorTo(55);
        expect(project.cursorLocked.value).toBe(true);
        expect(project.pinnedF.value).toBe(55);
        expect(project.cursorF.value).toBe(55);
      });

      it('rolloffs is empty with no plot to read them from', () => {
        expect(hookOn(createTestProject(), 'TFMag').rolloffs.value).toEqual([]);
      });

      it('rolloffs names F3 then F10 on the transfer function chart, and none on SPL', async () => {
        const project = createTestProject();
        project.driver.specs.Sd_m2.set(0.0094);
        project.driver.specs.Re_ohm.set(3.4);
        project.driver.specs.Le_H.set(0.34e-3);
        project.driver.specs.Xmax_m.set(0.00925);
        project.driver.specs.Pe_W.set(80);
        appState.addProject(project);
        const tf = hookOn(project, 'TFMag');
        const spl = hookOn(project, 'SPL');
        await vi.waitFor(() => expect(tf.rolloffs.value.length).toBe(2), {timeout: 30_000});
        expect(tf.rolloffs.value.map(r => r.label)).toEqual(['F3', 'F10']);
        expect(spl.rolloffs.value).toEqual([]);
      });
    });

    describe('clickCursorAt', () => {
      function hookOn(project: OpenISDProject) {
        return runHook(computed(() => project), () => useGraphPanel({chartId: 'SPL'}, createEngine()), logic);
      }

      it('a click on an unlocked chart locks the cursor at that frequency', () => {
        const project = createTestProject();
        hookOn(project).clickCursorAt(200);
        expect(project.cursorLocked.value).toBe(true);
        expect(project.pinnedF.value).toBe(200);
        expect(project.cursorF.value).toBe(200);
      });

      it('a click elsewhere while locked moves the cursor there and unlocks it', () => {
        const project = createTestProject();
        const api = hookOn(project);
        api.clickCursorAt(200);
        api.clickCursorAt(2000);
        expect(project.cursorLocked.value).toBe(false);
        expect(project.pinnedF.value).toBe(2000);
        expect(project.cursorF.value).toBe(2000);
      });

      it('a click near the pinned point while locked unlocks without moving it', () => {
        const project = createTestProject();
        const api = hookOn(project);
        api.clickCursorAt(200);
        api.clickCursorAt(201);
        expect(project.cursorLocked.value).toBe(false);
        expect(project.pinnedF.value).toBe(200);
      });
    });
  });
});
