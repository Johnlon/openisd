/**
 * The driver editor's editing session — Layer 3 of the editor's layered memory: a DETACHED
 * driver, isolated from the design until OK.
 *
 * It lives here rather than in `DriverEditorModal.vue` because constructing, detaching and
 * committing a driver is logic, not presentation. The component asks for a draft, reads and writes fields
 * through the handle, and asks to commit; it never names `OpenISDDriver` or the domain's
 * wiring enum.
 */
import {OpenISDDriver, OpenISDDriverStandalone, type ExcursionConvention, type ExcursionFigure, type VoiceCoilWiring} from '@openisd/design';
import {type SelectorOption, MEASURED_WIRING_NOT_STATED_LABEL, VC_CONNECTION_OPTIONS} from '@openisd/design/fields';
import type {AppServices, OpenISDProject} from '@openisd/design';
import type {Engine} from '@openisd/design/engine';
import {stringifyWithOverflow} from '@openisd/design/json';
import type {EditorDraftSeed} from './driverSelection.js';

/** The wiring choices the editor's select lists — the domain's list, reached through logic so no
 *  component names `@openisd/design/fields` itself (the layering gate; same seam as
 *  the other option lists). */
export function wiringOptions(): readonly SelectorOption<VoiceCoilWiring>[] {
  return VC_CONNECTION_OPTIONS;
}

export interface DriverDraft {
  /** The driver being edited. A detached copy: writing to it changes nothing else until the
   *  editor commits. */
  readonly driver: OpenISDDriverStandalone;
  /** Throw the edits away and start again from the same seed. */
  reset(): void;
  /** The editor closed (OK or Cancel): this draft no longer counts as unapplied work. */
  release(): void;
  /** Adopt a driver read from a file as the new draft, replacing what was there. */
  replace(driver: OpenISDDriverStandalone): void;
  /** Apply the draft to the project. An imported draft installs a replacement driver. */
  commitToProject(project: OpenISDProject): void;
  /** Set the coil wiring. The select's option list (`VC_CONNECTION_OPTIONS`) carries the domain's
   *  own wiring values, so the chosen option is written as-is — nothing to map. */
  setWiring(choice: VoiceCoilWiring): void;
  setExcursionConvention(figure: ExcursionFigure, choice: ExcursionConvention | null): void;
  /** Say the maker did not state the measured wiring. */
  clearWiring(): void;
  /** Whether the draft currently derives unknowns. Every seed this session ever holds is a
   *  detached `OpenISDDriverStandalone` — reads `true` only if that narrowing ever stopped
   *  holding, which would itself be a bug elsewhere worth seeing rather than masking. */
  readonly autoCalculate: boolean;
  /** OFF freezes every field at its current value until turned back ON — WinISD's own "Auto
   *  calculate unknowns", scoped to this editing session only. */
  setAutoCalculate(enabled: boolean): void;
}

/** Opens the driver editor's editing sessions. Holds the engine and app context a blank My
 *  Driver is built with; constructed once at the composition root. */
export class DriverDrafts {
  /** The editing sessions that are open, each with a way to say whether it holds values not yet applied. */
  private readonly openDrafts = new Set<{changed(): boolean}>();

  constructor(private readonly engine: Engine, private readonly appContext: AppServices) {}

  /** Whether an open editor holds values that were typed but not applied (OK) or saved. A reload
   *  throws these away: they live only in the open dialog, never in the stored session. */
  hasUnappliedChanges(): boolean {
    return [...this.openDrafts].some(draft => draft.changed());
  }

  /** `driver` as a new entity: an independent standalone copy with a new id from the app context. */
  copyAsNew(driver: OpenISDDriver): OpenISDDriverStandalone {
    return driver.copyAsNew(() => this.appContext.newId());
  }

  /** Open an editing session on `subject`.
   *
   *  The seed differs by subject: a My Driver's picked driver, a blank driver for a fresh My
   *  Driver (`seed: null`), or — for the project subject — the caller's own driver, since the
   *  project is not reachable from here. */
  open(
    subject: EditorDraftSeed,
    projectDriver?: () => OpenISDDriver,
  ): DriverDraft {
    const seedDraft = (): OpenISDDriverStandalone => {
      if (subject.kind === 'project') {
        if (!projectDriver) {
          throw new Error('DriverDrafts.open: a project subject needs the project driver to seed from');
        }
        return projectDriver().detach();
      }
      return subject.seed ? subject.seed.detach() : OpenISDDriver.empty(this.engine, this.appContext);
    };

    const textOf = (driver: OpenISDDriverStandalone): string => stringifyWithOverflow(driver.cloneDriver(), {});
    let current = seedDraft();
    let imported = false;
    let openedOn = textOf(current);
    const session = { changed: () => textOf(current) !== openedOn };
    this.openDrafts.add(session);

    return {
      get driver() { return current; },
      reset() {
        current = seedDraft();
        openedOn = textOf(current);
        imported = false;
      },
      release: () => { this.openDrafts.delete(session); },
      replace(driver: OpenISDDriverStandalone) {
        current = driver;
        imported = true;
      },
      commitToProject(project: OpenISDProject) {
        if (imported) project.loadDriver(current);
        else project.applyDriverEdit(current);
      },
      setWiring(choice: VoiceCoilWiring) {
        const d = current;
        d.specs.VCCon.set(choice);
      },
      setExcursionConvention(figure, choice) {
        current.specs.setExcursionConvention(figure, choice);
      },
      clearWiring() {
        current.specs.VCCon.clear();
      },
      get autoCalculate() {
        return current.autoCalculate;
      },
      setAutoCalculate(enabled: boolean) {
        current.setAutoCalculate(enabled);
      },
    };
  }
}

/** The label of the editor's "measured wiring not stated" choice. */
export function wiringNotStatedLabel(): string {
  return MEASURED_WIRING_NOT_STATED_LABEL;
}
