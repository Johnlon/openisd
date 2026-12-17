<script setup lang="ts">
// The mobile shell — routes between the Design tabs and the full-screen Graph destination.
// Holds NO logic: every ref/computed/write lives in `useMobileShell()`
// (src/hooks/MobileShell-hooks.ts), mirroring OriginalShell.vue's own 1-to-1 hook rule.
import MobileSaveButton from './MobileSaveButton.vue';
import MobileTabBar from './MobileTabBar.vue';
import MobileKeyStrip from './MobileKeyStrip.vue';
import ProblemBar from '../../components/ProblemBar.vue';
import MobileBoxTab from './MobileBoxTab.vue';
import MobileDriverTab from './MobileDriverTab.vue';
import MobileSignalTab from './MobileSignalTab.vue';
import MobileChartView from './MobileChartView.vue';
import MobileProjectTab from './MobileProjectTab.vue';
import MobileFiltersTab from './MobileFiltersTab.vue';
import MobileAdvancedTab from './MobileAdvancedTab.vue';
import MobileManageDriversTab from './MobileManageDriversTab.vue';
import ExportMenu from '../../components/ExportMenu.vue';
import ToolbarIcon from '../../components/ToolbarIcon.vue';
import MobilePaneDialog from './MobilePaneDialog.vue';
import MobileProjectsPane from './MobileProjectsPane.vue';
import ProjectNameDialog from '../../components/ProjectNameDialog.vue';
import OptionsModal from '../../components/OptionsModal.vue';
import CloudSyncBadge from '../../components/CloudSyncBadge.vue';
import CloudSyncDialog from '../../components/CloudSyncDialog.vue';
import {injectWinisdDifferencesModal} from '../../../hooks/WinisdDifferencesModal-hooks.js';
import {injectDiagnosticsModal} from '../../../hooks/DiagnosticsModal-hooks.js';
import { useMobileShell } from '../../../hooks/MobileShell-hooks.js';
import {provideCellScope} from '../../components/cellScope.js';
import {useApp} from '../../../logic/app.js';
import {useAnnouncementCenter} from '../../../hooks/Announcements-hooks.js';
import {injectFeedbackDialog} from '../../../hooks/FeedbackDialog-hooks.js';
import {OpenableFiles} from '../../../fileFormat.js';
import {inputChecked} from '../../../logic/domEvents.js';
import {APP_UPDATE_TEXT, NO_PROJECT_OPEN, PROJECT_LIST_TEXT, PhoneHeaderSizes} from '@openisd/design/fields';
import {phoneClassicFieldVars} from './phoneClassicFieldVars.js';

/** The header's sizes (44 px controls, 14 px project name on two lines) as CSS variables. */
const headerVars = Object.fromEntries(PhoneHeaderSizes.CLASSIC.cssVars());
defineProps<{modernAvailable?:boolean}>();
defineEmits<{modern:[]}>();
const {
  projectOpen, destination, fileInput, openImportedFile, openNewProject, switchToDesktop, useAutomaticSkin, skinIsAutomatic,
  menuOpen, toggleMenu, closeMenu, exportProjectsArchive, openFromDisk, isModified, saveProject, saveAllProjects, anyUnsaved,
  flashMessage, dismissFlash, updateBannerVisible, reloadForUpdate, dismissUpdateBanner, dismissReconnect, revertProject, projectTitle,
  renameDraft, openRenameProject, closeRenameProject, applyProjectName,
  browseDrivers, optionsOpen, openOptions, about, aboutLabel, goToProject, goToAdvanced, pane, closePane, viewportHeightPx, viewportTopPx, keyboardUp, sheetTyping, fieldTyping, finishFieldEditing, graphSheetOpen, bannersHeld, pinSpacePx, onContentScroll,
  contentEl, canScrollUp, canScrollDown,
  problemBar, noteDestinations, chartView,
  username, appVersion, projectsPaneOpen, openProjectsPane, closeProjectsPane, projectRows, openProjectRows, selectOpenProject, closeOpenProject, shownProjects, projectsFooter, searchOffered, projectQuery, projectOrder, projectScope, projectOrders, storeLabel, chooseProject,
  setProjectTraceVisible, cycleProjectColour, closeProjectRow, duplicateProjectRow, exportProjectRow, renameProjectRow, resolveProjectRow,
  binRows, binTotal, binOpen, binLabel, moveToBin, restoreFromBin, deleteForever, emptyBin,
  cloudEnabled, cloudSyncDisplay, handleSyncTap, onSyncPointerDown, onSyncPointerUp, onSyncPointerCancel,
  openCloudSync, reconnectCloud, openConflictNotice, turnOnHint, dismissHint, connectCloud, syncNowCloud,
  disconnectCloud, openConflict,
} = useMobileShell();
// The project announces its own writes (`projectChanged`), so a UIField has nothing to add.
const { projectChanged } = useApp().appState;
provideCellScope({ revision: projectChanged, written: () => {} });
const winisdDifferences = injectWinisdDifferencesModal();
const announcements = useAnnouncementCenter();
const feedback = injectFeedbackDialog();
const diagnostics = injectDiagnosticsModal();
</script>

