/**
 * Every problem of a project can be reached and read, on desktop and phone. The passive-radiator project
 * p3_pr_Fs0.wpr has an Fs of 0, a blank moving mass and an Xmax out of range. Whatever the red problem line offers, a person who presses
 * what it offers can read all three, without the chart area (which only lists what stops a chart).
 */
import {fileURLToPath} from 'node:url';
import type {Page} from '@playwright/test';
import {expect, test} from '../fixtures.js';
import {problemBar} from '../fixtures/problemBar.js';

const sample = fileURLToPath(new URL('../fixtures/loadedWpr/p3_pr_Fs0.wpr', import.meta.url));
const PROBLEMS = {fs: /Passive radiator Fs/, mass: /Passive radiator moving mass/, xmax: /Xmax[^.]*(greater than 0|maximum|at most)/};
const skins = [
  {name: 'desktop', width: 1280, height: 720, shell: '.original-root'},
  {name: 'phone', width: 390, height: 844, shell: '.mobile-root'},
];

/** Everything a person can read on the page now, except the refused chart's own list. */
async function readable(page: Page): Promise<string> {
  return page.evaluate(() => {
    const clone = document.body.cloneNode(true);
    if (!(clone instanceof HTMLElement)) return '';
    clone.querySelectorAll('.gblocked, script, style').forEach(el => el.remove());
    return clone.innerText;
  });
}

/** Presses each thing the bar offers in turn, closing what it opens, until every problem has been read. */
async function readEveryProblem(page: Page): Promise<Record<keyof typeof PROBLEMS, boolean>> {
  const bar = problemBar(page);
  const seen = {fs: false, mass: false, xmax: false};
  const note = (text: string): void => { seen.fs ||= PROBLEMS.fs.test(text); seen.mass ||= PROBLEMS.mass.test(text); seen.xmax ||= PROBLEMS.xmax.test(text); };
  note(await readable(page));
  const total = await bar.getByRole('button').count();
  for (let i = 0; i < total && !(seen.fs && seen.mass && seen.xmax); i++) {
    const button = bar.getByRole('button').nth(i);
    if (!(await button.isVisible())) continue;
    await button.click();
    note(await readable(page));
    await page.keyboard.press('Escape');
    if (!(await bar.isVisible())) await page.keyboard.press('Escape');
  }
  return seen;
}

for (const skin of skins) {
  test(`${skin.name}: all three problems of the Fs 0 passive-radiator project can be read from the problem line`, async ({page}) => {
    await page.setViewportSize({width: skin.width, height: skin.height});
    await page.goto('/');
    await page.locator(`${skin.shell} input[type=file]`).setInputFiles(sample);
    await expect(problemBar(page)).toBeVisible();
    expect(await readEveryProblem(page), 'each problem was readable after pressing what the problem line offers').toEqual({fs: true, mass: true, xmax: true});
  });
}
