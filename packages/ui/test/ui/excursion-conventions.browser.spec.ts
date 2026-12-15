import type {Locator, Page} from '@playwright/test';
import {join} from 'node:path';
import {editorTab, expect, openAMobileProject, openAProject, test} from '../fixtures.js';
import {forceMobileSkin} from '../fixtures/mobileSkin.js';

async function openProjectPanel(page: Page, phone: boolean, radiator: boolean) {
  await page.setViewportSize(phone ? {width: 390, height: 844} : {width: 1280, height: 720});
  if (phone) await forceMobileSkin(page);
  await page.goto('/');
  if (phone) await openAMobileProject(page);
  else await openAProject(page);
  if (radiator) {
    if (phone) await page.locator('.mob-tab').filter({hasText: /^Box$/}).click();
    await page.locator(phone ? '#mob-box-type' : '#og-box-type').selectOption('box-passive-radiator');
    if (!phone) await page.locator('.project-nav li').filter({hasText: 'Passive Radiator'}).click();
  } else {
    await page.locator(phone ? '.mob-tab' : '.project-nav li').filter({hasText: /^Driver$/}).click();
  }
}

function action(page: Page, phone: boolean, radiator: boolean, kind: 'edit' | 'info') {
  if (radiator) return page.locator(`#${phone ? 'mob' : 'og'}-pr-${kind}`);
  if (phone) return page.getByRole('button', {name: kind === 'edit' ? 'Edit' : 'Info', exact: true});
  return page.locator(kind === 'edit'
    ? '.edit-btn[title^="Full editor for this driver"]'
    : '.edit-btn[title^="View information about this project"]');
}

async function openEditor(page: Page, phone: boolean, radiator: boolean) {
  await action(page, phone, radiator, 'edit').click();
  const editor = radiator ? page.getByRole('dialog', {name: "Edit Project's Passive Radiator"}) : page.locator('.de-modal');
  await expect(editor).toBeVisible();
  if (!radiator) await editorTab(page, 'Parameters');
  else await editor.getByRole('tab', {name: 'Parameters', exact: true}).click();
  return editor;
}

async function openInfo(page: Page, phone: boolean, radiator: boolean) {
  await action(page, phone, radiator, 'info').click();
  const info = page.locator(radiator ? '.pri-panel' : '.driver-library .preview');
  await expect(info).toBeVisible();
  return info;
}

async function capture(page: Page, target: Locator, filename: string, outline = true) {
  const directory = process.env.OPENISD_EXCURSION_PICTURES;
  if (!directory) return;
  await target.evaluateAll((elements, outline) => {
    const scroller = elements[0]?.closest<HTMLElement>('.de-scroll, .prd-scroll, .prev-body, .pri-body');
    if (scroller) {
      const frame = scroller.getBoundingClientRect();
      const boxes = elements.map(element => element.getBoundingClientRect());
      const firstTop = Math.min(...boxes.map(box => box.top));
      const lastBottom = Math.max(...boxes.map(box => box.bottom));
      if (firstTop < frame.top || lastBottom > frame.bottom) {
        scroller.scrollTop += (firstTop + lastBottom - frame.top - frame.bottom) / 2;
      }
    }
    if (!outline) return;
    for (const element of elements) {
      const box = element.getBoundingClientRect();
      const scroller = element.closest('.de-scroll, .prd-scroll, .prev-body, .pri-body')?.getBoundingClientRect();
      const left = Math.max(2, (scroller?.left ?? 0) + 2, box.left - 3);
      const right = Math.min(innerWidth - 2, (scroller?.right ?? innerWidth) - 2, box.right + 3);
      const top = Math.max(2, (scroller?.top ?? 0) + 2, box.top - 3);
      const bottom = Math.min(innerHeight - 2, (scroller?.bottom ?? innerHeight) - 2, box.bottom + 3);
      const mark = document.createElement('div');
      mark.className = 'excursion-evidence-outline';
      Object.assign(mark.style, {
        position: 'fixed', zIndex: '2147483647', pointerEvents: 'none', border: '2px solid red',
        boxSizing: 'border-box', left: left + 'px', top: top + 'px',
        width: right - left + 'px', height: bottom - top + 'px',
      });
      document.body.append(mark);
    }
  }, outline);
  try {
    await page.screenshot({path: join(directory, filename), animations: 'disabled'});
  } finally {
    await page.locator('.excursion-evidence-outline').evaluateAll(elements => elements.forEach(element => element.remove()));
  }
}

