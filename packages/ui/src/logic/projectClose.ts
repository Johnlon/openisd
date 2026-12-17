import type {OpenISDProject} from '@openisd/design';
import type {ProjectRepo} from '@openisd/persistence';
import type {DesignIO} from './applicationIO.js';
import type {AppState} from './appState.js';
import type {ConfirmPort} from './confirmPort.js';

export function needsCloseDecision(project:OpenISDProject, repo:Pick<ProjectRepo,'isStored'>):boolean {
  return project.isModified() || project.hasWhatIfChanges() || !repo.isStored(project);
}

export function closeMessage(project:OpenISDProject, stored:boolean):string {
  const warning = !stored ? 'This design has no saved copy on this device. Closing without saving removes it from this session.'
    : project.isModified() ? 'Closing without saving loses the changes since your last save.' : '';
  const temporary = project.isWhatIfActive() ? 'Saving or closing discards temporary What-if changes. Cancel to keep working on them.' : '';
  return [warning,temporary].filter(Boolean).join(' ');
}

/** Always save the row that was selected, even if a different design is active. */
export async function closeWithDecision(project:OpenISDProject,
  state:Pick<AppState,'openProjects'|'removeProject'|'projectDisplayName'>,
  repo:Pick<ProjectRepo,'isStored'>, io:Pick<DesignIO,'saveProjectRecord'>, confirm:ConfirmPort):Promise<void> {
  if (needsCloseDecision(project,repo)) {
    const stored=repo.isStored(project);
    let abandon=false;
    const save=await confirm.ask({
      title:'Close '+state.projectDisplayName(project)+'?',
      message:closeMessage(project,stored),
      confirmLabel:'Save and close',
      cancelLabel:'Cancel',
      abandon:{label:stored?'Abandon changes':'Close without saving', select:()=>{abandon=true;}},
    });
    if (!state.openProjects().includes(project)) return;
    if (!abandon && (!save || !await io.saveProjectRecord(project))) return;
  }
  const index=state.openProjects().indexOf(project);
  if (index>=0) state.removeProject(index);
}
