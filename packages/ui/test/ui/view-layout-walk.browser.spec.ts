import {expect, test} from '../fixtures.js';
import {measureFieldLayoutRules} from '../fixtures/fieldLayoutAudit.js';
import {measureWholeScreen} from '../fixtures/wholeScreenAudit.js';
import {openTargets, startWalk, stepperGapFor, WalkSkin} from '../fixtures/viewOpen.js';
import {PhoneRowColumns} from '@openisd/design/fields';

/**
 * The view walk (T763, process control "one view list the layout check walks"). Every view of the view
 * index is opened in its skin (phone 374 x 705, desktop 1440 x 900) and measured as a whole screen:
 * nothing outside the window, no sideways scroll, no text cut, no two controls overlapping, plus the
 * field layout rules. The count of views with no open step is held down by the unit test
 * test/logic/view-walk-coverage.test.ts. The older gate field-layout-rules.browser.spec.ts stays as it is.
 */

/** A view that measures fewer controls and text elements than this is empty, and fails. */
const MIN_MEASURED = 1;

const intentionalEllipsisFor = (skin: WalkSkin, viewId: string) =>
  skin === WalkSkin.Phone && viewId.startsWith('chart-')
    ? {
      labelSelector: '.mob-chart-pick-label',
      pickerSelector: '.mob-chart-pick',
      expectedExpanded: viewId === 'chart-picker' ? null : 'false' as const,
    }
    : null;

for (const {view, skin, plan} of openTargets()) {
  test(`${skin} ${view.id}`, async ({page, browserLog}) => {
    await startWalk(page, skin);
    await plan.open(page);
    // The console errors a view's own fault writes are expected; any other stays and fails the browser-log check.
    expect(browserLog.consoleErrors.filter(message => !plan.ownConsoleErrors.some(own => own.test(message))), `${view.id}: console errors other than its own fault`).toEqual([]);
    browserLog.reset();
    const root = plan.root;
    await page.locator(root).first().waitFor({state: 'visible'});
    const stepperGap = stepperGapFor(skin, PhoneRowColumns.MIN_STEPPER_GAP_PX);
    const fieldIssues = await page.locator(root).first().evaluate(measureFieldLayoutRules, stepperGap);
    const whole = await page.locator(root).first().evaluate(measureWholeScreen, intentionalEllipsisFor(skin, view.id));
    expect(whole.measured, `${view.id}: nothing measured`).toBeGreaterThanOrEqual(MIN_MEASURED);
    const issues = [...fieldIssues, ...whole.issues];
    expect(issues).toEqual([]);
  });
}
