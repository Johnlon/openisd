/** What OpenISD holds in this browser now, read for the storage notices and warnings. */
import type {StoredUse} from '@openisd/design/fields';
import type {ProjectRepo, StorageUsage} from '@openisd/persistence';

export function storedUseOf(projectRepo: ProjectRepo, storageUsage: StorageUsage): StoredUse {
  const projects = projectRepo.listStoredProjects();
  const use = {projectCount: projects.length, localBytes: storageUsage.report().total};
  const readable = projects.filter(project => project.kind === 'readable' && project.bytes > 0);
  if (readable.length === 0) return use;
  const projectBytes = readable.reduce((total, project) => total + project.bytes, 0);
  return {...use, averageProjectBytes: Math.ceil(projectBytes / readable.length)};
}
