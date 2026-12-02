/**
 * Closing a project that sits above the focused one keeps the focus on the same project, and
 * closing the focused project closes the driver editor and What-if that were open on it.
 */
import {describe, expect, it} from 'vitest';
import {type OpenISDProject, ProjectBuilder} from '@openisd/design';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';

function threeOpenWithMiddleFocused() {
  const fixture = createAppStateFixture();
  const {appState} = fixture;
  const named = (name: string): OpenISDProject => {
    const p = ProjectBuilder.empty(appState.engine);
    p.name.set(name);
    p.save();
    appState.addProject(p);
    return p;
  };
  const a = named('A');
  const b = named('B');
  const c = named('C');
  appState.focusProject(1);
  return {...fixture, a, b, c};
}

describe('removeProject', () => {
  it('keeps the focus on the same project when one above it is removed', () => {
    const {appState, b, c} = threeOpenWithMiddleFocused();
    expect(appState.focusedProject()).toBe(b);

    appState.removeProject(0);

    expect(appState.openProjects()).toEqual([b, c]);
    expect(appState.focusedProject()).toBe(b);
  });

  it('keeps the focus on the same project when one below it is removed', () => {
    const {appState, a, b} = threeOpenWithMiddleFocused();

    appState.removeProject(2);

    expect(appState.openProjects()).toEqual([a, b]);
    expect(appState.focusedProject()).toBe(b);
  });

  it('leaves the driver editor and What-if open when another project is removed', () => {
    const {appState, presentation} = threeOpenWithMiddleFocused();
    presentation.editDriver = true;
    presentation.editDriverInfo = true;

    appState.removeProject(0);

    expect(presentation.editDriver).toBe(true);
    expect(presentation.editDriverInfo).toBe(true);
  });

  it('closes the driver editor and What-if when the focused project is removed', () => {
    const {appState, presentation, c} = threeOpenWithMiddleFocused();
    presentation.editDriver = true;
    presentation.editDriverInfo = true;

    appState.removeProject(1);

    expect(presentation.editDriver).toBe(false);
    expect(presentation.editDriverInfo).toBe(false);
    expect(appState.focusedProject()).toBe(c);
  });
});