async function measureGeometry(editor: Locator, radiator: boolean) {
  const result = await editor.evaluate(async (dialog, radiator) => {
    await document.fonts.ready;
    const scroll = dialog.querySelector<HTMLElement>(radiator ? '.prd-scroll' : '.de-scroll')!;
    const pane = radiator ? dialog : dialog.querySelector('[data-de-tab="Parameters"]')!;
    const selectors = 'label, input, select, .num-stepper-btn, .excursion-select-arrow, .excursion-select-warning, .ui-field-dq-btn, .ui-field-unit';
    const elements = [...pane.querySelectorAll<HTMLElement>(selectors)].filter(el => el.checkVisibility());
    const issues: string[] = [];
    const dialogBox = dialog.getBoundingClientRect();
    for (const element of elements) {
      // The phone form intentionally scrolls vertically. Measure every control while its row is in view.
      const previous = element.getBoundingClientRect();
      const frame = scroll.getBoundingClientRect();
      if (scroll.contains(element) && (previous.top < frame.top || previous.bottom > frame.bottom)) {
        scroll.scrollTop += previous.top - frame.top - (frame.height - previous.height) / 2;
      }
      const field = element.closest('.ui-field');
      const name = field?.querySelector('label')?.textContent?.trim() || element.textContent?.trim() || element.id;
      const description = `${name} ${element.tagName.toLowerCase()} ${element.id || element.getAttribute('aria-label') || ''}`.trim();
      const box = element.getBoundingClientRect();
      const check = (box: DOMRect, description: string) => {
        if (box.left < dialogBox.left - 0.1 || box.right > dialogBox.right + 0.1 ||
          box.top < dialogBox.top - 0.1 || box.bottom > dialogBox.bottom + 0.1) {
          issues.push(`${description} outside dialog [${box.left}, ${box.right}] vs [${dialogBox.left}, ${dialogBox.right}]`);
        }
        for (let parent = element.parentElement; parent && parent !== dialog; parent = parent.parentElement) {
          const style = getComputedStyle(parent);
          const bounds = parent.getBoundingClientRect();
          const left = bounds.left + parent.clientLeft;
          const top = bounds.top + parent.clientTop;
          if ((style.overflowX !== 'visible' && (box.left < left - 0.6 || box.right > left + parent.clientWidth + 0.6)) ||
              (style.overflowY !== 'visible' && (box.top < top - 0.6 || box.bottom > top + parent.clientHeight + 0.6))) {
            issues.push(`${description} clipped by ${[...parent.classList][0]} [${box.left}, ${box.right}] vs [${left}, ${left + parent.clientWidth}]`);
          }
        }
      };
      check(box, description);
      if (element.tagName !== 'LABEL') continue;
      if (element.scrollWidth > element.clientWidth) issues.push(`${description} scrollWidth ${element.scrollWidth} > ${element.clientWidth}`);
      const textLines = new Set<number>();
      for (const child of element.childNodes) {
        if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(child);
        for (const rect of range.getClientRects()) {
          if (rect.width === 0) continue;
          textLines.add(rect.top);
          check(rect, description + ' text');
          if (rect.left < box.left - 0.1 || rect.right > box.right + 0.1) issues.push(`${description} text extends past its label`);
        }
      }
      if (textLines.size !== 1) issues.push(`${description} takes ${textLines.size} lines`);
    }
    return {counts: Object.fromEntries(selectors.split(', ').map(selector =>
      [selector, elements.filter(element => element.matches(selector)).length])), issues};
  }, radiator);
  console.log(JSON.stringify(result, null, 2));
  return result;
}

function editorArea(editor: Locator, phone: boolean, radiator: boolean) {
  if (radiator) return editor.locator('.prd-fields');
  return editor.locator(phone ? '.de-group:has(#de-in-Xmax_m)' : '[data-de-tab="Parameters"]');
}

