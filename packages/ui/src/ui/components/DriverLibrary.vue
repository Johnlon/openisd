<script setup lang="ts">
import {computed, onBeforeUnmount, onMounted, reactive, ref, watch} from 'vue';
import {useApp} from '../../logic/app.js';
import {DriverFileFormat} from '../../fileFormat.js';
import {NUMBER_TEXT, NumberField, PhoneDriverListText, PhoneHelp, PhoneRowSizes, pastedEdit, typedEdit} from '@openisd/design/fields';
import {inputFrom} from '../../logic/domEvents.js';
import PhoneButton from '../shells/mobile/PhoneButton.vue';
import PhoneBand from '../shells/mobile/PhoneBand.vue';
import {useDriverLibraryNameHint} from '../../hooks/DriverLibrary-hooks.js';

const znomUnit = NumberField.ZNOM_OHM.unitLabel();

// The WinISD-style driver library body: search, filters, list, one-driver summary and the
// footer actions. Markup and CSS only (ARCHITECTURE.md §7, "Components decide nothing") —
// every behaviour is
// logic/driverBrowsingState.ts. Two hosts render it: the DriverBrowser overlay, and step 1 of
// the New Project wizard (FIX_WIZARD_SEALED Q1), which differ only in what "Use" does — the
// composable decides that, not this component.
//
// `showName`: the overlay puts the summarised driver's name in its own title bar; a host with
// no title bar asks for it inline above the summary.
// `host`: 'manage' (the driver manager: DriverBrowser overlay and MobileManageDriversTab)
// or 'pick' (step 1 of the New Project wizard, both skins). 'info' shows the current
// project's existing summary with Close and no selection/editor actions. 'pick' hides the summary's
// Edit and Clone driver buttons, and suppresses the summary's own Cancel/Use footer
// (the host wizard draws its own Back/Next/Cancel navigation).
import {PreviewSpecKind, type PreviewSpec} from '../../logic/driverDisplay.js';
import {provenanceClassOf} from '../../logic/driverCells.js';
import {DriverListMode} from '../../logic/driverListMode.js';

// `phone`: the classic phone list (PHONE_CLASSIC_BUILD_SPEC screens 6 and 7): filters fold behind a
// Filters button beside the search, section bands carry a ?, rows are two lines with a 44 px star.
const props = defineProps<{ showName?: boolean; host: DriverListMode; phone?: boolean }>();

// Whether the folded filters are showing (phone only; the desktop list always shows them).
const filtersOpen = ref(false);

// The type-help list belongs to this library, so it starts closed whenever a library opens.
const typeHelpOpen = ref(false);

const { driverBrowsing, selection } = useApp();
const { openNewDriver } = selection;

// Source filtering and the reset-to-demo action are not destructured here: this picker has
// no controls for them. The custom-GitHub-URL loader they were grouped with has no
// implementation anywhere in the codebase — dead, not merely hidden.
const {
  DRIVER_TYPES, DRIVER_TYPE_HELP_ROWS, DRIVER_SCOPES,
  allDrivers, statusMsg, statusErr,
  filterQ, typeStates,
  fsMin, fsMax, rangeFrom, rangeTo, rangeKeepUnstated, sdMin, sdMax, selZ, selSizes, displayLimit,
  toggleType, toggleSize, sizeUnit, toggleSizeUnit, sizeChips, toggleZ, clearParamFilters, activeFilters, filtersOn, foldedFilterCount, clearAllFilters,
  filteredDrivers, displayedDrivers, listTruncated, listedCount,
  filteredMyDrivers, displayNameOf, driverId, editMyDriver, editOverviewDriver, deleteMyDriver,
  favoritesAvailable, favoritesOnly, isFavorite, toggleFavorite, toggleFavoritesOnly,
  driverScope, cycleDriverScope,
  previewDriver, previewData, pickDriver, pickBundledDriver, chooseDriver, loadFromDisk, cloneDriver, closeLibrary,
  openedLibrary,
  driverHasDqIssues,
  myDriversRead, exportedThisSession, exportBrokenEntry, removeBrokenEntry,
} = driverBrowsing;

const emit = defineEmits<{ chosen: [] }>();

const previewSpecGroups = computed(() => {
  const groups: PreviewSpec[][] = [];
  for (const spec of previewData.value?.specs ?? []) {
    const previous = groups.at(-1);
    if (spec.excursionDetail && previous) previous.push(spec);
    else groups.push([spec]);
  }
  return groups;
});

async function usePreviewDriver() {
  const driver = previewDriver.value;
  if (!driver) return;
  await chooseDriver(driver);
  if (!statusErr.value) emit('chosen');
}

const numericFilters = {fsMin, fsMax, rangeFrom, rangeTo, sdMin, sdMax};
/** The text as typed in a box being edited. Rewriting the box mid-entry loses the decimal mark. */
const typedText = reactive<Partial<Record<keyof typeof numericFilters, string>>>({});

function numberBox(input: HTMLInputElement) {
  return {
    text: input.value,
    selectionStart: input.selectionStart ?? input.value.length,
    selectionEnd: input.selectionEnd ?? input.value.length,
  };
}

function filterInput(field: keyof typeof numericFilters) {
  const model = numericFilters[field];

  function update(input: HTMLInputElement) {
    const raw = input.value;
    if (!NUMBER_TEXT.test(raw)) {
      input.value = typedText[field] ?? model.value;
      return;
    }
    typedText[field] = raw;
    const decimal = raw.replace(',', '.');
    model.value = Number.isFinite(parseFloat(decimal)) ? decimal : '';
  }

  function paste(input: HTMLInputElement, text: string) {
    const edit = pastedEdit(numberBox(input), text);
    if (edit.kind === 'refuse') return;
    input.value = edit.text;
    input.setSelectionRange(edit.caret, edit.caret);
    update(input);
  }

  return {
    beforeinput(e: InputEvent) {
      const input = inputFrom(e);
      if (input === null) return;
      if (e.inputType === 'insertFromDrop' && e.dataTransfer) {
        e.preventDefault();
        paste(input, e.dataTransfer.getData('text'));
      } else if (e.data !== null && typedEdit(numberBox(input), e.data).kind === 'refuse') {
        e.preventDefault();
      }
    },
    paste(e: ClipboardEvent) {
      const input = inputFrom(e);
      if (input === null || !e.clipboardData) return;
      e.preventDefault();
      paste(input, e.clipboardData.getData('text'));
    },
    input(e: Event) {
      const input = inputFrom(e);
      if (input !== null) update(input);
    },
    blur(e: Event) {
      const input = inputFrom(e);
      delete typedText[field];
      if (input !== null) input.value = model.value;
    },
  };
}

const fsMinEvents = filterInput('fsMin');
const fsMaxEvents = filterInput('fsMax');
const rangeFromEvents = filterInput('rangeFrom');
const rangeToEvents = filterInput('rangeTo');
const sdMinEvents = filterInput('sdMin');
const sdMaxEvents = filterInput('sdMax');

