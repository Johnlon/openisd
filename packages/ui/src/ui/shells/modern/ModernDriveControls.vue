<script setup lang="ts">
import {NumberField} from '@openisd/design/fields';
import UIField from '../../components/UIField.vue';
import {useModernDriveControls} from '../../../hooks/ModernCharts-hooks.js';

const {power, drive} = useModernDriveControls();
</script>

<template>
  <div class="drive-controls">
    <UIField class="modern-field" :field="NumberField.SIGNAL_PIN_W" :cell="power" label="Power" :stepper="false" />
    <UIField class="modern-field" :field="NumberField.SIGNAL_DRIVEV_V" :cell="drive" label="Voltage" :stepper="false" />
  </div>
</template>
