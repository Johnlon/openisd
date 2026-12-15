/**
 * `MobileDriverTab.vue`'s hook — the driver identity readout, num-drivers, and wiring. Reads/writes
 * the focused project's own fields directly (`nDrivers`/`wiring` are plain domain setters — no
 * decision made here); browsing/editing a driver reuses the app's existing global overlays
 * (`DriverBrowser`, `DriverEditorModal`), reached the same way the desktop shell reaches them.
 */
import {computed, watch} from 'vue';
import {NumberField, PhoneHelp} from '@openisd/design/fields';
import {reportDisagreementsSeen} from '../logic/telemetry/valuesProblem.js';
import {useFocusedProject} from '../logic/focusedProjectContext.js';
import {useApp} from '../logic/app.js';
import {useFeatureUse} from './telemetryContext.js';
import {selectedOption} from '../logic/domEvents.js';


export function useMobileDriverTab() {
  const {appState, driverBrowsing, presentation: presentationState} = useApp();
  const {driverName, projectChanged} = appState;
  const project = useFocusedProject();
  const { selection } = useApp();
  const featureUse = useFeatureUse();

  const brand = computed(() => { void projectChanged.value; return project.value.driver.brand.value; });
  const model = computed(() => { void projectChanged.value; return project.value.driver.model.value || driverName.value; });

  /** Brand and model on one line, for the name box. */
  const fullName = computed(() => [brand.value, model.value].filter(part => part !== '').join(' '));

  /** The driver's key figures, including the Qts of the chart's single-BL circuit when BL is entered. */
  const keyFigures = computed(() => {
    void projectChanged.value;
    const p = project.value;
    const driver = p.driver;
    const spec = driver.specs;
    const statedQts = spec.Qts.value;
    const chart = spec.BL_Tm.entered && !p.winisdDriverModel.value
      ? driver.chartResonanceFigures(p.air) : null;
    const showChartQts = chart !== null && (statedQts === null || NumberField.QTS.format(chart.Qts) !== NumberField.QTS.format(statedQts));
    return {Fs: spec.Fs_hz.value, Qts: chart?.Qts ?? statedQts, showChartQts, Vas: spec.Vas_m3.value, Re: spec.Re_ohm.value, Xmax: spec.Xmax_m.value};
  });
  /** The stated values that disagree with each other, as the Driver Editor lists them. */
  const consistencyReasons = computed(() => {
    void projectChanged.value;
    return project.value.driver.inconsistentInputReasons();
  });
  watch(consistencyReasons, reasons => { if (reasons.length > 0) reportDisagreementsSeen(featureUse, project.value.driver); }, {immediate: true});

  const isobarik = computed(() => { void projectChanged.value; return project.value.loading.value === 'isobaric'; });
  /** Keep the help labels and units aligned with the controls shown. */
  const driverHelp = computed(() => { void projectChanged.value; return PhoneHelp.driver(project.value.driverWiringApplies, isobarik.value); });

  function browseDrivers(): void { presentationState.browseOpen = true; }
  function editDriver(): void { featureUse.feature('driver_editor'); selection.editProjectDriver(); }
  /** The "N values disagree" link: the same editor, with its disagreement list showing. */
  function showDisagreements(): void { featureUse.feature('driver_editor'); selection.editProjectDriver(true); }

  return {
    project, brand, model, fullName, isobarik, driverHelp, keyFigures, consistencyReasons, browseDrivers, editDriver, showDisagreements,
    showDriverInfo: driverBrowsing.showProjectDriverInfo,
    selectedOption,
  };
}
