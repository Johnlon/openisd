import type {FeatureUse} from '../logic/telemetry/featureUse.js';
import {computed, ref, shallowRef} from 'vue';
import {NumberField, PHONE_MAX_SIGNIFICANT, type PhoneHelpSection} from '@openisd/design/fields';
import {useEscToClose} from '../logic/useEscToClose.js';
import type {OpenISDDriver, OpenISDDriverStandalone, Precise, Readable} from '@openisd/design';
import type {Air} from '@openisd/design/engine';
import type {MyDriverRepo, SavedWrite} from '@openisd/persistence';
import type {NumSpecField} from '../logic/appState.js';
import type {EditorDraftSeed} from '../logic/driverSelection.js';
import type {Logging} from '../logging/flash.js';
import {libraryWriteReason} from '../logic/backupRefusal.js';
import type {SaveNameField} from './saveNameField.js';
import {formatFieldWithUnit} from './useUnitReadouts.js';

/**
 * Plain-function reads and writes for the driver editor (DriverEditorModal.vue), parameterised on
 * the draft driver rather than closing over component state, plus the editor’s help-popup state.
 * A field's own DQ reason is `UIField`'s (`dqReason`); the chart-blocking and inconsistent-input
 * lists are the driver's own (`OpenISDDriver.chartBlockingReasons()`).
 */

export function ebpVal(driver: OpenISDDriver): number | null {
  return driver.specs.EBP_hz.value;
}

/** Show the chart's damping figures when they differ from the editable driver data. */
export function chartQualityOf(driver: OpenISDDriver, air: Air | null): {qes: string; qts: string} | null {
  const {BL_Tm, Qes, Qts} = driver.specs;
  if (!BL_Tm.entered) return null;
  const figures = driver.chartResonanceFigures(air);
  if (figures === null) return null;
  const qes = NumberField.QES.format(figures.Qes);
  const qts = NumberField.QTS.format(figures.Qts);
  const statedQes = Qes.value === null ? '' : NumberField.QES.format(Qes.value);
  const statedQts = Qts.value === null ? '' : NumberField.QTS.format(Qts.value);
  return qes === statedQes && qts === statedQts ? null : {qes, qts};
}

/** A save that worked is counted once. */
export function commitMyDriver(myDrivers: MyDriverRepo, featureUse: FeatureUse, driver: OpenISDDriverStandalone, replacesUuid: string | undefined): SavedWrite {
  const result = myDrivers.upsert(driver, replacesUuid);
  if (typeof result === 'string') return result;
  featureUse.feature('save_my_driver');
  return 'done';
}

interface MyDriverSaveOptions {
  myDrivers: MyDriverRepo;
  featureUse: FeatureUse;
  logging: Pick<Logging, 'flash'>;
  subject: EditorDraftSeed;
  driver: () => OpenISDDriverStandalone;
  copyAsNew: (driver: OpenISDDriverStandalone) => OpenISDDriverStandalone;
  draftChanged: () => void;
  close: () => void;
}

