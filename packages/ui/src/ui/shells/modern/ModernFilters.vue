<script setup lang="ts">
import {ref} from 'vue';
import type {FilterType} from '@openisd/design/engine';
import {NumberField, PhoneLabels, PASS_FAMILY_OPTIONS} from '@openisd/design/fields';
import {inputChecked, selectedOption} from '../../../logic/domEvents.js';
import {OriginalFilters} from '../../../hooks/OriginalFilters-hooks.js';
import {useFocusedProject} from '../../../logic/focusedProjectContext.js';
import {useApp} from '../../../logic/app.js';
import UIFixedField from '../../components/UIFixedField.vue';
const {appState, engine} = useApp();
const api = new OriginalFilters(useFocusedProject(), appState.projectChanged, engine.filters);
const kind = ref<FilterType>('highpass');
const filterNames: Record<FilterType, string> = {
  highpass: 'High-pass', lowpass: 'Low-pass', peaking: 'Parametric EQ', lowshelf: 'Low shelf',
  highshelf: 'High shelf', linkwitz: 'Linkwitz transform', allpass: 'All-pass',
  peakHighpass: 'Peaking high-pass', staticGain: 'Gain', raisedCosine: 'Raised cosine',
};
</script>
<template>
  <details class="sub-details">
    <summary>Filters <span>{{ api.filters.value.length }}</span></summary>
    <div class="filter-item" v-for="f in api.filters.value" :key="f.id">
      <div class="inline-heading">
        <label class="check"><input type="checkbox" :checked="f.enabled" @change="api.setEnabled(f,inputChecked($event))">{{ filterNames[f.type] }}</label>
        <button class="text-button" @click="f.id && api.remove(f.id)">Remove</button>
      </div>
      <div class="field-grid">
        <template v-if="f.type === 'lowpass' || f.type === 'highpass'">
          <label class="select-field">Response<select :value="f.family" @change="e => { const family = selectedOption(e, PASS_FAMILY_OPTIONS); if (family) api.editPass(f,{family}); }">
            <option v-for="o in PASS_FAMILY_OPTIONS" :key="o.value" :value="o.value">{{ o.label }}</option>
          </select></label>
          <UIFixedField class="modern-field" :title="api.passOrderEntry(f).title" :field="NumberField.FILTER_ORDER" :label="PhoneLabels.ORDER" :value="f.order" :min="api.passOrderEntry(f).limits.min" :max="api.passOrderEntry(f).limits.max" :spin="api.passOrderEntry(f).spin" :readonly="!api.passOrderEntry(f).editable" plain
                :stepper="false" @update:value="v => api.editPass(f, {order: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.Q" :value="f.Q" :stepper="false" @update:value="v => api.editPass(f, {Q: v})" />
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.CUTOFF" :value="f.fc" :stepper="false" @update:value="v => api.editPass(f, {fc: v})" />
        </template>
        <template v-else-if="f.type === 'allpass'">
          <UIFixedField class="modern-field" :field="NumberField.FILTER_ORDER" :label="PhoneLabels.ORDER" :value="f.order" :stepper="false" @update:value="v => api.editAllpass(f, {order: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.Q" :value="f.Q" :stepper="false" @update:value="v => api.editAllpass(f, {Q: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_T_S" :label="PhoneLabels.T" :value="f.t" :stepper="false" @update:value="v => api.editAllpass(f, {t: v})" />
        </template>
        <template v-else-if="f.type === 'linkwitz'">
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.F0" :value="f.f0" :stepper="false" @update:value="v => api.editLinkwitz(f, {f0: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.Q0" :value="f.Q0" :stepper="false" @update:value="v => api.editLinkwitz(f, {Q0: v})" />
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.FP" :value="f.fp" :stepper="false" @update:value="v => api.editLinkwitz(f, {fp: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.QP" :value="f.Qp" :stepper="false" @update:value="v => api.editLinkwitz(f, {Qp: v})" />
        </template>
        <template v-else-if="f.type === 'peaking'">
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.FC" :value="f.fc" :stepper="false" @update:value="v => api.editParametricEq(f, {fc: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_GAIN_DB" :label="PhoneLabels.GAIN" :value="f.gain" :stepper="false" @update:value="v => api.editParametricEq(f, {gain: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.Q" :value="f.Q" :stepper="false" @update:value="v => api.editParametricEq(f, {Q: v})" />
        </template>
        <template v-else-if="f.type === 'peakHighpass'">
          <UIFixedField class="modern-field" :field="NumberField.FILTER_PEAK_HIGHPASS_GAIN_DB" :label="PhoneLabels.GPK" :value="f.gainPk" :stepper="false" @update:value="v => api.editPeakHighpass(f, {gainPk: v})" />
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.FPK" :value="f.fpk" :stepper="false" @update:value="v => api.editPeakHighpass(f, {fpk: v})" />
        </template>
        <template v-else-if="f.type === 'staticGain'">
          <UIFixedField class="modern-field" :field="NumberField.FILTER_GAIN_DB" :label="PhoneLabels.GAIN" :value="f.gain" :stepper="false" @update:value="v => api.editStaticGain(f, {gain: v})" />
        </template>
        <template v-else-if="f.type === 'raisedCosine'">
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.FC" :value="f.fc" :stepper="false" @update:value="v => api.editRaisedCosine(f, {fc: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_GAIN_DB" :label="PhoneLabels.GAIN" :value="f.gain" :stepper="false" @update:value="v => api.editRaisedCosine(f, {gain: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_BW_OCT" :label="PhoneLabels.BW" :value="f.bwOct" :stepper="false" @update:value="v => api.editRaisedCosine(f, {bwOct: v})" />
        </template>
        <template v-else-if="f.type === 'lowshelf' || f.type === 'highshelf'">
          <UIFixedField class="modern-field" :field="NumberField.PHONE_FILTER_FC_HZ" :label="PhoneLabels.FC" :value="f.fc" :stepper="false" @update:value="v => api.editShelf(f, {fc: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_Q" :label="PhoneLabels.Q" :value="f.Q" :stepper="false" @update:value="v => api.editShelf(f, {Q: v})" />
          <UIFixedField class="modern-field" :field="NumberField.FILTER_GAIN_DB" :label="PhoneLabels.GAIN" :value="f.gain" :stepper="false" @update:value="v => api.editShelf(f, {gain: v})" />
        </template>
      </div>
      <p class="field-note">{{ api.issueText(f) }}</p>
    </div>
    <div class="inline-heading add-filter">
      <select v-model="kind" aria-label="Filter type"><option v-for="(label,key) in filterNames" :value="key" :key="key">{{ label }}</option></select>
      <button class="button" @click="api.add(kind)">Add filter</button>
    </div>
  </details>
</template>
