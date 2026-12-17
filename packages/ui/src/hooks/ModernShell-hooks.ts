import {upperBandEdge} from '@openisd/design/chart';
import {formatFixed, NumberField} from '@openisd/design/fields';
import {computed, nextTick, onUnmounted, ref, shallowRef, watch} from 'vue';
import type {BoxType, VentedAlignment} from '@openisd/design/engine';
import {useApp} from '../logic/app.js';
import {currentMode} from '../logic/compatibilityModes.js';
import {openStoredProject} from '../logic/storedProjectOpen.js';

type Screen = 'workspace' | 'faq' | 'winisd';
type Panel = 'menu' | 'start' | 'projects' | 'driver' | 'new' | 'radiator' | 'parameters';
type Row = {name: string; uuid: string};
export function useModernShell() {
  const {appState: state, presentation, projectRepo, bundledDrivers, bundledPassiveRadiators, logging, designIO: io, confirmPort, selection} = useApp();
  const revision = state.projectChanged;
  const projects = computed(state.openProjects);
  const project = computed(state.focusedProject);
  const edit = state.editProject;
  const boxNames: Record<BoxType, string> = {
    sealed: 'Sealed', vented: 'Vented', 'box-passive-radiator': 'Passive radiator',
    bandpass4: '4th-order bandpass', bandpass6: '6th-order bandpass', abc: 'Series-tuned bandpass',
  };
  const screen = ref<Screen>('workspace');
  const panel = ref<Panel>('projects');
  const driverMode = ref<'edit' | 'new' | 'replace'>('edit');
  function enterDriver() {
    cancelPending();
    driverMode.value = panel.value === 'new' ? 'new' : 'replace';
    panel.value = 'parameters';
  }
  async function closeProject(index: number) {
    const item = projects.value[index];
    if (!item) return;
    if (state.projectHasUnsavedChanges(item) || item.isWhatIfActive()) {
      const discard = await confirmPort.port.ask({
        title: 'Close ' + item.title() + '?', message: 'Unsaved edits and temporary changes will be discarded. Cancel to keep editing.',
        confirmLabel: 'Close without saving', cancelLabel: 'Cancel',
      });
      if (!discard) return;
    }
    state.removeProject(projects.value.indexOf(item));
  }
  const modal = ref<HTMLDialogElement>();
  const prompt = ref<HTMLDialogElement>();
  const request = computed(() => confirmPort.state.current.value?.request);
  watch([prompt, request], ([el, req]) => {
    if (req) el?.showModal();
    else el?.close();
  }, {flush:'post'});
  const inputFile = ref<HTMLInputElement>();
  const busy = ref(false);
  const error = ref('');
  const search = ref('');
  const catalogue = shallowRef<readonly Row[]>([]);
  const matches = computed(() => catalogue.value.filter(row =>
    search.value.toLowerCase().split(/\s+/).every(word => row.name.toLowerCase().includes(word))));
  const saved = shallowRef<ReturnType<typeof projectRepo.listStoredProjects>>([]);
  function page(next: Screen) {
    cancelPending();
    screen.value = next;
    modal.value?.close();
    window.scrollTo(0,0);
  }
  // An index fetch may serve several callers. Only the latest choice may update
  // this view or create a project after the shared download completes.
  let generation = 0;
  function cancelPending() {
    generation++;
    busy.value = false;
  }
  onUnmounted(cancelPending);
  function panelClosed() {
    if (modal.value?.open) return;
    cancelPending();
    panel.value = 'projects';
  }
  async function run(action: (current: () => boolean) => Promise<void>) {
    const own = ++generation;
    const current = () => own === generation;
    error.value = '';
    busy.value = true;
    try { await action(current); }
    catch (e) { if (current()) error.value = e instanceof Error ? e.message : String(e); }
    finally { if (current()) busy.value = false; }
  }
  function openPanel(next: Panel) {
    cancelPending();
    error.value = '';
    search.value = '';
    driverMode.value = 'edit';
    panel.value = next;
    modal.value?.showModal();
    if (next === 'projects') saved.value = projectRepo.listStoredProjects();
    else if (next === 'new' || next === 'driver' || next === 'radiator') {
      catalogue.value = [];
      void run(async current => {
        const rows = await (next === 'radiator' ? bundledPassiveRadiators : bundledDrivers).index();
        if (current()) catalogue.value = rows;
      });
    }
  }
  function choose(row: Row) {
    const kind = panel.value;
    const target = project.value;
    void run(async current => {
      if (kind === 'radiator') {
        const radiator = await bundledPassiveRadiators.load(row.uuid);
        if (!current()) return;
        if (target === project.value) edit(p => p.box.passiveRadiator.configurePR(radiator));
      } else {
        const d = await bundledDrivers.load(row.uuid);
        if (!current()) return;
        if (kind === 'new') state.openProjectFromDriver(d, row.name);
        else if (target === project.value) await selection.selectDriver(d);
      }
      page('workspace');
    });
  }
  const example = shallowRef<ReturnType<typeof state.focusedProject>>(null);
  function demo() {
    void run(async current => {
      const row = (await bundledDrivers.index()).find(r => r.path === 'tang-band/w5-1138smf');
      if (!row) throw new Error('W5-1138SMF is unavailable in this catalogue.');
      if (!current()) return;
      const sample = await bundledDrivers.load(row.uuid);
      if (!current()) return;
      example.value=state.createProject(sample, b => b.vented().volume_m3(.011), p => {
        p.name.set('Compact vented speaker');
        p.Rs_ohm.set(0);
        p.driveVoltage_V.set(2.83);
        p.box.vented.vent.diameter_m.set(.047);
        p.box.vented.tuning_goal_hz.set(38);
      });
      page('workspace');
    });
  }
  function duplicate() {
    state.duplicateFocusedProject(state.copyProjectName([...projects.value.map(p => p.title()), ...projectRepo.listStoredProjects().map(p => p.name)]));
    page('workspace');
  }
  function openSaved(id: string) {
    const result = openStoredProject(state, projectRepo, id);
    if (result.kind === 'refused') error.value = result.errors.join(', ');
    else page('workspace');
  }
  async function save() {
    if (await io.saveProject()) logging.flash('Project saved on this device.');
  }
  function readProject() {
    const input = inputFile.value;
    const file = input?.files?.item(0);
    if (!file || !input) return;
    input.value = '';
    page('workspace');
    void run(async current => {
      await io.importFile(file);
      if (!current()) return;
      const imported = state.newProjectDriver.value;
      if (!project.value && presentation.newProjectOpen && imported) {
        state.openProjectFromDriver(imported, imported.model.value || file.name);
        state.newProjectDriver.value = null;
        presentation.newProjectOpen = false;
      }
    });
  }
  const editingName = ref(false);
  const titleInput = ref<HTMLInputElement>();
  const titleDraft = ref('');
  const type = computed(() => {void revision.value; return project.value?.box.boxType.value ?? 'sealed';});
  const currentBox = computed(() => {void revision.value; return project.value?.box;});
  const driver = computed(() => {void revision.value; return project.value?.driver;});
  const driverLabel = computed(() => {void revision.value; return driver.value ? [driver.value.brand.value, driver.value.model.value].filter(Boolean).join(' ') : '';});
  const ports = computed(() => currentBox.value?.ventPortsOf(type.value) ?? []);
  const selectedRadiator = computed(() => {void revision.value; return currentBox.value?.passiveRadiator.radiator;});
  const volumes = computed(() => {
    const box = currentBox.value;
    if (!box) return [];
    const front = box.frontVolumeOf(type.value);
    const main = box.volumeOf(type.value);
    return front ? [{label:'Rear volume', field:main, front:false}, {label:'Front volume', field:front, front:true}]
      : [{label:'Net volume', field:main, front:false}];
  });
  const cutoff = computed(() => {
    void revision.value;
    const sweep = state.curvesData.value;
    const p = project.value;
    if (!p || !sweep) return '—';
    const show = (n: number | null) => n == null ? '—' : formatFixed(n, 1);
    const lower = show(p.rolloffFreq(sweep, 3));
    if (volumes.value.length === 1) return lower;
    return lower + ' – ' + show(upperBandEdge(sweep, p.passbandRef(sweep.spl)));
  });
  const projectInfo = computed(() => {void revision.value; return project.value ? {
    mode: currentMode(project.value), count: project.value.nDrivers.value, iso: project.value.loading.value === 'isobaric',
    title: project.value.title(), volts: project.value.driveVoltage_V.value,
  } : null;});
  function val(field: NumberField, value: number | null) {
    if (value === null) return '—';
    const token = field.unitTokenFor(presentation.ui.unitTokens ?? {});
    return [field.format(value, null, token), field.unitLabel(token)].filter(Boolean).join(' ');
  }
  function applyPreset(event: Event) {
    const select = event.target; if (!(select instanceof HTMLSelectElement)) return;
    if (!select.value) return;
    const options: VentedAlignment[] = ['qb3','bb4','c4','ebs3','ebs6'];
    const alignment = options.find(a => a === select.value);
    if (type.value === 'vented' && alignment) edit(p => p.box.resetVentedAlignment(alignment));
    if (type.value === 'sealed') edit(p => p.box.sealed.q_tc.set(Number(select.value)));
    select.value = '';
  }
  async function rename() {
    titleDraft.value = projectInfo.value?.title ?? '';
    editingName.value = true;
    await nextTick();
    titleInput.value?.select();
  }
  function commitTitle() {
    if (!editingName.value) return;
    editingName.value = false;
    if (titleDraft.value.trim()) edit(p => p.name.set(titleDraft.value.trim()));
  }
  return {example,state, presentation, io, revision, projects, project, edit, boxNames, screen, panel, modal, prompt, request, inputFile, busy, error,
    search, matches, catalogueLoaded: computed(() => catalogue.value.length > 0), saved, page, openPanel, choose, demo, duplicate, openSaved, readProject, editingName, titleInput, titleDraft,
    type, currentBox, driver, driverLabel, ports, selectedRadiator, volumes, cutoff, projectInfo, val, applyPreset, rename, commitTitle,
    panelClosed, driverMode, enterDriver, closeProject, save, status: logging.message, answer: confirmPort.state.answer};
}
