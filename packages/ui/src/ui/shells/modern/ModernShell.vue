<script setup lang="ts">
import {onUnmounted, ref, watch} from 'vue';
import {createViewportWatch} from '../../../logic/viewport.js';
import {priorities, type ModernPriority} from '../../../hooks/ModernCharts-hooks.js';
import {NumberField as N, END_CORRECTION_OPTIONS} from '@openisd/design/fields';
import {applyMode, groups, presets} from '../../../logic/compatibilityModes.js';
import {selectedOption, selectValue, inputChecked} from '../../../logic/domEvents.js';
import {endCorrectionChoices} from '../../../logic/statedOption.js';
import {useModalClose} from '../../../logic/modalClose.js';
import {useModernShell} from '../../../hooks/ModernShell-hooks.js';
import {provideCellScope} from '../../components/cellScope.js';
import UISettlingField from '../../components/UISettlingField.vue';
import UIField from '../../components/UIField.vue';
import UIFixedField from '../../components/UIFixedField.vue';
import ModernDriverFields from './ModernDriverFields.vue';
import ModernFilters from './ModernFilters.vue';
import ModernStartChoices from './ModernStartChoices.vue';
import ModernGuide from './ModernGuide.vue';
import ModernCharts from './ModernCharts.vue';
import './modern.css';

defineEmits<{classic: []}>();
const {example,state, presentation, io, revision, projects, project, edit, boxNames, screen, panel, modal, prompt, request, inputFile, busy, error,
    search, matches, catalogueLoaded, saved, page, openPanel, choose, demo, duplicate, openSaved, readProject, editingName, titleInput, titleDraft,
    type, currentBox, driver, driverLabel, ports, selectedRadiator, volumes, cutoff, projectInfo, val, applyPreset, rename, commitTitle, panelClosed, driverMode, enterDriver, closeProject, save, status, answer} = useModernShell();
