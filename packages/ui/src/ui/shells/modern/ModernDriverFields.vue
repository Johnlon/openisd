<script setup lang="ts">
import {onUnmounted, ref} from 'vue';
import {NumberField as N} from '@openisd/design/fields';
import {useApp} from '../../../logic/app.js';
import {inputValue} from '../../../logic/domEvents.js';
import UIField from '../../components/UIField.vue';
import {provideCellScope} from '../../components/cellScope.js';

const props = defineProps<{mode: 'edit' | 'replace' | 'new'}>();
const emit = defineEmits<{done: []}>();
const {appState, driverDrafts} = useApp();
const target = appState.focusedProject();
const draft = props.mode === 'edit'
  ? driverDrafts.open({kind: 'project'}, () => appState.requireFocusedProject().driver)
  : driverDrafts.open({kind: 'myDriver', openedAs: '', seed: null});
const driver = draft.driver;
const revision = ref(0);
provideCellScope({revision, written() { revision.value++; }});
onUnmounted(() => draft.release());
function apply() {
  if (props.mode === 'new') {
    appState.openProjectFromDriver(driver, driver.model.value || 'New speaker');
  } else if (target && target === appState.focusedProject()) {
    appState.editProject(project => {
      if (props.mode === 'replace') project.setDriver(driver);
      else draft.commitToProject(project);
    });
  }
  emit('done');
}
</script>
<template>
  <div class="field-grid">
    <label class="select-field">Brand<input :value="driver.brand.value" @input="driver.brand.set(inputValue($event))"></label>
    <label class="select-field">Model<input :value="driver.model.value" @input="driver.model.set(inputValue($event))"></label>
    <UIField class="modern-field" :field="N.FS_HZ" :cell="driver.specs.Fs_hz" />
    <UIField class="modern-field" :field="N.QTS" :cell="driver.specs.Qts" />
    <UIField class="modern-field" :field="N.QES" :cell="driver.specs.Qes" />
    <UIField class="modern-field" :field="N.QMS" :cell="driver.specs.Qms" />
    <UIField class="modern-field" :field="N.VAS_M3" :cell="driver.specs.Vas_m3" />
    <UIField class="modern-field" :field="N.RE_OHM" :cell="driver.specs.Re_ohm" />
    <UIField class="modern-field" :field="N.SD_M2" :cell="driver.specs.Sd_m2" />
    <UIField class="modern-field" :field="N.XMAX_M" :cell="driver.specs.Xmax_m" />
    <UIField class="modern-field" :field="N.LE_H" :cell="driver.specs.Le_H" />
    <UIField class="modern-field" :field="N.PE_W" :cell="driver.specs.Pe_W" />
    <UIField class="modern-field" :field="N.MMS_KG" :cell="driver.specs.Mms_kg" />
    <UIField class="modern-field" :field="N.BL_TM" :cell="driver.specs.BL_Tm" />
  </div>
  <div class="action-row dialog-actions">
    <button class="button primary" @click="apply">Use this driver</button>
    <button class="button" @click="emit('done')">Cancel</button>
  </div>
</template>
