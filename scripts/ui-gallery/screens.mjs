// The screen list. Each screen acts only as a user does: clicks, typing, Escape.
// act(page) throws when the control it needs is not there (reported as "not in this build").
// keep: true = the next screen continues from this one, so no reset between.

const T = { timeout: 4000 };
const clickText = (page, text, opts = {}) => page.getByText(text, { exact: true, ...opts }).locator('visible=true').first().click(T);
const clickBtn = (page, name) => page.getByRole('button', { name, exact: true }).first().click(T);

const DESKTOP = 'd';
const PHONE = 'p';
const BOTH = [DESKTOP, PHONE];

// Desktop toolbar icons carry no accessible name; reach them by their tooltip, which every build has.
const toolbar = (page, title) => page.getByTitle(title, { exact: true }).first().click(T);

async function openPhoneMenu(page) { await page.getByRole('button', { name: 'Menu', exact: true }).click(T); await page.waitForTimeout(400); }
async function phoneMenuItem(page, text) {
  await openPhoneMenu(page);
  await page.locator('.mob-menu-overlay').getByText(text, { exact: typeof text === 'string' }).locator('visible=true').first().click(T);
}
async function infoMenuItem(page, text) { await toolbar(page, 'Info'); await page.waitForTimeout(300); await clickText(page, text); }

async function startWizard(page) {
  if (page.viewportSize().width > 800) await clickBtn(page, 'New project');
  else await phoneMenuItem(page, 'New project');
  await page.locator(page.viewportSize().width > 800 ? '.overlay.open .modal-body' : '.mob-np-overlay').waitFor(T);
}
async function pickDriver(page) { await clickText(page, 'Accuton AS168-9-470'); await page.waitForTimeout(200); }
// The Driver tab's Edit button opens the driver editor; desktop labels it "✎ Edit", phone "Edit".
async function editDriver(page, tab) { await tab(page); await page.getByRole('button', { name: /^(✎ )?Edit$/ }).locator('visible=true').first().click(T); await page.waitForTimeout(600); }
async function next(page) {
  await clickBtn(page, page.viewportSize().width > 800 ? 'Next' : 'Next ▸');
  await page.waitForTimeout(500);
}

// Driver editor: the wheel goes where a user's finger or cursor is, the middle of the screen, which is
// the middle of the editor on both shells.
async function wheelEditor(page, dy) {
  const v = page.viewportSize();
  await page.mouse.move(v.width / 2, v.height / 2);
  await page.mouse.wheel(0, dy);
  await page.waitForTimeout(300);
}
const EDITOR_TOP = -6000;
const EDITOR_BOTTOM = 6000;
const editorTab = async (page, name, dy) => { await page.getByRole('button', { name, exact: true }).last().click(T); await wheelEditor(page, dy); };
// Opens the editor from the Driver tab, then lands on General (the editor opens on Parameters).
const openEditorGeneral = (tab) => async (page) => { await editDriver(page, tab); await editorTab(page, 'General', EDITOR_TOP); };
const desktopDriverTab = (q) => clickText(q, 'Driver');
const phoneDriverTab = (q) => clickBtn(q, 'Driver');
const openPhoneMore = (page) => page.getByRole('button', { name: /^More\s*▲$/ }).click(T);

// Manage drivers: pick a driver in the list, see its summary, then edit it from there.
async function previewDbDriver(page) {
  if (page.viewportSize().width > 800) await clickText(page, 'Accuton AS168-9-470');
  else await page.locator('.dl-name').filter({ hasText: /^Accuton AS168-9-470$/ }).click(T);
  await page.getByRole('button', { name: 'Edit', exact: true }).last().waitFor(T);
}
async function editFromDb(page) { await page.getByRole('button', { name: 'Edit', exact: true }).last().click(T); await page.getByRole('button', { name: 'General', exact: true }).waitFor(T); await page.waitForTimeout(400); }

// Desktop uses buttons; the phone options dialog exposes its tab strip with role=tab.
const optionsTab = (name) => async (page) => {
  await page.getByRole(page.viewportSize().width > 800 ? 'button' : 'tab', { name, exact: true }).click(T);
  await page.waitForTimeout(300);
};

const openDesktopOptions = async (p) => { await toolbar(p, 'Options'); await p.getByText('Plot Window').waitFor(T); };
const openPhoneOptions = (p) => phoneMenuItem(p, 'Options');

// The pop-up that says what was exported (a confirm dialog the user must press OK on).
const exportAllPopup = async (page) => { await page.getByRole('button', { name: /^Export all/ }).locator('visible=true').first().click(T); await page.getByRole('alertdialog').waitFor(T); };

