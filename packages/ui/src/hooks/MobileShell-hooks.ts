import {provenanceMap} from '../logic/provenance.js';
import {driverChartProblems} from '../logic/driverEditorProblems.js';
/**
 * `MobileShell.vue`'s hook — routing between the Design tabs and the full-screen Graph
 * destination, plus the manual skin switch and the no-project empty state. One hook, one
 * component (`.claude/rules/ui.md`); every ref/computed/write lives here.
 */
import {type Ref, computed, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch} from 'vue';
import {defaultProjectName, type OpenISDProject, type ProjectProblem} from '@openisd/design';
import {missingVentAreaText} from '@openisd/design/fields';
import {RADIATOR_REFUSAL_FIELD, mobileProblemField, radiatorFigureBoxId} from '../logic/problemDestination.js';
import {useProblemBar, type ProblemBarApi} from './problemBar.js';
import type {ChartRefusal, RefusalPlace, RefusalTarget} from '../logic/problemBar.js';
import {ChartSelection} from './chartSelection.js';
import {type ProjectProblemAction, withSettingsProblems} from '../logic/projectProblemSummary.js';
import {cycleTraceColor} from '../logic/presentationState.js';
import {useApp} from '../logic/app.js';
import {useFeatureUse, useRecentActions} from './telemetryContext.js';
import type {ActionName} from '../logic/telemetry/errorContext.js';
import {inputFrom} from '../logic/domEvents.js';
import {keyboardIsUp, shellHeightPx, visibleViewportTopPx, type UprightWidthPx} from '../logic/visibleViewport.js';
import {ENTER_CLOSES_KEYBOARD} from '../logic/enterClosesKeyboard.js';
import {STEPPER_PIN, StepperPin} from '../logic/stepperPin.js';
import {injectSplashModal} from './SplashModal-hooks.js';
import {createAppUpdateUi} from './appUpdateUi.js';
import type {TabId} from '../logic/tabId.js';
import type {BinRow} from './binRows.js';
import type {ProjectListRow} from './projectBinView.js';
import {openStoredProject as openStoredProjectFromStore} from '../logic/storedProjectOpen.js';
import {createProjectBinView} from './projectBinView.js';
import {
  type ConflictCopy,
  type SyncDisplay,
  type SyncTap,
  DriverId,
  ProjectId,
} from '@openisd/design/cloud';
import {
  projectCloudMarks,
  useCloudSync,
  useCloudSyncUi,
} from './CloudSync-hooks.js';

/** The mobile shell's own destinations: the same tab ids the desktop shell's content panel
 *  uses (so a shared field-wiring caller never has to ask "which shell is this"), plus `graph`
 *  — a destination that has no desktop counterpart, because `GraphPanel`'s canvas sets
 *  `touch-action: none` (custom pointer pan/zoom) and would trap vertical scroll if it sat
 *  inline in a form column instead of owning the whole screen. */
export type MobileDestination = Extract<TabId, 'box' | 'driver' | 'signal' | 'filters'> | 'graph';

/** The panes the hamburger menu opens as full-screen dialogs over the current destination. */
export type MobilePane = 'project' | 'advanced' | 'drivers' | 'cloudSync';

const DEST_ACTIONS: Record<MobileDestination, ActionName> = {
  box: 'tab:box',
  driver: 'tab:driver',
  filters: 'tab:filters',
  signal: 'tab:signal',
  graph: 'tab:graph',
};

const PANE_ACTIONS: Record<MobilePane, ActionName> = {
  project: 'pane:project',
  advanced: 'pane:advanced',
  drivers: 'pane:drivers',
  cloudSync: 'pane:cloudSync',
};