async function captureBaselineInfo(page: Page, phone: boolean, radiator: boolean, name: string) {
  if (process.env.OPENISD_EXCURSION_STAGE !== 'before') return;
  const info = await openInfo(page, phone, radiator);
  const row = radiator ? '.pri-cell' : '.spec-row';
  const label = radiator ? '.pri-l' : '.spec-lbl';
  await capture(page, info.locator(row).filter({has: page.locator(label).getByText(/^Xmax(?: \(.*\))?$/)}).first(), `${name}-info-before.png`);
  await page.locator(radiator ? '.pri-close' : '.wb-modal .x').click();
}

async function captureBaselineEditor(page: Page, editor: Locator, phone: boolean, radiator: boolean, name: string) {
  if (process.env.OPENISD_EXCURSION_STAGE !== 'before') return;
  await capture(page, editorArea(editor, phone, radiator), `${name}-editor-before.png`);
  // Start the geometry check at the natural left-hand edge, even if the evidence scrolled.
  await editor.evaluate(dialog => {
    for (const element of dialog.querySelectorAll('*')) if (element.scrollLeft !== 0) element.scrollLeft = 0;
  });
}

async function checkChoice(select: Locator, captureDefault?: (field: Locator) => Promise<void>) {
  await expect(select).toBeVisible();
  await expect(select.locator('option')).toHaveText(['Default', 'Peak-to-peak', 'One-way']);
  const control = select.locator('..');
  const arrow = control.locator('.excursion-select-arrow');
  await expect(arrow).toBeVisible();
  await expect(arrow).toHaveCSS('border-bottom-style', 'solid');
  await select.focus();
  await select.press('Home');
  await expectSelectedLabel(select, '', 'Default');
  await expect(control.locator('.excursion-inferred-label')).toHaveText('One-way');
  await expect(select).toHaveAttribute('title', /app default/);
  await checkProvenanceColour(control.locator('.excursion-inferred-label'), '--acc');
  await captureDefault?.(control.locator('../..'));
  await select.press('End');
  await expectSelectedLabel(select, 'one-way', 'One-way');
  await expect(control.locator('.excursion-inferred-label')).toHaveCount(0);
  await checkProvenanceColour(select, '--good');
  await select.press('ArrowUp');
  await expectSelectedLabel(select, 'peak-to-peak', 'Peak-to-peak');
}

async function checkProvenanceColour(field: Locator, colour: '--acc' | '--good') {
  const colourPair = await field.evaluate((field, token) => {
    const comparison = document.createElement('span');
    comparison.style.color = `var(${token})`;
    field.appendChild(comparison);
    const actual = getComputedStyle(field).color;
    const expected = getComputedStyle(comparison).color;
    comparison.remove();
    return [actual, expected];
  }, colour);
  expect(colourPair[0]).toBe(colourPair[1]);
}

async function expectSelectedLabel(select: Locator, value: string, label: string) {
  await expect(select).toHaveValue(value);
  await expect(select.locator('option:checked')).toHaveText(label);
  await expect(select).not.toHaveCSS('color', 'rgba(0, 0, 0, 0)');
  const spareWidth = await select.evaluate(async (element: HTMLSelectElement) => {
    await document.fonts.ready;
    const style = getComputedStyle(element);
    const context = document.createElement('canvas').getContext('2d')!;
    context.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    const contentWidth = element.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    return contentWidth - context.measureText(element.selectedOptions[0].text).width;
  });
  expect(spareWidth).toBeGreaterThanOrEqual(0);
}

function typeSelect(editor: Locator, name: string) {
  return editor.getByRole('combobox', {name, exact: true});
}