const wheelDown = async (page) => wheelEditor(page, EDITOR_BOTTOM);

// A cue or a help link opens "OpenISD and WinISD differences".
const openDeviationCue = async (page) => { await page.getByRole('button', { name: /^Differs from WinISD/ }).locator('visible=true').first().click(T); await page.getByRole('dialog', { name: 'OpenISD and WinISD differences' }).waitFor(T); };
const openGroupHelp = async (page) => {
  if (page.viewportSize().width > 800) {
    await page.locator('.compat-help-link').first().click(T);
    await page.getByRole('dialog', { name: 'OpenISD and WinISD differences' }).waitFor(T);
  } else {
    await page.getByRole('button', { name: 'Help: Enable WinISD-style', exact: true }).click(T);
    await page.getByRole('dialog', { name: 'Help: Enable WinISD-style', exact: true }).waitFor(T);
  }
};

async function saveCurrentProject(page) {
  if (page.viewportSize().width > 800) await page.getByTitle('Save the project to browser storage', { exact: true }).click(T);
  else await page.locator('[data-testid="mob-save"]').click(T);
  await page.waitForTimeout(300);
}

// A vented project: the Box type is the first select that offers "Vented"; its tab then carries the box name.
async function makeVented(page) { await page.locator('select:visible').filter({ hasText: 'Vented' }).first().selectOption('Vented'); await page.waitForTimeout(800); }
const ENCLOSURE_TAB = /^(Vented|Enclosure)$/;
// Builds before the combined Box page have a bottom-bar tab for the box's vents; later ones show them on the Box page.
const clickIfPresent = async (p, name) => { const tab = p.getByRole('button', { name, exact: typeof name === 'string' }); if (await tab.count() > 0) await tab.first().click(T); };