export interface MobileShellApi {
  /** The bar above the tab bar: the first error's sentence, red. */
  problemBar: ProblemBarApi;
  /** The tab-bar destinations holding a caution or a note: each name gets an amber dot. */
  noteDestinations: import('vue').ComputedRef<ReadonlySet<MobileDestination>>;
  projectProblems: import('vue').ComputedRef<readonly ProjectProblemAction[]>;
  chartView: Ref<{focusWhatIfPortLength(port: string): boolean} | null>;
  storeLabel: string;
  projectOpen: import('vue').ComputedRef<boolean>;
  /** The focused project's title for the top bar; '' with no project open. */
  projectTitle: import('vue').ComputedRef<string>;
  renameDraft: Readonly<Ref<{name: string; suggestion: string} | null>>;
  openRenameProject: () => void;
  closeRenameProject: () => void;
  applyProjectName: (name: string) => void;
  destination: import('vue').Ref<MobileDestination>;
  fileInput: import('vue').Ref<HTMLInputElement | null>;
  openImportedFile: (e: Event) => void;
  openNewProject: () => void;
  switchToDesktop: () => void;
  useAutomaticSkin: () => void;
  skinIsAutomatic: import('vue').ComputedRef<boolean>;
  menuOpen: import('vue').Ref<boolean>;
  toggleMenu: () => void;
  closeMenu: () => void;
  exportProjectsArchive: () => void;
  openFromDisk: () => void;
  isModified: import('vue').ComputedRef<boolean>;
  saveProject: () => Promise<unknown>;
  /** Save every open project with unsaved edits. */
  saveAllProjects: () => Promise<number>;
  /** Some open project, focused or not, has unsaved edits — Save all has work to do. */
  anyUnsaved: import('vue').ComputedRef<boolean>;
  /** A newer build waits and edits are unsaved, so the user is asked. */
  updateBannerVisible: import('vue').ComputedRef<boolean>;
  /** The app's one-line message (flash); the phone shows it in a strip above the tab bar, never over a control. */
  flashMessage: import('vue').Ref<string>;
  dismissFlash: () => void;
  /** Reload onto the newer build (asks first when edits are unsaved). */
  reloadForUpdate: () => Promise<void>;
  /** Not now: hide the notice until a newer build waits or the next launch. */
  dismissUpdateBanner: () => void;
  revertProject: () => Promise<void>;
  browseDrivers: () => void;
  optionsOpen: import('vue').Ref<boolean>;
  openOptions: () => void;
  about: () => void;
  /** The Info menu's About item text, with the version once known. */
  aboutLabel: import('vue').ComputedRef<string>;
  bannerVersion: import('vue').ComputedRef<string>;
  pane: import('vue').Ref<MobilePane | null>;
  closePane: () => void;
  goToProject: () => void;
  goToAdvanced: () => void;
  /** The real, currently-visible viewport height in px — see the field's own comment. */
  viewportHeightPx: import('vue').Ref<number>;
  /** How far the browser has panned the page (the keyboard): the shell is moved down by it. */
  viewportTopPx: import('vue').Ref<number>;
  /** A box in a Graph sheet has focus with the keyboard up: the page gives the rows the height. */
  keyboardUp: Readonly<Ref<boolean>>;
  sheetTyping: import('vue').ComputedRef<boolean>;
  fieldTyping: import('vue').ComputedRef<boolean>;
  finishFieldEditing: () => void;
  /** Set by the Graph page: its Tune or What-if sheet is open. */
  graphSheetOpen: import('vue').Ref<boolean>;
  /** A Graph sheet is open: the banner strip (messages, new version, cloud sync) waits until it closes (QO427). */
  bannersHeld: import('vue').ComputedRef<boolean>;
  /** The space below the form that keeps a box in place when ▲▼ closes the keyboard (`StepperPin`). */
  pinSpacePx: import('vue').Ref<number>;
  /** Bound to `.mob-content`'s `scroll`: the scroll edges, and the pin. */
  onContentScroll: () => void;
  /** Bound to `.mob-content` so its scroll position/height can be read. */
  contentEl: import('vue').Ref<HTMLElement | null>;
  /** True while there is unscrolled content ABOVE the current view — shows as a shadow under
   *  the top bar. */
  canScrollUp: import('vue').Ref<boolean>;
  /** Same, for content BELOW the current view — shows as a shadow above the tab bar. */
  canScrollDown: import('vue').Ref<boolean>;
  /** Recompute both of the above from `contentEl`'s live scroll position. Bound to the
   *  content pane's own `scroll` event for immediate feedback; also re-run after anything that
   *  can change its height without the user scrolling (mount, a tab switch, a window resize,
   *  or the mounted tab's own content growing/shrinking). */
  updateScrollEdges: () => void;
  /** The menu drawer's identity line — null until the user sets one (Options → Username). */
  username: import('vue').ComputedRef<string | null>;
  /** The version of the running build, shown in the menu; '' on a dev server. */
  appVersion: import('vue').Ref<string>;
  /** Full-screen Projects pane. */
  projectsPaneOpen: import('vue').Ref<boolean>;
  openProjectsPane: () => void;
  closeProjectsPane: () => void;
  projectRows: import('vue').ComputedRef<ProjectListRow[]>;
  /** The open projects in tab order, for the menu's "Open projects" rows. */
  openProjectRows: import('vue').ComputedRef<ProjectListRow[]>;
  selectOpenProject: (row: ProjectListRow) => void;
  closeOpenProject: (row: ProjectListRow) => Promise<void>;
  shownProjects: import('vue').ComputedRef<ProjectListRow[]>;
  /** "35 projects · 770 KB · 2 open". */
  projectsFooter: import('vue').ComputedRef<string>;
  searchOffered: import('vue').ComputedRef<boolean>;
  projectQuery: import('vue').Ref<string>;
  projectOrder: import('vue').Ref<import('@openisd/design/fields').ProjectRowOrder>;
  projectScope: import('vue').Ref<import('@openisd/design/fields').ProjectListScope>;
  projectOrders: readonly import('@openisd/design/fields').ProjectRowOrder[];
  /** Opens a saved project, or makes an open one active. */
  chooseProject: (row: ProjectListRow) => void;
  setProjectTraceVisible: (row: ProjectListRow, visible: boolean) => void;
  cycleProjectColour: (row: ProjectListRow) => void;
  closeProjectRow: (row: ProjectListRow) => Promise<void>;
  duplicateProjectRow: (row: ProjectListRow) => void;
  exportProjectRow: (row: ProjectListRow) => Promise<void>;
  /** Opens the rename popup for the project selected in the Projects pane. */
  renameProjectRow: (row: ProjectListRow) => void;
  /** A conflict copy: the Cloud sync pane, which lists the conflicts. */
  resolveProjectRow: (row: ProjectListRow) => void;
  /** The Bin view inside the Projects pane (projectBinView.ts). */
  binRows: import('vue').Ref<BinRow[]>;
  binTotal: import('vue').Ref<string>;
  binOpen: import('vue').Ref<boolean>;
  binLabel: import('vue').ComputedRef<string>;
  moveToBin: (row: ProjectListRow) => Promise<void>;
  restoreFromBin: (row: BinRow) => void;
  deleteForever: (row: BinRow) => Promise<void>;
  emptyBin: () => Promise<void>;
  cloudEnabled: Readonly<Ref<boolean>>;
  cloudSyncDisplay: Readonly<Ref<SyncDisplay>>;
  handleSyncTap: (action: SyncTap) => void;
  onSyncPointerDown: () => void;
  onSyncPointerUp: () => void;
  onSyncPointerCancel: () => void;
  openCloudSync: () => void;
  reconnectCloud: () => void;
  /** Not now on the reconnect strip. */
  dismissReconnect: () => void;
  openConflictNotice: () => void;
  turnOnHint: () => void;
  dismissHint: () => void;
  connectCloud: () => void;
  syncNowCloud: () => void;
  disconnectCloud: () => Promise<void>;
  openConflict: (id: ConflictCopy['id']) => void;
}