<template>
  <div class="mobile-root" :style="[phoneClassicFieldVars, { height: viewportHeightPx ? viewportHeightPx + 'px' : undefined, top: viewportTopPx + 'px', marginBottom: viewportTopPx + 'px' }]" :class="{ 'mob-sheet-typing': sheetTyping, 'mob-keyboard-up': keyboardUp }">
    <input ref="fileInput" type="file" :accept="OpenableFiles.ACCEPT" style="display:none" @change="openImportedFile">

    <!-- No top bar over the Graph destination — it's deliberately full-screen (see
         MobileChartView.vue); the hamburger stays reachable from the other three tabs,
         and with no project open. -->
    <div v-if="!projectOpen || destination !== 'graph'" v-show="!fieldTyping" class="mob-topbar" :class="{ 'mob-shadow-below': canScrollUp }" :style="headerVars">
      <button type="button" class="mob-hamburger" title="Menu" aria-label="Menu" @click.stop="toggleMenu">
        <span></span><span></span><span></span>
      </button>
      <button v-if="modernAvailable" type="button" class="mob-brand mob-brand-button" aria-label="OpenISD menu" @click.stop="toggleMenu">
        <img :src="'./icon.svg'" alt="">
        <span>OpenISD</span>
      </button>
      <div v-else class="mob-brand">
        <img src="/icon.svg" alt="" aria-hidden="true">
        <span>OpenISD</span>
      </div>
      <button v-if="projectTitle" type="button" class="mob-project-title" :title="projectTitle" aria-haspopup="dialog" @click="openRenameProject"><span class="mob-project-title-text">{{ projectTitle }}</span></button>
      <CloudSyncBadge
        v-if="cloudEnabled"
        class="mob-header-sync"
        :display="cloudSyncDisplay"
        @tap="handleSyncTap"
        @pointerdown="onSyncPointerDown"
        @pointerup="onSyncPointerUp"
        @pointercancel="onSyncPointerCancel"
      />
      <MobileSaveButton v-if="projectOpen" />
    </div>

    <MobileKeyStrip v-if="projectOpen && destination !== 'graph'" v-show="!fieldTyping" />

    <div v-if="!projectOpen" class="mob-empty">
      <button v-if="modernAvailable" type="button" class="mob-empty-brand mob-brand-button" aria-label="OpenISD menu" @click.stop="toggleMenu">
        <img :src="'./icon.svg'" alt="">
        <span>OpenISD</span>
      </button>
      <div v-else class="mob-empty-brand">
        <img src="/icon.svg" alt="" aria-hidden="true">
        <span>OpenISD</span>
      </div>
      <p class="mob-empty-title">{{ NO_PROJECT_OPEN }}</p>
      <!-- Same three actions, words and icons as desktop's empty chart (OriginalShell.vue). -->
      <button type="button" class="mob-cta" @click="openNewProject"><ToolbarIcon name="new" /> <span>New project</span></button>
      <button type="button" class="mob-cta mob-cta-secondary" @click="openProjectsPane"><ToolbarIcon name="open" /> <span>Open project</span></button>
      <button type="button" class="mob-cta mob-cta-secondary" @click="fileInput?.click()"><ToolbarIcon name="import" /> <span>Import project</span></button>
      <button type="button" class="mob-link" @click="switchToDesktop">Switch to Desktop view</button>
      <button v-if="!skinIsAutomatic" type="button" class="mob-link" @click="useAutomaticSkin">Automatic view</button>
    </div>

    <template v-else>
      <main ref="contentEl" class="mob-content" :class="{ 'mob-content-fixed': destination === 'graph' }" @scroll="onContentScroll">
        <MobileChartView v-if="destination === 'graph'" ref="chartView" @menu="toggleMenu" @sheet-open="open => graphSheetOpen = open" />
        <MobileBoxTab v-else-if="destination === 'box'" />
        <MobileDriverTab v-else-if="destination === 'driver'" />
        <MobileSignalTab v-else-if="destination === 'signal'" />
        <MobileFiltersTab v-else-if="destination === 'filters'" />
        <div v-if="destination !== 'graph' && pinSpacePx > 0" class="mob-pin-space" :style="{ height: pinSpacePx + 'px' }" aria-hidden="true"></div>
      </main>
      <MobilePaneDialog v-if="pane === 'project'" title="Project" @close="closePane">
        <MobileProjectTab />
        <template #above-footer><ProblemBar :bar="problemBar" list-problems phone /></template>
      </MobilePaneDialog>
      <MobilePaneDialog v-else-if="pane === 'advanced'" title="Advanced" @close="closePane">
        <MobileAdvancedTab />
        <template #above-footer><ProblemBar :bar="problemBar" list-problems phone /></template>
      </MobilePaneDialog>
      <!-- A Graph sheet is open: the banners wait until it closes (QO427). -->
      <template v-if="!bannersHeld && !fieldTyping">
      <div v-if="flashMessage" class="mob-update-banner mob-flash-banner" data-testid="flash-strip">
        <span :key="flashMessage" class="flash-message" role="status" tabindex="0">{{ flashMessage }}</span>
        <button type="button" class="flash-dismiss" aria-label="Dismiss message" title="Dismiss message" @click="dismissFlash"></button>
      </div>
      <div v-else-if="updateBannerVisible" class="mob-update-banner" role="status" data-testid="update-strip">
        <span>{{ APP_UPDATE_TEXT.offer }}</span>
        <button type="button" class="mob-update-reload" data-testid="update-reload" @click="reloadForUpdate">{{ APP_UPDATE_TEXT.reload }}</button>
        <button type="button" class="mob-update-later" data-testid="update-later" @click="dismissUpdateBanner">{{ APP_UPDATE_TEXT.later }}</button>
      </div>
      <div v-else-if="cloudEnabled && cloudSyncDisplay.strip !== null" class="mob-update-banner mob-reconnect-banner" role="status" data-testid="reconnect-strip">
        <span>{{ cloudSyncDisplay.strip.text }}</span>
        <button type="button" class="mob-update-reload" @click="reconnectCloud">{{ cloudSyncDisplay.strip.button }}</button>
        <button type="button" class="mob-update-later" data-testid="reconnect-later" @click="dismissReconnect">{{ cloudSyncDisplay.strip.dismiss }}</button>
      </div>
      <div v-else-if="cloudEnabled && cloudSyncDisplay.conflictNotice !== null" class="mob-update-banner mob-conflict-banner" role="status">
        <span>{{ cloudSyncDisplay.conflictNotice.text }}</span>
        <button type="button" class="mob-update-reload" @click="openConflictNotice">{{ cloudSyncDisplay.conflictNotice.button }}</button>
      </div>
      <div v-else-if="cloudEnabled && cloudSyncDisplay.hint !== null" class="mob-update-banner mob-hint-banner" role="status">
        <span>{{ cloudSyncDisplay.hint.text }}</span>
        <button type="button" class="mob-update-reload" @click="turnOnHint">{{ cloudSyncDisplay.hint.yes }}</button>
        <button type="button" class="mob-update-later" :aria-label="cloudSyncDisplay.hint.no" :title="cloudSyncDisplay.hint.no" @click="dismissHint">&#10005;</button>
      </div>
      </template>
      <!-- Problem navigation stays directly above the tab bar. -->
      <ProblemBar v-if="pane === null && problemBar.shown.value && !fieldTyping" :bar="problemBar" list-problems phone />
      <component :is="problemBar.note.value.go ? 'button' : 'div'" v-else-if="pane === null && problemBar.note.value && !sheetTyping && !fieldTyping" class="mob-bar-note"
                 :type="problemBar.note.value.go ? 'button' : undefined" @click="problemBar.note.value.go?.()">{{ problemBar.note.value.text }}</component>
      <MobileTabBar v-show="!sheetTyping && !fieldTyping" v-model="destination" :shadow-above="canScrollDown" :noted="noteDestinations" />
      <footer v-if="fieldTyping" class="mob-field-edit-footer">
        <button type="button" class="mob-btn mob-btn-primary" @pointerdown.prevent @click="finishFieldEditing">Done</button>
      </footer>

    </template>

    <!-- App-level: reachable with no project open too. -->
    <MobilePaneDialog v-if="pane === 'drivers'" title="Manage drivers" @close="closePane">
      <MobileManageDriversTab @chosen="destination = 'driver'; closePane()" />
    </MobilePaneDialog>
    <MobilePaneDialog v-else-if="pane === 'cloudSync'" :title="cloudSyncDisplay.dialog.title" @close="closePane">
      <div class="mob-cloud-dialog-body">
        <CloudSyncDialog
          :model="cloudSyncDisplay.dialog"
          @connect="connectCloud"
          @syncNow="syncNowCloud"
          @reconnect="reconnectCloud"
          @disconnect="disconnectCloud"
          @openConflict="openConflict"
        />
      </div>
    </MobilePaneDialog>

    <div v-if="menuOpen" class="mob-menu-overlay" @click="closeMenu">
      <div class="mob-menu" @click.stop>
        <div class="mob-menu-brand">
          <img :src="modernAvailable ? './icon.svg' : '/icon.svg'" alt="" aria-hidden="true">
          <div class="mob-menu-brand-text">
            <span class="mob-menu-brand-line">
              <span class="mob-menu-brand-name">OpenISD</span>
              <span v-if="appVersion" class="mob-menu-version" data-testid="app-version">{{ appVersion }}</span>
            </span>
            <span v-if="username" class="mob-menu-username">{{ username }}</span>
          </div>
        </div>
        <button v-if="modernAvailable" type="button" class="mob-menu-item mob-switch-skin" @click="closeMenu(); $emit('modern')">Switch to Modern</button>
        <!-- The open projects, one tap away: show on the graphs, colour, switch to, close. -->
        <section v-if="projectOpen" class="mob-menu-section" aria-labelledby="mob-menu-head-open">
          <div id="mob-menu-head-open" class="mob-menu-section-head">Open projects</div>
          <div v-for="row in openProjectRows" :key="row.key" class="mob-open-project" :class="{ focused: row.open.kind === 'open' && row.open.active }">
            <template v-if="row.open.kind === 'open'">
              <label class="mob-open-project-show-wrap">
                <input type="checkbox" class="mob-open-project-show" :checked="row.open.shown" :disabled="row.traceLocked"
                       :aria-label="'Show ' + row.name + ' on the graphs'" :title="row.traceLocked ? PROJECT_LIST_TEXT.TRACE_ALWAYS_SHOWN_TITLE : 'Show/hide this project\'s trace on the graphs'"
                       @change="setProjectTraceVisible(row, inputChecked($event))">
              </label>
              <button type="button" class="mob-open-project-colour-wrap" :aria-label="'Change the colour of ' + row.name" title="Tap to change this project's curve colour"
                      @click="cycleProjectColour(row)"><span class="mob-open-project-colour" :style="{ background: row.open.colour ?? undefined }"></span></button>
              <button type="button" class="mob-open-project-name" :title="row.name" @click="selectOpenProject(row)">
                <span v-if="row.open.unsaved" class="mob-open-project-dot" title="Unsaved changes"></span><span class="mob-open-project-name-text">{{ row.name }}</span>
              </button>
            </template>
            <button type="button" class="mob-open-project-close" :aria-label="'Close ' + row.name" @click="closeOpenProject(row)">&#10005;</button>
          </div>
        </section>
        <!-- Project: what changes or files the open projects. App: the app and its library. -->
        <section class="mob-menu-section" aria-labelledby="mob-menu-head-project">
          <div id="mob-menu-head-project" class="mob-menu-section-head">Project</div>
          <button type="button" class="mob-menu-item" @click="openProjectsPane">Projects</button>
          <button type="button" class="mob-menu-item" @click="openNewProject">New project</button>
          <button type="button" class="mob-menu-item" :class="{ gap: projectOpen }" @click="openFromDisk">Open a file</button>
          <!-- Project-level items: only with a project open. -->
          <template v-if="projectOpen">
            <button type="button" class="mob-menu-item" :class="{ dirty: isModified }" @click="saveProject(); closeMenu()">Save</button>
            <button type="button" class="mob-menu-item" :class="{ dirty: anyUnsaved }" :disabled="!anyUnsaved" @click="saveAllProjects(); closeMenu()">Save all</button>
            <ExportMenu class="mob-menu-item mob-menu-export" @chosen="closeMenu">Save As / Export</ExportMenu>
            <button type="button" class="mob-menu-item gap" :disabled="!isModified" @click="revertProject">Revert unsaved changes</button>
            <button type="button" class="mob-menu-item" @click="goToProject">Project details</button>
            <button type="button" class="mob-menu-item" @click="goToAdvanced">Advanced<span v-if="problemBar.noteAreas.value.has('advanced')" class="mob-menu-note-dot" role="img" aria-label="has notes"></span></button>
          </template>
        </section>
        <section class="mob-menu-section" aria-labelledby="mob-menu-head-app">
          <div id="mob-menu-head-app" class="mob-menu-section-head">App</div>
          <button type="button" class="mob-menu-item" @click="browseDrivers">Manage Drivers</button>
          <button type="button" class="mob-menu-item" @click="openOptions">Options</button>
          <button v-if="cloudEnabled" type="button" class="mob-menu-item mob-menu-cloud" @click="openCloudSync">
            <span>{{ cloudSyncDisplay.dialog.title }}</span>
            <span class="mob-menu-cloud-status">
              <span>{{ cloudSyncDisplay.shortText }}</span>
              <ToolbarIcon :name="cloudSyncDisplay.glyph" />
            </span>
          </button>
          <button type="button" class="mob-menu-item" @click="winisdDifferences.show(); closeMenu()">OpenISD and WinISD differences</button>
          <button type="button" class="mob-menu-item" @click="diagnostics.show(); closeMenu()">Diagnostics</button>
          <button type="button" class="mob-menu-item" @click="about(); closeMenu()">{{ aboutLabel }}</button>
          <button type="button" class="mob-menu-item" @click="announcements.showList(); closeMenu()">Announcements</button>
          <button type="button" class="mob-menu-item" data-testid="menu-send-feedback" @click="feedback.show(); closeMenu()">{{ feedback.texts.menuLabel }}</button>
          <button type="button" class="mob-menu-item" @click="switchToDesktop">Switch to Desktop view</button>
          <button v-if="!skinIsAutomatic" type="button" class="mob-menu-item" @click="useAutomaticSkin">Automatic view</button>
        </section>
      </div>
    </div>

    <!-- Full-screen Projects pane: lists every project, saved or open. -->
    <MobileProjectsPane
      v-if="projectsPaneOpen"
      v-model:query="projectQuery"
      v-model:order="projectOrder"
      v-model:scope="projectScope"
      v-model:binOpen="binOpen"
      :project-rows="projectRows"
      :shown-projects="shownProjects"
      :projects-footer="projectsFooter"
      :search-offered="searchOffered"
      :project-orders="projectOrders"
      :bin-rows="binRows"
      :bin-total="binTotal"
      :bin-label="binLabel"
      :store-label="storeLabel"
      :choose-project="chooseProject"
      :set-project-trace-visible="setProjectTraceVisible"
      :cycle-project-colour="cycleProjectColour"
      :close-project-row="closeProjectRow"
      :duplicate-project-row="duplicateProjectRow"
      :export-project-row="exportProjectRow"
      :rename-project-row="renameProjectRow"
      :resolve-project-row="resolveProjectRow"
      :move-to-bin="moveToBin"
      :restore-from-bin="restoreFromBin"
      :delete-forever="deleteForever"
      :empty-bin="emptyBin"
      :export-projects-archive="exportProjectsArchive"
      :open-new-project="openNewProject"
      :open-from-disk="openFromDisk"
      @close="closeProjectsPane"
    />

    <ProjectNameDialog
      v-if="renameDraft"
      :name="renameDraft.name"
      :suggestion="renameDraft.suggestion"
      :style="{ '--rename-viewport-height': viewportHeightPx ? viewportHeightPx + 'px' : undefined,
                '--rename-viewport-top': viewportTopPx + 'px' }"
      @rename="applyProjectName"
      @cancel="closeRenameProject"
    />

    <OptionsModal v-if="optionsOpen" class="mob-options" @close="optionsOpen = false" />
  </div>
