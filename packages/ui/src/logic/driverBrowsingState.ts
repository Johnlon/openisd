import type {Perf} from './telemetry/perf.js';
import type {FeatureUse} from './telemetry/featureUse.js';
import type {DriverSearchEmptyEvent} from './telemetry/events.js';
import {computed, type ComputedRef, type Ref, ref, shallowRef, watch} from 'vue';
import type {OpenISDDriverStandalone} from '@openisd/design';
import {Chip, DriverType, SizeClass, SizeUnit} from '@openisd/design/filter';
import type {PresentationState} from './presentationState.js';
import {readDriverFileText} from './driverFileText.js';
import {DriverFileFormat, sniff} from '../fileFormat.js';
import {DriverScope} from '../driverScope.js';
import type {Logging} from '../logging/flash.js';
import {libraryWriteReason} from './backupRefusal.js';
import type {ExportNotice} from './exportNotice.js';
import type {ConfirmPort} from './confirmPort.js';
import type {
    BrokenEntry,
    BundledDriverIndexRow,
    BundledDriverRepo,
    MyDriverRepo,
    MyDriversRead,
    PrefsRepo,
    SavedWrite,
} from '@openisd/persistence';
import {
    displayNameOf,
    activeFilterLabels,
    driverHasDqIssues,
    matchesCriteria,
    type PreviewSpec,
    previewSpecsOf,
    previewTextOf,
    type SearchCriteria,
    searchSubjectOfDriver,
    searchSubjectOfIndexRow,
    sizeOfIndexRow,
    statedRangeResult,
} from './driverDisplay.js';
import {driverFromFileText, type DriverSelection} from './driverSelection.js';
import type {DesignFiles} from './fileImportExport.js';
import {inputFrom} from './domEvents.js';
import type {AppState} from './appState.js';

/** A My Drivers row: the storage uuid this repo minted (the delete/edit handle) plus the driver
 *  itself. The uuid is NOT on the driver — it is the key into the saved-driver map, assigned only
 *  when a driver is in that list. */
export interface MyDriverRow { uuid: string; driver: OpenISDDriverStandalone }

/** The preview pane's view of one driver. Built from the driver's own accessors — no record
 *  data, no `FileEntry` wrapper. */
export interface PreviewVM {
  name: string;
  specs: PreviewSpec[];
  links: Array<{ href: string; label: string }>;
  brand: string | null;
  model: string | null;
  series: string | null;
  sku: string | null;
  manufacturer: string | null;
  providedBy: string | null;
  added: string | null;
  description: string | null;
  comment: string | null;
}

/** A driver's canonical record UUID for the favourites set and the list `v-for` key. Editing a
 *  driver keeps its identity; an explicit copy or a file import mints a new one. */
function driverId(d: OpenISDDriverStandalone): string {
  return d.uuid();
}

function previewVMOf(d: OpenISDDriverStandalone): PreviewVM {
  const links: Array<{ href: string; label: string }> = [];
  const ds = d.dataSource('manufacturer_datasheet');
  const pp = d.dataSource('manufacturer_product_page');
  const lp = d.dataSource('manufacturer_listing_page');
  if (ds) links.push({ href: ds, label: 'Datasheet (PDF)' });
  if (pp) links.push({ href: pp, label: 'Manufacturer page' });
  if (lp && lp !== pp) links.push({ href: lp, label: 'Listing page' });
  return {
    name: displayNameOf(d),
    specs: previewSpecsOf(d),
    links,
    ...previewTextOf(d),
  };
}



// The driver library, as the picker experiences it — the ONE implementation of the picker's
// behaviour, shared by every component (ARCHITECTURE.md §7, "Components decide nothing"). The
// picker components own markup and CSS only.
//
// APPLICATION state, so it lives in `logic`: the search box, the chips, the scope, which row
// is being summarised and what a click does are all decisions about what the app is showing
// and what happens next. The bundled pool is `driverRepo`'s index — rows, not domain objects
// : a driver is loaded through `driverRepo.load()` only
// when it is picked. The repo is never asked what is on screen.

/** The rows in their order, the ones marked as stating no range moved below the rest. */
function matchesBeforeNotStated<T>(rows: readonly T[], notStated: (row: T) => boolean): T[] {
  return [...rows.filter(r => !notStated(r)), ...rows.filter(notStated)];
}