// The broken-row Delete CHALLENGES an un-exported session before acting (QO81: the user is
// always offered their bytes first). Two-step, no cancel: every button is a real action.
const brokenDeleteArmed = ref<number | null>(null);
function requestRemoveBroken(key: number): void {
  if (!exportedThisSession.value && brokenDeleteArmed.value !== key) { brokenDeleteArmed.value = key; return; }
  brokenDeleteArmed.value = null;
  removeBrokenEntry(key);
}

const fileInputEl = ref<HTMLInputElement | null>(null);
function triggerFileLoad() { fileInputEl.value?.click(); }

// A row click summarises; "Use" is what chooses. The summary is a reading step in front of the
// choice, so the user can check a driver before it lands in their project. A My Drivers row
// holds its driver; a bundled row is an index row, and its driver is loaded on the click.
function handleItemClick(d: Parameters<typeof pickDriver>[0]) { pickDriver(d); }
function handleBundledClick(row: Parameters<typeof pickBundledDriver>[0]) { void pickBundledDriver(row); }

// Every route that CREATES a driver ends in My Drivers, which is the one place a user
// driver can land: "Add new Driver" opens the editor on a blank driver, "Clone driver" forks
// the summarised one, and "Load File…" reads one off disk. None of them touches the project —
// "Use" is still the only thing that embeds a driver in the design.
function openNew() { openNewDriver(); }

// Wherever the library is shown, the pool is built and My Drivers re-read on the way in.
onMounted(openedLibrary);

// On the phone the list never shrinks below its first row, however many lines that row's name and size take: the
// filters give way instead (`--dl-list-min`). Two rows' height is the floor; a taller first row raises it.
const listEl = ref<HTMLElement | null>(null);
const {nameHint, refreshNameHint, hoverName, focusName} = useDriverLibraryNameHint(listEl);
const firstRowEnd = ref(0);
let firstRowWatch: ResizeObserver | null = null;
function measureFirstRow(list: HTMLElement, row: HTMLElement): void {
  firstRowEnd.value = row.getBoundingClientRect().bottom - list.getBoundingClientRect().top + list.scrollTop;
}
function watchFirstRow(): void {
  firstRowWatch?.disconnect();
  firstRowWatch = null;
  firstRowEnd.value = 0;
  const list = listEl.value;
  if (!props.phone || list === null) return;
  const row = list.querySelector<HTMLElement>('.ditem');
  if (row === null) return;
  measureFirstRow(list, row);
  firstRowWatch = new ResizeObserver(() => measureFirstRow(list, row));
  firstRowWatch.observe(row);
}
// The list is drawn again after a driver's summary closes: a new list element is measured like a new set of rows.
watch([displayedDrivers, listEl], watchFirstRow, {flush: 'post'});
watch([displayedDrivers, filteredMyDrivers, sizeUnit], refreshNameHint, {flush: 'post'});
onMounted(watchFirstRow);
onBeforeUnmount(() => firstRowWatch?.disconnect());
</script>

