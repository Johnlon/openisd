/**
 * A share link opens as a project of its own. It never takes the place of the project that was
 * focused, whose unsaved edits would go with it unasked.
 */
import {afterEach, describe, expect, it, vi} from 'vitest';
import {createFileStorage, createMemoryStorage} from '@openisd/persistence';
import {OpenISDProject, ProjectBuilder} from '@openisd/design';
import {createAppStateFixture} from '../fixtures/appStateFixture.js';
import {projectRepoOn} from '../fixtures/repoOn.js';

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

describe('a share link opened by someone else', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('opens two revisions from the same sender and refocuses an already-open revision', async () => {
    const {appState} = createAppStateFixture();
    const sender = named(appState.engine, 'First revision');
    const repo = projectRepoOn(appState.engine, createFileStorage(), createMemoryStorage(), 'http://localhost');
    vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash: ''});
    const view = {ui: {}};
    const firstUrl = await repo.stateToUrl(sender, view);
    sender.name.set('Second revision');
    sender.save();
    const secondUrl = await repo.stateToUrl(sender, view);
    async function open(url: string) {
      vi.stubGlobal('location', {hash: new URL(url).hash});
      const loaded = await repo.loadFromHash();
      if (loaded === null || Array.isArray(loaded)) throw new Error('the link must load');
      appState.applyState(loaded);
    }

    await open(firstUrl);
    appState.requireFocusedProject().name.set('Local edits');
    await open(secondUrl);
    expect(appState.openProjects().map(p => p.name.value)).toEqual(['Local edits', 'Second revision']);
    expect(appState.openProjects()[0]?.uuid()).not.toBe(appState.openProjects()[1]?.uuid());

    repo.saveOpenProjects(appState.openProjects(), appState.focusedProject(), new Set(), appState.sharedProjects());
    const session = repo.loadOpenProjects();
    if (session === null || Array.isArray(session)) throw new Error('the session must load');
    appState.restoreProjects(session.projects, session.focusedIndex, session.traceHidden, session.shared);
    for (const [url, name] of [[firstUrl, 'Local edits'], [secondUrl, 'Second revision']] as const) {
      await open(url);
      expect(appState.requireFocusedProject().name.value).toBe(name);
    }
    expect(appState.openProjects()).toHaveLength(2);
  });

  it('shows the charts as the sender had them and leaves the recipient\'s Username as it was', async () => {
    const sender = createAppStateFixture();
    sender.presentation.ui.username = 'probe-sender-303030';
    sender.presentation.sweepRange = {min: 2.5, max: 4321};
    sender.presentation.yRanges = {SPL: {min: 61, max: 97}};
    sender.appState.addProject(named(sender.appState.engine, 'shared'));
    vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash: ''});
    const url = await projectRepoOn(sender.appState.engine, createFileStorage(), createMemoryStorage(), 'http://localhost')
      .stateToUrl(sender.appState.requireFocusedProject(), sender.appState.currentViewSnapshot());

    const recipient = createAppStateFixture();
    recipient.presentation.ui.username = 'probe-recipient-313131';
    vi.stubGlobal('location', {origin: 'https://openisd.test', pathname: '/', hash: url.slice(url.indexOf('#'))});
    const loaded = await projectRepoOn(recipient.appState.engine, createFileStorage(), createMemoryStorage(), 'http://localhost').loadFromHash();
    if (loaded === null || Array.isArray(loaded)) throw new Error('the link must load');
    recipient.appState.applyState(loaded);

    expect(recipient.appState.focusedProject()?.name.value).toBe('shared');
    expect(recipient.presentation.ui.username).toBe('probe-recipient-313131');
    expect(recipient.presentation.sweepRange).toEqual({min: 2.5, max: 4321});
    expect(recipient.presentation.yRanges).toEqual({SPL: {min: 61, max: 97}});
  });
});