export function useMyDriverSave(options: MyDriverSaveOptions) {
  const {myDrivers, featureUse, logging, subject, driver, copyAsNew, draftChanged, close} = options;
  const openedUuid = subject.kind === 'myDriver' ? subject.openedAs || undefined : undefined;
  const saveFailure = ref('');
  const copiedMsg = ref('');
  const saveMyDialogOpen = ref(false);
  const renameQuestionOpen = ref(false);
  const saveBrand = ref('');
  const saveModel = ref('');
  const isCopyAction = ref(false);
  const canSave = computed(() => !!saveBrand.value.trim() && !!saveModel.value.trim());
  const saveMyFields: readonly SaveNameField[] = [
    {label: 'Brand', placeholder: 'Brand name', text: saveBrand, inputClass: 'save-brand-input'},
    {label: 'Model', placeholder: 'Model (e.g. E150HE-44)', text: saveModel, inputClass: 'save-model-input'},
  ];

  function openSaveMyDialog(forCopy: boolean): void {
    const draft = driver();
    saveBrand.value = draft.brand.value || '';
    saveModel.value = draft.model.value || '';
    isCopyAction.value = forCopy;
    saveMyDialogOpen.value = true;
  }

  function finishSave(draft: OpenISDDriverStandalone, uuid: string | undefined, action: 'copy' | 'save'): void {
    const result = commitMyDriver(myDrivers, featureUse, draft, uuid);
    if (result !== 'done') {
      const message = action === 'copy' ? 'Copy not saved.' : 'Driver not saved.';
      saveFailure.value = `${message} ${libraryWriteReason(result)}`;
      return;
    }
    logging.flash(action === 'copy' ? 'Saved as a copy to My Drivers' : 'Saved to My Drivers');
    close();
  }

  function saveRenameInPlace(): void {
    renameQuestionOpen.value = false;
    finishSave(driver(), openedUuid, 'save');
  }

  function saveAsCopy(): void {
    renameQuestionOpen.value = false;
    finishSave(copyAsNew(driver()), undefined, 'copy');
  }

  function confirmSaveToMyDrivers(): void {
    if (!canSave.value) return;
    saveMyDialogOpen.value = false;
    saveFailure.value = '';
    if (isCopyAction.value) {
      // The name typed here belongs to the library copy only; the driver being edited keeps its own.
      const copy = copyAsNew(driver());
      copy.brand.set(saveBrand.value.trim());
      copy.model.set(saveModel.value.trim());
      const result = myDrivers.upsert(copy, undefined);
      if (typeof result === 'string') {
        saveFailure.value = `Copy not saved. ${libraryWriteReason(result)}`;
        return;
      }
      copiedMsg.value = 'Copied to My Drivers';
      logging.flash(copiedMsg.value);
      setTimeout(() => { copiedMsg.value = ''; }, 2000);
      return;
    }

    const draft = driver();
    draft.brand.set(saveBrand.value.trim());
    draft.model.set(saveModel.value.trim());
    draftChanged();
    if (openedUuid === undefined) {
      finishSave(copyAsNew(draft), undefined, 'save');
      return;
    }
    const saved = myDrivers.read();
    if (saved.kind !== 'ok') {
      const reason = libraryWriteReason(saved.kind === 'unavailable' ? 'readFailed' : 'refused');
      saveFailure.value = `Driver not saved. ${reason}`;
      return;
    }
    const original = saved.drivers.find(entry => entry.uuid === openedUuid)?.driver;
    if (original === undefined) {
      finishSave(copyAsNew(draft), undefined, 'save');
    } else if (original.brand.value !== draft.brand.value || original.model.value !== draft.model.value) {
      renameQuestionOpen.value = true;
    } else {
      finishSave(draft, openedUuid, 'save');
    }
  }

  return {
    saveFailure, copiedMsg, saveMyDialogOpen, renameQuestionOpen, saveMyFields, canSave,
    openSaveMyDialog, confirmSaveToMyDrivers, saveRenameInPlace, saveAsCopy,
  };
}

export function useDriverEditorHelp() {
  const helpSection = shallowRef<PhoneHelpSection | null>(null);
  const showHelp = (section: PhoneHelpSection): void => { helpSection.value = section; };
  const closeHelp = (): void => { helpSection.value = null; };
  useEscToClose(() => helpSection.value !== null, closeHelp);
  return {helpSection, showHelp, closeHelp};
}

interface DimensionLabel {
  readonly label: string;
  readonly figure: string;
}

export interface DriverDimensionLabels {
  readonly outer: DimensionLabel;
  readonly basket: DimensionLabel;
  readonly magnet: DimensionLabel;
  readonly thick: DimensionLabel;
  readonly magnetDepth: DimensionLabel;
  readonly depth: DimensionLabel;
}

export function useDriverDimensionLabels(
  readField: (key: NumSpecField) => Readable<number | null> & Precise,
  readTokens: () => Readonly<Record<string, string>>,
) {
  return computed<DriverDimensionLabels>(() => {
    const tokens = readTokens();
    function dimension(key: NumSpecField, field: NumberField): DimensionLabel {
      const {value, precision} = readField(key);
      const quantity = value === null ? null : {valueSI: value, halfWidthSI: precision};
      return {label: field.label, figure: formatFieldWithUnit(field, quantity, tokens, PHONE_MAX_SIGNIFICANT)};
    }
    return {
      outer: dimension('Outer_m', NumberField.OUTER_M),
      basket: dimension('Basket_m', NumberField.BASKET_M),
      magnet: dimension('Magnet_m', NumberField.MAGNET_M),
      thick: dimension('Thick_m', NumberField.THICK_M),
      magnetDepth: dimension('MagDepth_m', NumberField.MAGDEPTH_M),
      depth: dimension('Depth_m', NumberField.DEPTH_M),
    };
  });
}