<template>
  <div class="driver-library" :class="{ 'dl-phone': props.phone }" :style="props.phone ? {'--dl-first-row': `${firstRowEnd}px`} : undefined">
        <template v-if="!previewDriver">
        <template v-if="props.phone">
          <PhoneBand :section="PhoneHelp.DRIVER_SEARCH" />
          <div class="dl-searchrow">
            <input class="filter" v-model="filterQ" :placeholder="PhoneDriverListText.SEARCH_PLACEHOLDER" aria-label="Search drivers" autocomplete="off">
            <button type="button" class="dl-filters-toggle" :class="{ on: foldedFilterCount > 0 }" :aria-expanded="filtersOpen"
                    @click="filtersOpen = !filtersOpen">{{ PhoneDriverListText.filtersButton(filtersOpen, foldedFilterCount) }}</button>
          </div>
        </template>
        <input v-else class="filter" v-model="filterQ" placeholder="Search drivers…" autofocus>
        <template v-if="!props.phone || filtersOpen">
        <div class="filters-block">
        <div class="type-row">
          <button v-for="t in DRIVER_TYPES" :key="t.value"
                  class="type-chip"
                  :class="{
                    include: typeStates[t.value] === 'include'
                  }"
                  :title="t.title"
                  @click="toggleType(t.value)">{{ t.label }}</button>

          <button v-if="Object.keys(typeStates).length || fsMin || fsMax || rangeFrom || rangeTo || !rangeKeepUnstated || sdMin || sdMax || selZ.length || selSizes.length"
                  class="type-chip type-clear"
                  @click="clearParamFilters">✕ clear</button>

          <div class="help-wrap">
            <button class="help-btn" :class="{ active: typeHelpOpen }"
                    title="How are driver types classified?"
                    @click.stop="typeHelpOpen = !typeHelpOpen">?</button>
            
            <div v-if="typeHelpOpen" class="help-drop" @click.stop>
              <div class="help-title">Driver Range Classifications</div>
              <table class="help-table">
                <thead>
                  <tr><th>Type</th><th>Filter buttons</th></tr>
                </thead>
                <tbody>
                  <tr v-for="row in DRIVER_TYPE_HELP_ROWS" :key="row.type"><td>{{ row.type }}</td><td>{{ row.chips }}</td></tr>
                </tbody>
              </table>
              <div class="help-ref mt-1">The type is the maker's own word. Each type counts under the filter buttons shown.</div>
            </div>
            <div v-if="typeHelpOpen" class="help-backdrop" @click="typeHelpOpen = false"></div>
          </div>
        </div>

        <div class="param-row">
          <span class="pgroup pg-fs">
          <span class="plabel" :class="{ active: fsMin || fsMax }">Fs</span>
          <input class="pnum" :class="{ active: fsMin }" type="text" inputmode="decimal" :value="typedText.fsMin ?? fsMin" v-on="fsMinEvents" placeholder="min" title="Minimum Fs (Hz)">
          <span class="pmid">–</span>
          <input class="pnum" :class="{ active: fsMax }" type="text" inputmode="decimal" :value="typedText.fsMax ?? fsMax" v-on="fsMaxEvents" placeholder="max" title="Maximum Fs (Hz)">
          <span class="plabel" :class="{ active: fsMin || fsMax }">Hz</span>
          </span>

          <span class="pgroup pg-range">
          <span class="plabel" :class="{ active: rangeFrom || rangeTo }">Range</span>
          <input class="pnum" :class="{ active: rangeFrom }" type="text" inputmode="decimal" :value="typedText.rangeFrom ?? rangeFrom" v-on="rangeFromEvents" placeholder="from" title="The maker's stated range must reach down to this frequency (Hz). The checkbox keeps or hides drivers that state no range.">
          <span class="pmid">–</span>
          <input class="pnum" :class="{ active: rangeTo }" type="text" inputmode="decimal" :value="typedText.rangeTo ?? rangeTo" v-on="rangeToEvents" placeholder="to" title="The maker's stated range must reach up to this frequency (Hz). The checkbox keeps or hides drivers that state no range.">
          <span class="plabel" :class="{ active: rangeFrom || rangeTo }">Hz</span>
          </span>

          <span v-if="!props.phone || rangeFrom || rangeTo || !rangeKeepUnstated" class="pgroup pg-keep">
          <label class="plabel range-keep" :class="{ active: !rangeKeepUnstated }"
                 title="Include drivers whose maker states no frequency range. Ticked: they stay in the list, after the matches. Unticked: only drivers that state a range are listed.">
            <input type="checkbox" v-model="rangeKeepUnstated"> Include drivers with unstated range</label>
          </span>

          <span class="pgroup pg-sd">
          <span class="plabel" :class="{ active: sdMin || sdMax }">Sd</span>
          <input class="pnum" :class="{ active: sdMin }" type="text" inputmode="decimal" :value="typedText.sdMin ?? sdMin" v-on="sdMinEvents" placeholder="min" title="Minimum Sd (cm²)">
          <span class="pmid">–</span>
          <input class="pnum" :class="{ active: sdMax }" type="text" inputmode="decimal" :value="typedText.sdMax ?? sdMax" v-on="sdMaxEvents" placeholder="max" title="Maximum Sd (cm²)">
          <span class="plabel" :class="{ active: sdMin || sdMax }">cm²</span>
          </span>

          <span class="pgroup pg-z">
          <span class="plabel" :class="{ active: selZ.length }">Z</span>
          <button v-for="z in ['4', '8', '16']" :key="z"
                  class="zchip" :class="{ active: selZ.includes(z) }"
                  :title="`Filter to nominal ${z}${znomUnit} impedance — stored as WinISD Znom (derived from Re when not entered; not fed back into the simulation)`"
                  @click="toggleZ(z)">{{ z }}{{ znomUnit }}</button>
          </span>
        </div>

        <!-- The size heading switches units for the filter and the displayed figures. -->
        <div class="size-row">
          <button type="button" class="size-heading" :class="{ active: selSizes.length }"
                  title="Switch the sizes between inches and millimetres"
                  @click="toggleSizeUnit()">{{ sizeUnit.heading }}</button>
          <button v-for="c in sizeChips" :key="c.value" class="zchip" :class="{ active: selSizes.includes(c.value) }"
                  :title="c.title"
                  @click="toggleSize(c.value)">{{ c.text }}</button>
        </div>

        <!-- The slot the All Sources dropdown vacated. Two chips that compose: scope says
             WHICH LIBRARY is a candidate, Favorites says which of those rows to keep, so all
             six pairings are reachable. -->
        <div class="fav-row">
          <!-- ONE control, not three. Every scope is on screen so the user can see what the
               choices are and where the highlight goes next, but a click anywhere rotates —
               the segments are labels, never separate buttons. Rendered off DRIVER_SCOPES so
               the order shown is the order clicked; a hand-written list could disagree. -->
          <button class="scope-filter" :title="driverScope.title" @click="cycleDriverScope()">
            <span v-for="s in DRIVER_SCOPES" :key="s.value"
                  class="scope-seg" :class="{ active: s === driverScope }">{{ s.label }}</span>
          </button>

          <button class="fav-filter" :class="{ active: favoritesOnly }" :disabled="!favoritesAvailable"
                  :title="!favoritesAvailable
                    ? 'No favourites yet. Star a driver (☆) to add one.'
                    : favoritesOnly
                      ? 'Showing favourites only — click to show every driver again'
                      : 'Show only the drivers you have starred'"
                  @click="toggleFavoritesOnly()">★ Favorites</button>
        </div>

        </div><!-- end filters-block -->
        </template><!-- end the folded filters -->

        <PhoneBand v-if="props.phone" :section="props.host === DriverListMode.Manage ? PhoneHelp.DRIVER_LIST_MANAGE : PhoneHelp.DRIVER_LIST_PICK" />
        <div class="statusrow">
          <span class="status" :class="{ err: statusErr }">{{ statusMsg || `${listedCount} drivers` }}</span>
          <button v-if="props.phone && filtersOn" type="button" class="dl-clear" @click="clearAllFilters()">Clear filters</button>
        </div>
        <!-- The filters are kept between openings, so the list says which are on. -->
        <div v-if="filtersOn && !props.phone" class="filters-on">
          <span class="filters-on-label">Filters on:</span>
          <span v-for="f in activeFilters" :key="f" class="filters-on-pill">{{ f }}</span>
          <button class="filters-clear" title="Clear every filter, including search and Favorites"
                  @click="clearAllFilters()">Clear filters</button>
        </div>

        <div ref="listEl" class="dlist" @scroll.passive="refreshNameHint">
          <!-- QO81 failure surfaces: the bucket's own state, before any list -->
          <div v-if="myDriversRead.kind === 'unavailable'" class="my-storage-note">
            Saved drivers are unavailable in this browser mode (storage is inaccessible).
          </div>
          <div v-else-if="myDriversRead.kind === 'unreadable'" class="my-storage-broken" role="alert">
            <div class="dlist-section">My Drivers</div>
            <p>Saved drivers could not be read — resolve the storage problem in the dialog.</p>
          </div>
          <template v-if="myDriversRead.kind === 'ok' && myDriversRead.broken.length">
            <div class="dlist-section">My Drivers — entries that could not be read</div>
            <div v-for="b in myDriversRead.broken" :key="'broken-' + b.key" class="ditem my-broken-row">
              <b>{{ b.label }}</b>
              <span class="dq-flag" title="This saved entry could not be read by this version of the app. It is preserved untouched.">⚠</span>
              <button class="my-broken-export" @click.stop="exportBrokenEntry(b)">Export</button>
              <button class="my-broken-del" @click.stop="requestRemoveBroken(b.key)">
                {{ brokenDeleteArmed === b.key ? 'Delete WITHOUT exporting' : 'Delete' }}
              </button>
            </div>
            <div class="dlist-sep"></div>
          </template>
          <template v-if="filteredMyDrivers.length">
            <div class="dlist-section">My Drivers</div>
            <div v-for="row in filteredMyDrivers" :key="row.uuid"
                 class="ditem my-ditem"
                 @click="handleItemClick(row.driver)">
              <b v-if="props.phone">{{ displayNameOf(row.driver) }}</b>
              <button v-else type="button" class="driver-name-button"
                      @mouseenter="hoverName" @mouseleave="hoverName" @focus="focusName" @blur="focusName">
                <b>{{ displayNameOf(row.driver) }}</b>
              </button>
              <span v-if="driverHasDqIssues(row.driver)" class="dq-flag" title="Data quality issues detected on this driver — some fields may be missing or have suspicious values">⚠</span>
              <button class="fav-btn" :class="{ on: isFavorite(driverId(row.driver)) }"
                      :title="isFavorite(driverId(row.driver)) ? 'Remove from favourites' : 'Add to favourites'"
                      @click.stop="toggleFavorite(driverId(row.driver))">{{ isFavorite(driverId(row.driver)) ? '★' : '☆' }}</button>
              <button class="my-edit" @click.stop="editMyDriver(row.driver, row.uuid)"
                      title="Edit this saved driver — changes the My Drivers entry, not the project">&#9998;</button>
              <button class="my-del" @click.stop="deleteMyDriver(row.uuid)" title="Remove from My Drivers">✕</button>
            </div>
            <div class="dlist-sep"></div>
          </template>

          <div v-for="d in displayedDrivers" :key="d.uuid"
               class="ditem"
               @click="handleBundledClick(d)">
            <template v-if="props.phone">
              <div class="dl-text">
                <div class="dl-head">
                  <b class="dl-name">{{ d.name }}</b>
                  <span v-if="d.dq" class="dq-flag" title="Data quality issues detected — some core fields may be missing or have suspicious values (e.g. Fs=0). Open to review.">⚠</span>
                </div>
                <span class="dl-sub">
                  <a v-if="d.datasheet" class="dpdf" :href="d.datasheet" target="_blank" rel="noopener"
                     title="Open manufacturer datasheet (PDF)" @click.stop>PDF</a>
                  <a v-if="d.productPage" class="dpdf" :href="d.productPage" target="_blank" rel="noopener"
                     title="Open manufacturer product page" @click.stop>{{ PhoneDriverListText.MAKER_PAGE }}</a>
                  <a v-if="d.listingPage && d.listingPage !== d.productPage" class="dpdf" :href="d.listingPage" target="_blank" rel="noopener"
                     title="Open retailer product listing" @click.stop>Listing ↗</a>
                </span>
              </div>
              <button class="fav-btn" :class="{ on: isFavorite(d.uuid) }"
                      :title="isFavorite(d.uuid) ? 'Remove from favourites' : 'Add to favourites'"
                      @click.stop="toggleFavorite(d.uuid)">{{ isFavorite(d.uuid) ? '★' : '☆' }}</button>
            </template>
            <template v-else>
            <button type="button" class="driver-name-button"
                    @mouseenter="hoverName" @mouseleave="hoverName" @focus="focusName" @blur="focusName">
              <b>{{ d.name }}</b>
            </button>
            <span v-if="d.dq" class="dq-flag" title="Data quality issues detected — some core fields may be missing or have suspicious values (e.g. Fs=0). Open to review.">⚠</span>
            <span class="dmeta">
              <a v-if="d.datasheet" class="dpdf"
                 :href="d.datasheet" target="_blank" rel="noopener"
                 title="Open manufacturer datasheet (PDF)" @click.stop>PDF</a>
              <a v-if="d.productPage" class="dpdf"
                 :href="d.productPage" target="_blank" rel="noopener"
                 title="Open manufacturer product page" @click.stop>Manu ↗</a>
              <a v-if="d.listingPage && d.listingPage !== d.productPage" class="dpdf"
                 :href="d.listingPage" target="_blank" rel="noopener"
                 title="Open retailer product listing" @click.stop>Listing ↗</a>
              <button class="fav-btn" :class="{ on: isFavorite(d.uuid) }"
                      :title="isFavorite(d.uuid) ? 'Remove from favourites' : 'Add to favourites'"
                      @click.stop="toggleFavorite(d.uuid)">{{ isFavorite(d.uuid) ? '★' : '☆' }}</button>
            </span>
            </template>
          </div>

          <div v-if="listTruncated" class="dlist-more">
            Showing {{ displayLimit }} of {{ filteredDrivers.length }} —
            <button class="dlist-more-btn" @click="displayLimit += 200"
                    title="Show 200 more drivers">show more</button>
            or type to search
          </div>
          <!-- Empty means BOTH sections are empty: with the scope chip on My Drivers the pool
               is empty by design, and an empty pool must not read as an empty list. What is
               still loading is likewise the pool itself, not the absence of a search term —
               a type chip that matches nothing said "Loading…" forever. -->
          <div v-if="!listedCount && !statusMsg" class="status loading empty-list">
            <template v-if="allDrivers.length">
              <span class="no-match">No drivers match</span>
              <button v-if="filtersOn" class="filters-clear" @click="clearAllFilters()">Clear filters</button>
            </template>
            <template v-else>Loading…</template>
          </div>
        </div>

        </template><!-- end !previewDriver: the list and its controls -->

        <!-- The summary: what we know about one driver. Reading, not choosing — Use is the
             only thing here that selects, and even that only opens the editor on a draft. -->
        <div v-if="previewDriver && previewData" class="preview">
          <h3 v-if="props.showName" class="prev-name">{{ previewData.name }}</h3>
          <div class="prev-nav">
            <button class="fav-btn" :class="{ on: isFavorite(driverId(previewDriver)) }"
                    :title="isFavorite(driverId(previewDriver)) ? 'Remove from favourites' : 'Add to favourites'"
                    @click="toggleFavorite(driverId(previewDriver))">{{ isFavorite(driverId(previewDriver)) ? '★' : '☆' }}</button>
            <button v-if="props.host === DriverListMode.Manage" class="clone-btn" @click="cloneDriver(previewDriver)"
                    title="Copy this driver into My Drivers as &quot;Copy of …&quot; — an independent driver you can then edit">Clone driver</button>
            <button v-if="props.host === DriverListMode.Manage" class="edit-btn" @click="editOverviewDriver(previewDriver)"
                    title="Edit this driver's parameters — saving will add or update in My Drivers">Edit</button>
          </div>
          <p v-if="statusErr" class="status err" role="alert">{{ statusMsg }}</p>
          <div class="prev-body">
            <div class="prev-specs">
              <div v-for="group in previewSpecGroups" :key="group[0].label" class="spec-group">
                <div v-for="s in group" :key="s.label" :data-spec-label="s.label"
                     :class="[s.excursionDetail ? 'spec-detail' : 'spec-row', s.provenance === null ? undefined : provenanceClassOf(s.provenance)]" :title="s.warning || s.title || undefined">
                  <span class="spec-lbl">{{ s.label }}<span v-if="s.warning" class="spec-warning" role="img" :aria-label="s.warning"></span></span>
                  <span class="spec-val" :class="{ 'has-unit-slot': s.kind === PreviewSpecKind.Number, 'spec-text': s.kind === PreviewSpecKind.Text }">
                    <b>{{ s.value }}</b>
                    <span v-if="s.kind === PreviewSpecKind.Number" class="spec-unit" :aria-hidden="!s.unit">{{ s.unit }}</span>
                  </span>
                </div>
              </div>
            </div>
            <div v-if="previewData.links.length" class="prev-links">
              <a v-for="lnk in previewData.links" :key="lnk.href"
                 :href="lnk.href" target="_blank" rel="noopener"
                 class="prev-link">{{ lnk.label }} ↗</a>
            </div>
            <div v-if="previewData.brand || previewData.model || previewData.sku || previewData.series || previewData.manufacturer || previewData.description || previewData.comment || previewData.added || previewData.providedBy"
                 class="prev-textinfo">
              <div v-if="previewData.brand" class="prev-textrow">
                <span class="prev-src-lbl">Brand</span> {{ previewData.brand }}
              </div>
              <div v-if="previewData.series" class="prev-textrow">
                <span class="prev-src-lbl">Series</span> {{ previewData.series }}
              </div>
              <div v-if="previewData.model" class="prev-textrow">
                <span class="prev-src-lbl">Model</span> <span class="prev-model-value">{{ previewData.model }}</span>
              </div>
              <div v-if="previewData.sku" class="prev-textrow">
                <span class="prev-src-lbl">SKU</span> <code>{{ previewData.sku }}</code>
              </div>
              <div v-if="previewData.manufacturer" class="prev-textrow">
                <span class="prev-src-lbl">Manufacturer</span> {{ previewData.manufacturer }}
              </div>
              <div v-if="previewData.providedBy" class="prev-textrow">
                <span class="prev-src-lbl">Measured by</span> {{ previewData.providedBy }}
              </div>
              <div v-if="previewData.added" class="prev-textrow">
                <span class="prev-src-lbl">Date added</span> {{ previewData.added }}
              </div>
              <div v-if="previewData.description" class="prev-textrow prev-desc">
                <span class="prev-src-lbl">Description</span> {{ previewData.description }}
              </div>
              <div v-if="previewData.comment" class="prev-textrow prev-notes">
                <span class="prev-src-lbl">Notes</span> {{ previewData.comment }}
              </div>
            </div>
          </div>
          <!-- The primary action sits at the bottom, under the specs it commits.
               Cancel sits beside it — the pane's two exits belong together. -->
          <div v-if="props.host === DriverListMode.Info" class="prev-footer">
            <PhoneButton v-if="props.phone" :style="Object.fromEntries(PhoneRowSizes.CLASSIC.cssVars())" @click="closeLibrary">Close</PhoneButton>
            <button v-else type="button" class="cancel-btn" @click="closeLibrary">Close</button>
          </div>
          <div v-if="props.host === DriverListMode.Manage" class="prev-footer">
            <button class="cancel-btn" @click="pickDriver(null)"
                    title="Back to the driver list — nothing is changed">Cancel</button>
            <button class="use-btn" @click="usePreviewDriver"
                    title="Open this driver in the editor — it replaces the design only when you press OK">Use</button>
          </div>
        </div>

        <div class="browser-footer">
          <div v-if="!previewDriver" style="display: flex; gap: 8px;">
            <button @click="openNew" title="Create a new custom driver — opens the driver editor">Add new Driver</button>
            <button @click="triggerFileLoad" title="Load a .wdr or .owdr file from disk">Load File…</button>
            <input type="file" ref="fileInputEl" style="display:none" @change="loadFromDisk" :accept="DriverFileFormat.ACCEPT">
          </div>
        </div>
        <Teleport to="body">
          <div v-if="nameHint && !previewDriver" class="driver-name-hint" :class="{ above: nameHint.above }"
               :style="{ left: `${nameHint.left}px`, top: `${nameHint.top}px`, maxWidth: `${nameHint.width}px` }"
               aria-hidden="true">{{ nameHint.text }}</div>
        </Teleport>
  </div>