provideCellScope({revision, written() {}});
const closePanel = useModalClose(() => !request.value && !!modal.value?.open, () => modal.value?.close());
const {narrow, stop} = createViewportWatch('(max-width:789px)');
onUnmounted(stop);
const guide = ref<InstanceType<typeof ModernGuide>>();
const compareDriver = ref(false);
function compareSelected(row:{uuid:string;name:string}) {
  if (!compareDriver.value || !narrow.value || panel.value !== 'new') return choose(row);
  modal.value?.close();
  guide.value?.begin(row.uuid,row.name);
}
function opened(priority:ModernPriority) {
  startingGoal.value=priority;
  page('workspace');
}
const startingGoal = ref<ModernPriority>('balanced');
function newGuide(checkSpace?:boolean) {
  modal.value?.close();
  if (checkSpace === undefined) guide.value?.begin();
  else guide.value?.startSpace(checkSpace);
}
function designForDriver() {
  compareDriver.value=true;
  openPanel('new');
}
watch(project, current => {
  if (!current) startingGoal.value = 'balanced';
});
function closeStartPanel() {
  panelClosed();
  compareDriver.value=false;
  if (!modal.value?.open && !project.value) startingGoal.value = 'balanced';
}
function tune() {document.querySelector('.modern-root .enclosure-card')?.scrollIntoView();}
</script>
<template>
<div class="modern-root">
  <ModernGuide v-if="narrow" ref="guide" @opened="opened" />
  <header class="site-header">
    <div class="header-inner">
      <button class="brand" type="button" aria-label="OpenISD menu" aria-haspopup="dialog" @click="openPanel('menu')"><img :src="'./icon.svg'" alt=""><strong>OpenISD</strong><span>Modern</span></button>
      <nav aria-label="Primary">
        <button :aria-current="screen === 'workspace' ? 'page' : undefined" @click="page('workspace')">Workspace</button>
        <button :aria-current="screen === 'faq' ? 'page' : undefined" @click="page('faq')">FAQ</button>
        <button :aria-current="screen === 'winisd' ? 'page' : undefined" @click="page('winisd')">vs WinISD</button>
        <button @click="$emit('classic')">Classic</button>
      </nav>
      <button class="button quiet projects-button" @click="openPanel('projects')">Projects <span v-if="projects.length" class="project-count">{{ projects.length }}</span></button>
    </div>
  </header>
  <input ref="inputFile" class="visually-hidden" type="file" accept=".owpr,.wpr,.owdr,.wdr" @change="readProject">

  <main v-if="screen === 'workspace'" class="workspace" :data-revision="revision">
    <div v-if="error" class="notice error" role="alert"><span>{{ error }}</span><button @click="error = ''" aria-label="Dismiss error">×</button></div>
    <div v-if="status" class="notice" role="status"><span>{{ status }}</span><button @click="status = ''" aria-label="Dismiss status">×</button></div>

    <template v-if="project && projectInfo && currentBox">
      <div v-if="project.isWhatIfActive()" class="notice">What-if changes are temporary. Saving discards them. <button class="button" @click="project.cancelWhatIf(); presentation.editDriver = false">Discard What-if</button></div>
      <section class="project-heading" aria-label="Project">
        <div class="project-identity">
          <p class="eyebrow">{{ boxNames[type] }} enclosure</p>
          <div class="project-title-row">
            <h1 v-if="!editingName">{{ projectInfo.title }}</h1>
            <input v-else ref="titleInput" class="title-input" aria-label="Project name" v-model="titleDraft" maxlength="120" @blur="commitTitle" @keydown.enter.prevent="commitTitle" @keydown.esc.prevent="editingName = false">
            <button v-if="!editingName" class="button quiet rename-button" aria-label="Rename project" title="Rename project" @click="rename">✎</button>
          </div>
          <p class="project-driver">{{ driverLabel || 'No driver selected' }}</p>
          <div v-if="narrow" class="mobile-objective">
            <label class="priority-control">
              <span class="eyebrow">Design priority</span>
              <select class="priority-select" v-model="startingGoal">
                <option v-for="(label,key) in priorities" :key="key" :value="key">{{ label }}</option>
              </select>
            </label>
            <button class="button" @click="guide?.explore(startingGoal)">Explore alternatives</button>
          </div>
          <div class="project-description" :class="{chambers: volumes.length > 1}">
            <UIField v-for="volume in volumes" :key="volume.label" class="modern-field volume-field"
              :label="volume.label" :stepper="false" :field="volume.front ? N.BOX_VF_L : N.BOX_VB_L" :cell="volume.field" />
            <UIField v-if="type === 'sealed'" class="modern-field" label="System Qtc" :field="N.BOX_QTC_VALUE" :cell="currentBox.sealed.q_tc" :stepper="false" />
            <UIField v-if="type === 'box-passive-radiator'" class="modern-field" label="Target tuning" :field="N.PR_FP_HZ" :cell="currentBox.passiveRadiator.tuning_goal_hz" :stepper="false" />
            <template v-for="port in ports" :key="port.name">
              <UIField v-if="port.tuning_goal_hz" class="modern-field" :label="type === 'vented' ? 'Tuning' : port.name + ' tuning'" :field="N.BOX_FB_HZ" :cell="port.tuning_goal_hz" :stepper="false" />
            </template>
            <div class="cutoff" title="Measured 3 dB below the peak of the simulated response">
              <small>{{ volumes.length > 1 ? 'Passband (−3 dB)' : 'Bass limit · F3' }}</small>
              <strong>{{ cutoff }} <span>{{ N.PLOT_FMAX_HZ.unitLabel() }}</span></strong>
            </div>
          </div>
        </div>
        <div class="project-actions">
          <button class="button quiet compact" :disabled="!state.canUndoEdit.value" @click="state.undoEdit()" aria-label="Undo" title="Undo">↶</button>
          <button class="button quiet compact" :disabled="!state.canRedoEdit.value" @click="state.redoEdit()" aria-label="Redo" title="Redo">↷</button>
          <button class="button" @click="io.shareLink()">Share</button>
          <button class="button primary" @click="save">Save project</button>
        </div>
      </section>

      <details v-if="narrow && example===project" class="example-help">
        <summary>Try it · How does a smaller box sound?</summary>
        <ol>
          <li>Read the bass limit (F3) above. Pin the baseline below to keep the original curve.</li>
          <li>Reduce net volume only. Leave tuning and drive alone. Look for the change in F3 and the gap between the two curves.</li>
          <li>Switch to Excursion to compare cone movement. Undo the volume edit to return to the original design.</li>
        </ol>
        <p>For another experiment, keep the box size fixed and change tuning. Compare the port speed and the new port length under Enclosure.</p>
      </details>
      <div class="workspace-grid">
        <aside class="control-column" aria-label="Design controls">
          <section class="card driver-card">
            <div class="card-heading"><div><h2>Driver</h2><p>{{ driverLabel || 'Choose a driver to simulate' }}</p></div><button class="button" @click="openPanel('driver')">Choose driver</button></div>
            <div class="device-summary" v-if="driver">
              <span><small>Fs</small>{{ val(N.FS_HZ, driver.specs.Fs_hz.value) }}</span>
              <span><small>Qts</small>{{ val(N.QTS, driver.specs.Qts.value) }}</span>
              <span><small>Vas</small>{{ val(N.VAS_M3, driver.specs.Vas_m3.value) }}</span>
              <button class="text-button" @click="openPanel('parameters')">Edit T/S</button>
            </div>
            <details class="sub-details">
              <summary>Driver count and wiring <span>{{ projectInfo.iso ? 'Iso-Barik' : 'Standard' }} · {{ projectInfo.count }}</span></summary>
              <div class="field-grid">
                <label class="select-field"><span>Placement</span><select :value="project.loading.value" @change="edit(p => p.loading.set(selectValue($event) === 'standard' ? 'standard' : 'isobaric'))"><option value="standard">Standard</option><option value="isobaric">Iso-Barik</option></select></label>
                <UIFixedField :label="projectInfo.iso ? 'Pairs' : 'Drivers'" class="modern-field" :count-unit="projectInfo.iso ? 'pair' : undefined" :stepper="false" :field="N.DRIVER_NDRIVERS" :value="project.nDrivers.value" @update:value="v => project?.nDrivers.set(v)" />
                <label class="select-field" v-if="project.driverWiringApplies"><span>Driver wiring</span><select :value="project.driverWiring.value" @change="edit(p => p.driverWiring.set(selectValue($event) === 'series' ? 'series' : 'parallel'))"><option value="parallel">Parallel</option><option value="series">Series</option></select></label>
                <label class="select-field" v-if="project.coilWiring.canChoose"><span>Voice coil wiring</span><select :value="project.coilWiring.mine" @change="edit(p => p.coilWiring.choose(selectValue($event) === 'series' ? 'series' : 'parallel'))"><option value="parallel">Parallel</option><option value="series">Series</option></select></label>
              </div>
              <p v-if="projectInfo.iso" class="field-note">Each Iso-Barik pair uses two matched drivers. One pair can match a single driver’s bass alignment in about half the net volume.</p>
            </details>
          </section>

          <section class="card enclosure-card" id="enclosure">
            <div class="card-heading"><div><h2>Enclosure</h2><p>{{ type === 'bandpass4' ? 'Sealed rear chamber and vented front chamber' : type === 'bandpass6' ? 'Tune the rear and front ports separately' : type === 'abc' ? 'Two tuned ports and a port between chambers' : type === 'sealed' ? 'Net volume and system Q' : type === 'box-passive-radiator' ? 'Net volume and radiator tuning' : 'Volume, tuning and port dimensions' }}</p></div></div>
            <div class="segmented box-types" role="group" aria-label="Enclosure type">
              <button v-for="(label,option) in boxNames" :key="option" :aria-pressed="type === option" @click="edit(p => p.box.boxType.set(option))">{{ label }}</button>
            </div>
            <div class="field-grid">
              <UIField v-for="volume in volumes" :key="volume.label" class="modern-field volume-field"
                :label="volume.label" :stepper="false" :field="volume.front ? N.BOX_VF_L : N.BOX_VB_L" :cell="volume.field" />
              <UIField v-if="type === 'sealed'" label="System Qtc" class="modern-field" :stepper="false" :field="N.BOX_QTC_VALUE" :cell="currentBox.sealed.q_tc" />
              <UIField v-if="type === 'vented'" label="Tuning frequency" class="modern-field" :stepper="false" :field="N.BOX_FB_HZ" :cell="currentBox.vented.tuning_goal_hz" />
            </div>

            <div v-for="port in ports" :key="port.name" class="port-controls">
              <div class="inline-heading"><h3>{{ type === 'vented' ? 'Port' : (port.name === 'Intra' ? 'Inter-chamber port' : port.name + ' port') }}</h3>
                <div class="segmented" :aria-label="port.name + ' shape'">
                  <button :aria-pressed="port.vent.shape.value === 'round'" @click="edit(() => port.vent.shape.set('round'))">Round</button>
                  <button :aria-pressed="port.vent.shape.value === 'slotted'" @click="edit(() => port.vent.shape.set('slotted'))">Slot</button>
                </div>
              </div>
              <div class="field-grid">
                <UIField v-if="type !== 'vented' && port.tuning_goal_hz" :label="port.name + ' tuning'" class="modern-field" :stepper="false" :field="N.BOX_FB_HZ" :cell="port.tuning_goal_hz" />
                <UIField v-if="port.vent.shape.value === 'round'" label="Diameter" class="modern-field" :stepper="false" :field="N.VENT_D_CM" :cell="port.vent.diameter_m" />
                <template v-else>
                  <UIField label="Width" class="modern-field" :stepper="false" :field="N.VENT_W_CM" :cell="port.vent.width_m" />
                  <UIField label="Height" class="modern-field" :stepper="false" :field="N.VENT_H_CM" :cell="port.vent.height_m" />
                </template>
                <UIField label="Length" class="modern-field" :stepper="false" :field="N.VENT_L_CM" :cell="port.vent.length_m" />
                <UIFixedField label="Number of ports" class="modern-field" :stepper="false" :field="N.VENT_COUNT" :value="port.vent.count.value" @update:value="v => port.vent.count.set(v)" />
                <label class="select-field end-correction"><span>End correction</span><select :value="port.vent.endCorrection_m.value" @change="e => { const k = selectedOption(e, END_CORRECTION_OPTIONS); if (k !== null) port.vent.endCorrection_m.set(k); }"><option v-for="o in endCorrectionChoices(port.vent.endCorrection_m.value)" :key="o.value" :value="o.value">{{ o.label }} ({{ o.value }})</option></select></label>
              </div>
              <p v-if="port.tuning_goal_hz" class="field-note">Editing tuning recalculates length. Editing length recalculates tuning.</p>
            </div>
            <div v-if="type === 'box-passive-radiator'" class="port-controls">
              <div class="inline-heading"><h3>{{ selectedRadiator?.model.value || 'Passive radiator' }}</h3><button class="button" @click="openPanel('radiator')">Choose radiator</button></div>
              <div class="field-grid">
                <UIField label="Target tuning" class="modern-field" :stepper="false" :field="N.PR_FP_HZ" :cell="currentBox.passiveRadiator.tuning_goal_hz" />
                <UIFixedField label="Radiators" class="modern-field" :stepper="false" :field="N.PR_NUM" :value="currentBox.passiveRadiator.count.value" @update:value="v => currentBox?.passiveRadiator.count.set(v)" />
                <UIField label="Added mass each" class="modern-field" :stepper="false" :field="N.PR_MADD_G" :cell="currentBox.passiveRadiator.addedMass_kg" />
                <div class="simple-metric"><small>Actual tuning</small><strong>{{ val(N.PR_FP_HZ, currentBox.passiveRadiator.systemTuning_hz.value) }}</strong></div>
              </div>
            </div>
            <details class="sub-details">
              <summary>{{ type === 'sealed' || type === 'vented' ? 'Alignment presets and box losses' : 'Box losses' }}</summary>
              <div class="field-grid">
                <label v-if="type === 'sealed' || type === 'vented'" class="select-field"><span>Apply alignment</span>
                  <select @change="applyPreset"><option value="">Choose preset</option>
                    <template v-if="type === 'sealed'"><option v-for="q in ['0.577','0.707','0.8','1.0']" :key="q" :value="q">Qtc {{ q }}</option></template>
                    <template v-else><option v-for="a in ['qb3','bb4','c4','ebs3','ebs6']" :key="a" :value="a">{{ a.toUpperCase() }}</option></template>
                  </select>
                </label>
              </div>
              <div v-for="group in currentBox.lossGroupsOf(type)" :key="group.chamber" class="loss-panel">
                <h3 v-if="group.heading">{{ group.heading }}</h3>
                <div class="field-grid">
                  <UISettlingField label="Leakage Ql" class="modern-field" :stepper="false" :field="N.LOSS_QL" :value="group.Ql.value" @update:value="v => group.Ql?.set(v)" @clear="group.Ql?.clear()" />
                  <UISettlingField label="Absorption Qa" class="modern-field" :stepper="false" :field="N.LOSS_QA" :value="group.Qa.value" @update:value="v => group.Qa?.set(v)" @clear="group.Qa?.clear()" />
                  <UISettlingField v-if="group.Qp" label="Port loss Qp" class="modern-field" :stepper="false" :field="N.LOSS_QP" :value="group.Qp.value" @update:value="v => group.Qp?.set(v)" @clear="group.Qp?.clear()" />
                  <UISettlingField v-if="group.Qicl" label="Interchamber loss" class="modern-field" :stepper="false" :field="N.LOSS_QICL" :value="group.Qicl.value" @update:value="v => group.Qicl?.set(v)" @clear="group.Qicl?.clear()" />
                </div>
              </div>
            </details>
          </section>

          <section class="card signal-card">
            <div class="card-heading"><div><h2>Signal and filters</h2><p>Drive level and electrical response</p></div></div>
            <div class="field-grid">
              <UIField label="Voltage" class="modern-field" :stepper="false" :field="N.SIGNAL_DRIVEV_V" :cell="project.driveVoltage_V" />
              <UIField label="Power" class="modern-field" :stepper="false" :field="N.SIGNAL_PIN_W" :cell="project.powerDrive_W" />
              <UIFixedField label="Series resistance" class="modern-field" :stepper="false" :field="N.SIGNAL_RS_OHM" :value="project.Rs_ohm.value" @update:value="v => project?.Rs_ohm.set(v)" />
              <UIFixedField label="Port speed limit" class="modern-field" :stepper="false" :field="N.VENT_PORTVELOCITYLIMIT_M_PER_S" :value="project.portVelocityLimit_m_per_s.value" @update:value="v => project?.portVelocityLimit_m_per_s.set(v)" />
            </div>
            <ModernFilters />
            <details class="sub-details">
              <summary>Calculation mode <span>{{ projectInfo.mode }}</span></summary>
              <div class="segmented mode-picker" role="group" aria-label="Calculation mode">
                <button v-for="preset in presets" :key="preset" :aria-pressed="projectInfo.mode === preset"
                  @click="edit(p => applyMode(p, preset))">{{ preset }}</button>
              </div>
              <p class="field-note" v-if="projectInfo.mode === 'OpenISD'">Uses OpenISD defaults. WinISD compatibility also reproduces known calculation errors for comparison.</p>
              <p class="field-note mode-warning" v-else-if="projectInfo.mode === 'WinISD compatibility'">Known WinISD errors are enabled. Use this mode to compare results with WinISD.</p>
              <p class="field-note" v-else>Custom settings are active. Choosing a mode replaces them. Undo restores your previous settings.</p>
              <details class="sub-details mode-settings">
                <summary>Individual settings</summary>
                <div v-for="group in groups" :key="group.name">
                  <h3>{{ group.name }}</h3>
                  <label v-for="setting in group.settings" :key="setting.fieldKey" class="check" :title="setting.field.description">
                    <input type="checkbox" :checked="setting.of(project).value"
                      @change="edit(p => setting.of(p).set(inputChecked($event)))">
                    {{ setting.field.label }}
                  </label>
                </div>
              </details>
            </details>
            <details class="sub-details">
              <summary>Port model and air conditions</summary>
              <label class="check"><input type="checkbox" :checked="project.useTransmissionLinePortModel.value" @change="edit(p => p.useTransmissionLinePortModel.set(inputChecked($event)))">Transmission-line port model</label>
              <div class="field-grid">
                <UIField label="Air temperature" class="modern-field" :stepper="false" :field="N.ADV_TEMP_K" :cell="project.envTempK" />
                <UIField label="Relative humidity" class="modern-field" :stepper="false" :field="N.ADV_HUMIDITY_PCT" :cell="project.envHumidityPct" />
                <UIField label="Pressure" class="modern-field" :stepper="false" :field="N.ADV_PRESSURE_KPA" :cell="project.envPressurePa" />
              </div>
            </details>
          </section>
        </aside>
        <ModernCharts :initial-priority="startingGoal ?? 'balanced'" @tune="tune" @duplicate="duplicate" />
      </div>
    </template>
    <section v-else-if="narrow" class="empty mobile-start" aria-label="Start designing">
      <p class="eyebrow">Speaker design</p>
      <h1>What do you have in mind?</h1>
      <ModernStartChoices @goal="newGuide()" @driver="designForDriver" @space="newGuide" />
      <button class="text-button" @click="openPanel('projects')">I have a project · Open or import</button>
      <button class="text-button start-example" @click="demo()" :disabled="busy">{{ busy ? 'Loading…' : 'Try an example' }}</button>
    </section>
    <section class="card empty" v-else aria-label="Start designing"><h1>Design a speaker enclosure</h1><p>Choose a driver and tune the box with live response charts.</p><div class="action-row"><button class="button primary" @click="openPanel('new')">Start a design</button><button class="button" @click="inputFile?.click()">Open project</button><button class="button" @click="demo()" :disabled="busy">{{ busy ? 'Loading…' : 'Try an example' }}</button></div></section>
  </main>

  <main v-else class="help-page">
    <p class="eyebrow">OpenISD help</p>
    <template v-if="screen === 'faq'">
      <h1>Frequently asked questions</h1>
      <div class="action-row"><button class="button primary" @click="page('workspace')">Go to workspace</button><button class="button" @click="inputFile?.click();page('workspace')">Open project</button></div>
      <details open>
        <summary>How similar is this to OpenISD and WinISD?</summary>
        <p><strong>OpenISD Modern is OpenISD with a different interface.</strong> Both use exactly the same tested physics engine. Open the same project with the same settings and the calculations are the same.</p>
        <p><strong>WinISD</strong> uses many of the same loudspeaker models. OpenISD can read its projects, but some results differ. For example, OpenISD accounts for how you wire an isobaric pair when calculating the load on your amplifier.</p>
        <button class="text-button" @click="page('winisd')">Compare the calculations</button>
      </details>
      <details v-if="narrow"><summary>How are suggested boxes chosen?</summary><p>Choose an application, then set a frequency, test power and any limits you know. The search simulates a shortlist. It compares sealed and ported alignments, passive radiator combinations and two-chamber designs. F3 is the lower edge measured from each curve’s peak. Check both edges for a bandpass box. Limits apply to the simulation range. Confirm dimensions and driver data before building.</p></details>
      <details><summary>Can I open my OpenISD project?</summary><p>Yes. This workspace uses the same OpenISD engine and native <code>.owpr</code> project format. Open your project to continue editing it here.</p></details>
      <details><summary>Can I open my WinISD project?</summary><p>Yes. Import your <code>.wpr</code> project, or import a <code>.wdr</code> driver. <button class="text-button" @click="page('winisd')">See OpenISD vs WinISD</button>.</p></details>
      <details><summary>How do I see what lower box volume does?</summary><p>Pin a baseline above the chart, then change net box volume. The two traces let you compare response, cone travel and impedance at the displayed drive level.</p></details>
      <details><summary>What does net box volume mean?</summary><p>It’s the air volume left after displacement from the driver, bracing and parts inside the enclosure.</p></details>
      <details><summary>Can I work with port length and tuning together?</summary><p>Yes. The Enclosure section groups net volume, tuning and port shape and dimensions. Entering tuning calculates a length, and entering length calculates a tuning.</p></details>
      <details><summary>Can I keep several versions of one speaker?</summary><p>Use Duplicate design for a second editable project. Each version can use its own enclosure type and tuning, including several versions of the same type. Pin baseline keeps one temporary reference curve per open project. It stays when you switch views and clears when you close the project or reload.</p></details>
      <details><summary>Can I add my measurements?</summary><p>Import FRD for sound pressure or ZMA for impedance. The app displays the imported values against frequency. Use the same measurement conditions when comparing with a simulated trace.</p></details>
    </template>
    <template v-else>
      <h1>OpenISD vs WinISD</h1>
      <p>Both apps use established loudspeaker equations to predict how a driver will perform in a box. <strong>OpenISD corrects several WinISD calculation errors by default.</strong></p>
      <p>OpenISD has a <strong>WinISD compatibility mode</strong>. Turn it on to reproduce known WinISD calculation bugs and modelling choices when comparing results with an older design.</p>
      <p>Modern and Classic share one OpenISD engine. Automated tests check its calculations against the underlying equations and compare results with graphs captured from WinISD.</p>
      <div class="action-row"><button class="button primary" @click="inputFile?.click();page('workspace')">Open a WinISD project</button><button class="button" @click="page('workspace')">Go to workspace</button></div>

      <h2>What difference does a correction make?</h2>
      <p><strong>Amplifier load.</strong> Wire two identical drivers in parallel as an isobaric pair and the amplifier sees half the impedance of one driver. WinISD treats a single pair as one driver regardless of wiring. OpenISD uses the wiring you choose, so the impedance graph shows the load your amplifier needs to handle.</p>
      <p><strong>Dual voice coils.</strong> Switch from series to parallel and WinISD changes resistance and motor strength but leaves inductance and nominal impedance unchanged. OpenISD updates all four values.</p>
      <p><strong>Passive radiators.</strong> In WinISD, typing a new effective cone area (Sd) can leave the graph unchanged. OpenISD uses the new area when it recalculates how far the radiator moves.</p>

      <h2>When should I use WinISD compatibility?</h2>
      <p>Keep <strong>OpenISD</strong> for a new design. To check an old project in Modern, open <strong>Signal and filters → Calculation mode</strong> and choose <strong>WinISD compatibility</strong>. This turns on every available WinISD option, including known calculation errors. It won’t reproduce ignored edits or crashes.</p>
      <p>To isolate one difference, open <strong>Individual settings</strong> and change just that option. A mixed selection appears as <strong>Custom</strong>. Saving an OpenISD project keeps your choices. Select <strong>OpenISD</strong> to restore the defaults.</p>

      <h2>Do the graphs need fitted curves?</h2>
      <p>No. Once you set the box volume and tuning, OpenISD calculates the response at each frequency. Change the volume and you can see the new response immediately.</p>
      <p>Fitted curves serve a different purpose. WinISD uses formulas called polynomials to suggest a starting volume and tuning for the QB3, C4, EBS3 and EBS6 vented presets. OpenISD uses the same fits in both modes so you can start with the same box. BB4 uses a direct formula that includes leakage.</p>
      <p v-if="narrow">If you have a particular goal, <strong>Explore alternatives</strong> simulates several designs against your limits instead of starting from one preset.</p>

      <h2>How do I compare the same design?</h2>
      <p>Open your WinISD project or match the driver data, wiring, net box volume, tuning, box losses, series resistance and drive level. Then compare the graphs. Switching calculation mode leaves your chosen volume and tuning in place.</p>
      <p>Save an OpenISD project to keep the full design. To take it back to WinISD, use WinISD export in <strong>Projects</strong>. OpenISD tells you which settings the <code>.wpr</code> file can’t store.</p>
    </template>
  </main>
  <dialog ref="modal" aria-labelledby="modern-panel-title" :class="{'app-menu':panel==='menu'}" @close="closeStartPanel" class="dialog" @pointerdown="closePanel.onPointerDown" @pointerup="closePanel.onPointerUp">
    <div class="dialog-body">
      <div class="dialog-heading">
        <h2 id="modern-panel-title">{{ {menu:'OpenISD menu', projects:'Projects', start:'New project', new:'Start a design', driver:'Choose a driver', radiator:'Choose a passive radiator', parameters:'Driver parameters'}[panel] }}</h2>
        <button class="button quiet compact" aria-label="Close dialog" @click="modal?.close()">×</button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-if="panel === 'menu'" class="menu-actions">
        <div class="skin-choice">
          <div><small>Current skin</small><strong>Modern</strong></div>
          <button class="button primary" @click="$emit('classic')">Switch to Classic</button>
        </div>
        <button @click="openPanel(narrow ? 'start' : 'new')">New project</button>
        <button @click="openPanel('projects')">Projects</button>
        <button @click="page('workspace')">Workspace</button>
        <button @click="page('faq')">FAQ</button>
        <button @click="page('winisd')">OpenISD vs WinISD</button>
      </div>
      <template v-else-if="panel === 'projects'">
        <div class="action-row">
          <button class="button primary" @click="openPanel(narrow ? 'start' : 'new')">New project</button>
          <button class="button" @click="inputFile?.click()">Open file</button>
          <button class="button" @click="demo" :disabled="busy">{{ busy ? 'Loading…' : 'Try an example' }}</button>
          <template v-if="project">
            <button class="button" @click="duplicate">Duplicate design</button>
            <button class="button" @click="modal?.close(); io.saveProjectAs()">Save as</button>
            <button class="button" @click="modal?.close(); io.exportWpr()">Export WinISD</button>
            <button class="button" @click="modal?.close(); io.exportOwdr()">Export driver</button>
          </template>
        </div>
        <h3>Open projects</h3>
        <div class="inline-heading" v-for="(item,i) in projects" :key="i">
          <button class="library-row" :aria-current="item === project" @click="state.focusProject(i); page('workspace')">{{ item.title() }} {{ state.projectHasUnsavedChanges(item) ? ' •' : '' }}</button>
          <button class="text-button" :aria-label="'Close ' + item.title()" @click="closeProject(i)">Close</button>
        </div>
        <h3>Saved on this device</h3>
        <p v-if="!saved.length">No saved projects yet.</p>
        <button class="library-row" v-for="item in saved" :key="item.id" @click="openSaved(item.id)">{{ item.name }}</button>
      </template>
      <div v-else-if="panel === 'start'" class="new-project-choices">
        <ModernStartChoices @goal="newGuide()" @driver="designForDriver" @space="newGuide" />
      </div>
      <template v-else-if="panel === 'parameters'">
        <ModernDriverFields :mode="driverMode" @done="page('workspace')" />
      </template>
      <template v-else>
        <p v-if="narrow && panel === 'new'">Select your model to compare enclosures. For a custom driver, enter its details and use Explore alternatives in the workspace.</p>
        <button class="button" v-if="panel !== 'radiator'" @click="enterDriver">Enter my driver</button>
        <label v-if="narrow && panel==='new'" class="check"><input v-model="compareDriver" type="checkbox">Compare boxes before opening</label>
        <label class="search-label">Search catalogue<input v-model="search" type="search" placeholder="Search brand or model"></label>
        <p v-if="busy" role="status">{{ catalogueLoaded ? 'Opening selection…' : 'Loading catalogue…' }}</p>
        <div v-else-if="error && !catalogueLoaded" class="action-row dialog-actions"><button class="button" @click="openPanel(panel)">Retry catalogue</button></div>
        <p v-else>{{ matches.length }} matches</p>
        <button class="library-row" v-for="row in matches.slice(0,150)" :key="row.uuid" :disabled="busy" @click="compareSelected(row)">{{ row.name }}</button>
        <p v-if="matches.length > 150">Showing the first 150 matches. Refine your search to see more.</p>
      </template>
    </div>
  </dialog>
  <dialog ref="prompt" class="dialog" @cancel.prevent="request?.dismissal !== 'buttonsOnly' && answer(false)">
    <div v-if="request" class="dialog-body">
      <h2 style="overflow-wrap:anywhere">{{ request.title }}</h2><p style="white-space: pre-wrap">{{ request.message }}</p>
      <div class="action-row" :class="{'close-choices':request.abandon}">
        <button v-if="request.cancelLabel" class="button" @click="answer(false)">{{ request.cancelLabel }}</button>
        <button v-if="request.abandon" class="button" @click="answer('abandon')">{{ request.abandon.label }}</button>
        <button class="button primary" @click="answer(true)">{{ request.confirmLabel }}</button>
      </div>
    </div>
  </dialog>
</div>
</template>