export function useMobileShell(): MobileShellApi {
  const recentActions = useRecentActions();
  const { appState, presentation: presentationState, selection } = useApp();
  const { setTraceVisible, allIssues, curvesData, maxData, focusedProject, focusProject, isModified, openProjects, projectChanged, projectDisplayName, projectHasUnsavedChanges, removeProject, resetProjectToGround } = appState;
  const { setSkinOverride } = presentationState;
  const { designIO, projectRepo, projectBin, appUpdate, appVersion, confirmPort, logging, engine } = useApp();
  const { saveProject, saveAllProjects } = designIO;
  const { show: about, aboutLabel, bannerVersion } = injectSplashModal();
  const projectOpen = computed(() => focusedProject() != null);
  const projectTitle = computed(() => { void projectChanged.value; return focusedProject()?.title() ?? ''; });
  const destination = ref<MobileDestination>('box');
  const pane = ref<MobilePane | null>(null);
  const chartView = ref<MobileShellApi['chartView']['value']>(null);
  const projectProblems = computed<readonly ProjectProblemAction[]>(() => {
    void projectChanged.value;
    const projectEntries = (focusedProject()?.problems() ?? []).map(problem => ({
      ...problem,
      area: problem.destinations[0]?.area,
      boxId: problemBoxId(problem),
      go: () => goToProjectProblem(problem),
    }));
    return withSettingsProblems(projectEntries, presentationState, appState, () => { presentationState.optionsOpen = true; });
  });
  /** Route missing-area warnings consistently, even when they came from the length or tuning calculation. */
  function mobileProblemTarget(problem: ProjectProblem) {
    const target = problem.destinations[0];
    if (target?.area === 'enclosure' && problem.text === missingVentAreaText) {
      return {...target, field: target.field.replace(/\.(?:length_m|tuning)$/, '.area_m2')};
    }
    return target;
  }
  function ventDimensionBoxId(portName: string): string | null {
    const project = focusedProject();
    const port = project?.box.ventPortsOf(project.box.boxType.value).find(item => item.name === portName);
    if (port === undefined) return null;
    const dimension = port.vent.shape.value === 'slotted' ? 'width_m' : 'diameter_m';
    return mobileProblemField({area: 'enclosure', field: `${port.name}.${dimension}`});
  }
  /** The id of the box on a tab that a problem is about; null when its box is in an editor, or it has none. */
  function problemBoxId(problem: ProjectProblem): string | null {
    const target = mobileProblemTarget(problem);
    if (!target) return null;
    if (target.area === 'driver' && !target.field.startsWith('project.')) return null;
    if (target.area === 'enclosure' && target.field.startsWith('radiator.')) return null;
    if (target.area === 'filters') return null;
    // A loss figure's box is in the losses dialog, which shows its own mark.
    if (target.area === 'box' && target.field.startsWith('losses.')) return null;
    if (target.area === 'enclosure' && target.field.endsWith('.area_m2')) {
      return ventDimensionBoxId(target.field.split('.')[0] ?? '');
    }
    return mobileProblemField(target);
  }
  function goToProjectProblem(problem: ProjectProblem): void {
    const target = mobileProblemTarget(problem);
    if (!target) return;
    pane.value = null;
    if (target.area === 'enclosure' && target.field.endsWith('.length_m')
      && chartView.value?.focusWhatIfPortLength(target.field.split('.')[0] ?? '')) return;
    if (target.area === 'advanced') pane.value = 'advanced';
    else if (target.area === 'enclosure' || target.area === 'box') destination.value = 'box';
    else destination.value = target.area;
    if (target.area === 'driver' && !target.field.startsWith('project.')) {
      presentationState.driverProblemField = target.field;
      selection.editProjectDriver();
      return;
    }
    if (target.area === 'enclosure' && target.field.startsWith('radiator.')) {
      presentationState.radiatorProblemField = target.field.slice('radiator.'.length);
      void nextTick(() => document.getElementById('mob-pr-edit')?.click());
      return;
    }
    if (target.area === 'filters' && target.field) {
      void nextTick(() => {
        const row = Array.from(document.querySelectorAll<HTMLElement>('[data-filter-id]'))
          .find(element => element.dataset.filterId === target.field);
        row?.scrollIntoView({block: 'nearest'});
        row?.querySelector<HTMLElement>('input:not([type=checkbox])')?.focus();
      });
      return;
    }
    if (target.area === 'box' && target.field.startsWith('losses.')) {
      const chamber = target.field.split('.')[1];
      void nextTick(() => {
        document.getElementById(chamber === 'front' ? 'mob-box-losses-front' : 'mob-box-losses-rear')?.click();
        const id = mobileProblemField(target);
        if (id) void nextTick(() => document.getElementById(id)?.focus());
      });
      return;
    }
    const id = problemBoxId(problem);
    if (id) void nextTick(() => document.getElementById(id)?.focus());
  }
  /** Where a chart's refusal is put right when no box states it: the tab its field is on. */
  function goToRefusalPlace(place: RefusalPlace | null): void {
    if (place === null) return;
    pane.value = null;
    switch (place) {
      case 'DriverEditor': destination.value = 'driver'; featureUse.feature('driver_editor'); selection.editProjectDriver(false); break;
      case 'Options': presentationState.optionsOpen = true; break;
      case 'Box': destination.value = 'box'; break;
      case 'Driver': destination.value = 'driver'; break;
      case 'Signal': destination.value = 'signal'; break;
      case 'Filters': destination.value = 'filters'; break;
    }
  }
  const chartSelection = new ChartSelection(focusedProject, projectChanged, engine.box);
  /** Where to put right a chart refusal that has no project field destination. */
  function refusalTarget(refusal: ChartRefusal): RefusalTarget | null {
    if (refusal.field === 'Sp' && refusal.message === missingVentAreaText) {
      const port = focusedProject()?.box.boxType.value === 'vented' ? 'Vent' : 'Front';
      const boxId = ventDimensionBoxId(port);
      return {boxId, go: () => {
        goToRefusalPlace('Box');
        if (boxId !== null) void nextTick(() => document.getElementById(boxId)?.focus());
      }};
    }
    if (refusal.field !== RADIATOR_REFUSAL_FIELD) return null;
    const figure = focusedProject()?.box.passiveRadiator.radiator.spec.invalidFigures[0];
    return {boxId: figure === undefined ? null : radiatorFigureBoxId(figure.key, true), go: () => {
      pane.value = null;
      destination.value = 'box';
      presentationState.radiatorProblemField = figure?.key ?? null;
      void nextTick(() => document.getElementById('mob-pr-edit')?.click());
    }};
  }
  const driverProvenance = provenanceMap(engine.driver.routeFormulas());
  const problemBar = useProblemBar({
    driverChartProblems: () => {
      const driver = focusedProject()?.driver;
      return driver === undefined ? [] : driverChartProblems(driver, driverProvenance, field => {
        presentationState.driverProblemField = field;
        goToRefusalPlace('DriverEditor');
      }, presentationState.driverDraftErrors);
    },
    problems: projectProblems, openCharts: chartSelection.openCharts, issues: allIssues,
    hasCurves: computed(() => curvesData.value !== null), hasMaxCurves: computed(() => maxData.value != null),
    onPhone: true, goToPlace: goToRefusalPlace, refusalTarget,
    unitTokens: computed(() => presentationState.ui.unitTokens ?? {}),
  });
  const noteDestinations = computed(() => {
    const found = new Set<MobileDestination>();
    for (const area of problemBar.noteAreas.value) {
      if (area === 'enclosure' || area === 'box') found.add('box');
      else if (area !== 'advanced') found.add(area);
    }
    return found;
  });

  const featureUse = useFeatureUse();
  watch(destination, d => {
    presentationState.mobileDestination = d;
    recentActions.record(DEST_ACTIONS[d]);
    if (d === 'filters') featureUse.feature('filters');
  }, { immediate: true });
  watch(pane, p => {
    presentationState.mobilePane = p;
    if (p) {
      recentActions.record(PANE_ACTIONS[p]);
      if (p === 'drivers') featureUse.feature('driver_db');
    }
  });
  watch(() => presentationState.browseOpen, open => { if (open) featureUse.feature('driver_db'); });
  // The menu drawer's own identity line —
  // the same free-text app-level preference the Options dialog's "Username" field edits
  // (OptionsModal.vue), not a new setting of its own.
  const username = computed(() => presentationState.ui.username || null);





  const fileInput = ref<HTMLInputElement | null>(null);
  function openImportedFile(e: Event): void {
    const input = inputFrom(e);
    if (input === null) return;
    const f = input.files?.[0];
    if (f) {
      recentActions.record('open-project');
      void designIO.importFile(f).then(() => binView.refresh());
    }
    input.value = '';
  }
  function openNewProject(): void {
    recentActions.record('dialog:new-project');
    presentationState.newProjectOpen = true;
    closeMenu();
  }
  function openFromDisk(): void {
    recentActions.record('open-project');
    void designIO.openFromDisk(() => fileInput.value?.click()).then(() => binView.refresh());
    closeMenu();
  }

  // Projects pane — previously-SAVED projects (browser storage) and open projects.
  const projectsPaneOpen = ref(false);
  watch(projectsPaneOpen, open => {
    presentationState.projectsPaneOpen = open;
  }, { immediate: true });
  const cloudSyncForProjects = useCloudSync();
  const binView = createProjectBinView({
    appState, projectRepo, projectBin, confirm: confirmPort.port, featureUse,
    unitTokens: () => presentationState.ui.unitTokens ?? {}, alert: text => alert(text),
    cloudMarks: () => projectCloudMarks(cloudSyncForProjects),
  });
  // A sync run writes saved projects (a pull, a conflict copy): the list reads the store again when sync reports what it moved.
  watch(cloudSyncForProjects.activity, () => binView.refresh());
  const {projectRows, shownProjects, projectsFooter, searchOffered, binRows, binTotal, binOpen, binLabel} = binView;
  const {query: projectQuery, order: projectOrder, scope: projectScope, orders: projectOrders} = binView;
  function openProjectsPane(): void {
    recentActions.record('dialog:projects');
    binView.refresh();
    binOpen.value = false;
    projectsPaneOpen.value = true;
    closeMenu();
  }
  watch(() => presentationState.projectsRequests, openProjectsPane);
  function closeProjectsPane(): void {
    projectsPaneOpen.value = false;
  }
  function openStoredProject(id: string): void {
    const result = openStoredProjectFromStore(appState, projectRepo, id);
    if (result.kind === 'refused') {
      alert('Could not open the saved project: ' + result.errors.join('; '));
      return;
    }
    projectsPaneOpen.value = false;
  }
  /** A saved project opens (or, when open, becomes active); an open one never saved becomes active. */
  function chooseProject(row: ProjectListRow): void {
    recentActions.record('open-project');
    openStoredProject(row.handle.id);
  }

  function projectOfRow(row: ProjectListRow): OpenISDProject | null {
    return row.handle.open;
  }

  /** The open projects, in tab order: the menu's "Open projects" rows. */
  const openProjectRows = computed<ProjectListRow[]>(() => {
    const open = openProjects();
    const place = (row: ProjectListRow): number => {
      const project = projectOfRow(row);
      return project === null ? -1 : open.indexOf(project);
    };
    return projectRows.value.filter(row => place(row) >= 0).sort((a, b) => place(a) - place(b));
  });

  /** A tap on an open project in the menu: it becomes the active one and the menu closes. */
  function selectOpenProject(row: ProjectListRow): void {
    const project = projectOfRow(row);
    const index = project === null ? -1 : openProjects().indexOf(project);
    if (index >= 0) focusProject(index);
    closeMenu();
  }

  /** The menu's close button: as the page's, and the menu goes too once no project is left. */
  async function closeOpenProject(row: ProjectListRow): Promise<void> {
    await closeProjectRow(row);
    if (openProjects().length === 0) closeMenu();
  }

  function setProjectTraceVisible(row: ProjectListRow, visible: boolean): void {
    const project = projectOfRow(row);
    if (project !== null) setTraceVisible(project, visible);
  }

  function cycleProjectColour(row: ProjectListRow): void {
    const project = projectOfRow(row);
    if (project !== null) cycleTraceColor(project);
  }

  async function closeProjectRow(row: ProjectListRow): Promise<void> {
    const project = projectOfRow(row);
    if (project === null) return;
    if (projectHasUnsavedChanges(project)) {
      const name = projectDisplayName(project);
      const confirmed = await confirmPort.port.ask({
        title: 'Close project?',
        message: `"${name}" has unsaved changes. Close it without saving?`,
        confirmLabel: 'Close',
        cancelLabel: 'Cancel',
      });
      if (!confirmed) return;
    }
    const index = openProjects().indexOf(project);
    if (index >= 0) removeProject(index);
  }

  /** Makes the row's project the focused one, opening it first if it is only saved. False when it
   *  could not be opened (the user was told). */
  function focusRow(row: ProjectListRow): boolean {
    const project = projectOfRow(row);
    if (project !== null) {
      const index = openProjects().indexOf(project);
      if (index >= 0) focusProject(index);
      return true;
    }
    if (row.handle.kind !== 'saved') return false;
    const result = openStoredProjectFromStore(appState, projectRepo, row.handle.id);
    if (result.kind === 'refused') {
      alert('Could not open the saved project: ' + result.errors.join('; '));
      return false;
    }
    return true;
  }

  function duplicateProjectRow(row: ProjectListRow): void {
    if (!focusRow(row)) return;
    const taken = openProjects().map(projectDisplayName);
    appState.duplicateFocusedProject(appState.copyProjectName(taken));
  }

  const renameTarget = shallowRef<OpenISDProject | null>(null);
  const renameDraft = computed(() => {
    const target = renameTarget.value;
    if (target === null) return null;
    return {
      name: target.title(),
      suggestion: defaultProjectName(target.driver.model.value, target.box.boxType.value),
    };
  });

  function openRenameProject(): void {
    renameTarget.value = focusedProject() ?? null;
  }

  function closeRenameProject(): void {
    renameTarget.value = null;
  }

  function applyProjectName(name: string): void {
    const target = renameTarget.value;
    if (target && openProjects().includes(target) && target.name.value !== name) target.name.set(name);
    closeRenameProject();
  }

  function renameProjectRow(row: ProjectListRow): void {
    if (!focusRow(row)) return;
    projectsPaneOpen.value = false;
    openRenameProject();
  }

  function resolveProjectRow(_row: ProjectListRow): void {
    projectsPaneOpen.value = false;
    openCloudSync();
  }

  async function exportProjectRow(row: ProjectListRow): Promise<void> {
    if (!focusRow(row)) return;
    await designIO.saveProjectAs();
  }

  const anyUnsaved = computed(() => openProjects().some(p => projectHasUnsavedChanges(p)));


  const updateUi = createAppUpdateUi(appUpdate, confirmPort.port);
  const updateBannerVisible = updateUi.offered;
  const reloadForUpdate = updateUi.reload;
  const dismissUpdateBanner = updateUi.dismiss;

  async function confirmDiscard(): Promise<boolean> {
    return confirmPort.port.ask({
      title: 'Discard changes?',
      message: 'Discard all unsaved changes and return to the last saved version?',
      confirmLabel: 'Discard',
      cancelLabel: 'Keep',
    });
  }
  async function revertProject(): Promise<void> {
    if (isModified.value) await resetProjectToGround(confirmDiscard);
    closeMenu();
  }

  // Bug: "manage drivers appears as an overlay pop-up...
  // should be a regular pane." A destination, not the global DriverBrowser overlay (which stays
  // reachable, unchanged, from the Driver tab's own "Select driver" — MobileDriverTab-hooks.ts's
  // own browseDrivers, a different function).
  function browseDrivers(): void {
    pane.value = 'drivers';
    closeMenu();
  }

  const optionsOpen = computed<boolean>({
    get: () => presentationState.optionsOpen,
    set: (v: boolean) => { presentationState.optionsOpen = v; },
  });
  watch(optionsOpen, open => {
    if (open) {
      recentActions.record('dialog:options');
      featureUse.feature('options');
    }
  });
  function openOptions(): void { optionsOpen.value = true; closeMenu(); }
  function goToProject(): void { pane.value = 'project'; closeMenu(); }
  function goToAdvanced(): void { pane.value = 'advanced'; closeMenu(); }
  function closePane(): void { pane.value = null; }

  // The hamburger menu — the mobile shell's stand-in for the desktop toolbar, since there's
  // no room for individual icons at phone width. Everything it opens (Options, Driver browser,
  // the New Project wizard, Export) is the SAME modal/state the desktop toolbar drives; this
  // just gives mobile a way to reach it.
  const menuOpen = ref(false);
  function toggleMenu(): void { menuOpen.value = !menuOpen.value; }
  function closeMenu(): void { menuOpen.value = false; }

  // The Info menu's manual skin switch — the auto-by-viewport half lives in `App.vue`'s
  // `activeSkin` (`presentationState.narrowViewport`), which this override beats. Symmetric with
  // `OriginalShell-hooks.ts`'s `switchToMobile`.
  function switchToDesktop(): void { featureUse.feature('skin_switch'); setSkinOverride('original'); closeMenu(); }
  // Back to choosing the skin from the window width, as at first start.
  function useAutomaticSkin(): void { setSkinOverride(null); closeMenu(); }
  const skinIsAutomatic = computed(() => presentationState.ui.skinOverride === undefined);

  // CSS `100vh`/`100dvh` is not enough on its own: real browsers vary in whether/when they
  // shrink it for their own chrome (a mobile address bar, a download shelf, any other bar a
  // given browser version adds). The shell takes its height from a JS measurement instead —
  // `shellHeightPx` says which number and why — re-read on every event any browser
  // fires when such a bar appears or disappears.
  // The width the window had when last upright: a keyboard that shrinks the layout to wider than
  // tall at that same width is still upright, not a phone turned sideways (isSidewaysShell).
  let uprightWidth: UprightWidthPx = null;
  function rememberUprightWidth(): void { if (window.innerHeight >= window.innerWidth) uprightWidth = window.innerWidth; }
  if (typeof window !== 'undefined') rememberUprightWidth();
  const viewportHeightPx = ref(typeof window === 'undefined' ? 0 : shellHeightPx(window, uprightWidth));
  const viewportTopPx = ref(0);
  // While a box in a Graph sheet has focus with the keyboard up, the sheet's rows get priority for
  // height: the shell gets the class `mob-sheet-typing` and the chart page drops its legend, chart
  // heading and the tab bar (BUG_20261106_phone-whatif-tune-keyboard-hides-box).
  let tallestShellPx = 0;
  let tallestAtWidth = 0;
  const keyboardUp = ref(false);
  const sheetBoxFocused = ref(false);
  const mainFieldFocused = ref(false);
  const fieldTyping = computed(() => keyboardUp.value && mainFieldFocused.value && destination.value !== 'graph' && pane.value === null);
  const sheetTyping = computed(() => keyboardUp.value && sheetBoxFocused.value);
  const graphSheetOpen = ref(false);
  const bannersHeld = computed(() => destination.value === 'graph' && graphSheetOpen.value);
  // A box's ▲▼ stepper counts as the box: tapping it must not bring the hidden Auto Y / Close bar back
  // under the finger, which would take the tap (QO427 b).
  function inSheetBox(t: EventTarget | null): boolean {
    return (t instanceof HTMLInputElement || (t instanceof HTMLElement && t.classList.contains('num-stepper-btn'))) && t.closest('.mob-sheet') !== null;
  }
  function inMainField(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement) || !contentEl.value?.contains(target)) return false;
    return target.matches('input[type=text]:not([readonly]):not([inputmode=none]), input[type=number]:not([readonly]), textarea:not([readonly]), .num-stepper-btn');
  }
  function updateFocusedField(target: EventTarget | null): void {
    sheetBoxFocused.value = inSheetBox(target);
    mainFieldFocused.value = inMainField(target);
  }
  function onFocusIn(e: FocusEvent): void { updateFocusedField(e.target); }
  function onFocusOut(e: FocusEvent): void { updateFocusedField(e.relatedTarget); }
  function finishFieldEditing(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && inMainField(active)) active.blur();
  }
  function keepFocusedFieldInView(): void {
    const active = document.activeElement;
    if (active instanceof HTMLElement && inMainField(active)) active.scrollIntoView({block: 'nearest'});
  }
  watch(fieldTyping, typing => {
    if (typing) void nextTick(keepFocusedFieldInView);
  });
  function updateViewportHeight(): void {
    rememberUprightWidth();
    viewportHeightPx.value = shellHeightPx(window, uprightWidth);
    viewportTopPx.value = visibleViewportTopPx(window, uprightWidth);
    if (tallestAtWidth !== window.innerWidth) { tallestAtWidth = window.innerWidth; tallestShellPx = 0; }
    tallestShellPx = Math.max(tallestShellPx, viewportHeightPx.value);
    keyboardUp.value = keyboardIsUp(viewportHeightPx.value, tallestShellPx);
  }
  // The visible screen changed size (the keyboard): the box being typed in is scrolled into view
  // inside the form, and a pinned box is held where it was. On the Graph destination, the content
  // container is full-screen and never scrolls: the chart stack and bottom sheet manage their own
  // internal scrolling.
  function onVisibleResize(): void {
    updateViewportHeight();
    void nextTick().then(() => {
      if (destination.value !== 'graph') {
        keepFocusedFieldInView();
        stepperPin.hold();
      } else if (contentEl.value !== null) {
        contentEl.value.scrollTop = 0;
      }
    });
  }
  // DuckDuckGo fires neither a window nor a visualViewport resize when it hides its address bar,
  // and the bar's animation ends after the touch does: these events re-measure now and once more
  // on the next frame.
  function remeasureSoon(): void { updateViewportHeight(); requestAnimationFrame(updateViewportHeight); }
  onMounted(() => {
    window.addEventListener('resize', onVisibleResize);
    document.addEventListener('focusin', onFocusIn);
    document.addEventListener('focusout', onFocusOut);
    window.visualViewport?.addEventListener('resize', onVisibleResize);
    window.visualViewport?.addEventListener('scroll', onVisibleResize);
    window.addEventListener('scroll', remeasureSoon);
    window.addEventListener('touchend', remeasureSoon);
    window.addEventListener('orientationchange', remeasureSoon);
    updateViewportHeight();
  });
  onUnmounted(() => {
    window.removeEventListener('resize', onVisibleResize);
    document.removeEventListener('focusin', onFocusIn);
    document.removeEventListener('focusout', onFocusOut);
    window.visualViewport?.removeEventListener('resize', onVisibleResize);
    window.visualViewport?.removeEventListener('scroll', onVisibleResize);
    window.removeEventListener('scroll', remeasureSoon);
    window.removeEventListener('touchend', remeasureSoon);
    window.removeEventListener('orientationchange', remeasureSoon);
  });

  // Scroll affordance: a shadow under the top bar / above the tab bar, driven by the content
  // pane's own live scroll position rather than a CSS-only trick: `.mob-content`'s children are
  // opaque `.mob-panel` blocks that fill it edge to edge, so a background-gradient-based
  // indicator on `.mob-content` itself would sit entirely behind them and never be seen — the
  // shadow has to live on the ALWAYS-VISIBLE, never-covered top/tab bars instead.
  const contentEl = ref<HTMLElement | null>(null);
  const pinSpacePx = ref(0);
  const stepperPin = new StepperPin({
    screenHeightPx: () => window.screen.height,
    scrollBy: dy => {
      if (destination.value !== 'graph' && contentEl.value !== null) contentEl.value.scrollTop += dy;
    },
    setSpacePx: px => {
      pinSpacePx.value = destination.value !== 'graph' ? px : 0;
    },
    belowViewPx: () => {
      const el = contentEl.value;
      if (destination.value === 'graph' || el === null) return 0;
      return el.scrollHeight - el.scrollTop - el.clientHeight;
    },
    now: () => performance.now(),
    nextFrame: run => { requestAnimationFrame(run); },
  });
  provide(STEPPER_PIN, stepperPin);
  provide(ENTER_CLOSES_KEYBOARD, true);
  const canScrollUp = ref(false);
  const canScrollDown = ref(false);
  function updateScrollEdges(): void {
    const el = contentEl.value;
    if (el === null) { canScrollUp.value = false; canScrollDown.value = false; return; }
    canScrollUp.value = el.scrollTop > 1;
    canScrollDown.value = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
  }
  function onContentScroll(): void {
    updateScrollEdges();
    stepperPin.onScroll();
  }
  // Catches content height changes the user didn't cause by scrolling (switching box type,
  // editing a field that shows/hides a hint row, …) without a per-field wiring: watches the
  // CURRENTLY MOUNTED tab's own root element, re-subscribed whenever the tab itself changes.
  let contentResizeObserver: ResizeObserver | null = null;
  function observeContentSize(): void {
    contentResizeObserver?.disconnect();
    contentResizeObserver = null;
    const child = contentEl.value?.firstElementChild;
    if (!child) return;
    contentResizeObserver = new ResizeObserver(updateScrollEdges);
    contentResizeObserver.observe(child);
  }
  function refreshScrollTracking(): void {
    void nextTick().then(() => {
      updateScrollEdges();
      observeContentSize();
    });
  }
  watch(destination, refreshScrollTracking);
  onMounted(() => {
    window.addEventListener('resize', updateScrollEdges);
    refreshScrollTracking();
  });
  onUnmounted(() => {
    window.removeEventListener('resize', updateScrollEdges);
    contentResizeObserver?.disconnect();
  });

  const cloudSyncUi = useCloudSyncUi(updateBannerVisible, () => {
    pane.value = 'cloudSync';
  });

  let longPressTimer: ReturnType<typeof setTimeout> | undefined;
  let didLongPress = false;

  function onSyncPointerDown(): void {
    didLongPress = false;
    clearTimeout(longPressTimer);
    longPressTimer = setTimeout(() => {
      didLongPress = true;
      logging.flash(cloudSyncUi.display.value.tooltip);
    }, 500);
  }

  function onSyncPointerUp(): void {
    clearTimeout(longPressTimer);
  }

  function onSyncPointerCancel(): void {
    clearTimeout(longPressTimer);
  }

  onUnmounted(() => {
    clearTimeout(longPressTimer);
  });

  function handleSyncTap(action: SyncTap): void {
    if (didLongPress) {
      didLongPress = false;
      return;
    }
    cloudSyncUi.tap(action);
  }

  function openCloudSync(): void {
    pane.value = 'cloudSync';
    closeMenu();
  }

  function openConflict(id: ConflictCopy['id']): void {
    cloudSyncUi.openConflict(id);
    if (id instanceof ProjectId) {
      openStoredProject(id.text);
    } else if (id instanceof DriverId) {
      browseDrivers();
    }
  }

  return {
    projectProblems, problemBar, noteDestinations, chartView,
    projectOpen, projectTitle, renameDraft, openRenameProject, closeRenameProject, applyProjectName, destination, fileInput, openImportedFile, openNewProject, switchToDesktop, useAutomaticSkin, skinIsAutomatic,
    menuOpen, toggleMenu, closeMenu, exportProjectsArchive: () => designIO.exportProjectsArchive(), openFromDisk, isModified,
    saveProject, saveAllProjects, anyUnsaved, updateBannerVisible, reloadForUpdate, dismissUpdateBanner, revertProject, browseDrivers, optionsOpen, openOptions, about, aboutLabel, bannerVersion, goToProject,
    contentEl, canScrollUp, canScrollDown, updateScrollEdges, username, appVersion: appVersion.label,
    flashMessage: logging.message, dismissFlash: () => logging.flash(''),
    goToAdvanced, pane, closePane, viewportHeightPx, viewportTopPx, keyboardUp, sheetTyping, fieldTyping, finishFieldEditing, graphSheetOpen, bannersHeld, pinSpacePx, onContentScroll,
    projectsPaneOpen, openProjectsPane, closeProjectsPane,
    projectRows, shownProjects, projectsFooter, searchOffered, projectQuery, projectOrder, projectScope, projectOrders, storeLabel: projectRepo.storeLabel, chooseProject,
    openProjectRows, selectOpenProject, closeOpenProject,
    setProjectTraceVisible, cycleProjectColour, closeProjectRow, duplicateProjectRow, exportProjectRow, renameProjectRow, resolveProjectRow,
    binRows, binTotal, binOpen, binLabel, moveToBin: binView.moveToBin, restoreFromBin: binView.restoreFromBin, deleteForever: binView.deleteForever, emptyBin: binView.emptyBin,
    cloudEnabled: cloudSyncUi.available, cloudSyncDisplay: cloudSyncUi.display, handleSyncTap,
    onSyncPointerDown, onSyncPointerUp, onSyncPointerCancel, openCloudSync,
    reconnectCloud: cloudSyncUi.reconnect, dismissReconnect: cloudSyncUi.dismissReconnect, openConflictNotice: cloudSyncUi.viewConflicts,
    turnOnHint: cloudSyncUi.hintTurnOn, dismissHint: cloudSyncUi.hintDismiss, connectCloud: cloudSyncUi.connect,
    syncNowCloud: cloudSyncUi.syncNow, disconnectCloud: cloudSyncUi.disconnect, openConflict,
  };
}