</template>

<style scoped>
.driver-library {
  display: flex;
  flex-direction: column;
  gap: 6px;
  overflow: hidden;
  flex: 1;
  min-height: 0;
  color: #000;
}
.driver-library .prev-name {
  font-size: 14px;
  font-weight: 600;
  margin: 0 0 4px;
}
.driver-library .filter {
  width: 100%;
  box-sizing: border-box;
  background: #fff !important;
  color: #000 !important;
  border: 1px solid #ccc !important;
  border-radius: 4px !important;
  padding: 5px 8px !important;
  font-size: 12px;
}
.driver-library .filter:focus {
  outline: none;
  border-color: #888;
}
.driver-library .statusrow {
  display: flex;
  align-items: center;
  gap: 8px;
}
.driver-library .status {
  font-size: 11px;
  color: #666;
  flex: 1;
}
.driver-library .status.err {
  color: #d9381e;
}
.driver-library .dlist {
  flex: 1;
  overflow-y: auto;
  background: #fff !important;
  border: 1px solid #ccc !important;
  border-radius: 4px !important;
  /* The list is the part that gives way: it shrinks (and scrolls) before the footer buttons are cut off. */
  min-height: 96px;
}
.driver-library .dlist-section {
  background: #f0f0f0 !important;
  color: #444 !important;
  border-bottom: 1px solid #ddd !important;
  padding: 4px 10px;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: .5px;
}
.driver-library .dlist-sep {
  height: 1px;
  background: #eee;
  margin: 4px 0;
}
.driver-library .my-ditem {
  background: rgba(255, 180, 84, .05);
}
/* DQ warning badge — amber triangle, shown inline after the driver name */
.driver-library .range-keep {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  cursor: pointer;
}
.driver-library .dq-flag {
  flex-shrink: 0;
  font-size: 11px;
  color: #c97600;
  cursor: default;
  padding: 0 3px;
  line-height: 1;
  vertical-align: middle;
}
/* Plain rules, no `!important`: the blanket `.driver-library button` rule excludes these by name. */
.driver-library .my-edit {
  flex-shrink: 0;
  background: none;
  border: none;
  color: #888;
  cursor: pointer;
  padding: 0 4px;
  font-size: 18px;
  line-height: 1;
}
.driver-library .my-edit:hover {
  color: #1a6fb5;
}
.driver-library .my-del {
  flex-shrink: 0;
  background: none;
  border: none;
  color: #888;
  cursor: pointer;
  padding: 0 4px;
  font-size: 12px;
  line-height: 1;
}
.driver-library .my-del:hover {
  color: #d9381e;
}
/* The per-row star. The state is the GLYPH — hollow ☆ off, filled ★ on — because colour alone
   cannot carry it: the pointer is ON the star at the moment it toggles, and hover tints it. An
   amber hover over a grey-vs-amber state made the toggle look dead until the mouse moved off. Hover still tints, as an affordance; the shape is what reports state. */