async function checkEditorLayout(editor: Locator, phone: boolean, radiator: boolean) {
  if (radiator) {
    const rows = editor.locator('.prd-fig:has(#pr-editor-xmax) > .ui-field');
    await expect(rows).toHaveCount(2);
    const [figure, choice] = await Promise.all((await rows.all()).map(row => row.boundingBox()));
    expect(choice!.y).toBeGreaterThan(figure!.y);
    return;
  }

  await editor.locator('#de-in-Xlim_m').fill('15');
  const xlimType = typeSelect(editor, 'Xlim type');
  await checkChoice(xlimType);
  await xlimType.press('End');
  const fields = editor.locator('.de-group:has(#de-in-Xmax_m) .de-fld');
  await expect(fields.locator('label')).toHaveText(['Pe', 'Hc', 'Hg', 'Vd', 'Xmax', 'Xmax type', 'Xlim', 'Xlim type']);
  const geometry = await Promise.all((await fields.all()).map(field => field.boundingBox()));
  const y = geometry.map(box => Math.round(box!.y));
  if (phone) {
    expect(y.slice(1).every((top, i) => top > y[i])).toBe(true);
  } else {
    expect(new Set(y.slice(0, 4)).size).toBe(1);
    expect(new Set(y.slice(4)).size).toBe(1);
    expect(y[4]).toBeGreaterThan(y[0]);
  }
}

async function captureEditor(page: Page, editor: Locator, radiator: boolean, name: string) {
  const changed = radiator ? editor.locator('.prd-fig:has(#pr-editor-xmax) .ui-field')
    : editor.locator('.de-group:has(#de-in-Xmax_m) .de-fld');
  await capture(page, changed, `${name}-editor-after.png`);
}

async function checkSavedXlim(editor: Locator, radiator: boolean) {
  if (!radiator) await expectSelectedLabel(typeSelect(editor, 'Xlim type'), 'one-way', 'One-way');
}

async function checkAndCaptureInfo(page: Page, info: Locator, phone: boolean, radiator: boolean, name: string, printed: string) {
  const label = (name: string) => info.locator(radiator ? `[data-figure-label="${name}"]` : `[data-spec-label="${name}"]`);
  const value = (name: string) => label(name).locator(radiator ? '.pri-v' : '.spec-val b');
  const displayedPrinted = Number(await value('Xmax').innerText());
  expect(displayedPrinted).toBeCloseTo(Number(printed), 2);
  const displayedCalculated = Number(await value('Xmax one-way (calculated)').innerText());
  expect(displayedCalculated).toBeCloseTo(displayedPrinted / 2, 2);
  const excursionRows = label('Xmax').or(label('Xmax type')).or(label('Xmax one-way (calculated)'));
  if (!radiator) {
    await capture(page, excursionRows.or(label('Xlim')).or(label('Xlim type')), `${name}-info-baseline.png`, false);
  }
  if (phone && !radiator) {
    const groups = [excursionRows, label('Xlim').or(label('Xlim type'))];
    for (const group of groups) {
      const edges = await group.locator('.spec-val b').evaluateAll(values => values.map(value => {
        const range = document.createRange();
        range.selectNodeContents(value);
        return Math.round(range.getBoundingClientRect().right);
      }));
      expect(edges).toHaveLength(group === excursionRows ? 3 : 2);
      expect(new Set(edges).size).toBe(1);
    }
  }
  await capture(page, radiator ? excursionRows : excursionRows.or(label('Xlim')).or(label('Xlim type')), `${name}-info-after.png`);
}

function infoConvention(info: Locator, radiator: boolean, figure: 'Xmax' | 'Xlim') {
  return radiator ? info.locator(`[data-figure-label="${figure} type"] .pri-t`)
    : info.locator(`[data-spec-label="${figure} type"] .spec-val b`);
}

async function checkInfoXlim(info: Locator, radiator: boolean) {
  if (!radiator) await expect(infoConvention(info, radiator, 'Xlim')).toHaveText('One-way');
}

