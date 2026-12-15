/**
 * Adds locally created or imported projects to the collection when they open.
 * A project opened from a share link enters the collection when the user saves it.
 * If an automatic write fails, the new project is closed and the user is told.
 */
import {watch} from 'vue';
import type {ProjectRepo} from '@openisd/persistence';
import type {AppState} from './appState.js';

export interface NewProjectStoreDeps {
  readonly projectRepo: Pick<ProjectRepo, 'isStored' | 'storeNew'>;
  readonly appState: Pick<AppState, 'openProjects' | 'removeProject' | 'isSharedProject'>;
  /** Called once for each project the store would not take (it has been closed again). */
  readonly onFailed: () => void;
}

/** Start storing. Stores what is open now, then each project as it opens. Returns the stop. */
export function startStoringNewProjects(deps: NewProjectStoreDeps): () => void {
  const {projectRepo, appState} = deps;
  const storeOpen = (closeRefused: boolean): void => {
    for (const project of [...appState.openProjects()]) {
      if (appState.isSharedProject(project) || projectRepo.isStored(project)) continue;
      if (projectRepo.storeNew(project).kind === 'failed') {
        if (closeRefused) appState.removeProject(appState.openProjects().indexOf(project));
        deps.onFailed();
      }
    }
  };
  // What was open before this started is the user's already: a refusal is reported, not closed.
  storeOpen(false);
  return watch(() => appState.openProjects().length, () => storeOpen(true), {flush: 'sync'});
}