.driver-library .fav-btn {
  flex-shrink: 0;
  background: none;
  border: none;
  color: #c8c8c8;
  cursor: pointer;
  padding: 0 4px;
  font-size: 16px;
  line-height: 1;
}
.driver-library .fav-btn:hover {
  color: #e8a317;
}
.driver-library .fav-btn.on {
  color: #f0a500;
  text-shadow: 0 0 1px rgba(0, 0, 0, .25);
}
.driver-library .fav-btn.on:hover {
  color: #ffc63d;
}
/* ── The driver summary ── */
.driver-library .preview {
  display: flex;
  flex-direction: column;
  flex: 1;
  box-sizing: border-box;
  padding: 12px 16px;
  background: var(--panel, #f7f7f7);
  overflow: hidden;
}
.driver-library .prev-nav {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 8px;
  flex-shrink: 0;
}
.driver-library .prev-nav .fav-btn {
  font-size: 32px;
  margin-right: auto;   /* the star left; Clone / Edit pushed to the right */
}
.driver-library .prev-footer {
  display: flex;
  justify-content: flex-end;   /* Cancel and Use sit together, right-aligned */
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid #ececec;
  /* .preview is a flex column with overflow:hidden, which gives every flex ITEM an automatic
     MINIMUM size of 0 (flexbox spec) unless told otherwise — without this, a tall .prev-body
     (long description/notes) squashes Cancel/Use along with everything else instead of letting
     .prev-body's own overflow-y:auto absorb the overflow and the footer stay fully visible. */
  flex-shrink: 0;
}
.driver-library .use-btn {
  font-size: 12px;
  padding: 5px 22px;
  background: #2b7a3e;
  border: 1px solid #246634;
  border-radius: 4px;
  color: #fff;
  font-weight: 600;
  cursor: pointer;
}
.driver-library .use-btn:hover {
  background: #246634;
}
.driver-library .cancel-btn {
  font-size: 11px;
  padding: 4px 14px;
}
.driver-library .clone-btn,
.driver-library .edit-btn {
  font-size: 11px;
  padding: 4px 14px;
}
/* Disabled Edit must READ disabled — the blanket `.driver-library button` rule paints every button
   the same, so without this an unavailable action looks exactly like an available one. */
.driver-library .edit-btn:disabled {
  color: #aaa;
  background: #f7f7f7;
  border-color: #e0e0e0;
  cursor: not-allowed;
}
.driver-library .edit-btn:disabled:hover {
  background: #f7f7f7;
}
.driver-library .prev-body {
  flex: 1;
  overflow-y: auto;
  line-height: 1.4;
}
.driver-library .prev-specs {
  display: grid;
  grid-template-columns: repeat(auto-fill, 170px);
  gap: 2px 10px;
  margin-bottom: 10px;
}
/* Phones share two equal summary columns on both hosts; desktop columns keep a
   stable width with enough room for the number and its reserved unit rail. */
.driver-library.dl-phone .prev-specs { grid-template-columns: repeat(2, minmax(0, 1fr)); }
@media (max-width: 340px) {
  .driver-library.dl-phone .prev-specs { grid-template-columns: minmax(0, 1fr); }
}
.driver-library.dl-phone .prev-name { flex: none; overflow-wrap: anywhere; }
/* A detail line (an excursion figure's type or its one-way value) looks like a summary row but is not one: it names no stored field. */
.driver-library .spec-row,
.driver-library .spec-detail {
  display: grid;
  grid-template-columns: fit-content(40%) minmax(0, 1fr);
  align-items: baseline;
  gap: 6px;
  padding: 2px 6px;
  font-size: 11px;
  border-bottom: 1px solid #ececec;
}
.driver-library.dl-phone .spec-row, .driver-library.dl-phone .spec-detail { column-gap: 4px; padding-inline: 2px; }
.driver-library .spec-detail { grid-column: span 2; }
.driver-library .spec-group { display: contents; }
.driver-library.dl-phone .spec-group:has(> .spec-detail) { display: block; min-width: 0; }
.driver-library .spec-warning::after { content: ' ⚠'; }
.driver-library.dl-phone .spec-row:has(> .has-unit-slot),
.driver-library.dl-phone .spec-detail:has(> .has-unit-slot) {
  grid-template-columns: minmax(0, 1fr) max-content;
}
.driver-library .spec-lbl {
  min-width: 0;
  overflow-wrap: anywhere;
  hyphens: auto;
  color: #666;
}
.driver-library .spec-val {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
  text-align: right;
  color: #000;
}
.driver-library .spec-val.has-unit-slot {
  grid-template-columns: minmax(0, 1fr) 4.2em;
  column-gap: 5px;
}
.driver-library.dl-phone .spec-val.has-unit-slot {
  grid-template-columns: max-content 4.2em;
}
.driver-library .spec-val b {
  min-width: 0;
  white-space: nowrap;
  text-align: right;
  font-variant-numeric: tabular-nums;
}
.driver-library .spec-val.spec-text, .driver-library .spec-val.spec-text b {text-align:left;}
.driver-library.dl-phone .spec-detail:has(> .spec-text) {
  grid-template-columns: max-content minmax(0, 1fr);
}
.driver-library.dl-phone .spec-detail .spec-val.spec-text {
  grid-template-columns: minmax(0, 1fr) 4.2em;
  column-gap: 5px;
}
.driver-library.dl-phone .spec-detail .spec-val.spec-text b {
  text-align: right;
  white-space: normal;
  overflow-wrap: anywhere;
}
/* Stated values green, calculated blue: the app's Entered/Calculated key. */
.driver-library .spec-row.value-e .spec-val b, .driver-library .spec-detail.value-e .spec-val b { color: var(--good); }
.driver-library .spec-row.value-c .spec-val b, .driver-library .spec-detail.value-c .spec-val b { color: var(--acc); }
.driver-library .spec-unit {
  white-space: nowrap;
  text-align: left;
  color: #888;
}
.driver-library .prev-links {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 10px;
}
.driver-library .prev-link {
  font-size: 11px;
  color: #0066cc;
  text-decoration: none;
}
.driver-library .prev-link:hover {
  text-decoration: underline;
}
.driver-library .prev-textinfo {
  font-size: 11px;
  color: #333;
}
.driver-library .prev-textrow {
  padding: 2px 0;
}
.driver-library.dl-phone .prev-textrow:has(> .prev-model-value) {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  scroll-margin-block: 4px;
}
.driver-library.dl-phone .prev-model-value { overflow-wrap: anywhere; }
.driver-library .prev-src-lbl {
  display: inline-block;
  min-width: 92px;
  color: #666;
}
.driver-library .fav-row {
  display: flex;
  align-items: center;
  gap: 6px;
}
.driver-library .fav-filter {
  font-size: 11px;
  padding: 3px 9px;
  background: #f0f0f0;
  border: 1px solid #ccc;
  border-radius: 4px;
  color: #555;
  cursor: pointer;
  white-space: nowrap;
}
.driver-library .fav-filter:hover:not(:disabled) {
  background: #e8e8e8;
}
.driver-library .fav-filter:disabled {
  opacity: 0.45;
  cursor: default;
}
.driver-library .filters-on {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #555;
}
.driver-library .filters-on-pill {
  padding: 1px 7px;
  border-radius: 9px;
  background: #e6f0fb;
  border: 1px solid #9fc3ea;
  color: #1d4f86;
  white-space: nowrap;
}
.driver-library .filters-clear {
  font-size: 11px;
  padding: 2px 9px;
  border: 1px solid #ccc;
  border-radius: 4px;
  background: #fff;
  cursor: pointer;
}
.driver-library .empty-list {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 18px 10px;
}
.driver-library .no-match {
  font-size: 13px;
  color: #333;
}
.driver-library .fav-filter.active {
  background: #f0a500;
  border-color: #c98600;
  color: #fff;
  font-weight: 600;
}
/* The scope control — a segmented display of all three scopes, sharing the Favorites chip's
   border, radius, type size and background so the two read as siblings on the row.

   The ONLY thing colour says here is WHICH SEGMENT IS ACTIVE. The blue is the one this file
   already spends on "this filter is doing something" (.pnum.active, .zchip.active); amber
   stays the star's. There is no second signal for "the scope is narrowing the list": with
   every label on screen, `All` highlighted reads as a chosen state, whereas leaving it
   unhighlighted would show three grey words and no selection at all.

   The padding lives on the SEGMENTS, so the active fill reaches the control's edges. That
   is why the container zeroes the padding `.driver-library button` would otherwise give it, and
   clips with `overflow: hidden` so the fill follows the corner radius. */
.driver-library .scope-filter {
  display: inline-flex;
  align-items: stretch;
  padding: 0;
  background: #f0f0f0;
  border: 1px solid #ccc;
  border-radius: 4px;
  overflow: hidden;
  cursor: pointer;
  white-space: nowrap;
}
/* `.driver-library button:hover` counts one element term more than `.driver-library .scope-filter`, so
   it WINS on the tiebreak and repaints the control grey under the pointer unless a rule at
   this depth answers it — the trap the blanket-button comment above documents. */
.driver-library .scope-filter:hover {
  background: #e8e8e8;
}
/* Labels, not buttons: no hover, no pointer of their own, nothing that offers a click the
   control does not honour. The whole chip rotates as one. */
.driver-library .scope-seg {
  font-size: 11px;
  padding: 3px 9px;
  color: #8a8a8a;
  line-height: 1.35;
}
.driver-library .scope-seg + .scope-seg {
  border-left: 1px solid #ddd;
}
/* The hairline is there to separate two muted words. It must not cut into the active fill,
   which it borders on one side or the other whichever segment is highlighted. Both rules
   outrank the one above — the first on source order at equal weight, the second on a class. */
.driver-library .scope-seg.active,
.driver-library .scope-seg.active + .scope-seg {
  border-left-color: transparent;
}
.driver-library .scope-seg.active {
  background: #0066cc;
  color: #fff;
  font-weight: 600;
}
.driver-library .ditem {
  padding: 4px 10px;
  cursor: pointer;
  font-size: 12px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  color: #000 !important;
  border-bottom: 1px solid #eee !important;
}
.driver-library .ditem b {
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
  flex: 1;
}
.driver-library .driver-name-button,
.driver-library .driver-name-button:hover {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
}
.driver-library .driver-name-button b { display: block; }
.driver-library .driver-name-button:focus-visible { outline: 2px solid var(--acc2); }
.driver-name-hint {
  position: fixed;
  z-index: 10001;
  box-sizing: border-box;
  padding: 5px 8px;
  border: 1px solid #777;
  border-radius: 4px;
  background: #fff;
  box-shadow: 0 2px 6px #0003;
  color: #171717;
  font-size: 12px;
  overflow-wrap: anywhere;
  pointer-events: none;
}
.driver-name-hint.above { transform: translateY(-100%); }
.driver-library .ditem:hover {
  background: #eaf2ff !important;
  color: #000 !important;
}
.driver-library .ditem:hover b {
  color: #000 !important;
}
.driver-library .dmeta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}
.filters-block { display: contents; }
.size-row { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; }
/* The size heading: its own line above the chips, underlined because it is a button (it switches the unit). */
.driver-library .size-heading {
  flex-basis: 100%;
  text-align: left;
  padding: 0;
  border: none;
  background: none;
  font-size: 11px;
  color: #444;
  text-decoration: underline dotted;
  text-underline-offset: 2px;
}
.driver-library .size-heading:hover { background: none; color: #0066cc; }
.driver-library .size-heading.active { color: #0066cc; font-weight: 600; }
.driver-library .dpdf {
  font-size: 9px;
  font-weight: 600;
  color: #333;
  white-space: nowrap;
  text-decoration: none;
  border: 1px solid #999;
  border-radius: 2px;
  padding: 0 3px;
  line-height: 1.6;
}
.driver-library .dpdf:hover {
  background: #ddd;
}
.driver-library .status.loading {
  padding: 8px 10px;
  color: #666;
}
.driver-library .dlist-more {
  padding: 6px 10px;
  font-size: 11px;
  color: #666;
  text-align: center;
  border-top: 1px solid #eee;
}
.driver-library .dlist-more-btn {
  background: none !important;
  border: none !important;
  color: #0066cc !important;
  cursor: pointer;
  font-size: 11px;
  padding: 0 3px !important;
  text-decoration: underline;
}
.driver-library .browser-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 4px 0 2px;
  flex-wrap: wrap;
  flex-shrink: 0;
}
.driver-library .browser-footer a {
  font-size: 11px;
  color: #0066cc;
  text-decoration: none;
}
.driver-library .browser-footer a:hover {
  text-decoration: underline;
}
/* The WinISD look for a PLAIN modal button, overriding the dark global `button` rule in
   style.css. Specificity alone carries it — `.driver-library button` outranks a bare element
   selector — so nothing here is `!important`: that would also outrank the state rules a
   button carries about itself, such as `.type-chip.include` below, and paint an active
   filter chip in the idle colours.

   IT MUST STAY THE LEAST SPECIFIC BUTTON RULE IN THIS FILE. Every button that styles itself
   — a chip, a star, Use, Cancel, the My Drivers ✕ — is written as `.driver-library .thing`, which
   outranks `.driver-library button` by one class term and therefore wins without help. Both of the
   escapes tried here before made that impossible and cost a bug each: `!important` beat every
   state rule outright, and a `:not(…)` exclusion list ADDED a class term, so the blanket rule
   quietly outranked the very rules it was meant to step aside for. Anything a button declares
   about itself belongs in its own `.driver-library`-prefixed rule, and a `:hover` here needs a
   matching `.driver-library .thing:hover` or the hover grey wins while the pointer rests on it. */
.driver-library button {
  background: #f0f0f0;
  color: #000;
  border: 1px solid #ccc;
  border-radius: 4px;
  padding: 4px 12px;
  cursor: pointer;
  font-size: 11px;
}
.driver-library button:hover {
  background: #e0e0e0;
}

/* Driver ranges (chips / type filters) */
.type-row {
  display: flex;
  gap: 4px;
  flex-wrap: wrap;
  align-items: center;
  position: relative;
}
.driver-library .type-chip {
  font-size: 11px;
  padding: 2px 9px;
  border: 1px solid #ccc;
  border-radius: 12px;
  background: #f0f0f0;
  color: #333;
  cursor: pointer;
  white-space: nowrap;
}
.driver-library .type-chip:hover {
  background: #e0e0e0;
}
.driver-library .type-chip.include {
  border-color: #2b7a3e;
  color: #fff;
  background: #2b7a3e;
  font-weight: 600;
}
.driver-library .type-chip.type-clear {
  border-color: transparent;
  background: none;
  color: #666;
  text-decoration: underline;
}

/* Param search inputs (Fs, Sd) */
.param-row {
  display: grid;
  grid-template-columns: max-content max-content;
  justify-content: start;
  align-items: center;
  gap: 4px 8px;
}
/* Three lines: Fs; Range with its checkbox at the right; Sd with Z at the right. The leading
   labels share a width so the boxes line up down the column. The phone stacks every group instead (below). */
.param-row > .pg-fs { grid-column: 1 / -1; }
.param-row > .pg-range, .param-row > .pg-sd { grid-column: 1; }
.param-row > .pg-keep, .param-row > .pg-z { grid-column: 2; }
.pgroup > .plabel:first-child { min-width: 44px; }
.plabel {
  font-size: 11px;
  color: #444;
  white-space: nowrap;
}
.plabel.active {
  color: #0066cc;
  font-weight: 600;
}
.pnum {
  width: 50px;
  padding: 3px 5px;
  font-size: 11px;
  background: #fff;
  border: 1px solid #ccc;
  border-radius: 3px;
  color: #000;
  text-align: right;
  -moz-appearance: textfield;
  appearance: textfield;
}
.pnum.active {
  border-color: #0066cc;
  background: #eaf2ff;
}
.pnum::-webkit-outer-spin-button,
.pnum::-webkit-inner-spin-button {
  -webkit-appearance: none;
  margin: 0;
}
.pnum:focus {
  outline: none;
  border-color: #888;
}
.pmid {
  font-size: 11px;
  color: #888;
}
/* One filter (label, boxes, unit; or label and chips) never splits across lines: the row wraps
   only between groups. */
.pgroup {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  white-space: nowrap;
  margin-right: 8px;
}
.driver-library .zchip {
  font-size: 10px;
  padding: 1px 6px;
  border: 1px solid #ccc;
  border-radius: 10px;
  background: #f0f0f0;
  color: #333;
  cursor: pointer;
  white-space: nowrap;
}
.driver-library .zchip:hover {
  background: #e0e0e0;
}
.driver-library .zchip.active {
  border-color: #0066cc;
  color: #fff;
  background: #0066cc;
  font-weight: 600;
}

/* Help popup classification box */
.help-wrap {
  position: relative;
  margin-left: auto;
}
.driver-library .help-btn {
  font-size: 11px;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  border: 1px solid #ccc;
  background: #f0f0f0;
  color: #555;
  cursor: pointer;
  padding: 0;
  line-height: 1;
}
.driver-library .help-btn:hover, .driver-library .help-btn.active {
  background: #e0e0e0;
  color: #000;
}
.help-drop {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 440px;
  max-width: 90vw;
  background: #fff;
  border: 1px solid #888;
  border-radius: 6px;
  box-shadow: 0 4px 20px rgba(0,0,0,0.3);
  z-index: 10000;
  padding: 12px 14px;
}
.help-title {
  font-size: 13px;
  font-weight: bold;
  margin-bottom: 8px;
  color: #000;
  border-bottom: 1px solid #ddd;
  padding-bottom: 4px;
}
.help-ref {
  font-size: 10px;
  color: #666;
}
.help-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 11px;
  margin-bottom: 8px;
}
.help-table th {
  text-align: left;
  color: #444;
  font-weight: 600;
  border-bottom: 1px solid #ccc;
  padding: 4px 6px;
}
.help-table td {
  padding: 4px 6px;
  border-bottom: 1px solid #eee;
  color: #333;
}
.help-table tr:last-child td {
  border-bottom: none;
}
.help-backdrop {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.25);
  z-index: 9999;
}