for (const phone of [false, true]) for (const radiator of [false, true]) {
  const name = `${radiator ? 'radiator' : 'driver'}-${phone ? 'phone' : 'desktop'}`;

  test(`${name} Parameters geometry`, async ({page}) => {
    await openProjectPanel(page, phone, radiator);
    await captureBaselineInfo(page, phone, radiator, name);
    const editor = await openEditor(page, phone, radiator);
    await captureBaselineEditor(page, editor, phone, radiator, name);
    const {counts, issues} = await measureGeometry(editor, radiator);
    expect(counts.label).toBeGreaterThan(5);
    expect(counts.input).toBeGreaterThan(5);
    expect(counts['.num-stepper-btn']).toBeGreaterThan(5);
    expect(issues).toEqual([]);
  });

  test(`${name} shows and saves excursion types`, async ({page}) => {
    await openProjectPanel(page, phone, radiator);
    let editor = await openEditor(page, phone, radiator);
    const xmax = editor.locator(radiator ? '#pr-editor-xmax' : '#de-in-Xmax_m');
    const xmaxType = typeSelect(editor, 'Xmax type');
    const printed = await xmax.inputValue();
    await checkChoice(xmaxType, field => capture(page, field, `${name}-editor-default.png`));
    await expect(xmax).toHaveValue(printed);

    await checkEditorLayout(editor, phone, radiator);
    await captureEditor(page, editor, radiator, name);
    await editor.getByRole('button', {name: 'OK', exact: true}).click();
    editor = await openEditor(page, phone, radiator);
    await expectSelectedLabel(xmaxType, 'peak-to-peak', 'Peak-to-peak');
    await expect(xmax).toHaveValue(printed);
    await checkSavedXlim(editor, radiator);
    await editor.getByRole('button', {name: 'OK', exact: true}).click();

    const info = await openInfo(page, phone, radiator);
    await expect(infoConvention(info, radiator, 'Xmax')).toHaveText('Peak-to-peak');
    await checkInfoXlim(info, radiator);
    await checkAndCaptureInfo(page, info, phone, radiator, name, printed);
    await page.locator(radiator ? '.pri-close' : '.wb-modal .x').click();

    editor = await openEditor(page, phone, radiator);
    const cases = [
      {choice: 'one-way', wording: 'One-way', effective: 'One-way', inferred: [], warnings: 0, colour: '--good', picture: 'one-way'},
      {choice: '', wording: 'Default', effective: 'One-way', inferred: ['One-way'], warnings: 0, colour: '--acc', picture: 'default'},
    ] as const;
    for (const {choice, wording, effective, inferred, warnings, colour, picture} of cases) {
      await xmaxType.selectOption(choice);
      await expectSelectedLabel(xmaxType, choice, wording);
      await editor.getByRole('button', {name: 'OK', exact: true}).click();
      await openInfo(page, phone, radiator);
      await expect(infoConvention(info, radiator, 'Xmax')).toHaveText(effective);
      const row = info.locator(radiator ? '[data-figure-label="Xmax type"]' : '[data-spec-label="Xmax type"]');
      await capture(page, row, `${name}-info-${picture}.png`);
      await page.locator(radiator ? '.pri-close' : '.wb-modal .x').click();
      editor = await openEditor(page, phone, radiator);
      await expectSelectedLabel(xmaxType, choice, wording);
      await expect(xmaxType.locator('..').locator('.excursion-inferred-label')).toHaveText([...inferred]);
      await checkProvenanceColour(xmaxType, colour);
      await expect(xmaxType.locator('../../..').locator('.excursion-select-warning')).toHaveCount(warnings);
      await expect(xmax).toHaveValue(printed);
    }
  });
}

for (const phone of [false, true]) {
  test(`driver ${phone ? 'phone' : 'desktop'}: both type boxes show the whole word, peak-to-peak and one-way`, async ({page}) => {
    await openProjectPanel(page, phone, false);
    const editor = await openEditor(page, phone, false);
    for (const name of ['Xmax type', 'Xlim type']) {
      const select = typeSelect(editor, name);
      for (const [value, label] of [['peak-to-peak', 'Peak-to-peak'], ['one-way', 'One-way']]) {
        await select.selectOption(value);
        await expectSelectedLabel(select, value, label);
        const [scroll, client] = await select.evaluate((element: HTMLSelectElement) => [element.scrollWidth, element.clientWidth]);
        expect(scroll, `${name} ${label}`).toBeLessThanOrEqual(client);
      }
    }
  });
}

interface ControlBox {name: string; left: number; right: number; top: number; bottom: number}

