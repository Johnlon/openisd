import {MOBILE_SURFACES,MobileSurfaceKind} from './mobileSurfaceManifest.js';
import type {MobileSurface} from './mobileSurfaceManifest.js';
import {DESKTOP_SURFACES,DesktopRoute} from './desktopSurfaceManifest.js';
import type {DesktopSurface} from './desktopSurfaceManifest.js';
/**
 * The one typed index of every view and popup, both skins. Step 1 of T739: every row of the two
 * older manifests is carried over as a baseline. Those two files stay the source of the extra
 * fields (route, root selector, parameters); this index imports them and adds skin, kind, reach
 * and the design decision.
 */
export enum ViewSkin {Phone='phone', Desktop='desktop', Both='both'}
export enum ViewKind {Page='page', Tab='tab', Dialog='dialog', Menu='menu', Sheet='sheet', Wizard='wizard', WarningPopup='warning-popup', ErrorPopup='error-popup', FieldNote='field-note', InlineExpansion='inline-expansion', Help='help', Browser='browser', System='system'}
export type ViewDecision =
  | {readonly kind:'baseline'}
  | {readonly kind:'ruling'; readonly by:string; readonly date:string; readonly ref:string};
export interface ViewEntry {
  readonly id:string;
  readonly skin:ViewSkin;
  readonly kind:ViewKind;
  readonly owner:string;
  readonly reach:string;
  readonly decision:ViewDecision;
}
const BASELINE:ViewDecision={kind:'baseline'};
function mobileKind(kind:MobileSurfaceKind):ViewKind {
  switch(kind){
    case MobileSurfaceKind.Page: return ViewKind.Page;
    case MobileSurfaceKind.Popup: return ViewKind.Dialog;
    case MobileSurfaceKind.Sheet: return ViewKind.Sheet;
    case MobileSurfaceKind.Menu: return ViewKind.Menu;
    case MobileSurfaceKind.Wizard: return ViewKind.Wizard;
    case MobileSurfaceKind.Help: return ViewKind.Help;
    case MobileSurfaceKind.System: return ViewKind.System;
  }
}
function desktopKind(route:DesktopRoute):ViewKind {
  switch(route){
    case DesktopRoute.Bin: case DesktopRoute.Projects: return ViewKind.Page;
    case DesktopRoute.Chart: case DesktopRoute.Box: case DesktopRoute.Enclosure: case DesktopRoute.Tab: case DesktopRoute.Filter: case DesktopRoute.WhatIf: return ViewKind.Tab;
    case DesktopRoute.ProjectActions: case DesktopRoute.InfoMenu: case DesktopRoute.ChartPicker: case DesktopRoute.ProjectExport: case DesktopRoute.DriverExport: return ViewKind.Menu;
    case DesktopRoute.Wizard: return ViewKind.Wizard;
    case DesktopRoute.EditorHelp: return ViewKind.Help;
    case DesktopRoute.DataQuality: return ViewKind.FieldNote;
    case DesktopRoute.Library: case DesktopRoute.Picker: case DesktopRoute.PRPicker: case DesktopRoute.DriverInfo: return ViewKind.Browser;
    case DesktopRoute.Cloud: case DesktopRoute.ChartData: case DesktopRoute.Losses: case DesktopRoute.Editor: case DesktopRoute.Options: case DesktopRoute.Info:
    case DesktopRoute.ProjectImport: case DesktopRoute.DriverImport: case DesktopRoute.DriverSave: case DesktopRoute.PREdit: case DesktopRoute.PRInfo: return ViewKind.Dialog;
  }
}
/** QO946.c117, c118: the passive radiator's Info and Edit, as the driver's, on both skins (T840). */
const PR_INFO_EDIT_RULING:ViewDecision={kind:'ruling',by:'owner',date:'2026-11-16',ref:'QO946.c117 (T840)'};
const PR_INFO_EDIT_VIEWS=new Set(['pr-edit','pr-info','desktop/enclosure/passive-radiator/edit','desktop/enclosure/passive-radiator/info']);
function decisionOf(id:string):ViewDecision {
  if (PR_INFO_EDIT_VIEWS.has(id)) return PR_INFO_EDIT_RULING;
  if (id==='desktop/settings/options/units-and-conventions') {
    return {kind:'ruling',by:'owner',date:'2026-12-12',ref:'TASK-4010'};
  }
  return BASELINE;
}
function fromMobile(surface:MobileSurface):ViewEntry {
  return {id:surface.id,skin:ViewSkin.Phone,kind:mobileKind(surface.kind),owner:surface.owner,reach:surface.instructions,decision:decisionOf(surface.id)};
}
function fromDesktop(surface:DesktopSurface):ViewEntry {
  return {id:surface.id,skin:ViewSkin.Desktop,kind:desktopKind(surface.route),owner:surface.owner,reach:surface.relationship,decision:decisionOf(surface.id)};
}
const RULED_STAYS:ViewDecision={kind:'ruling',by:'owner',date:'2026-11-08',ref:'T739'};
const SHELL='packages/ui/src/ui/shells/original/OriginalShell.vue',WIZARD='packages/ui/src/ui/shells/original/OriginalNewProject.vue',LIST='packages/ui/src/ui/shells/original/OriginalProjectList.vue';
function ruled(id:string,kind:ViewKind,owner:string,reach:string):ViewEntry {
  return {id,skin:ViewSkin.Desktop,kind,owner,reach,decision:RULED_STAYS};
}
const PH='packages/ui/src/ui/shells/mobile/';
function phoneRuled(id:string,kind:ViewKind,owner:string,reach:string):ViewEntry {
  return {id,skin:ViewSkin.Phone,kind,owner:PH+owner,reach,decision:RULED_STAYS};
}
const CMP='packages/ui/src/ui/components/';
function sharedRuled(id:string,kind:ViewKind,owner:string,reach:string):ViewEntry {
  return {id,skin:ViewSkin.Both,kind,owner,reach,decision:RULED_STAYS};
}
/** T739: warning and error popups, field notes and inline sections are views. Found by the source scan, absent from the older manifests. */
const RULED_VIEWS:readonly ViewEntry[]=[
  ruled('desktop/difference-cue',ViewKind.FieldNote,SHELL,'Click the ≠W Difference cue by a control, chart or filter editor: a popup says what WinISD does instead.'),
  ruled('desktop/projects/close-unsaved',ViewKind.WarningPopup,SHELL,'Close a project with unsaved changes: a dialog offers Save, Discard or Cancel.'),
  ruled('desktop/enclosure/sealed-alignment',ViewKind.Dialog,SHELL,'Box tab, closed box: press Alignment.'),
  ruled('desktop/enclosure/vented-alignment',ViewKind.Dialog,SHELL,'Box tab, vented box: press Alignment.'),
  ruled('desktop/enclosure/tuning-unreachable-warning',ViewKind.WarningPopup,SHELL,'Vented box whose target tuning cannot be reached: a red message appears under the field.'),
  ruled('desktop/enclosure/response-model-pending-notice',ViewKind.WarningPopup,SHELL,'Open a box type the engine does not model yet: a Response model pending notice shows on the Box tab; the chart area is grey and empty and the bottom bar says why.'),
  ruled('desktop/results/chart-unavailable-notice',ViewKind.ErrorPopup,SHELL,'Pick a chart the engine cannot draw: the graph shows This chart isn\'t available in the engine yet.'),
  ruled('desktop/help/tab-help-panel',ViewKind.Help,SHELL,'Press the ? button on the save rail, or a section help button: a help panel opens.'),
  ruled('desktop/cloud/update-strip',ViewKind.WarningPopup,SHELL,'A newer app version is available: a strip appears under the toolbar.'),
  ruled('desktop/cloud/reconnect-strip',ViewKind.WarningPopup,SHELL,'Cloud sync needs the user to reconnect: a strip appears under the toolbar.'),
  ruled('desktop/cloud/conflict-notice',ViewKind.WarningPopup,SHELL,'Cloud sync finds a conflicting project: a notice appears under the toolbar.'),
  ruled('desktop/cloud/hint',ViewKind.FieldNote,SHELL,'Cloud sync has a hint to show: a line appears under the toolbar.'),
  ruled('desktop/signal/generator',ViewKind.Page,SHELL,'Left panel under the project list: the Signal Generator switch and frequency box.'),
  ruled('desktop/projects/new/vented-volume-warning',ViewKind.WarningPopup,WIZARD,'New project, vented box, details step: enter a volume the alignment rejects.'),
  ruled('desktop/projects/new/vented-tuning-warning',ViewKind.WarningPopup,WIZARD,'New project, vented box, details step: enter a tuning the box cannot reach.'),
  ruled('desktop/projects/new/passive-radiator-pick-error',ViewKind.ErrorPopup,WIZARD,'New project, passive radiator, details step: pick a radiator that cannot be used.'),
  ruled('desktop/projects/trace-colour-picker',ViewKind.System,LIST,'Click a project colour swatch: the browser colour picker opens.'),
  phoneRuled('phone/difference-cue',ViewKind.FieldNote,'filters/PassFields.vue','Tap the ≠W Difference cue by a control or filter field: a popup says what WinISD does instead.'),
  phoneRuled('phone/response-model-pending-notice',ViewKind.WarningPopup,'MobileBoxTab.vue','Box page, pick a box type the engine does not model yet: a Response model pending notice appears.'),
  phoneRuled('phone/tuning-unreachable-warning',ViewKind.WarningPopup,'MobileEnclosureTab.vue','Box page, vented box whose target tuning cannot be reached: a red message appears under the field.'),
  phoneRuled('phone/filter-card-body',ViewKind.InlineExpansion,'MobileFilterCard.vue','Filters page: tap a filter card to open its fields inline.'),
  phoneRuled('phone/wizard-isobarik-note',ViewKind.FieldNote,'MobileNewProject.vue','New project, driver count step: choose isobarik placement and a caption says it is not modelled.'),
  phoneRuled('phone/wizard-vented-volume-warning',ViewKind.WarningPopup,'MobileNewProject.vue','New project, vented box, details step: enter a volume the alignment rejects.'),
  phoneRuled('phone/wizard-vented-tuning-warning',ViewKind.WarningPopup,'MobileNewProject.vue','New project, vented box, details step: enter a tuning the box cannot reach.'),
  phoneRuled('phone/wizard-passive-radiator-pick-error',ViewKind.ErrorPopup,'MobileNewProject.vue','New project, passive radiator, details step: pick a radiator that cannot be used.'),
  phoneRuled('phone/save-note',ViewKind.FieldNote,'MobileSaveButton.vue','Tap the Save button: a note hangs under it.'),
  {id:'phone/rename-project',skin:ViewSkin.Phone,kind:ViewKind.Dialog,owner:CMP+'ProjectNameDialog.vue',
    reach:'Tap the current project title in the phone header.',
    decision:{kind:'ruling',by:'owner',date:'2026-12-10',ref:'TASK-3966'}},
  phoneRuled('phone/flash-strip',ViewKind.FieldNote,'MobileShell.vue','The app has a short message to show: a strip appears above the tab bar.'),
  phoneRuled('phone/update-strip',ViewKind.WarningPopup,'MobileShell.vue','A newer app version is available: a strip with Reload and Later appears above the tab bar.'),
  phoneRuled('phone/cloud-reconnect-strip',ViewKind.WarningPopup,'MobileShell.vue','Cloud sync needs the user to reconnect: a strip appears above the tab bar.'),
  phoneRuled('phone/cloud-conflict-notice',ViewKind.WarningPopup,'MobileShell.vue','Cloud sync finds a conflicting project: a notice appears above the tab bar.'),
  phoneRuled('phone/cloud-hint',ViewKind.FieldNote,'MobileShell.vue','Cloud sync has a hint to show: a strip with a Yes button appears above the tab bar.'),
  sharedRuled('shared/field-catalogue',ViewKind.Page,'packages/ui/src/ui/components/FieldCatalogue.vue','Open the app with ?field-catalogue in the address: a page lists a sample of every field style.'),
  sharedRuled('shared/flash-message',ViewKind.FieldNote,CMP+'Flash.vue','The app has a short message to show: a strip appears (desktop skin).'),
  sharedRuled('shared/chart-readout',ViewKind.FieldNote,'packages/ui/src/ui/canvas.ts','Move over a chart, or drag across it: a read-out box shows the values, or the range, ripple, peak and trough.'),
  sharedRuled('shared/driver-delete-challenge-warning',ViewKind.WarningPopup,CMP+'DriverBrowser.vue','Driver browser, press delete on saved drivers before exporting: a red warning says deleting destroys the only copy.'),
  sharedRuled('shared/graph-blocked-message',ViewKind.ErrorPopup,CMP+'GraphPanel.vue','A chart cannot be drawn: its grey area lists every problem that stops it, one row each, and the bottom bar says the first.'),
  sharedRuled('shared/graph-context-menu',ViewKind.Menu,CMP+'GraphPanel.vue','Right-click a chart: a menu offers to place the marker, snap the cursor to peaks and troughs, and jump to roll-offs.'),
  sharedRuled('shared/store-gate',ViewKind.ErrorPopup,CMP+'StoreGate.vue','Start the app when saved data cannot be opened safely: a full-screen gate offers Restore, Open read-only and Export everything.'),
  sharedRuled('shared/winisd-difference-entry',ViewKind.InlineExpansion,CMP+'WinisdDifferencesModal.vue','OpenISD and WinISD differences dialog: tap an entry to unfold its WinISD and OpenISD text.'),
  sharedRuled('shared/about-page',ViewKind.Page,'packages/ui/about/index.html','Open /about/ in a browser: the static About OpenISD page.'),
  sharedRuled('shared/install-page',ViewKind.Page,'packages/ui/install/index.html','Open /install/ in a browser: the static Add OpenISD as an app page.'),
  sharedRuled('shared/options-error',ViewKind.ErrorPopup,CMP+'OptionsModal.vue','Options, type a value the app refuses (or a limit it rejects): a red message appears and Apply is blocked.'),
  sharedRuled('shared/storage-warning',ViewKind.WarningPopup,CMP+'StorageHistory.vue','Options, Your data, when storage may not persist or is nearly full: a warning line appears above the usage.'),
  sharedRuled('shared/storage-restore-picker',ViewKind.InlineExpansion,CMP+'StorageHistory.vue','Options, Your data, tap Restore on a backup row: its projects list opens inline, each with a Restore button.'),
  sharedRuled('shared/driver-editor-incomplete-warning',ViewKind.WarningPopup,CMP+'DriverEditorModal.vue','Driver editor with a missing brand or model, charts blocked, or disagreeing values: a warning strip lists why.'),
  sharedRuled('shared/driver-library-storage-note',ViewKind.WarningPopup,CMP+'DriverLibrary.vue','Driver list when browser storage is inaccessible: a note says saved drivers are unavailable.'),
  sharedRuled('shared/driver-library-broken-entry',ViewKind.WarningPopup,CMP+'DriverLibrary.vue','Driver list with a saved driver this version cannot read: a flagged row offers Export and Delete.'),
  sharedRuled('shared/feedback-dialog',ViewKind.Dialog,CMP+'FeedbackDialog.vue','Info menu, Send feedback (or the prompt after a save): one tap on a face sends the answer, then an optional comment box opens.'),
  sharedRuled('shared/driver-type-help',ViewKind.FieldNote,CMP+'DriverLibrary.vue','Driver list filters, press the ? by the types: a table explains the driver range classifications.'),
];
/** Basis: control change T763, Fable review 10 Nov 2026 (workspace docs/process/CONTROL_CHANGES.md), not a ruling by views the index listed for the phone only, though the desktop skin has them too. */
const DESKTOP_TWIN_RULING:ViewDecision={kind:'ruling',by:'basis: control change T763, Fable review 10 Nov (workspace docs/process/CONTROL_CHANGES.md)',date:'2026-11-10',ref:'T763'};
function desktopTwin(id:string,kind:ViewKind,owner:string,reach:string):ViewEntry {
  return {id,skin:ViewSkin.Desktop,kind,owner,reach,decision:DESKTOP_TWIN_RULING};
}
const APP='packages/ui/src/ui/App.vue';
const DESKTOP_TWINS:readonly ViewEntry[]=[
  desktopTwin('desktop/equation-inspector',ViewKind.Dialog,CMP+'EquationInspectorModal.vue','Driver editor, provenance inspection of a field: the equation inspector dialog opens.'),
  desktopTwin('desktop/confirmation',ViewKind.Dialog,CMP+'ConfirmDialog.vue','Perform an action that needs confirming: the shared confirmation dialog opens.'),
  desktopTwin('desktop/crash',ViewKind.ErrorPopup,CMP+'CrashScreen.vue','A captured runtime error opens the crash and report screen.'),
  desktopTwin('desktop/driver-rename',ViewKind.Dialog,CMP+'DriverEditorModal.vue','Driver editor, rename or copy an existing driver while saving: a rename box opens.'),
  desktopTwin('desktop/driver-identity-message',ViewKind.WarningPopup,CMP+'DriverEditorModal.vue','Driver editor, save a driver with an incomplete brand or model: a message says what is missing.'),
  desktopTwin('desktop/driver-disagreement-list',ViewKind.WarningPopup,CMP+'DriverEditorModal.vue','Driver editor with values that disagree: a list names the disagreements.'),
  desktopTwin('desktop/driver-search-filters',ViewKind.Browser,CMP+'DriverLibrary.vue','Driver picker or Manage Drivers: the search filters row (type, brand, ranges).'),
  desktopTwin('desktop/options-limits-help',ViewKind.Help,CMP+'OptionsModal.vue','Options, General, vented design limits: the explanation of the limits opens.'),
  desktopTwin('desktop/wizard-help',ViewKind.Help,WIZARD,'New project, any step, press Help: the step help opens.'),
  desktopTwin('desktop/wizard-placement-info',ViewKind.FieldNote,WIZARD,'New project, driver array step: the placement information shows.'),
  desktopTwin('desktop/wizard-ebp-info',ViewKind.FieldNote,WIZARD,'New project, enclosure step: the EBP information shows.'),
  desktopTwin('desktop/startup-failure',ViewKind.ErrorPopup,APP,'A bundle or module fails before the app starts: the loading failure screen shows.'),
  desktopTwin('desktop/storage-usage-warning',ViewKind.WarningPopup,APP,'Startup storage usage is high: a warning with a data download shows.'),
  desktopTwin('desktop/cross-tab-notice',ViewKind.WarningPopup,APP,'Another browser tab changes an open project: a notice says the project changed.'),
  desktopTwin('desktop/announcements-current',ViewKind.Dialog,CMP+'AnnouncementsModal.vue','Launch with a new announcement version: the current announcement opens.'),
  desktopTwin('desktop/diagnostic-repairs',ViewKind.Dialog,CMP+'DiagnosticsModal.vue','Diagnostics, run a repair action: the repair outcome shows.'),
  desktopTwin('desktop/cloud-confirm',ViewKind.Dialog,CMP+'CloudSyncDialog.vue','Cloud sync, conflict, choose an action: a confirmation shows.'),
];
/** The bottom bar while the project has an error: it replaced the problem count and its list (problem display v2). */
const PROBLEM_BAR: ViewEntry = {
  id: 'shared/problem-bar', skin: ViewSkin.Both, kind: ViewKind.ErrorPopup,
  owner: CMP + 'ProblemBar.vue', reach: 'Open a project that holds an error (a box volume left blank): the bottom bar turns red and is the error\'s sentence.',
  decision: {kind: 'ruling', by: 'problem display v2 design', date: '2026-12-02', ref: 'problem display v2'},
};
export const VIEW_INDEX:readonly ViewEntry[]=Object.freeze([...MOBILE_SURFACES.map(fromMobile),...DESKTOP_SURFACES.map(fromDesktop),...RULED_VIEWS,...DESKTOP_TWINS,PROBLEM_BAR]);
