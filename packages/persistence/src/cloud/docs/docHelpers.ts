import type { KeptCopy, PreparedConflict } from '../localDocs.js';

/** Saves a prepared conflict copy and marks it kept; 'refused' when there was nothing to keep or the save failed. */
export function keepPreparedCopy(prepared: PreparedConflict | null): KeptCopy | 'refused' {
  if (prepared === null || prepared.save() === 'refused') return 'refused';
  prepared.kept();
  return prepared.copy;
}