</template>

<style scoped>
/* Advanced holds notes: a small amber dot after its name in the menu, never a number. */
.mob-menu-note-dot { display: inline-block; width: 7px; height: 7px; margin-left: 6px; border-radius: 50%; background: #d68a00; vertical-align: middle; }
/* A note with no box of its own, said quietly above the tab bar. */
.mob-bar-note {
  flex: none; margin: 0; padding: 4px 12px; border: 0; border-top: 1px solid var(--line); border-radius: 0;
  background: var(--panel2); color: #6b4e00; font: inherit; font-size: 12px; line-height: 1.3; text-align: left;
}
button.mob-bar-note { min-height: 44px; text-decoration: underline; cursor: pointer; }
/* Re-declares the shared tokens, exactly as `.original-root` does in style.css, so the two
   skins can diverge later without one silently inheriting the other's values. The provenance
   colours (--good/--acc/--bad/--acc2) stay byte-identical to :root — that's what keeps the
   Entered/Calculated/Not-available legend meaning the same thing in both skins.
   Instrument-panel palette (brushed-aluminium grey-green, not paper-cream): --m-bg is the
   panel body a phone user holds, --m-panel the raised control-row surface. */
.mobile-root {
  --bg: #EEF1F0; --panel: #F9FAF9; --panel2: #E3E8E6; --line: #C7CDCB;
  --fg: #1B2120; --mut: #59635F; --acc: #1868d1; --acc2: #b8790f; --good: #1b7d1b; --bad: #b02a2a;
  /* Chart readout popup (GraphPanel's .gread) — without this it falls back to style.css's
     dark default, rendered with the near-black --fg text above: an invisible "black box". */
  --readout-bg: rgba(248, 250, 252, 0.92);
  /* A hard cap (height), not a floor (min-height): with min-height, any tab whose content is
     taller than the screen made the WHOLE page grow and scroll together, carrying the tab bar
     off the bottom with it. Capping the root's height forces .mob-content's flex:1 + its own
     overflow-y:auto to actually contain that scrolling, so the topbar and tab bar stay pinned.
     100vh on a real phone browser is also often taller than what's actually visible (it doesn't
     shrink for the address bar) — 100dvh tracks the visible viewport; vh is the fallback for
     browsers that don't support dvh. */
  height: 100vh;
  height: 100dvh;
  /* Width/centering for the phone-pane look, and the fixed-position containing block for every
     overlay app-wide, both live on App.vue's .app-root-mobile (a common ancestor of this AND
     every modal/wizard, which this element alone is not). This element only needs its own
     height (above) and position:relative, for ITS OWN .mob-menu-overlay drawer below. */
  position: relative;
  display: flex;
  flex-direction: column;
  background: var(--bg);
  color: var(--fg);
  font: 15px/1.5 var(--font-ui);
  font-variant-numeric: tabular-nums;
}
/* Typing in a Graph sheet's box with the keyboard up (MobileShell-hooks sheetTyping): the rows get the
   height. The legend and each chart's band go; the chart keeps a short strip to watch the curve move. */
.mobile-root.mob-sheet-typing :deep(.mob-chart-legend),
.mobile-root.mob-sheet-typing :deep(.mob-chart-cell .mob-band) { display: none; }
.mobile-root.mob-sheet-typing :deep(.mob-chart-stack) { min-height: var(--gp-typing-chart-min); }
/* QO427 (b), the Auto Y / Close bar goes too; the keyboard's Done key closes the keyboard
   (logic/enterClosesKeyboard.ts) and the bar returns with it. */
.mobile-root.mob-sheet-typing :deep(.mob-sheet-foot) { display: none; }
/* ...and the height that bar frees goes to the chart, not to more rows: the sheet's cap
   shrinks by the bar, and the chart's least height above grows by it (ChartPageSizes). */
.mobile-root.mob-sheet-typing :deep(.mob-sheet) { max-height: calc(var(--gp-sheet-max) - var(--gp-sheet-foot-h)); }
.mob-field-edit-footer {
  flex: none;
  display: flex;
  justify-content: flex-end;
  padding: 4px 10px;
  border-top: 1px solid var(--line);
  background: var(--panel);
}
.mob-field-edit-footer button { min-width: 88px; min-height: 44px; }
.mob-content {
  flex: 1;
  /* display:flex here too (not just flex:1) so a full-screen child (the Graph destination) can
     use flex:1 itself to fill this exactly — a block child's height:100% does not reliably
     resolve against a flex ITEM's own implicit height, only against an explicit flex container. */
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  padding-bottom: 4px;
}
.mob-content.mob-content-fixed {
  overflow: hidden;
  padding-bottom: 0;
}
/* Every direct child here is a mounted tab's ROOT (`.mob-panel` blocks, `.mob-hint` paragraphs,
   …) — a flex ITEM with the column-flex default `flex-shrink: 1`. Any `.mob-panel` also sets
   `overflow: hidden`, and a flex item with overflow other than visible gets an automatic MINIMUM
   size of 0 (flexbox spec) — so once a tall tab's content exceeds this container, the shrink
   algorithm was silently squashing every panel down to fit and clipping its content, rather than
   letting `.mob-content` overflow so `overflow-y: auto` above could actually scroll (the bug:
   "Environment view truncated instead of scrolling", 2026-09-29 — the Advanced tab was simply
   the first one tall enough to expose it; Box and Enclosure were clipped too). `:deep()` because
   these roots belong to child components, not this one. */
.mob-content > :deep(*) {
  flex-shrink: 0;
}
.mob-topbar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  padding: var(--mob-header-pad-y) 10px;
  background: var(--panel);
  border-bottom: 1px solid var(--line);
}
.mob-topbar.mob-shadow-below {
  box-shadow: 0 4px 6px -4px rgba(0, 0, 0, 0.3);
}
.mob-hamburger {
  width: var(--mob-header-control);
  height: var(--mob-header-control);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  background: none;
  border: none;
  cursor: pointer;
}
.mob-brand-button { background:none; color:inherit; border:0; padding:0; cursor:pointer; }
.mob-menu-item.mob-switch-skin { min-height:44px; color:var(--acc2); font-weight:600; }
.mob-brand { display: flex; align-items: center; gap: 8px; margin-left: 4px; min-width: 0; white-space: nowrap; font-weight: 600; font-size: 17px; }
.mob-brand img { width: 24px; height: 24px; display: block; }
/* The focused project's name: takes the rest of the bar and wraps to three lines (ellipsis only past three). */
.mob-project-title {
  all: unset;
  box-sizing: border-box;
  flex: 1; min-width: 0; margin-left: 12px; text-align: right;
  max-height: var(--mob-header-control);
  font-size: var(--mob-header-title-px); line-height: var(--mob-header-title-lh); overflow-wrap: anywhere;
  overflow: hidden;
  cursor: pointer;
  color: inherit;
}
/* The clamp sits on the text inside the button: on the button itself it did not apply, and the fourth line was cut off bare. */
.mob-project-title-text {
  display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: var(--mob-header-title-lines); overflow: hidden;
  /* Room for the ellipsis: right-aligned, it would be drawn past the edge and cut off. */
  padding-right: 1em;
}
.mob-hamburger span { display: block; width: 20px; height: 2px; background: var(--fg); border-radius: 1px; }
.mob-header-sync {
  flex: none;
  width: var(--mob-header-control);
  height: var(--mob-header-control);
  margin-left: 6px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.mob-menu-overlay {
  /* absolute, not fixed: covers .mobile-root (its containing block — see .mobile-root's own
     position:relative) rather than the real browser window, so the drawer stays within the
     phone pane instead of spanning/sliding out from the actual (possibly much wider) window. */
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.25);
  z-index: 200;
}
.mob-menu {
  position: absolute;
  top: 0;
  left: 0;
  min-width: 240px;
  /* % of the phone pane, not vw: on a wide window the pane is narrower than the window, and an
     80vw drawer covered the whole pane, leaving no overlay to tap to close the menu. */
  max-width: 80%;
  background: var(--panel);
  border-right: 1px solid var(--line);
  box-shadow: 3px 0 12px rgba(0, 0, 0, 0.25);
  height: 100%;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  padding: 4px 0;
}
.mob-menu-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 18px 4px;
}
.mob-menu-brand img { width: 28px; height: 28px; display: block; flex-shrink: 0; }
.mob-menu-brand-text { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.mob-menu-brand-name { font-weight: 600; font-size: 17px; color: var(--fg); }
.mob-menu-brand-line { display: flex; align-items: baseline; gap: 8px; min-width: 0; }
.mob-menu-version { font-size: 12px; color: var(--mut); font-variant-numeric: tabular-nums; }
.mob-menu-username { font-size: 13px; color: var(--mut); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.mob-menu-item {
  all: unset;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  width: 100%;
  height: 31px;
  padding: 0 16px;
  border-bottom: 1px solid transparent;
  font: inherit;
  font-size: 15px;
  color: var(--fg);
  cursor: pointer;
}
/* The last row of a group carries the rule under it, as the accepted mock's .mi.gap. */
.mob-menu-item.gap { border-bottom-color: var(--line); }
.mob-menu-item:disabled { color: var(--mut); cursor: default; }
.mob-menu-item.dirty { color: var(--acc2); font-weight: 600; }
.mob-menu-cloud {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.mob-menu-cloud-status {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--mut);
  font-size: 13px;
}
/* .mob-menu-item's own padding lands on THIS element too (its class list includes both) — zero
   it here so the trigger button below isn't double-indented (12px+12px) relative to every plain
   `<button class="mob-menu-item">` sibling. */
.mob-menu-export { display: block; height: auto; padding: 0; border-bottom: none; }
.mob-menu-export :deep(.export-menu-trigger) {
  all: unset;
  box-sizing: border-box;
  width: 100%;
  height: 31px;
  display: block;
  padding: 0 16px;
  border-bottom: 1px solid var(--line);
  font: inherit;
  font-size: 15px;
  color: var(--fg);
  cursor: pointer;
}
.mob-menu-export:has(.export-menu-list) :deep(.export-menu-trigger) { border-bottom-color: transparent; }
.mob-menu-export :deep(.export-menu-trigger:disabled) { color: var(--mut); cursor: default; }
.mob-menu-export :deep(.export-menu-trigger) { display: flex; align-items: center; justify-content: space-between; }
.mob-menu-export :deep(.export-menu-trigger)::after { content: "▾"; color: var(--mut); }
.mob-menu-export:has(.export-menu-list) :deep(.export-menu-trigger)::after { content: "▴"; }
.mob-menu-export :deep(.export-menu-list) { position: static; box-shadow: none; border: none; border-radius: 0; margin-top: 0; padding: 0; }
.mob-menu-export :deep(.export-menu-list button) { display: flex; align-items: center; box-sizing: border-box; width: 100%; height: 31px; padding: 0 16px 0 26px; border-bottom: 1px solid transparent; font-size: 14px; }
.mob-menu-export :deep(.export-menu-list button:last-child) { border-bottom-color: var(--line); }
.mob-menu-section { border-top: 1px solid var(--line); padding: 0 0 2px; }
.mob-menu-section-head { height: 28px; display: flex; align-items: center; padding: 0 16px; background: #ececec; color: #333; font-size: 12px; font-weight: 600; letter-spacing: .5px; text-transform: uppercase; }
.mob-open-project { display: flex; align-items: center; min-height: 48px; }
.mob-open-project-show-wrap { flex: none; width: 48px; min-height: 48px; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.mob-open-project-show { width: 20px; height: 20px; margin: 0; }
.mob-open-project-colour-wrap { all: unset; box-sizing: border-box; flex: none; width: 40px; min-height: 48px; display: flex; align-items: center; justify-content: center; cursor: pointer; }
.mob-open-project-colour { width: 18px; height: 18px; border-radius: 4px; border: 1px solid var(--line); display: block; }
.mob-open-project.focused { background: var(--panel2); }
.mob-open-project-name {
  all: unset;
  box-sizing: border-box;
  flex: 1;
  min-width: 0;
  min-height: 48px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px 0 6px;
  font-size: 14px;
  color: var(--fg);
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.mob-open-project.focused .mob-open-project-name { font-weight: 600; }
/* A long name wraps onto more lines; the whole name always shows. */
.mob-open-project-name-text { flex: 0 1 auto; min-width: 0; display: block; padding: 6px 0; line-height: 1.25; white-space: normal; overflow-wrap: anywhere; }
.mob-open-project-dot { flex: none; width: 7px; height: 7px; border-radius: 50%; background: var(--acc2); }
.mob-open-project-close { all: unset; box-sizing: border-box; flex: none; min-width: 48px; min-height: 48px; display: flex; align-items: center; justify-content: center; font-size: 13px; color: var(--mut); cursor: pointer; }

.mob-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 24px;
  text-align: center;
}
.mob-empty-brand { display: flex; align-items: center; gap: 10px; font-weight: 600; font-size: 24px; }
.mob-empty-brand img { width: 40px; height: 40px; display: block; }
.mob-empty-title { font-size: 16px; color: var(--mut); margin: 0 0 8px; }
.mob-cta {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  width: 220px;
  padding: 12px 16px;
  border: 1px solid var(--acc);
  border-radius: 4px;
  background: var(--acc);
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}
.mob-cta-secondary {
  background: var(--panel);
  color: var(--acc);
}
.mob-link {
  margin-top: 12px;
  background: none;
  border: none;
  color: var(--mut);
  text-decoration: underline;
  font: inherit;
  cursor: pointer;
}

/* Bug: "options appears as an overlay popup and should be
   a regular pane". OptionsModal.vue is one monolithic file (no separable body the way
   DriverLibrary is for DriverBrowser) with desktop specs pinned to its own centred/fixed-width
   layout, so it stays untouched — this makes it fill the phone screen edge-to-edge and scroll
   as a single column instead, from here only. */
.mob-options :deep(.opt-overlay) {
  background: var(--bg);
  align-items: stretch;
  justify-content: stretch;
}
.mob-options :deep(.opt-modal) {
  width: 100%;
  max-width: none;
  max-height: none;
  height: 100%;
  border-radius: 0;
  border: none;
}
.mob-options :deep(.opt-env-grid),
.mob-options :deep(.opt-color-grid) {
  grid-template-columns: 1fr;
}
.mob-options :deep(.opt-body) {
  flex: 1;
}
.mob-update-banner { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: #e8f1fb; border-top: 1px solid #b8d4f8; color: #224466; font-size: 14px; }
.mob-update-banner span { flex: 1; }
.mob-flash-banner { flex: none; padding: 4px 8px 4px 14px; }
.mob-update-reload { min-height: 44px; padding: 0 16px; border: 1px solid var(--acc); border-radius: 4px; background: var(--acc); color: #fff; font: inherit; font-weight: 600; cursor: pointer; }
.mob-update-later { min-height: 44px; min-width: 44px; padding: 0 8px; border: none; background: none; color: #224466; font: inherit; cursor: pointer; }
.mob-cloud-dialog-body { padding: 16px; }
.mob-reconnect-banner {
  background: color-mix(in srgb, var(--acc2, #b8790f) 15%, var(--panel, #f9faf9));
  border-top-color: var(--acc2, #b8790f);
  color: color-mix(in srgb, var(--acc2, #b8790f) 60%, black);
}
.mob-reconnect-banner .mob-update-reload {
  background: var(--acc2, #b8790f);
  border-color: var(--acc2, #b8790f);
}
.mob-conflict-banner {
  background: color-mix(in srgb, var(--acc, #1868d1) 15%, var(--panel, #f9faf9));
  border-top-color: var(--acc, #1868d1);
  color: color-mix(in srgb, var(--acc, #1868d1) 60%, black);
}
.mob-hint-banner {
  background: var(--panel2, #e3e8e6);
  border-top-color: var(--line, #c7cdcb);
  color: var(--fg, #1b2120);
}
.mob-hint-banner .mob-update-later {
  color: var(--fg, #1b2120);
}
</style>
