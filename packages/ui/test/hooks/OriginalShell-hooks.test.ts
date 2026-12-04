import {describe, expect, it, vi} from 'vitest';
import {computed, nextTick, ref, shallowRef} from 'vue';
import {createApp} from 'vue';
import {APP_LOGIC} from '../../src/logic/app.js';
import {FOCUSED_PROJECT} from '../../src/logic/focusedProjectContext.js';
import {SplashModalKey} from '../../src/hooks/SplashModal-hooks.js';
import {provideCloudSync} from '../../src/hooks/CloudSync-hooks.js';
import {createCloudUiStore, createMemoryStorage} from '@openisd/persistence';
import {DriverId, ProjectId} from '@openisd/design/cloud';
import {testAppLogic} from './testAppLogic.js';
import {createEngine} from '@openisd/design/engine';
import {OpenISDProject, ProjectBuilder} from '@openisd/design';
import {provideTelemetryUi} from '../../src/hooks/telemetryContext.js';
import {recordingTelemetryUi} from '../fixtures/recordingTelemetryUi.js';
import {
  createEnvironmentAir,
  fillBlankMeta,
  useOriginalShell,
} from '../../src/hooks/OriginalShell-hooks.js';

function createCompleteProject() {
  const engine = createEngine();
  const project = ProjectBuilder.empty(engine);
  project.driver.specs.Fs_hz.set(40);
  project.driver.specs.Qts.set(0.38);
  project.driver.specs.Qes.set(0.45);
  project.driver.specs.Vas_m3.set(0.03);
  project.box.sealed.volume_m3.set(0.012);
  return {engine, project};
}

describe('OriginalShell-hooks', () => {
  it('opens a project conflict as a project and a driver conflict in the driver browser', () => {
    const logic = testAppLogic();
    const project = ProjectBuilder.empty(logic.engine);
    project.driver.specs.Fs_hz.set(40);
    project.driver.specs.Qts.set(0.38);
    project.driver.specs.Qes.set(0.45);
    project.driver.specs.Vas_m3.set(0.03);
    project.box.sealed.volume_m3.set(0.012);
    logic.projectRepo.storeNew(project);
    const storedProjectId = logic.projectRepo.listStoredProjects()[0]!.id;
    const app = createApp({render: () => null});
    app.provide(APP_LOGIC, logic);
    app.provide(FOCUSED_PROJECT, computed(() => project));
    app.provide(SplashModalKey, {
      open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
      dismiss: () => undefined, show: () => undefined,
    });
    provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));
    const shell = app.runWithContext(() => useOriginalShell());

    shell.handleCloudOpenConflict(ProjectId.of(storedProjectId)!);
    shell.handleCloudOpenConflict(DriverId.of('missing-driver')!);

    expect(shell.presentationState.browseOpen).toBe(true);
    const anchor = {href: '', download: '', click: vi.fn()};
    vi.stubGlobal('document', {createElement: vi.fn(() => anchor)});
    const createObjectUrl = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:test');
    try {
      shell.exportProjectsArchive();
      expect(anchor.download).toMatch(/^openisd-projects-.*\.json$/);
      expect(anchor.href).toBe('blob:test');
      expect(anchor.click).toHaveBeenCalledOnce();
      expect(createObjectUrl).toHaveBeenCalledOnce();
    } finally {
      vi.unstubAllGlobals();
      vi.restoreAllMocks();
    }
  });
