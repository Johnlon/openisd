<script setup lang="ts">
import {NumberField as N} from '@openisd/design/fields';
import {useModernGuide} from '../../../hooks/ModernGuide-hooks.js';
import type {ModernPriority} from '../../../hooks/ModernCharts-hooks.js';
import UIFixedField from '../../components/UIFixedField.vue';
import ModernResponseChart from './ModernResponseChart.vue';

const emit = defineEmits<{opened:[objective:ModernPriority]}>();
const {sizeInCentimetres,sizes,choosingCount,space,inside,checking,usingSpace,capacity,available,margin,volumeText,startSpace,editSpace,useSpace,removeSpace,
  rows,family,original,finish,modal,applications,objectives,labels,brief,selected,phase,fixed,brand,minSize,maxSize,picks,total,done,eligible,failures,show,
  error,status,target,reason,stop,go,begin,explore,application,resetComparison,toggle,series,ordered,candidates,search,open,number,litres,f3Text,
  hz,level,mm,speed,ohm,watts,length,mass} = useModernGuide();
defineExpose({begin,explore,startSpace});
</script>
<template>
  <dialog class="dialog design-guide" ref="modal" aria-label="Design assistant" @close="stop">
    <div class="dialog-body">
      <div class="dialog-heading">
        <p class="eyebrow">{{ fixed || (phase==='space' ? 'Cabinet space' : 'Help me choose a driver') }}</p>
        <button class="button quiet" aria-label="Close assistant" @click="modal?.close()">×</button>
      </div>
      <p v-if="error" role="alert">{{ error }}</p>
      <template v-if="phase==='space'">
        <h2>{{ checking ? 'Will the design fit?' : 'How much space is there?' }}</h2>
        <p>Start with this example or enter your own rectangular cabinet measurements.</p>
        <label class="select-field">Measurements
          <select v-model="space.basis">
            <option value="outside">Outside dimensions</option>
            <option value="inside">Inside dimensions</option>
          </select>
        </label>
        <div class="field-grid">
          <UIFixedField class="modern-field" :field="length" label="Width" :stepper="false" v-model:value="space.width" />
          <UIFixedField class="modern-field" :field="length" label="Height" :stepper="false" v-model:value="space.height" />
          <UIFixedField class="modern-field" :field="length" label="Depth" :stepper="false" v-model:value="space.depth" />
          <UIFixedField v-if="space.basis==='outside'" class="modern-field" :field="length" label="Panel thickness" :stepper="false" v-model:value="space.wall" />
        </div>
        <p v-if="!capacity" role="alert">Two panels use up an entire dimension. Check the thickness and units.</p>
        <template v-else>
          <p>Inside before parts <strong>{{ volumeText(capacity) }}</strong></p>
          <label class="check"><input type="checkbox" :checked="space.reserve>0" @change="space.reserve=space.reserve ? 0 : .002">Allow for parts</label>
          <UIFixedField v-if="space.reserve" class="modern-field" :field="N.BOX_VB_L" label="Space taken by parts" :stepper="false" v-model:value="space.reserve" />
          <p>Estimate the total for drivers, ports, braces and dividers. Check their actual sizes before building.</p>
          <p v-if="available<=0 || available>10" role="alert">Check the dimensions and allowance. The search needs a positive volume of at most 10 m³.</p>
          <template v-else>
            <div class="space-total">Net air available <strong>{{ volumeText(available) }}</strong></div>
            <template v-if="checking">
              <UIFixedField class="modern-field" :field="N.BOX_VB_L" label="Planned net air" :stepper="false" v-model:value="space.planned" />
              <p class="plan-result" aria-live="polite">{{ margin<0 ? 'Short by' : 'Room to spare' }} {{ volumeText(margin) }}. This checks total volume only.</p>
            </template>
            <div class="guide-footer"><button class="button primary" @click="useSpace">Use this space</button></div>
            <p>Search uses the available air as an upper limit across all chambers. Dimensions stay in this search only.</p>
          </template>
        </template>
      </template>
      <template v-else-if="phase==='app'">
        <h2>What are you building?</h2>
        <p v-if="usingSpace" class="space-summary">Net air limit · {{ volumeText(available) }}</p>
        <p>Choose a use and we’ll suggest drivers with matching boxes. You can adjust the bass target and available space next.</p>
        <div class="guide-options">
          <button v-for="item in applications" :key="item.name" class="button" @click="application(item)">{{ item.name }}</button>
        </div>
        <p>Results describe the enclosure alone. Room and cabin gain are excluded.</p>
      </template>
      <template v-else-if="phase==='limits'">
        <button class="text-button" @click="go('app')">{{ selected }} · Change use</button>
        <h2>What matters most?</h2>
        <label class="select-field">Rank designs by
          <select v-model="brief.objective"><option v-for="(name,key) in objectives" :key="key" :value="key">{{ name }}</option></select>
        </label>
        <p>{{ reason }}</p>
        <div class="field-grid">
          <UIFixedField class="modern-field" :field="N.BOX_FB_HZ" label="Compare at" :stepper="false" v-model:value="brief.target" />
          <UIFixedField class="modern-field" :field="N.SIGNAL_PIN_W" label="Test power" :stepper="false" v-model:value="brief.watts" />
        </div>
        <p>Compare output at {{ target }} at the same input power. Unsure about your amplifier? Use 1 watt as a reference.</p>
        <h3>Available space</h3>
        <div v-if="usingSpace" class="space-summary">
          Net air limit · {{ volumeText(available) }}
          <div class="action-row">
            <button class="text-button" @click="editSpace">Edit space</button>
            <button class="text-button" @click="removeSpace">Remove limit</button>
          </div>
        </div>
        <template v-else>
          <button class="text-button" @click="editSpace">Calculate from dimensions</button>
          <label class="check"><input type="checkbox" :checked="brief.maxVolume!==null" @change="brief.maxVolume=brief.maxVolume===null ? .03 : null">Limit net air volume</label>
          <UIFixedField v-if="brief.maxVolume!==null" class="modern-field" :field="N.BOX_VB_L" label="Maximum net volume" :stepper="false" v-model:value="brief.maxVolume" />
          <p>Air left after the driver, ports and bracing. Both chambers count. Leave unchecked if unsure.</p>
        </template>
        <label v-if="choosingCount" class="select-field">Drivers to use<select v-model="brief.count"><option v-for="v in [1,2,3,4]" :key="v" :value="v">{{ v }}</option></select></label>
        <label class="select-field">Minimum amplifier load
          <select v-model="brief.minLoad"><option :value="null">I'm not sure</option><option v-for="z in [1,2,4,8]" :key="z" :value="z">{{ z }} {{ ohm }}</option></select>
        </label>
        <p>Checks the lowest simulated impedance across the sweep. This can be lower than the nominal rating.</p>
        <details v-if="!fixed" class="driver-preferences">
          <summary>Driver preferences (optional)</summary>
          <label class="search-label">Brand or model<input v-model="brand" type="search" placeholder="Any brand"></label>
          <div class="segmented size-units" role="group" aria-label="Driver size units">
            <button type="button" :aria-pressed="!sizeInCentimetres" @click="sizeInCentimetres=false">Inches</button>
            <button type="button" :aria-pressed="sizeInCentimetres" @click="sizeInCentimetres=true">Centimetres</button>
          </div>
          <div class="field-grid">
            <label class="select-field">Minimum size
              <select v-model="minSize">
                <option :value="0">Any</option>
                <option v-for="size in sizes" :key="size.cm" :value="size.cm">{{ size.label }}</option>
              </select>
            </label>
            <label class="select-field">Maximum size
              <select v-model="maxSize">
                <option :value="0">Any</option>
                <option v-for="size in sizes" :key="size.cm" :value="size.cm">{{ size.label }}</option>
              </select>
            </label>
          </div>
          <label class="select-field">Drivers<select v-model="brief.count"><option v-for="v in [1,2,3,4]" :key="v" :value="v">{{ v }}</option></select></label>
          <p>Sizes are nominal groups. If the maker gives no size, we estimate it from cone area. Multiple drivers use the project’s default wiring.</p>
        </details>
        <h3>Enclosures to compare</h3>
        <label v-for="(name,key) in labels" :key="key" class="check"><input v-model="brief.types" type="checkbox" :value="key">{{ name }}</label>
        <div class="guide-footer"><button class="button primary" @click="search">{{ fixed ? 'Compare designs' : 'Find drivers and boxes' }}</button></div>
      </template>
      <template v-else-if="phase==='search'">
        <h2>{{ status }}</h2>
        <progress v-if="total" :max="total" :value="done"></progress>
        <p v-if="total">{{ done }} of {{ total }} drivers checked</p>
        <button v-if="done && ordered.length" class="button primary" @click="finish">Use results so far</button>
        <button class="button" @click="go('limits')">Cancel search</button>
      </template>
      <template v-else>
        <h2>{{ !ordered.length ? 'No designs met these limits' : fixed ? 'Compare boxes' : 'Suggested drivers and boxes' }}</h2>
        <p v-if="!fixed">{{ done }} of {{ eligible }} matching drivers simulated. The shortlist favours suitable resonance, size and complete data.</p>
        <p v-if="done<total">Stopped early at your request.</p>
        <p v-if="failures">{{ failures }} records or calculations failed. These results are partial.</p>
        <button class="text-button" @click="go('limits')">Edit requirements</button>
        <p v-if="!ordered.length">Try removing the minimum load or volume limit, enabling another enclosure type or selecting a driver with complete data.</p>
        <template v-else>
          <label class="select-field">Rank designs by<select v-model="brief.objective" @change="resetComparison">
            <option v-for="(name,key) in objectives" :key="key" :value="key">{{ name }}</option>
          </select></label>
          <label class="select-field">Enclosure type<select v-model="family" @change="resetComparison">
            <option value="">All designs</option>
            <option v-for="key in brief.types" :key="key" :value="key" :disabled="!rows.some(r=>r.type===key)">{{ labels[key] }}</option>
          </select></label>
          <p>{{ reason }} Unflagged options come first. {{ fixed ? 'Compare different boxes for your driver.' : 'Each driver is shown with its highest-ranked box first.' }}</p>
          <p><template v-if="choosingCount">{{ brief.count }} {{ brief.count===1?'driver':'drivers' }} · </template>{{ target }} · {{ number(brief.watts) }} {{ watts }} · 10–1000 {{ hz }} sweep</p>
          <ModernResponseChart v-if="series.length" name="Sound pressure" :unit="level" :range="{min:10,max:1000}" :series="series" />
          <p>Compare up to three options{{ original ? ' against your current box' : '' }}. Check physical fit before building, especially port length.</p>
          <article v-for="(r,i) in candidates" :key="i" class="candidate">
            <small v-if="fixed">{{ r.driver }}</small>
            <strong v-else class="driver-name">{{ r.driver }}</strong>
            <h3>{{ labels[r.type] }} · <span class="measure">{{ litres(r.volume) }}</span></h3>
            <p v-if="!r.assessment.warnings.length && !r.assessment.unknown.length">Within the checked limits at test power.</p>
            <div v-if="usingSpace" class="space-summary">
              Net air limit {{ volumeText(available) }} · {{ volumeText(available-r.volume) }} unused
              <p v-if="r.ports.some(port=>port.length>Math.max(...inside))">A port exceeds the longest inside dimension. Check routing or try another enclosure.</p>
              <p>Check driver depth, cutout and clearances separately.</p>
            </div>
            <p v-if="r.front">Rear {{ litres(r.volume-r.front) }} · Front {{ litres(r.front) }}</p>
            <div class="guide-stats">
              <span>{{ r.front?'Passband':'F3' }}<strong><span class="candidate-f3">{{ f3Text(r.f3) }}</span>{{ r.upper?' – '+number(r.upper):'' }}&nbsp;{{ hz }}</strong></span>
              <span>At {{ target }}<strong>{{ number(r.output) }} {{ level }}</strong></span>
              <span>Peak travel<strong>{{ number(r.cone) }} {{ mm }}</strong></span>
              <span>Min. impedance<strong>{{ number(r.impedance) }} {{ ohm }}</strong></span>
            </div>
            <p v-if="r.ports.length">Peak air speed {{ number(r.speed) }} {{ speed }}</p>
            <p v-for="port in r.ports" :key="port.name">{{ port.name }} <template v-if="port.tuning">{{ number(port.tuning) }} {{ hz }}</template> · Ø {{ number(length.toDisplay(port.diameter)) }} × {{ number(length.toDisplay(port.length)) }} {{ length.unitLabel() }}</p>
            <p v-if="r.radiator">{{ r.radiator.count }} × {{ r.radiator.model }} · {{ number(r.radiator.tuning) }} {{ hz }} · add {{ number(mass.toDisplay(r.radiator.mass)) }} {{ mass.unitLabel() }} each · peak travel {{ number(r.radiator.travel) }} {{ mm }}</p>
            <p v-if="r.assessment.unknown.length" class="caution">Unverified · {{ r.assessment.unknown.join(' · ') }}</p>
            <p v-if="r.assessment.warnings.length" class="caution">{{ r.assessment.warnings.join(' · ') }}</p>
            <p v-if="r.usable<r.output">Estimated output reduced to {{ number(r.usable) }} {{ level }} when scaled to the listed limits.</p>
            <div class="action-row">
              <label class="check"><input type="checkbox" :checked="picks.includes(r)" @change="toggle(r)">Compare</label>
              <button class="button primary" @click="open(r) && emit('opened',brief.objective)">Open design</button>
            </div>
          </article>
          <button v-if="show<ordered.length" class="button" @click="show=ordered.length">Show all designs</button>
        </template>
      </template>
    </div>
  </dialog>
</template>