export const DISPLAY_LIMIT = 200;   // rows shown before "search to filter" kicks in

// The filter-bar chips, in render order. The set, its labels and its tooltips are
// declared on the Chip enum; which chips a canonical type answers to is carried by
// the DriverType member (`DriverType.Subwoofer.chips`). Nothing is duplicated here.
export const DRIVER_TYPES = Chip.ALL;
// The size chips' classes (`SizeClass`).
export const SIZE_CLASSES = SizeClass.ALL;

/** One size chip: the class it filters by, and how it reads in the chosen unit. */
export interface SizeChip {
  readonly value: string;
  readonly text: string;
  readonly title: string;
}

/** One row's size as the list shows it. */
export interface SizeText {
  readonly label: string;
  readonly title: string;
}

// The type-help popup's rows: each driver type and the chips it answers to, from the DriverType enum.
export const DRIVER_TYPE_HELP_ROWS = DriverType.helpRows();

// The scope control's segments, in the order it renders them — which IS the click cycle,
// because `DriverScope.next` walks this same array.
export const DRIVER_SCOPES = DriverScope.ALL;

export interface DriverBrowsingState {
  DRIVER_TYPES: typeof DRIVER_TYPES;
  DRIVER_TYPE_HELP_ROWS: typeof DRIVER_TYPE_HELP_ROWS;
  DRIVER_SCOPES: typeof DRIVER_SCOPES;
  DISPLAY_LIMIT: number;
  /** The bundled pool: the catalogue index, fetched when the picker first opens. */
  allDrivers: Ref<readonly BundledDriverIndexRow[]>;
  statusMsg: Ref<string>;
  statusErr: Ref<boolean>;
  initialized: Ref<boolean>;
  filterQ: Ref<string>;
  typeStates: Ref<Record<string, string>>;
  fsMin: Ref<string>; fsMax: Ref<string>;
  rangeFrom: Ref<string>; rangeTo: Ref<string>;
  rangeKeepUnstated: Ref<boolean>;
  sdMin: Ref<string>; sdMax: Ref<string>;
  selZ: Ref<string[]>;
  /** The size chips that are on (`SizeClass.value`s). */
  selSizes: Ref<string[]>;
  toggleSize(size: string): void;
  /** The unit the size heading, chips, rows and "Filters on" line read in. */
  sizeUnit: ComputedRef<SizeUnit>;
  /** Switch between inches and millimetres; the chosen sizes stay chosen. */
  toggleSizeUnit(): void;
  SIZE_CLASSES: typeof SIZE_CLASSES;
  /** The size chips in the chosen unit, smallest first. */
  sizeChips: ComputedRef<readonly SizeChip[]>;
  /** A row's size in the chosen unit (`DriverSize.label`), or null when it has none. */
  sizeOf(row: BundledDriverIndexRow): SizeText | null;
  displayLimit: Ref<number>;
  toggleType(id: string): void;
  toggleZ(z: string): void;
  clearParamFilters(): void;
  /** Every filter that is on, in words — empty when none is. */
  activeFilters: ComputedRef<readonly string[]>;
  filtersOn: ComputedRef<boolean>;
  /** How many of the folded filters are on (types, Fs, Sd, Z, scope, Favorites): `activeFilters` less the search words. */
  foldedFilterCount: ComputedRef<number>;
  /** Clears every filter: search, types, Fs, Sd, Z, scope (back to All) and Favorites. */
  clearAllFilters(): void;
  favorites: Ref<string[]>;
  /** False with no favourites: Favorites would only empty the list, so it cannot be switched on. */
  favoritesAvailable: ComputedRef<boolean>;
  favoritesOnly: Ref<boolean>;
  /** Favourites key on the record uuid — `row.uuid` for a bundled row, `driverId(d)` for a
   *  domain object. */
  isFavorite(uuid: string): boolean;
  toggleFavorite(uuid: string): void;
  toggleFavoritesOnly(): void;
  driverId(d: OpenISDDriverStandalone): string;
  driverScope: ComputedRef<DriverScope>;
  cycleDriverScope(): void;
  filteredDrivers: ComputedRef<readonly BundledDriverIndexRow[]>;
  displayedDrivers: ComputedRef<readonly BundledDriverIndexRow[]>;
  listTruncated: ComputedRef<boolean>;
  listedCount: ComputedRef<number>;
  myDrivers: Ref<MyDriverRow[]>;
  myDriversRead: Ref<MyDriversRead>;
  exportedThisSession: Ref<boolean>;
  exportMyDriversRaw(): void;
  exportBrokenEntry(entry: BrokenEntry): void;
  deleteAllMyDrivers(): string | null;
  removeBrokenEntry(key: number): void;
  filteredMyDrivers: ComputedRef<MyDriverRow[]>;
  displayNameOf(d: OpenISDDriverStandalone): string;
  editMyDriver(d: OpenISDDriverStandalone, uuid?: string): void;
  editOverviewDriver(d: OpenISDDriverStandalone): Promise<{ ok: boolean; error?: string }>;
  reloadMyDrivers(): void;
  deleteMyDriver(uuid: string): void;
  clearMyDrivers(): Promise<void>;
  projectInfoOpen: Ref<boolean>;
  showProjectDriverInfo(): void;
  previewDriver: Ref<OpenISDDriverStandalone | null>;
  previewData: ComputedRef<PreviewVM | null>;
  /** Preview a domain object — a My Drivers row — or clear the preview with null. */
  pickDriver(d: OpenISDDriverStandalone | null): void;
  /** Preview a bundled row: its record is loaded through the repo (cached after the first
   *  time), then previewed. A load that fails lands in `statusMsg`. */
  pickBundledDriver(row: BundledDriverIndexRow): Promise<void>;
  chooseDriver(d: OpenISDDriverStandalone): Promise<void>;
  /** The library is rendered inline by the New Project wizard — every "Use" hands the driver
   *  to `cb` instead of embedding it in a project, until `closeLibrary()`. */
  embedLibrary(cb: (d: OpenISDDriverStandalone) => void): void;
  loadFromDisk(e: Event): void;
  cloneDriver(d: OpenISDDriverStandalone): void;
  openedLibrary(): void;
  closeLibrary(): void;
  driverHasDqIssues: (d: OpenISDDriverStandalone) => boolean;
}

