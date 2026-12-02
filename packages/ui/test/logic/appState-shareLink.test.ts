/**
 * A share link opens as a project of its own. It never takes the place of the project that was
 * focused, whose unsaved edits would go with it unasked.
 */
import {describe, expect, it} from 'vitest';
import {OpenISDProject, ProjectBuilder} from '@openisd/design';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';

function named(engine: Parameters<typeof ProjectBuilder.empty>[0], name: string): OpenISDProject {
  const p = ProjectBuilder.empty(engine);
  p.name.set(name);
  p.save();
  return p;
}

describe('applying a share link while projects are open', () => {
  it('adds the shared project and keeps the focused one, unsaved edits and all', () => {
    const {appState} = createAppStateFixture();
    const mine = named(appState.engine, 'mine');
    appState.addProject(mine);
    mine.name.set('mine, edited');
    expect(mine.isModified()).toBe(true);
    const shared = named(appState.engine, 'shared');

    appState.applyState({project: shared, view: {ui: {}}});

    expect(appState.openProjects()).toEqual([mine, shared]);
    expect(appState.focusedProject()).toBe(shared);
    expect(mine.isModified()).toBe(true);
    expect(mine.name.value).toBe('mine, edited');
  });

  it('focuses the open project when the link is for one that is already open, adding no copy', () => {
    const {appState} = createAppStateFixture();
    const mine = named(appState.engine, 'mine');
    appState.addProject(mine);
    appState.addProject(named(appState.engine, 'other'));
    const again = OpenISDProject.fromOwprText(mine.toOwprText(), appState.engine);
    if (Array.isArray(again)) throw new Error('the project must load');
    expect(again.uuid()).toBe(mine.uuid());

    appState.applyState({project: again, view: {ui: {}}});

    expect(appState.openProjects()).toHaveLength(2);
    expect(appState.focusedProject()).toBe(mine);
  });
});