;

  // The tab remembered from last time
  // is not a use of the tab: only a tab the user opens counts.
  /** The desktop shell on a complete project, its usage events recorded. `tab` is the tab remembered from last time. */
  function recordedShell(tab: string) {
    const {telemetryUi, events} = recordingTelemetryUi();
    const logic = testAppLogic();
    logic.presentation.ui.originalProjectTab = tab;
    const {project} = createCompleteProject();
    const app = createApp({render: () => null});
    app.provide(APP_LOGIC, logic);
    app.provide(FOCUSED_PROJECT, computed(() => project));
    app.provide(SplashModalKey, {
      open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
      dismiss: () => undefined, show: () => undefined,
    });
    provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));
    provideTelemetryUi(app, telemetryUi);
    return {shell: app.runWithContext(() => useOriginalShell()), events};
  }

  it('a cancelled touch drag stops resizing the navigation panel', () => {
    const {shell} = recordedShell('box');
    vi.stubGlobal('HTMLElement', class extends EventTarget {});
    vi.stubGlobal('PointerEvent', class extends Event {});
    const handle = new HTMLElement();
    Object.defineProperty(handle, 'setPointerCapture', {value: vi.fn()});
    shell.mainEl.value = new HTMLElement();
    Object.defineProperty(shell.mainEl.value, 'getBoundingClientRect', {value: () => ({left: 0})});
    const down = new PointerEvent('pointerdown');
    Object.defineProperties(down, {
      currentTarget: {value: handle}, pointerId: {value: 7}, preventDefault: {value: vi.fn()},
    });
    shell.onNavSplitDown(down);
    handle.dispatchEvent(new Event('pointercancel'));
    const move = new Event('pointermove');
    Object.defineProperty(move, 'clientX', {value: 420});
    handle.dispatchEvent(move);
    expect(shell.mainStyle.value.gridTemplateColumns).toBe('200px 7px 1fr');
    vi.unstubAllGlobals();
  });

  // The tab remembered from last time
  // is not a use of the tab: only a tab the user opens counts.
  it('counts Filters when the user opens it, not when the app starts on it', async () => {
    const {shell, events} = recordedShell('filters');
    await nextTick();
    expect(events).not.toContainEqual({kind: 'feature', name: 'filters'});

    shell.activeTab.value = 'box';
    await nextTick();
    shell.activeTab.value = 'filters';
    await nextTick();
    expect(events).toContainEqual({kind: 'feature', name: 'filters'});
  });

  it('keeps pre-existing edits unsaved when filling blank project metadata', async () => {
    const logic = testAppLogic();
    const {project} = createCompleteProject();
    project.creator.set('');
    project.created.set('');
    project.modified.set('');
    project.save();
    project.name.set('Unsaved edit');
    logic.presentation.ui.username = 'Test user';
    logic.appState.addProject(project);
    const app = createApp({render: () => null});
    app.provide(APP_LOGIC, logic);
    app.provide(FOCUSED_PROJECT, computed(() => project));
    app.provide(SplashModalKey, {
      open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
      dismiss: () => undefined, show: () => undefined,
    });
    provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));

    app.runWithContext(() => useOriginalShell());
    await nextTick();

    expect(project.creator.value).toBe('Test user');
    expect(project.created.value).not.toBe('');
    expect(project.modified.value).not.toBe('');
    expect(project.name.value).toBe('Unsaved edit');
    expect(project.isModified()).toBe(true);
  });

  it('counts the Driver Editor opened and a skin switch', () => {
    const {shell, events} = recordedShell('box');
    shell.startEdit();
    expect(events).toContainEqual({kind: 'feature', name: 'driver_editor'});
    shell.switchToMobile();
    expect(events).toContainEqual({kind: 'feature', name: 'skin_switch'});
  });

  it('counts the signal generator switched on', async () => {
    const {shell, events} = recordedShell('signal');
    shell.genOn.value = true;
    await nextTick();
    expect(events).toContainEqual({kind: 'feature', name: 'signal_generator'});
  });

  it('the desktop compat checkboxes set the switch through the counting setter', () => {
    const {shell, events} = recordedShell('advanced');
    const before = shell.project.value.winisdVaModel.value;
    shell.setCompatSwitch(shell.project.value.winisdVaModel, !before);
    expect(shell.project.value.winisdVaModel.value).toBe(!before);
    expect(events).toContainEqual({kind: 'feature', name: 'compat_switch'});
  });

  describe('createEnvironmentAir', () => {

    function harness(project: OpenISDProject) {
      const projectRef = shallowRef(project);
      const projectChanged = ref(0);
      // `tick` stands in for the app's change counter, which bumps after every domain write.
      const tick = (): void => { projectChanged.value++; };
      return {
        tick,
        ...createEnvironmentAir({
          project: computed(() => projectRef.value),
          projectChanged,
        }),
      };
    }

    it('is stored (the app level copied in as entered) on a new project, and reads calculated once cleared', () => {
      const {project} = createCompleteProject();
      const {tick, envTempStored, advTemp, envTempDq} = harness(project);

      expect(envTempStored.value).toBe(true);
      project.envTempK.clear();
      tick();
      expect(envTempStored.value).toBe(false);
      expect(advTemp.value).not.toBeNull();
      expect(envTempDq.value.dq).toEqual([]);
      expect(envTempDq.value.dqState).toMatch(/^[ECN]$/);

      project.envTempK.set(310);
      tick();
      expect(envTempStored.value).toBe(true);
      expect(advTemp.value).toBe(310);
    });

    it('the same stored/calculated split holds for humidity and pressure', () => {
      const {project} = createCompleteProject();
      const {tick, envHumidityStored, advHumidity, envPressureStored, advPressure} = harness(project);

      expect(envHumidityStored.value).toBe(true);
      expect(envPressureStored.value).toBe(true);
      project.envHumidityPct.clear();
      project.envPressurePa.clear();
      tick();
      expect(envHumidityStored.value).toBe(false);
      expect(envPressureStored.value).toBe(false);

      project.envHumidityPct.set(60);
      project.envPressurePa.set(99000);
      tick();

      expect(envHumidityStored.value).toBe(true);
      expect(advHumidity.value).toBe(60);
      expect(envPressureStored.value).toBe(true);
      expect(advPressure.value).toBe(99000);
    });

    it('setting advTemp to a finite number enters it; a non-finite write clears it back to calculated', () => {
      const {project} = createCompleteProject();
      const {tick, advTemp, envTempStored} = harness(project);

      advTemp.value = 300;
      tick();
      expect(envTempStored.value).toBe(true);
      expect(project.envTempK.value).toBe(300);

      advTemp.value = null;
      tick();
      expect(envTempStored.value).toBe(false);
    });

    it('shows the field\'s own mark, with its reason, for a temperature the air model does not cover', () => {
      const {project} = createCompleteProject();
      const {tick, advTemp, envTempDq} = harness(project);

      advTemp.value = 5000;
      tick();
      expect(envTempDq.value.dq).toEqual(project.envTempK.dq.map(issue => issue.text));
      expect(envTempDq.value.dq.length).toBeGreaterThan(0);
    });

    it('shows a mark with the reason on a typed c the air cannot honour and on the temperature it could not solve', () => {
      const {project} = createCompleteProject();
      const {tick, advSoundVelocity, envSoundVelocityDq, envTempDq} = harness(project);

      project.clearAir();
      advSoundVelocity.value = 900;
      tick();
      expect(envSoundVelocityDq.value.dq.join(' ')).toContain('no temperature in range gives this c');
      expect(envTempDq.value.dq.join(' ')).toContain('no temperature in range gives this c');
      expect(envSoundVelocityDq.value.dqState).toBe('E');
    });

    it('clearing each air field text clears its entry and reads back as the app default, calculated', () => {
      const {project} = createCompleteProject();
      const {tick, advTemp, advHumidity, advPressure, envTempStored, envHumidityStored, envPressureStored} = harness(project);

      const appDefaults = {temp: advTemp.value, humidity: advHumidity.value, pressure: advPressure.value};
      advTemp.value = 300;
      advHumidity.value = 50;
      advPressure.value = 100000;
      advTemp.value = null;
      advHumidity.value = null;
      advPressure.value = null;
      tick();

      expect(envTempStored.value).toBe(false);
      expect(envHumidityStored.value).toBe(false);
      expect(envPressureStored.value).toBe(false);
      expect(advTemp.value).toBe(appDefaults.temp);
      expect(advHumidity.value).toBe(appDefaults.humidity);
      expect(advPressure.value).toBe(appDefaults.pressure);
    });

    it('resetAirToAppDefaults empties all five fields; the solver fills them from the app levels as calculated', () => {
      const {project} = createCompleteProject();
      const {resetAirToAppDefaults, tick, advTemp, advHumidity, advPressure, advAir, envTempStored} = harness(project);
      advTemp.value = 250;
      advHumidity.value = 90;
      advPressure.value = 90000;
      project.envC_m_per_s.set(330);
      tick();
      expect(envTempStored.value).toBe(true);

      resetAirToAppDefaults();
      tick();

      expect(advTemp.value).toBe(293.15);
      expect(envTempStored.value).toBe(false);
      expect(project.envC_m_per_s.entered).toBe(false);
      expect(project.envHumidityPct.calculated).toBe(true);
      expect(project.envPressurePa.calculated).toBe(true);
      expect(advAir.value.c).not.toBe(330);
    });

    it('advAir recomputes when the entered air fields change', () => {
      const {project} = createCompleteProject();
      const {tick, advAir, advTemp, advPressure} = harness(project);

      const before = advAir.value;
      advTemp.value = 250;
      advPressure.value = 90000;
      tick();
      const after = advAir.value;

      expect(after).not.toEqual(before);
    });
  });

  describe('fillBlankMeta', () => {
    function blankMetaProject() {
      const {project} = createCompleteProject();
      project.created.set('');
      project.modified.set('');
      project.creator.set('');
      return project;
    }

    it('stamps created/modified with the given date, in WinISD\'s YYYYMMDD format', () => {
      const project = blankMetaProject();

      const changed = fillBlankMeta(project, null, '20260304');

      expect(changed).toBe(true);
      expect(project.created.value).toBe('20260304');
      expect(project.modified.value).toBe('20260304');
    });

    it('stamps creator from the given username when known', () => {
      const project = blankMetaProject();

      fillBlankMeta(project, 'johnl', '20260304');

      expect(project.creator.value).toBe('johnl');
    });

    it('leaves creator blank — never a hardcoded fallback — when no username is known', () => {
      const project = blankMetaProject();

      const changed = fillBlankMeta(project, null, '20260304');

      expect(project.creator.value).toBe('');
      expect(changed).toBe(true);
    });

    it('reports no change, and touches nothing, once nothing is blank', () => {
      const {project} = createCompleteProject();
      project.creator.set('someone');

      const changed = fillBlankMeta(project, 'johnl', '20260304');

      expect(changed).toBe(false);
      expect(project.creator.value).toBe('someone');
    });
  });

  // T885 reported disagreeing values from an immediate watch that read the focused project, so the
  // shell threw "no project is focused" on the empty start screen (pr-gate visual job, run 44230142710).
  it('starts on the empty screen, with no project focused, without reading the focused project', () => {
    const app = createApp({render: () => null});
    app.provide(APP_LOGIC, testAppLogic());
    const noProjectFocused = (): OpenISDProject => { throw new Error('no project is focused'); };
    app.provide(FOCUSED_PROJECT, computed(() => noProjectFocused()));
    app.provide(SplashModalKey, {
      open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
      dismiss: () => undefined, show: () => undefined,
    });
    provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));
    expect(() => app.runWithContext(() => useOriginalShell())).not.toThrow();
  });

  describe('cursor frequency input', () => {
    function shellOn(project: OpenISDProject) {
      const app = createApp({render: () => null});
      const logic = testAppLogic();
      logic.appState.addProject(project);
      app.provide(APP_LOGIC, logic);
      app.provide(FOCUSED_PROJECT, computed(() => project));
      app.provide(SplashModalKey, {
        open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
        dismiss: () => undefined, show: () => undefined,
      });
      provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));
      return app.runWithContext(() => useOriginalShell());
    }

    it('reads a decimal comma as a decimal when the user leaves the box', () => {
      const {project} = createCompleteProject();
      const shell = shellOn(project);
      shell.onHzInputFocus();
      shell.hzInputText.value = '50,5';
      shell.onHzInputBlur();
      expect(project.pinnedF.value).toBe(50.5);
      expect(project.cursorLocked.value).toBe(true);
    });

    it('does not lock the cursor when the user focuses and leaves without editing', () => {
      const {project} = createCompleteProject();
      project.cursorF.set(50);
      const shell = shellOn(project);
      shell.onHzInputFocus();
      shell.onHzInputBlur();
      expect(project.cursorLocked.value).toBe(false);
    });

    it('keeps invalid text exactly as typed and flags it after blur and refocus', () => {
      const {project} = createCompleteProject();
      const shell = shellOn(project);
      shell.onHzInputFocus();
      shell.hzInputText.value = '50,5x';
      shell.onHzInputBlur();
      expect(shell.hzInputText.value).toBe('50,5x');
      expect(shell.hzInputInvalid.value).toBe(true);
      shell.onHzInputFocus();
      expect(shell.hzInputText.value).toBe('50,5x');
      expect(shell.hzInputInvalid.value).toBe(true);
    });

    it('saves invalid cursor text with the project and restores the chart note after reopening', () => {
      const {project} = createCompleteProject();
      const shell = shellOn(project);
      shell.onHzInputFocus();
      shell.hzInputText.value = '50,5x';
      shell.onHzInputBlur();
      expect(project.cursorDraft.value).toBe('50,5x');
      expect(project.isModified()).toBe(true);
      expect(project.pinnedF.value).toBeNull();
      expect(project.cursorF.value).toBeNull();
      expect(shell.chartCursorNote.value).toContain('Cursor frequency');

      const storage = testAppLogic();
      expect(storage.projectRepo.storeNew(project).kind).toBe('saved');
      const storedId = storage.projectRepo.listStoredProjects()[0]!.id;
      const reopened = storage.projectRepo.loadStoredProject(storedId);
      expect(Array.isArray(reopened)).toBe(false);
      if (Array.isArray(reopened)) throw new Error(reopened.join('; '));
      const reopenedShell = shellOn(reopened);
      expect(reopenedShell.hzInputText.value).toBe('50,5x');
      expect(reopenedShell.hzInputInvalid.value).toBe(true);
      expect(reopenedShell.chartCursorNote.value).toContain('Cursor frequency');
    });
  });

  describe('frequency nudge buttons (startNudge)', () => {
    function shellOn(project: OpenISDProject) {
      const app = createApp({render: () => null});
      const logic = testAppLogic();
      logic.appState.addProject(project);
      app.provide(APP_LOGIC, logic);
      app.provide(FOCUSED_PROJECT, computed(() => project));
      app.provide(SplashModalKey, {
        open: computed(() => false), driverCount: ref(null), passiveRadiatorCount: ref(null), versions: ref(null), bannerVersion: computed(() => ''), aboutLabel: computed(() => 'About OpenISD'),
        dismiss: () => undefined, show: () => undefined,
      });
      provideCloudSync(app, null, createCloudUiStore(createMemoryStorage()));
      return app.runWithContext(() => useOriginalShell());
    }

    it('nudging up from a pinned frequency multiplies it by 1.02 and locks the cursor there', () => {
      const {project} = createCompleteProject();
      project.pinnedF.set(100);
      const shell = shellOn(project);
      shell.startNudge(1);
      shell.stopNudge();
      expect(project.pinnedF.value).toBeCloseTo(102, 10);
      expect(project.cursorF.value).toBeCloseTo(102, 10);
      expect(project.cursorLocked.value).toBe(true);
    });

    it('nudging down divides by 1.02', () => {
      const {project} = createCompleteProject();
      project.pinnedF.set(100);
      const shell = shellOn(project);
      shell.startNudge(-1);
      shell.stopNudge();
      expect(project.pinnedF.value).toBeCloseTo(100 / 1.02, 10);
    });

    it('nudging up with nothing pinned starts from the geometric mean of the axis', () => {
      const {project} = createCompleteProject();
      const shell = shellOn(project);
      shell.startNudge(1);
      shell.stopNudge();
      expect(project.pinnedF.value).toBeCloseTo(Math.sqrt(10 * 1000) * 1.02, 6);
    });
  });
});