export interface DriverBrowsingStateDeps {
  /** Times how long the driver list takes to show rows the first time. */
  perf: Perf;
  driverRepo: BundledDriverRepo;
  myDriverRepo: MyDriverRepo;
  prefs: PrefsRepo;
  logging: Logging;
  selection: DriverSelection;
  files: DesignFiles;
  /** Asks the user to confirm a destructive action. The injected confirm port. */
  confirmReset: ConfirmPort;
  /** Says what an export did. */
  exportNotice: ExportNotice;
  appState: AppState;
  presentation: PresentationState;
  /** Told which driver the user chose for a new project, for usage statistics (a pick into an open
   *  project is told by `selection`). BUG_20261110_new-project-wizard-driver-not-counted-in-stats. */
  driverPicked: (driver: OpenISDDriverStandalone) => void;
  /** Counts a driver cloned to My Drivers. */
  featureUse: FeatureUse;
}

export function createDriverBrowsingState(deps: DriverBrowsingStateDeps): DriverBrowsingState {
  const { driverRepo, myDriverRepo, prefs, logging, selection } = deps;
  const { focusedProject, newProjectDriver } = deps.appState;
  const presentationState = deps.presentation;

  // `shallowRef`, not `ref`: `myDrivers` holds `OpenISDDriverStandalone` — a class with `#private` fields —
  // and Vue's deep `UnwrapRef` mapped type loses that field's nominal branding while unwrapping.
  // Every write here replaces the whole array (never mutates a nested field in place), so shallow
  // reactivity loses nothing; the index rows get the same treatment for the same reason.
  const allDrivers = shallowRef<readonly BundledDriverIndexRow[]>([]);
  const filterQ = ref('');
  const statusMsg = ref('');
  const statusErr = ref(false);
  const initialized = ref(false);
  /** True once the catalogue index has arrived: before that an empty list says nothing about the filters. */
  const catalogueLoaded = ref(false);
  const typeStates = ref<Record<string, string>>({});   // id → 'include' | 'exclude'
  const fsMin = ref('');
  const fsMax = ref('');
  const rangeFrom = ref('');
  const rangeTo = ref('');
  const rangeKeepUnstated = ref(true);   // ticked: drivers that state no range stay in the list
  const sdMin = ref('');   // cm²
  const sdMax = ref('');   // cm²
  const selSizes = ref<string[]>([]);
  const selZ = ref<string[]>([]);   // '4', '8', '16'
  const displayLimit = ref(DISPLAY_LIMIT);
  const myDrivers = shallowRef<MyDriverRow[]>([]);
  /** The bucket's full read — the My Drivers surface reacts to 'unavailable'/'unreadable'
   *  and to broken rows, which are PRESERVED and surfaced, never hidden (QO81). */
  const myDriversRead = shallowRef<MyDriversRead>({ kind: 'ok', drivers: [], broken: [] });
  /** True once the user has exported the raw bucket this session — the Delete challenge. */
  const exportedThisSession = ref(false);
  const previewDriver = shallowRef<OpenISDDriverStandalone | null>(null);
  const projectInfoOpen = ref(false);

  // When set, "Use" hands the chosen driver to this callback instead of embedding it in the
  // focused project — the New Project wizard's driver step, where the library is rendered
  // inline and there is no project yet (FIX_WIZARD_SEALED Q1). It stays set until the host
  // calls `closeLibrary()`, so the user can Use, look again, and Use a different driver.
  // Per-composable-instance, not module scope.
  let onChoose: ((d: OpenISDDriverStandalone) => void) | null = null;

  const favorites = ref<string[]>(prefs.favorites());
  const favoritesOnly = ref(false);   // the Favorites button: an on/off filter, like a type chip

  // The scope chip: which POOL is a candidate — bundled, the user's own, or both. It starts
  // at `All`. The ref carries `.value`, never the member: Vue's reactive proxy wraps an object
  // held in a `ref` and breaks `===` identity on a singleton (driverType.ts).
  const driverScopeValue = ref<string>(DriverScope.All.value);

  /** The scope in force, as a member. */
  const driverScope = computed<DriverScope>(() => {
    const scope = DriverScope.parse(driverScopeValue.value);
    if (scope === null) throw new Error(`unknown driver scope "${driverScopeValue.value}"`);
    return scope;
  });

  /** One click of the chip: Bundled → My Drivers → All → Bundled. */
  function cycleDriverScope(): void {
    driverScopeValue.value = driverScope.value.next.value;
    displayLimit.value = DISPLAY_LIMIT;
  }

  watch(filterQ, () => { displayLimit.value = DISPLAY_LIMIT; });

  function toggleType(id: string): void {
    const cur = typeStates.value[id];
    if (!cur) typeStates.value = { ...typeStates.value, [id]: 'include' };
    else { const s = { ...typeStates.value }; delete s[id]; typeStates.value = s; }
    displayLimit.value = DISPLAY_LIMIT;
  }

  function isFavorite(uuid: string): boolean { return favorites.value.includes(uuid); }

  /** Star or un-star one driver. Written straight through to storage — a star that lived only
   *  in memory would vanish on the next reload, which reads as the button not having worked. */
  function toggleFavorite(uuid: string): void {
    const key = uuid;
    const next = favorites.value.includes(key)
      ? favorites.value.filter(k => k !== key)
      : [...favorites.value, key];
    favorites.value = next;
    prefs.setFavorites(next);
    // Un-starring the last favourite switches Favorites off: left on, it would hold an empty list behind a
    // disabled button.
    if (next.length === 0) favoritesOnly.value = false;
  }

  const favoritesAvailable = computed<boolean>(() => favorites.value.length > 0);
  function toggleFavoritesOnly(): void {
    if (!favoritesOnly.value && !favoritesAvailable.value) return;
    favoritesOnly.value = !favoritesOnly.value;
    displayLimit.value = DISPLAY_LIMIT;
  }

  function toggleZ(z: string): void {
    const idx = selZ.value.indexOf(z);
    if (idx >= 0) selZ.value.splice(idx, 1); else selZ.value.push(z);
    displayLimit.value = DISPLAY_LIMIT;
  }

  function toggleSize(size: string): void {
    const idx = selSizes.value.indexOf(size);
    if (idx >= 0) selSizes.value.splice(idx, 1); else selSizes.value.push(size);
    displayLimit.value = DISPLAY_LIMIT;
  }

  // Carries `.value`, never the member, as the scope chip does.
  const sizeUnitValue = ref<string>(SizeUnit.Inches.value);
  const sizeUnit = computed<SizeUnit>(() => {
    const unit = SizeUnit.parse(sizeUnitValue.value);
    if (unit === null) throw new Error(`unknown size unit "${sizeUnitValue.value}"`);
    return unit;
  });
  function toggleSizeUnit(): void {
    sizeUnitValue.value = sizeUnit.value.other.value;
  }
  const sizeChips = computed<readonly SizeChip[]>(() => {
    const unit = sizeUnit.value;
    return SIZE_CLASSES.map(c => ({
      value: c.value,
      text: unit.figure(c.inches),
      title: `Drivers of about ${unit.figure(c.inches)} ${unit.symbol}: the maker's printed nominal size, or worked out from Sd where none is printed`,
    }));
  });
  function sizeOf(row: BundledDriverIndexRow): SizeText | null {
    const size = sizeOfIndexRow(row);
    return size === null ? null : {label: size.label(sizeUnit.value), title: size.title};
  }

  function clearParamFilters(): void {
    typeStates.value = {}; fsMin.value = ''; fsMax.value = '';
    rangeFrom.value = ''; rangeTo.value = ''; rangeKeepUnstated.value = true;
    sdMin.value = ''; sdMax.value = ''; selZ.value = []; selSizes.value = [];
    displayLimit.value = DISPLAY_LIMIT;
  }

  function clearAllFilters(): void {
    clearParamFilters();
    filterQ.value = '';
    favoritesOnly.value = false;
    driverScopeValue.value = DriverScope.All.value;
  }

  /** The filter bar as one question, over a driver. */
  function criteria(): SearchCriteria {
    return {
      query: filterQ.value,
      typeStates: typeStates.value,
      fsMin: fsMin.value, fsMax: fsMax.value,
      rangeFrom: rangeFrom.value, rangeTo: rangeTo.value, rangeKeepUnstated: rangeKeepUnstated.value,
      sdMin: sdMin.value, sdMax: sdMax.value,
      selZ: selZ.value,
      sizes: selSizes.value,
      favoritesOnly: favoritesOnly.value,
      favorites: favorites.value,
    };
  }

  /** Whether this row stays in the list only because it states no range: it goes below the matches, marked. */
  function rangeNotStated(row: BundledDriverIndexRow): boolean {
    return statedRangeResult(searchSubjectOfIndexRow(row), criteria()) === 'notStated';
  }

  /** The My Drivers counterpart of `rangeNotStated`. */
  function myRangeNotStated(row: MyDriverRow): boolean {
    return statedRangeResult(searchSubjectOfDriver(row.driver), criteria()) === 'notStated';
  }

  const filteredDrivers = computed<readonly BundledDriverIndexRow[]>(() => {
    // The scope chip gates the whole pool: outside `Bundled`/`All` the library is not a
    // candidate at all.
    const pool: readonly BundledDriverIndexRow[] = driverScope.value.includesBundled ? allDrivers.value : [];
    const c = criteria();
    return matchesBeforeNotStated([...pool.filter(row => matchesCriteria(searchSubjectOfIndexRow(row), c))].sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }),
    ), rangeNotStated);
  });

  const displayedDrivers = computed<readonly BundledDriverIndexRow[]>(() => filteredDrivers.value.slice(0, displayLimit.value));
  const listTruncated = computed<boolean>(() => filteredDrivers.value.length > displayLimit.value);

  // My Drivers answer EVERY control in the filter bar, through the same predicate the pool
  // uses. A section that ignores half the filters is the bug this shape exists to prevent.
  const filteredMyDrivers = computed<MyDriverRow[]>(() => {
    const list: MyDriverRow[] = driverScope.value.includesMine ? myDrivers.value : [];
    const c = criteria();
    return matchesBeforeNotStated(list.filter(row => matchesCriteria(searchSubjectOfDriver(row.driver), c)), myRangeNotStated);
  });

  /**
   * How many drivers are listed RIGHT NOW, after every filter. BOTH sections count — the list
   * the user is looking at is My Drivers plus the pool, so a count of the pool alone reads as a
   * lie the moment either section is the only one on screen.
   */
  const listedCount = computed<number>(() => filteredDrivers.value.length + filteredMyDrivers.value.length);

  /** The filters in force as a usage event's closed-set fields; the typed text is only measured. */
  function emptySearchEvent(): DriverSearchEmptyEvent {
    const ranges = [
      ...(fsMin.value.trim() !== '' || fsMax.value.trim() !== '' ? ['fs'] : []),
      ...(rangeFrom.value.trim() !== '' || rangeTo.value.trim() !== '' ? ['range'] : []),
      ...(sdMin.value.trim() !== '' || sdMax.value.trim() !== '' ? ['sd'] : []),
    ];
    return {
      kind: 'driver_search_empty',
      scope: driverScope.value.value,
      types: Object.keys(typeStates.value).sort().join(','),
      sizes: [...selSizes.value].sort().join(','),
      impedances: [...selZ.value].sort().join(','),
      ranges: ranges.join(','),
      favorites: favoritesOnly.value,
      textLength: filterQ.value.trim().length,
    };
  }

  const activeFilters = computed<readonly string[]>(() => activeFilterLabels(criteria(), driverScope.value, sizeUnit.value));
  const filtersOn = computed<boolean>(() => activeFilters.value.length > 0);
  const foldedFilterCount = computed<number>(() => activeFilters.value.length - (filterQ.value.trim() ? 1 : 0));

  // A filter set that lists no driver is reported once per distinct set (FeatureUse keeps the rule), and only
  // once the catalogue is loaded and a filter is on: an empty list otherwise says nothing about the filters.
  watch(() => [catalogueLoaded.value && filtersOn.value, listedCount.value, JSON.stringify(emptySearchEvent())] as const, ([ready, count]) => {
    if (ready && count === 0) deps.featureUse.driverSearchEmpty(emptySearchEvent());
  });


  function reloadMyDrivers(): void {
    const read = myDriverRepo.read();
    myDriversRead.value = read;
    myDrivers.value = read.kind === 'ok' ? read.drivers.map(x => ({ uuid: x.uuid, driver: x.driver })) : [];
  }

  /** Download text as a file — the Export the corruption surfaces offer BEFORE any
   *  destructive choice. Marks the session exported, which is what disarms the challenge. */
  function exportMyDriversRaw(): void {
    const raw = myDriverRepo.exportRaw();
    if (raw == null) return;
    const fileName = 'my-drivers-export.json';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([raw], { type: 'application/json' }));
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    exportedThisSession.value = true;
    deps.exportNotice.exported({kind: 'myDrivers'}, fileName);
  }

  function exportBrokenEntry(entry: BrokenEntry): void {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([entry.raw], { type: 'application/json' }));
    const fileName = `my-driver-${entry.key}.json`;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    exportedThisSession.value = true;
    deps.exportNotice.exported({kind: 'brokenDriver'}, fileName);
  }

  function deleteAllMyDrivers(): string | null {
    const wiped = myDriverRepo.deleteAll();
    if (wiped !== 'done') return `Drivers not deleted. ${libraryWriteReason(wiped)}`;
    exportedThisSession.value = false;
    reloadMyDrivers();
    return null;
  }

  function showLibraryChange(outcome: SavedWrite, message: string): void {
    statusErr.value = outcome !== 'done';
    statusMsg.value = outcome === 'done' ? '' : `${message} ${libraryWriteReason(outcome)}`;
    if (outcome === 'done') reloadMyDrivers();
    else logging.flash(statusMsg.value);
  }

  function removeBrokenEntry(key: number): void {
    showLibraryChange(myDriverRepo.removeBroken(key), 'Driver not deleted.');
  }

  /** Empty the user's saved-driver list, back to the built-in demo samples. */
  async function clearMyDrivers(): Promise<void> {
    const confirmed = await deps.confirmReset.ask({
      title: 'Reset drivers?',
      message: 'Reset your custom drivers list back to the default demo samples?',
      confirmLabel: 'Reset',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;
    showLibraryChange(myDriverRepo.replaceAll([]), 'Drivers not reset.');
  }

  /** Delete one saved driver by its storage uuid — the key the repo minted, never the display
   *  label (two unnamed drivers would both read as the same empty string). */
  function deleteMyDriver(uuid: string): void {
    if (!uuid) return;
    showLibraryChange(myDriverRepo.remove(uuid), 'Driver not deleted.');
  }

  // ---- sources ---------------------------------------------------------------------------

  /** Whether the pool has its rows when it settles. */
  async function init(): Promise<boolean> {
    if (initialized.value) return catalogueLoaded.value;
    initialized.value = true;
    statusErr.value = false;

    // The bundled pool is the catalogue index — rows, fetched once (the repo holds them). A
    // fetch that fails is shown where the count would be, and the next open tries again.
    try {
      allDrivers.value = await driverRepo.index();
      catalogueLoaded.value = true;
      statusMsg.value = '';   // a count is not a message — the pickers render `listedCount`
    } catch (err) {
      initialized.value = false;
      statusErr.value = true;
      statusMsg.value = err instanceof Error ? err.message : String(err);
    }
    return catalogueLoaded.value;
  }

  // ---- preview ---------------------------------------------------------------------------

  const previewData = computed<PreviewVM | null>(() =>
    previewDriver.value ? previewVMOf(previewDriver.value) : null);

  function pickDriver(d: OpenISDDriverStandalone | null): void {
    previewDriver.value = d;
  }

  /** Read the embedded project driver directly; no catalogue lookup or replacement. */
  function showProjectDriverInfo(): void {
    const project = focusedProject();
    if (project === null) return;
    previewDriver.value = project.driver.detach();
    projectInfoOpen.value = true;
    presentationState.browseOpen = true;
  }

  async function pickBundledDriver(row: BundledDriverIndexRow): Promise<void> {
    try {
      pickDriver(await driverRepo.load(row.uuid));
      statusErr.value = false;
      statusMsg.value = '';
    } catch (err) {
      statusErr.value = true;
      statusMsg.value = err instanceof Error ? err.message : String(err);
    }
  }

  // ---- selection --------------------------------------------------------------------------
  // Choosing a driver COPIES it into the project and closes the picker (docs/design/STATE_MODEL.md) —
  // the user lands back in the project, not in an editor.

  async function chooseDriver(d: OpenISDDriverStandalone): Promise<void> {
    statusErr.value = false;
    // New Project wizard's driver step: no project to embed into — hand the driver back and
    // let the wizard build the project. `d.detach()` so the wizard owns an independent copy,
    // matching what `selectDriver` gives the normal path. The summary closes so the list is
    // back under the wizard's banner; the handoff stays armed for a change of mind.
    if (onChoose) {
      statusMsg.value = '';
      previewDriver.value = null;
      onChoose(d.detach());
      deps.driverPicked(d);
      return;
    }
    if (!focusedProject()) {
      newProjectDriver.value = d.detach();
      presentationState.browseOpen = false;
      presentationState.newProjectOpen = true;
      statusMsg.value = '';
      deps.driverPicked(d);
      return;
    }
    const res = await selection.selectDriver(d);
    if (!res.ok) { statusErr.value = true; statusMsg.value = res.error; return; }
    statusMsg.value = '';
  }

  /** The library is being rendered inline by the New Project wizard: every "Use" calls `cb`
   *  with the chosen driver (a detached copy) instead of embedding it in a project, until the
   *  wizard calls `closeLibrary()`. The overlay picker is not opened. */
  function embedLibrary(cb: (d: OpenISDDriverStandalone) => void): void {
    onChoose = cb;
  }

  /**
   * Load File… — a driver file off the user's own disk lands in MY DRIVERS, the one destination
   * for every user-created driver. It is not put into the project here: the picker stays open on
   * the new driver's summary, and "Use" embeds it exactly as it embeds any other row.
   */
  function loadFromDisk(e: Event): void {
    const input = inputFrom(e);
    if (input === null) return;
    const file = input.files?.[0];
    if (!file) return;
    const failed = (reason: string): void => {
      statusErr.value = true;
      statusMsg.value = `Could not import ${file.name}: ${reason}`;
      logging.flash(statusMsg.value);
    };
    void readDriverFileText(file).then(({ text }) => {
      // Clear the input whatever happened, so picking the SAME file again still fires `change`.
      input.value = '';
      if (!text) { failed('it is empty'); return; }
      const format = DriverFileFormat.ofFileName(file.name) ?? sniff(new TextEncoder().encode(text));
      if (!(format instanceof DriverFileFormat)) { failed('it is not a driver file (expected .wdr or .owdr)'); return; }
      const res = driverFromFileText(deps.files, text, format, file.name);
      if (!res.ok) { failed(res.error); return; }
      // A FILE IMPORT always mints a fresh identity (QO81): the file's own uuid is provenance,
      // never the store key — importing twice yields two entries.
      const saved = myDriverRepo.upsert(res.driver, undefined);
      reloadMyDrivers();
      if (typeof saved === 'string') { failed(libraryWriteReason(saved)); return; }
      statusErr.value = false;
      statusMsg.value = '';
      logging.flash(`Driver imported to My Drivers: ${displayNameOf(res.driver)}${res.note}`);
      previewDriver.value = res.driver;
    }, (err: Error) => {
      input.value = '';
      failed(err.message);
    });
  }

  /**
   * Clone — fork the driver being summarised into My Drivers: `brand` unchanged,
   * `model = "Copy of " + <old model>`. That is already a distinct `<brand>/<model>`, so the
   * copy stands beside its source rather than replacing it. The copy is DETACHED — it shares
   * no state with the driver it came from.
   */
  function cloneDriver(d: OpenISDDriverStandalone): void {
    const copy = d.detach();
    copy.renameToCopy(() => deps.appState.appContext.newId());
    const saved = myDriverRepo.upsert(copy, undefined);
    reloadMyDrivers();
    if (typeof saved === 'string') {
      statusErr.value = true;
      statusMsg.value = `Driver not cloned. ${libraryWriteReason(saved)}`;
      logging.flash(statusMsg.value);
      return;
    }
    deps.featureUse.feature('driver_clone');
    statusErr.value = false;
    statusMsg.value = '';
    logging.flash('Cloned to My Drivers');
    previewDriver.value = copy;
  }

  /** Closing the picker: the preview resets, and any pending wizard handoff is dropped —
   *  cancelling the picker cancels that step of the wizard. */
  function closeLibrary(): void {
    projectInfoOpen.value = false;
    previewDriver.value = null;
    onChoose = null;
    presentationState.browseOpen = false;
  }

  // Other project actions can also close the overlay. Clear its route synchronously so
  // an immediate Select driver open cannot retain the information-only mode.
  watch(() => presentationState.browseOpen, open => {
    if (!open) closeLibrary();
  }, {flush: 'sync'});

  /** Opening the picker: build the pool once, and refresh the user's saved drivers. */
  function openedLibrary(): void {
    if (projectInfoOpen.value) return;
    deps.perf.driverListOpened(init());
    reloadMyDrivers();
  }

  // Editing a saved driver rewrites My Drivers while this picker is still open behind the
  // editor, so re-read it when the editor closes — otherwise the row keeps its old name.
  watch(() => presentationState.editDriverInfo, open => { if (!open && presentationState.browseOpen) reloadMyDrivers(); });

  return {
    DRIVER_TYPES, SIZE_CLASSES, DRIVER_TYPE_HELP_ROWS, DRIVER_SCOPES, DISPLAY_LIMIT,
    allDrivers, statusMsg, statusErr, initialized,
    filterQ, typeStates,
    fsMin, fsMax, rangeFrom, rangeTo, rangeKeepUnstated, sdMin, sdMax, selZ, selSizes, toggleSize, sizeUnit, toggleSizeUnit, sizeChips, sizeOf, displayLimit,
    toggleType, toggleZ, clearParamFilters, activeFilters, filtersOn, foldedFilterCount, clearAllFilters,
    // favourites — `clearParamFilters` deliberately leaves favoritesOnly alone: that button
    // says "clear all type and parameter filters", and Favorites is neither.
    favorites, favoritesAvailable, favoritesOnly, isFavorite, toggleFavorite, toggleFavoritesOnly, driverId,
    // scope — orthogonal to favourites and to the type/param filters.
    driverScope, cycleDriverScope,
    // list
    filteredDrivers, displayedDrivers, listTruncated, listedCount,
    // my drivers
    myDrivers, filteredMyDrivers, displayNameOf,
    myDriversRead, exportedThisSession, exportMyDriversRaw, exportBrokenEntry,
    deleteAllMyDrivers, removeBrokenEntry,
    editMyDriver: selection.editMyDriver,
    editOverviewDriver: selection.editOverviewDriver,
    reloadMyDrivers, deleteMyDriver, clearMyDrivers,
    // preview + selection
    projectInfoOpen, showProjectDriverInfo, previewDriver, previewData, pickDriver, pickBundledDriver, chooseDriver, embedLibrary, loadFromDisk, cloneDriver,
    // lifecycle
    openedLibrary, closeLibrary,
    // DQ
    driverHasDqIssues,
  };
}