// TASK-2084: at 1280x720 the Parameters tab's fourth column (then Fs, Re, Sd, Vd, Xlim type, SPL; now Fs, Rms, Le, Vd, Xlim, SPL) was cut off at the dialog's
// right edge. Every visible control of every group must lie wholly inside the dialog and inside the panel that scrolls it
// (a control can be inside the dialog yet hidden past the scroll panel's edge).
test('driver editor at 1280x720: every Parameters control, fourth column included, is inside the dialog and its scroll panel', async ({page}) => {
  await openProjectPanel(page, false, false);
  const editor = await openEditor(page, false, false);
  const boxes = await editor.locator('.de-group').locator('input, select, .num-stepper-btn, .excursion-select-arrow').evaluateAll(elements => {
    const clipOf = (element: Element, dialog: Element | null): DOMRect => {
      for (let at = element.parentElement; at !== null; at = at.parentElement) {
        const style = getComputedStyle(at);
        if (style.overflowX !== 'visible' || at === dialog) {
          const outer = at.getBoundingClientRect();
          return new DOMRect(outer.left + at.clientLeft, outer.top, at.clientWidth, outer.height);
        }
      }
      return new DOMRect(0, 0, innerWidth, innerHeight);
    };
    return elements.filter(element => element.checkVisibility()).map(element => {
      const box = element.getBoundingClientRect();
      const dialog = element.closest('.de-modal');
      const clip = clipOf(element, dialog);
      const frame = dialog === null ? new DOMRect(0, 0, 0, 0) : dialog.getBoundingClientRect();
      const name: string = element.id === '' ? element.getAttribute('class') ?? '' : element.id;
      return {name, left: box.left, right: box.right,
        clipLeft: Math.max(clip.left, frame.left), clipRight: Math.min(clip.right, frame.right), frameRight: frame.right, frameLeft: frame.left};
    });
  });
  expect(boxes.length).toBeGreaterThanOrEqual(30);
  for (const box of boxes) {
    expect(box.left, `${box.name} left edge`).toBeGreaterThanOrEqual(box.clipLeft - 0.5);
    expect(box.right, `${box.name} right edge`).toBeLessThanOrEqual(box.clipRight + 0.5);
  }
  const fourth: string[] = boxes.filter(box => box.left > box.frameLeft + (box.frameRight - box.frameLeft) * 0.6).map(box => box.name);
  for (const field of ['Fs_hz', 'Rms_kg_per_s', 'Le_H', 'Vd_m3', 'Xlim', 'SPL_dB']) {
    expect(fourth.some(name => name.includes(field)), `${field} is checked in the fourth column: ${fourth.join(', ')}`).toBe(true);
  }
});

test('driver editor at 1280x720: every control of the large-signal rows, fourth column included, lies inside the dialog', async ({page}) => {
  await openProjectPanel(page, false, false);
  const editor = await openEditor(page, false, false);
  const dialog = await editor.boundingBox();
  expect(dialog).not.toBeNull();
  const rows = editor.locator('.de-group:has(#de-in-Xmax_m)');
  const boxes: ControlBox[] = await rows.locator('input, select, .num-stepper-btn, .excursion-select-arrow').evaluateAll(elements => elements
    .filter(element => element.checkVisibility())
    .map(element => {
      const box = element.getBoundingClientRect();
      return {name: element.id || element.getAttribute('class') || '', left: box.left, right: box.right, top: box.top, bottom: box.bottom};
    }));
  expect(boxes.length).toBeGreaterThanOrEqual(8);
  for (const box of boxes) {
    expect(box.left, box.name).toBeGreaterThanOrEqual(dialog!.x);
    expect(box.right, box.name).toBeLessThanOrEqual(dialog!.x + dialog!.width);
    expect(box.top, box.name).toBeGreaterThanOrEqual(dialog!.y);
    expect(box.bottom, box.name).toBeLessThanOrEqual(dialog!.y + dialog!.height);
  }
  const fourth = boxes.filter(box => box.left > dialog!.x + dialog!.width * 0.6);
  expect(fourth.length, 'fourth column controls checked: Vd, Xlim type and their arrows').toBeGreaterThanOrEqual(5);
});