export const SCREENS = [
  { key: 'welcome', label: 'First-run welcome (splash)', vp: BOTH, keep: true, covers: ['SplashModal', 'SplashContent'], act: async () => {} },
  { key: 'storage-popup', label: 'First screen with the storage popup', vp: BOTH, covers: ['ConfirmDialog'], act: async (page) => { await clickBtn(page, 'Start designing'); await page.getByRole('alertdialog').waitFor(T); } },
  // From here on the popup is closed, as a user does with its Close button.
  { key: 'empty', label: 'No project open (popup closed)', vp: BOTH, covers: ['OriginalShell', 'MobileShell', 'OriginalProjectList'], act: async (page) => {
      // A browser that keeps the data shows no popup, so there is nothing to close.
      const close = page.getByRole('alertdialog').getByRole('button', { name: 'Close', exact: true });
      if (await close.isVisible().catch(() => false)) await close.click(T);
      await page.waitForTimeout(300);
    } },
  { key: 'wizard-1', label: 'New project step 1', vp: BOTH, keep: true, covers: ['OriginalNewProject', 'MobileNewProject', 'DriverLibrary'], act: startWizard },
  { key: 'wizard-2', label: 'New project step 2', vp: BOTH, keep: true, covers: ['OriginalNewProject', 'MobileNewProject', 'BoxTypeDiagram'], act: async (page) => { await pickDriver(page); await next(page); } },
  { key: 'wizard-2-help', label: 'New project step 2, help sheet', vp: [PHONE], keep: true, covers: ['WizardHelpSheet'], act: async (p) => { await clickBtn(p, 'Help for this step'); await p.getByRole('dialog', { name: /^Help: / }).waitFor(T); } },
  { key: 'wizard-2-info', label: 'New project step 2, placement ⓘ card', vp: [PHONE], keep: true, covers: ['WizardInfoCard'], act: async (p) => { await clickBtn(p, 'Close help'); await clickBtn(p, 'About driver placement'); await p.getByRole('dialog').locator('visible=true').first().waitFor(T); } },
  { key: 'wizard-3', label: 'New project step 3', vp: BOTH, keep: true, covers: ['OriginalNewProject', 'MobileNewProject'], act: async (p) => { const close = p.locator('.mob-np-icard button'); if (await close.count() > 0) await close.first().click(T); await next(p); } },
  { key: 'wizard-4', label: 'New project step 4', vp: BOTH, keep: true, covers: ['OriginalNewProject', 'MobileNewProject'], act: next },
  { key: 'wizard-5', label: 'New project step 5', vp: BOTH, keep: true, covers: ['OriginalNewProject', 'MobileNewProject'], act: next },
  { key: 'project-box', label: 'Project, Box tab', vp: BOTH, covers: ['OriginalShell', 'MobileShell', 'MobileBoxTab', 'MobileTabBar', 'MobileSaveButton', 'OriginalProjectList', 'ProvenanceLegend', 'GraphPanel'], act: async (page) => {
      if (page.viewportSize().width > 800) {
        await page.getByPlaceholder(/Living-room/).fill('Audit', T);
        await page.getByRole('button', { name: 'Create', exact: true }).click(T);
      } else {
        await page.locator('#np-proj-name').fill('Audit', T);
        await page.getByRole('button', { name: 'Create Project', exact: true }).click(T);
      }
      await page.waitForTimeout(2500);
    } },
  // The box volume is left blank, so the charts cannot be drawn and the bottom bar says why; `reset` types it back.
  { key: 'problem-bar', label: 'Bottom bar with an error', vp: BOTH, covers: ['ProblemBar'], act: async (page) => {
    const volume = page.locator('#og-box-volume, #mob-box-volume').locator('visible=true').first();
    blankedVolume = await volume.inputValue();
    await volume.fill('', T);
    await volume.press('Tab');
    await page.locator('.problem-bar').locator('visible=true').first().waitFor(T);
  } },
  // desktop
  { key: 'tab-driver', label: 'Driver tab', vp: [DESKTOP], covers: ['OriginalShell'], act: (p) => clickText(p, 'Driver') },
  { key: 'tab-filters', label: 'Filters tab', vp: [DESKTOP], covers: ['OriginalFilters'], act: (p) => clickText(p, 'Filters') },
  { key: 'tab-signal', label: 'Signal tab', vp: [DESKTOP], covers: ['OriginalShell'], act: (p) => clickText(p, 'Signal') },
  { key: 'tab-advanced', label: 'Advanced tab', vp: [DESKTOP], covers: ['OriginalShell', 'AdvancedOptions'], act: (p) => clickText(p, 'Advanced') },
  { key: 'tab-project', label: 'Project tab', vp: [DESKTOP], covers: ['OriginalShell'], act: (p) => p.getByText('Project', { exact: true }).last().click(T) },
  { key: 'whatif', label: 'What-if panel', vp: [DESKTOP], covers: ['OriginalWhatIf'], act: async (p) => { await p.getByRole('button', { name: /What-if/ }).first().click(T); await p.waitForTimeout(600); } },
  { key: 'differences-help', label: 'Help link beside a compatibility group', vp: [DESKTOP], covers: ['CompatGroupHelpLink', 'WinisdDifferencesModal', 'ErrorSwitchGroup'], act: async (p) => { await clickText(p, 'Advanced'); await openGroupHelp(p); } },
  { key: 'desktop-section-help', label: 'Help panel from a section band ?', vp: [DESKTOP], covers: ['DesktopHelpPanel'], act: async (p) => { await clickText(p, 'Driver'); await p.locator('.tab-section.active').getByRole('button', { name: 'Help: Placement', exact: true }).click(T); await p.getByRole('dialog', { name: 'Help: Placement', exact: true }).waitFor(T); } },
  { key: 'differences-cue', label: 'Difference (≠W) popup', vp: [DESKTOP], covers: ['WinisdDeviationCue', 'WinisdDifferencesModal'], act: async (p) => { await clickText(p, 'Box'); await openDeviationCue(p); } },
  // The driver editor, every tab at the top and scrolled to the bottom (it opens on Parameters).
  { key: 'editor-general-top', label: 'Driver editor, General, top', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: openEditorGeneral(desktopDriverTab) },
  { key: 'editor-general-bottom', label: 'Driver editor, General, bottom', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-parameters-top', label: 'Driver editor, Parameters, top', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: (p) => editorTab(p, 'Parameters', EDITOR_TOP) },
  { key: 'editor-parameters-bottom', label: 'Driver editor, Parameters, bottom', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-advanced-top', label: 'Driver editor, Advanced, top', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: (p) => editorTab(p, 'Advanced', EDITOR_TOP) },
  { key: 'editor-advanced-bottom', label: 'Driver editor, Advanced, bottom', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-dimensions-top', label: 'Driver editor, Dimensions, top', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal', 'DriverDimensionsDiagram'], act: (p) => editorTab(p, 'Dimensions', EDITOR_TOP) },
  { key: 'editor-dimensions-bottom', label: 'Driver editor, Dimensions, bottom', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal', 'DriverDimensionsDiagram'], act: wheelDown },
  { key: 'editor-provenance-on', label: 'Driver editor, Inspect Provenance on', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: async (p) => { await editorTab(p, 'Parameters', EDITOR_TOP); await p.getByText('Inspect Provenance').click(T); } },
  { key: 'equation-inspector', label: 'Equation inspector (a field clicked)', vp: [DESKTOP], covers: ['EquationInspectorModal'], act: async (p) => { await p.getByText('Qts', { exact: true }).locator('visible=true').last().click(T); await p.locator('text=Provenance:').first().waitFor(T); } },
  { key: 'editor-export-format', label: 'Driver editor, choose file format', vp: [DESKTOP], keep: true, covers: ['DriverEditorModal'], act: async (p) => { await editDriver(p, desktopDriverTab); await p.getByRole('button', { name: 'Export', exact: true }).last().click(T); await p.getByRole('dialog', { name: 'Choose driver file format' }).waitFor(T); } },
  { key: 'save-to-library', label: 'Save to My Drivers dialog', vp: [DESKTOP], covers: ['SaveToLibraryDialog'], act: async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(300); await p.getByRole('button', { name: /^Copy to My Drivers/ }).last().click(T); await p.getByRole('dialog', { name: 'Save to My Drivers' }).waitFor(T); } },
  { key: 'driver-db', label: 'Driver database dialog', vp: [DESKTOP], keep: true, covers: ['DriverBrowser', 'DriverLibrary'], act: async (p) => { await toolbar(p, /^Manage Drivers/); await p.getByText('Driver database').waitFor(T); } },
  { key: 'driver-db-preview', label: 'Driver database, a driver picked', vp: [DESKTOP], keep: true, covers: ['DriverLibrary'], act: previewDbDriver },
  { key: 'driver-db-editor', label: 'Driver editor opened from Manage drivers', vp: [DESKTOP], covers: ['DriverLibrary', 'DriverEditorModal'], act: editFromDb },
  { key: 'driver-db-type-help', label: 'Driver database, how types are classified', vp: [DESKTOP], covers: ['DriverLibrary'], act: async (p) => { await toolbar(p, /^Manage Drivers/); await p.getByText('Driver database').waitFor(T); await p.getByTitle('How are driver types classified?').click(T); await p.waitForTimeout(300); } },
  { key: 'options', label: 'Options dialog, General', vp: [DESKTOP], keep: true, covers: ['OptionsModal'], act: openDesktopOptions },
  { key: 'options-plot', label: 'Options dialog, Plot Window', vp: [DESKTOP], keep: true, covers: ['OptionsModal'], act: optionsTab('Plot Window') },
  { key: 'options-data', label: 'Options dialog, Your data', vp: [DESKTOP], covers: ['OptionsModal', 'StorageHistory'], act: optionsTab('Your data') },
  { key: 'confirm-dialog', label: 'Confirm dialog (what was exported)', vp: [DESKTOP], covers: ['ConfirmDialog'], act: exportAllPopup },
  { key: 'chart-data', label: 'Chart data dialog', vp: [DESKTOP], covers: ['ChartDataDialog'], act: async (p) => { await p.getByRole('button', { name: 'Data', exact: true }).first().click(T); await p.getByRole('dialog').waitFor(T); } },
  { key: 'export-menu', label: 'Save As / Export menu', vp: [DESKTOP], covers: ['ExportMenu'], act: async (p) => { await p.getByTitle(/^Save As \/ Export/).last().click(T); await p.getByText('Share Link to Project (http:)').waitFor(T); } },
  { key: 'cloud-sync', label: 'Cloud sync dialog', vp: [DESKTOP], covers: ['CloudSyncDialog', 'CloudSyncBadge'], act: (p) => infoMenuItem(p, 'Cloud sync…') },
  { key: 'info-menu', label: 'Info menu', vp: [DESKTOP], covers: ['OriginalShell'], act: async (p) => { await toolbar(p, 'Info'); await p.getByText('About OpenISD').waitFor(T); } },
  { key: 'about', label: 'About (splash on demand)', vp: [DESKTOP], covers: ['SplashModal'], act: (p) => infoMenuItem(p, 'About OpenISD') },
  { key: 'differences', label: 'OpenISD and WinISD differences', vp: [DESKTOP], covers: ['WinisdDifferencesModal'], act: (p) => infoMenuItem(p, 'OpenISD and WinISD differences') },
  { key: 'diagnostics', label: 'Diagnostics', vp: [DESKTOP], covers: ['DiagnosticsModal'], act: (p) => infoMenuItem(p, 'Diagnostics') },
  { key: 'announcements', label: 'Announcements archive', vp: BOTH, covers: ['AnnouncementsModal'], act: async (p) => {
      if (p.viewportSize().width > 800) await infoMenuItem(p, 'Announcements');
      else await phoneMenuItem(p, 'Announcements');
      await p.locator('.ann-modal').waitFor(T);
    } },
  { key: 'feedback', label: 'Send feedback (one tap)', vp: BOTH, covers: ['FeedbackDialog'], act: async (p) => {
      if (p.viewportSize().width > 800) await infoMenuItem(p, 'Send feedback');
      else await phoneMenuItem(p, 'Send feedback');
      await p.locator('.fb-modal').waitFor(T);
    } },
  // phone
  { key: 'menu', label: 'Menu open', vp: [PHONE], covers: ['MobileShell'], act: openPhoneMenu },
  { key: 'rename-project', label: 'Rename project', vp: [PHONE], covers: ['ProjectNameDialog'], act: async (p) => {
    await p.locator('.mob-project-title').click(T);
    await p.getByRole('dialog', { name: 'Rename project' }).waitFor(T);
  } },
  { key: 'tab-driver', label: 'Driver tab', vp: [PHONE], covers: ['MobileDriverTab', 'MobileKeyStrip', 'PhoneBand', 'PhoneClassicPage'], act: (p) => clickBtn(p, 'Driver') },
  { key: 'tab-signal', label: 'Signal tab', vp: [PHONE], covers: ['MobileSignalTab'], act: (p) => clickBtn(p, 'Signal') },
  { key: 'tab-filters', label: 'Filters tab', vp: [PHONE], covers: ['MobileFiltersTab', 'OriginalFilters', 'PhoneButton'], act: (p) => clickBtn(p, 'Filters') },
  { key: 'tab-filters-card', label: 'Filters tab, a lowpass card', vp: [PHONE], covers: ['MobileFilterCard'], act: async (p) => { await clickBtn(p, 'Filters'); await clickBtn(p, '+ LP'); await p.locator('.mob-fcard').waitFor(T); } },
  { key: 'tab-filters-help', label: 'Filters tab, a filter\'s help popup', vp: [PHONE], covers: ['PhoneHelpSheet'], act: async (p) => { await clickBtn(p, 'Filters'); await clickBtn(p, '+ LP'); await clickBtn(p, 'Help: LP'); await p.getByRole('dialog').waitFor(T); } },
  { key: 'tab-graph', label: 'Graph tab', vp: [PHONE], covers: ['MobileChartView', 'GraphPanel'], act: (p) => clickBtn(p, 'Graph') },
  { key: 'chart-picker', label: 'Graph, chart list open', vp: [PHONE], covers: ['MobileChartView'], act: async (p) => { await clickBtn(p, 'Graph'); await p.getByRole('button', { name: /▾$/ }).first().click(T); await p.waitForTimeout(300); } },
  { key: 'sheet-tune', label: 'Tune sheet over the chart', vp: [PHONE], covers: ['MobileSheet'], act: async (p) => { await clickBtn(p, 'Graph'); await p.getByRole('button', { name: 'Open Tune' }).click(T); await p.waitForTimeout(400); } },
  { key: 'sheet-whatif', label: 'What-if sheet over the chart', vp: [PHONE], covers: ['MobileSheet'], act: async (p) => { await clickBtn(p, 'Graph'); await p.getByRole('button', { name: 'Open What-if' }).click(T); await p.waitForTimeout(400); } },
  { key: 'chart-data', label: 'Chart data dialog', vp: [PHONE], covers: ['ChartDataDialog'], act: async (p) => { await clickBtn(p, 'Graph'); await p.getByRole('button', { name: 'Data', exact: true }).first().click(T); await p.getByRole('dialog').waitFor(T); } },
  { key: 'differences-cue', label: 'Difference (≠W) popup', vp: [PHONE], covers: ['WinisdDeviationCue', 'WinisdDifferencesModal'], act: async (p) => { await clickBtn(p, 'Box'); await openDeviationCue(p); } },
  // The phone editor, in the same order as the desktop one.
  { key: 'editor-general-top', label: 'Driver editor, General, top', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: openEditorGeneral(phoneDriverTab) },
  { key: 'editor-general-bottom', label: 'Driver editor, General, bottom', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-parameters-top', label: 'Driver editor, Parameters, top', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: (p) => editorTab(p, 'Parameters', EDITOR_TOP) },
  { key: 'editor-parameters-bottom', label: 'Driver editor, Parameters, bottom', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-advanced-top', label: 'Driver editor, Advanced, top', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: (p) => editorTab(p, 'Advanced', EDITOR_TOP) },
  { key: 'editor-advanced-bottom', label: 'Driver editor, Advanced, bottom', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: wheelDown },
  { key: 'editor-dimensions-top', label: 'Driver editor, Dimensions, top', vp: [PHONE], keep: true, covers: ['DriverEditorModal', 'DriverDimensionsDiagram'], act: (p) => editorTab(p, 'Dimensions', EDITOR_TOP) },
  { key: 'editor-dimensions-bottom', label: 'Driver editor, Dimensions, bottom', vp: [PHONE], keep: true, covers: ['DriverEditorModal', 'DriverDimensionsDiagram'], act: wheelDown },
  { key: 'editor-provenance-on', label: 'Driver editor, Inspect Provenance on', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: async (p) => { await editorTab(p, 'Parameters', EDITOR_TOP); await p.getByText('Inspect Provenance').click(T); } },
  { key: 'equation-inspector', label: 'Equation inspector (a field clicked)', vp: [PHONE], covers: ['EquationInspectorModal'], act: async (p) => { await p.getByText('Qts', { exact: true }).locator('visible=true').last().click(T); await p.locator('text=Provenance:').first().waitFor(T); } },
  { key: 'editor-export-format', label: 'Driver editor, choose file format', vp: [PHONE], keep: true, covers: ['DriverEditorModal'], act: async (p) => { await editDriver(p, phoneDriverTab); await openPhoneMore(p); await p.getByRole('menuitem', { name: 'Export', exact: true }).click(T); await p.getByRole('dialog', { name: 'Choose driver file format' }).waitFor(T); } },
  { key: 'save-to-library', label: 'Save to My Drivers dialog', vp: [PHONE], covers: ['SaveToLibraryDialog'], act: async (p) => { await p.keyboard.press('Escape'); await p.waitForTimeout(300); await openPhoneMore(p); await p.getByRole('menuitem', { name: 'Copy to My Drivers', exact: true }).click(T); await p.getByRole('dialog', { name: 'Save to My Drivers' }).waitFor(T); } },
  // Builds before 17 Oct 2026 name this menu item "Open project…".
  { key: 'projects', label: 'Projects list', vp: [PHONE], covers: ['MobileProjectsPane', 'MobilePaneDialog'], act: (p) => phoneMenuItem(p, /^(Projects|Open project…)$/) },
  { key: 'confirm-dialog', label: 'Confirm dialog (what was exported)', vp: [PHONE], covers: ['ConfirmDialog'], act: async (p) => { await phoneMenuItem(p, /^(Projects|Open project…)$/); await exportAllPopup(p); } },
  { key: 'options', label: 'Options dialog, General', vp: [PHONE], keep: true, covers: ['OptionsModal'], act: openPhoneOptions },
  { key: 'options-plot', label: 'Options dialog, Plot Window', vp: [PHONE], keep: true, covers: ['OptionsModal'], act: optionsTab('Plot Window') },
  { key: 'options-data', label: 'Options dialog, Your data', vp: [PHONE], covers: ['OptionsModal', 'StorageHistory'], act: optionsTab('Your data') },
  { key: 'driver-db', label: 'Driver database dialog', vp: [PHONE], keep: true, covers: ['MobilePaneDialog', 'MobileManageDriversTab', 'DriverLibrary'], act: (p) => phoneMenuItem(p, 'Manage Drivers') },
  { key: 'driver-db-preview', label: 'Driver database, a driver picked', vp: [PHONE], keep: true, covers: ['MobileManageDriversTab', 'DriverLibrary'], act: previewDbDriver },
  { key: 'driver-db-editor', label: 'Driver editor opened from Manage drivers', vp: [PHONE], covers: ['MobileManageDriversTab', 'DriverEditorModal'], act: editFromDb },
  { key: 'driver-db-type-help', label: 'Driver database, how types are classified', vp: [PHONE], covers: ['DriverLibrary'], act: async (p) => { await phoneMenuItem(p, 'Manage Drivers'); await p.locator('.driver-library .dl-filters-toggle').click(T); await p.getByTitle('How are driver types classified?').click(T); await p.waitForTimeout(300); } },
  { key: 'project-details', label: 'Project details', vp: [PHONE], covers: ['MobilePaneDialog', 'MobileProjectTab'], act: (p) => phoneMenuItem(p, 'Project details') },
  { key: 'advanced', label: 'Advanced', vp: [PHONE], covers: ['MobilePaneDialog', 'MobileAdvancedTab', 'AdvancedOptions'], act: (p) => phoneMenuItem(p, 'Advanced') },
  { key: 'differences-help', label: 'Help for WinISD-style options', vp: [PHONE], covers: ['PhoneBand', 'PhoneHelpSheet', 'MobileAdvancedTab'], act: async (p) => { await phoneMenuItem(p, 'Advanced'); await openGroupHelp(p); } },
  { key: 'export-menu', label: 'Save As / Export menu', vp: [PHONE], covers: ['ExportMenu'], act: async (p) => { await phoneMenuItem(p, 'Save As / Export'); await p.getByText('Share Link to Project (http:)').waitFor(T); } },
  { key: 'cloud-sync', label: 'Cloud sync dialog', vp: [PHONE], covers: ['CloudSyncDialog', 'CloudSyncBadge', 'MobilePaneDialog'], act: (p) => phoneMenuItem(p, /^Cloud sync/) },
  { key: 'differences', label: 'OpenISD and WinISD differences', vp: [PHONE], covers: ['WinisdDifferencesModal'], act: (p) => phoneMenuItem(p, 'OpenISD and WinISD differences') },
  { key: 'diagnostics', label: 'Diagnostics', vp: [PHONE], covers: ['DiagnosticsModal'], act: (p) => phoneMenuItem(p, 'Diagnostics') },
  { key: 'about', label: 'About (splash on demand)', vp: [PHONE], covers: ['SplashModal'], act: (p) => phoneMenuItem(p, 'About OpenISD') },
  // A vented project: its box tab. Last, because the project stays vented.
  { key: 'tab-enclosure', label: 'Enclosure tab (vented box)', vp: BOTH, covers: ['MobileEnclosureTab', 'VentPortFields', 'OriginalShell'], act: async (p) => { await (p.viewportSize().width > 800 ? clickText(p, 'Box') : clickBtn(p, 'Box')); await makeVented(p); await (p.viewportSize().width > 800 ? clickText(p, 'Vented') : clickIfPresent(p, ENCLOSURE_TAB)); await p.waitForTimeout(400); } },
  // A passive-radiator project: its box tab, the radiator browser, its editor and its info.
  { key: 'tab-passive-radiator', label: 'Passive radiator tab', vp: BOTH, keep: true, covers: ['MobileEnclosureTab', 'OriginalShell'], act: async (p) => { await (p.viewportSize().width > 800 ? clickText(p, 'Box') : clickBtn(p, 'Box')); await p.locator('select:visible').filter({ hasText: 'Passive Radiator' }).first().selectOption('Passive Radiator'); await p.waitForTimeout(800); await (p.viewportSize().width > 800 ? p.locator('.project-nav li', { hasText: 'Passive Radiator' }).click(T) : clickIfPresent(p, 'Passive Radiator')); await p.waitForTimeout(400); await saveCurrentProject(p); } },
  { key: 'pr-browser', label: 'Select passive radiator dialog', vp: BOTH, covers: ['PRBrowser'], act: async (p) => { await p.getByRole('button', { name: p.viewportSize().width > 800 ? 'Select passive radiator' : 'Select PR', exact: true }).click(T); await p.locator('.pr-filter').waitFor(T); } },
  { key: 'pr-define', label: 'Define new passive radiator dialog', vp: BOTH, covers: ['PREditorDialog'], act: async (p) => { await p.getByRole('button', { name: p.viewportSize().width > 800 ? 'Select passive radiator' : 'Select PR', exact: true }).click(T); await p.getByRole('button', { name: /Define new passive radiator/ }).click(T); await p.getByRole('dialog', { name: 'Define new passive radiator' }).waitFor(T); } },
  { key: 'pr-editor', label: 'Passive radiator editor', vp: BOTH, covers: ['PREditorDialog'], act: async (p) => { await p.locator(p.viewportSize().width > 800 ? '#og-pr-edit' : '#mob-pr-edit').click(T); await p.getByRole('dialog', { name: "Edit Project's Passive Radiator" }).waitFor(T); } },
  { key: 'pr-info', label: 'Passive radiator info', vp: BOTH, covers: ['PRInfoDialog'], act: async (p) => { await p.locator(p.viewportSize().width > 800 ? '#og-pr-info' : '#mob-pr-info').click(T); await p.getByRole('dialog').filter({ hasText: 'Passive Radiator' }).waitFor(T); } },
  // The wizard again, this time choosing a passive radiator: its own step, then the radiator browser inside it.
  { key: 'wizard-pr-step', label: 'New project, passive radiator step', vp: BOTH, keep: true, covers: ['NewProjectPassiveRadiatorStep', 'OriginalNewProject', 'MobileNewProject'], act: async (page) => {
      await startWizard(page);
      await pickDriver(page); await next(page); await next(page);
      await page.locator('select:visible').filter({ hasText: 'Passive Radiator' }).last().selectOption('Passive Radiator'); await page.waitForTimeout(400);
      await next(page);
      await page.locator('#np-pr-select').last().waitFor({ state: 'visible', timeout: T.timeout });
    } },
  { key: 'wizard-pr-browser', label: 'New project, select passive radiator', vp: BOTH, covers: ['PRBrowser', 'NewProjectPassiveRadiatorStep'], act: async (page) => {
      const button = page.locator('#np-pr-select').last();
      if (page.viewportSize().width > 800) await button.click(T);
      else {
        // Playwright's click auto-scrolls the phone modal and shifts this short button under the
        // adjacent name field. Tap its already-visible screen position, as the user does.
        await button.waitFor({ state: 'visible', timeout: T.timeout });
        const box = await button.boundingBox();
        if (!box) throw new Error('Select PR button has no visible screen position');
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      }
      await page.waitForTimeout(500);
    } },
  { key: 'modern-guide', label: 'Modern design assistant', vp: [PHONE], covers: ['ModernGuide'], act: async page => {
      const url = new URL(page.url());
      url.searchParams.set('ui', 'modern');
      await page.goto(url.href);
      await page.locator('.modern-root').waitFor(T);
      const close = page.locator('dialog[open]').getByRole('button', {name: 'Close'});
      if (await close.isVisible()) await close.click(T);
      await page.locator('.goal-start summary').click(T);
      await clickBtn(page, 'Find matching drivers');
      await clickBtn(page, 'Music subwoofer');
      await page.locator('.design-guide .guide-footer').waitFor(T);
    } },
  { key: 'modern-preview', label: 'Modern workspace and response', vp: BOTH, covers: ['ModernShell', 'ModernCharts', 'ModernResponseChart', 'ModernFilters'], act: async page => {
      const url = new URL(page.url());
      url.searchParams.set('ui', 'modern');
      await page.goto(url.href);
      await page.locator('.modern-root').waitFor(T);
      const close = page.locator('dialog[open]').getByRole('button', {name: 'Close'});
      if (await close.isVisible()) await close.click(T);
      if (await page.locator('.empty').isVisible()) await clickBtn(page, 'Try an example');
      await page.locator('.results-card').waitFor(T);
    } },
];

// Components that look like a dialog, tab or sheet and are deliberately not in the gallery. Each has the
// reason a user cannot reach it, or why one picture of it would add nothing.
export const EXCLUDED = {
  CrashScreen: 'Shown only after an uncaught error; a user has no way to cause one on purpose.',
  StoreGate: 'Shown only when the browser store cannot be read at start, which a user cannot cause on purpose.',
};

// The box volume the 'problem-bar' screen blanked; null when none is waiting to be typed back.
let blankedVolume = null;

// Returns the app to its base screen between screens.
export async function reset(page) {
  if (blankedVolume !== null) {
    const volume = page.locator('#og-box-volume, #mob-box-volume').locator('visible=true').first();
    await volume.fill(blankedVolume, T);
    await volume.press('Tab');
    blankedVolume = null;
  }
  for (let i = 0; i < 2; i++) { await page.keyboard.press('Escape'); await page.waitForTimeout(200); }
  // Menus close only on an outside click, as a user does it.
  if (page.viewportSize().width > 800 && await page.getByText('About OpenISD', { exact: true }).first().isVisible().catch(() => false)) { await page.mouse.click(870, 19); await page.waitForTimeout(200); }
  if (await page.locator('[data-testid=app-version]').first().isVisible().catch(() => false)) { await page.mouse.click(Math.min(405, page.viewportSize().width - 6), 600); await page.waitForTimeout(300); }
  // An open chart list closes with the button that opened it.
  const picker = page.getByRole('button', { name: /▴$/ }).first();
  if (await picker.isVisible().catch(() => false)) { await picker.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(200); }
  // A pop-up that says what was done closes only with its button.
  const popup = page.getByRole('alertdialog').getByRole('button').first();
  if (await popup.isVisible().catch(() => false)) { await popup.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(200); }
  // The Save As / Export list closes on a click anywhere else.
  if (await page.getByText('Share Link to Project (http:)').first().isVisible().catch(() => false)) { await page.mouse.click(page.viewportSize().width > 800 ? 870 : 187, page.viewportSize().width > 800 ? 19 : 650); await page.waitForTimeout(200); }
  // Older builds close Diagnostics only with its Dismiss button.
  const close = page.getByRole('button', { name: /^(Close|Dismiss)$/ }).first();
  if (await close.isVisible().catch(() => false)) { await close.click({ timeout: 2000 }).catch(() => {}); await page.waitForTimeout(200); }
}