/* ── Classic phone list (screens 6 and 7): filters folded behind one button, the list gets the screen ── */
.driver-library.dl-phone { gap: 0; --dl-row-min: 52px; --dl-list-min: max(calc(2 * var(--dl-row-min)), var(--dl-first-row, 0px)); }
.driver-library.dl-phone :deep(.mob-band) { flex: none; display: flex; align-items: center; justify-content: space-between; box-sizing: border-box; height: 28px; margin-top: 12px; padding: 0 16px; background: #ececec; color: #333; font-size: 12px; font-weight: 600; letter-spacing: 0.5px; text-transform: uppercase; }
.driver-library.dl-phone > :deep(.mob-band:first-child) { margin-top: 0; }
.driver-library.dl-phone :deep(.mob-band-help) { width: 22px; height: 22px; padding: 0; border: 1px solid #999; border-radius: 50%; background: #fff; color: #333; font: inherit; font-size: 12px; font-weight: 600; line-height: 1; cursor: pointer; }
.driver-library.dl-phone .dl-searchrow { flex: none; display: flex; align-items: center; gap: 8px; padding: 3px 16px; min-height: 46px; box-sizing: border-box; }
.driver-library.dl-phone .filter { flex: 1; min-width: 0; width: auto; height: 34px; padding: 0 10px !important; font-size: 15px; }
.driver-library.dl-phone .dl-filters-toggle { flex: none; height: 40px; padding: 0 12px; border: 1px solid #aaa; border-radius: 4px; background: #fff; font: inherit; font-size: 14px; font-weight: 500; white-space: nowrap; cursor: pointer; color: #000; }
.driver-library.dl-phone .dl-filters-toggle.on { background: #e0efff; border-color: #7fb3ff; color: #0b4f9e; font-weight: 600; }
.driver-library.dl-phone .type-row { flex: none; flex-wrap: wrap; gap: 6px; padding: 6px 16px; }
/* The filters take what the list leaves and scroll inside themselves: the list keeps `--dl-list-min`, so it always shows a row
   or its empty state with Clear filters, whatever rows the dialog gains and whatever the phone. */
.driver-library.dl-phone .filters-block { display: flex; flex-direction: column; flex: 0 1 auto; min-height: 0; overflow-y: auto; }
.driver-library.dl-phone .size-row { flex: none; gap: 6px; padding: 6px 16px; }
.driver-library.dl-phone .size-heading { font-size: 13px; min-height: 30px; }
.driver-library.dl-phone .type-chip, .driver-library.dl-phone .zchip { height: 30px; padding: 0 10px; border-radius: 15px; font-size: 13px; }
.driver-library.dl-phone .param-row { display: flex; flex: none; flex-direction: column; align-items: stretch; gap: 0; }
.driver-library.dl-phone .pgroup { display: flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px; }
.driver-library.dl-phone .pnum { width: 72px; height: 34px; font-size: 15px; box-sizing: border-box; }
.driver-library.dl-phone .fav-row { flex: none; padding: 6px 16px; flex-wrap: wrap; gap: 6px; }
.driver-library.dl-phone .fav-filter { height: 30px; padding: 0 10px; font-size: 13px; }
.driver-library.dl-phone .statusrow { flex: none; min-height: 36px; padding: 0 16px; border-bottom: 1px solid #e6e6e6; }
.driver-library.dl-phone .status { font-size: 13px; }
.driver-library.dl-phone .dl-clear { height: 30px; padding: 0 10px; border: 1px solid #aaa; border-radius: 4px; background: #fff; font: inherit; font-size: 13px; cursor: pointer; color: #000; }
.driver-library.dl-phone .dlist { border: none !important; border-radius: 0 !important; min-height: var(--dl-list-min); max-height: none; }
.driver-library.dl-phone .ditem { display: flex; align-items: center; min-height: var(--dl-row-min); padding: 4px 0 4px 16px; border-bottom: 1px solid #eef0f2; cursor: pointer; }
.driver-library.dl-phone .dl-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.driver-library.dl-phone .dl-head { display: flex; align-items: center; min-width: 0; }
.driver-library.dl-phone .dl-name { display: block; min-width: 0; font-size: 15px; font-weight: 600; white-space: normal; overflow-wrap: anywhere; }
.driver-library.dl-phone .dl-sub { font-size: 12px; color: #666; min-height: 16px; }
.driver-library.dl-phone .dl-sub .dpdf { color: #666; text-decoration: none; }
.driver-library.dl-phone .dl-sub .dpdf + .dpdf::before { content: ' · '; }
.driver-library.dl-phone .ditem .fav-btn { width: 44px; height: 44px; padding: 0; font-size: 20px; color: #999; }
.driver-library.dl-phone .ditem .fav-btn.on { color: #f0a500; }
.driver-library.dl-phone .browser-footer { flex: none; }
.driver-library.dl-phone .browser-footer > div { flex: 1; gap: 8px; padding: 8px 16px 10px; border-top: 1px solid #ccc; }
.driver-library.dl-phone .browser-footer button { flex: 1 0 auto; min-width: 0; height: 44px; padding: 0 12px; border: 1px solid #aaa; border-radius: 4px; background: #fff; font: inherit; font-size: 15px; font-weight: 600; white-space: nowrap; cursor: pointer; color: #000; }
</style>
