<script setup lang="ts">
// The mobile Driver tab — identity, driver count, voice-coil wiring and the driver's key figures.
// Thin: all state and domain reads/writes live in useMobileDriverTab() (src/hooks/MobileDriverTab-hooks.ts).
import {ChartInputs, EnumField, NumberField, PhoneHelp, PhoneLabels} from '@openisd/design/fields';
import DriverConsistencyList from '../../components/DriverConsistencyList.vue';
import UIFixedField from '../../components/UIFixedField.vue';
import DriverCoilWiring from '../../components/DriverCoilWiring.vue';
import DriverWiring from '../../components/DriverWiring.vue';
import PhoneButton from './PhoneButton.vue';
import PhoneBand from './PhoneBand.vue';
import PhoneClassicPage from './PhoneClassicPage.vue';
import { useMobileDriverTab } from '../../../hooks/MobileDriverTab-hooks.js';

const { project, fullName, isobarik, driverHelp, keyFigures, consistencyReasons, browseDrivers, editDriver, showDisagreements, showDriverInfo } = useMobileDriverTab();
const driverChartInputs = ChartInputs.DRIVER;
</script>

<template>
  <PhoneClassicPage :reserve-labels="[EnumField.VCCON.label]">
    <div class="mob-crow">
      <button type="button" class="mob-cname mob-cname-button" :title="fullName" @click="browseDrivers">{{ fullName || 'No driver selected' }}</button>
    </div>
    <div class="mob-cbtns">
      <button type="button" class="mob-btn mob-btn-primary" @click="browseDrivers">Select driver</button>
      <PhoneButton class="mob-btn-secondary mob-driver-info" title="View information about this project’s driver" @click="showDriverInfo">Info</PhoneButton>
      <button type="button" class="mob-btn mob-btn-secondary" @click="editDriver">Edit</button>
    </div>
    <PhoneBand :section="driverHelp" />
    <UIFixedField class="mob-ui-field" input-id="mob-n-drivers" :field="NumberField.DRIVER_NDRIVERS" :label="isobarik ? PhoneLabels.ISOBARIK_PAIRS : PhoneLabels.DRIVERS" :count-unit="isobarik ? 'pair' : undefined" :value="project.nDrivers.value" @update:value="n => project.nDrivers.set(n)" />
    <DriverWiring phone />
    <DriverCoilWiring phone />

    <PhoneBand :section="PhoneHelp.KEY_FIGURES" />
    <!-- Tapping a key figure opens the driver editor (the mock's Key figures help: "Tap one to edit the driver."). -->
    <UIFixedField class="mob-ui-field mob-ui-field-tap" :chart-inputs="driverChartInputs" @click="editDriver" @keydown.enter="editDriver" :field="NumberField.FS_HZ" label="Fs" :value="keyFigures.Fs" readonly plain />
    <UIFixedField class="mob-ui-field mob-ui-field-tap" :chart-inputs="driverChartInputs" @click="editDriver" @keydown.enter="editDriver" :field="NumberField.QTS" :label="keyFigures.showChartQts ? 'Chart Qts' : 'Qts'" :value="keyFigures.Qts" readonly plain />
    <UIFixedField class="mob-ui-field mob-ui-field-tap" :chart-inputs="driverChartInputs" @click="editDriver" @keydown.enter="editDriver" :field="NumberField.VAS_M3" label="Vas" :value="keyFigures.Vas" readonly plain />
    <UIFixedField class="mob-ui-field mob-ui-field-tap" :chart-inputs="driverChartInputs" @click="editDriver" @keydown.enter="editDriver" :field="NumberField.RE_OHM" label="Re" :value="keyFigures.Re" readonly plain />
    <UIFixedField class="mob-ui-field mob-ui-field-tap" :chart-inputs="driverChartInputs" @click="editDriver" @keydown.enter="editDriver" :field="NumberField.XMAX_M" label="Xmax" :value="keyFigures.Xmax" readonly plain />
    <DriverConsistencyList :count="consistencyReasons.length" @open="showDisagreements" />
  </PhoneClassicPage>
</template>

<style scoped>
.mob-driver-info { flex: 0 0 var(--mob-button-h); padding: 0; }
</style>
