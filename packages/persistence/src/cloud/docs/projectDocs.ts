import { newUuid } from '@openisd/design';
import {
  type DeviceName,
  type DocId,
  conflictCopyName,
  setProjectNameInBody,
  wrapDoc,
  unwrapDoc,
} from '@openisd/design/cloud';
import type { KeptCopy, LocalDoc, LocalDocs, LocalRead, PreparedConflict } from '../localDocs.js';
import type { ProjectRepo } from '../../repos/projectRepo.js';
import { createLayoutMigrator, type LayoutRules, type StoreData } from '../../repos/layoutMigration.js';
import { OPENISD_PROJECTS_KEY } from '../../repos/storageKeys.js';

export interface ProjectDocsDeps {
  readonly repo: ProjectRepo;
  readonly rules: LayoutRules;
  readonly now: () => number;
  /** Whether saved project `id` is in the Bin. */
  readonly binned: (id: string) => boolean;
  /** A pulled edit took project `name` out of the Bin; `editedOn` names the device that edited it. */
  readonly restoredFromBin: (name: string, editedOn: string) => void;
  /** A pull replaced saved project `id` with what device `from` saved ('' when it did not say); `before` is
   *  the text this device held for it until then, so an open project can tell whether it held more. */
  readonly replaced: (id: string, from: string, before: string) => void;
  /** This device's version of saved project `id` was kept as the conflict copy `copyId`. */
  readonly keptCopy: (id: string, copyId: string) => void;
}

export function createProjectDocs(deps: ProjectDocsDeps): LocalDocs {
  const { repo, rules } = deps;
  const migrator = createLayoutMigrator(rules);

  function list(): LocalRead {
    const res = repo.storedDocs();
    if (res.kind === 'unreadable') return { kind: 'unreadable' };
    const docs: LocalDoc[] = res.docs.map(e => ({
      id: { kind: 'project', uuid: e.id },
      body: e.body,
      layout: e.layout,
    }));
    return { kind: 'ok', docs };
  }

  function put(doc: LocalDoc, from: string): 'done' | 'refused' {
    if (doc.id.kind !== 'project') return 'refused';
    const wasBinned = deps.binned(doc.id.uuid);
    const before = storedBodyOf(doc.id.uuid);
    const res = repo.putStoredDoc(doc.id.uuid, doc.body);
    if (res === 'done' && before !== null) deps.replaced(doc.id.uuid, from, before);
    if (res === 'done' && wasBinned && !deps.binned(doc.id.uuid)) {
      deps.restoredFromBin(projectNameOfBody(doc.body) ?? 'Project', from);
    }
    return res;
  }

  /** The text the store holds for project `id`, or null when it holds none. */
  function storedBodyOf(id: string): string | null {
    const res = repo.storedDocs();
    return res.kind === 'ok' ? res.docs.find(d => d.id === id)?.body ?? null : null;
  }

  function remove(id: DocId): 'done' | 'refused' {
    if (id.kind !== 'project') return 'refused';
    return repo.removeStoredDoc(id.uuid);
  }

  function migrate(doc: LocalDoc): string | null {
    if (doc.id.kind !== 'project') return null;
    if (doc.layout === rules.layout) return doc.body;
    if (doc.layout > rules.layout) return null;
    const wrapped: StoreData = wrapDoc(OPENISD_PROJECTS_KEY, doc.id, doc.body, doc.layout);
    const migrated = migrator.migrate(wrapped, doc.layout);
    if (migrated === null) return null;
    return unwrapDoc(OPENISD_PROJECTS_KEY, doc.id, migrated);
  }

  function prepareConflictCopy(doc: LocalDoc, from: DeviceName, at_ms: number): PreparedConflict | null {
    if (doc.id.kind !== 'project') return null;
    const item = projectNameOfBody(doc.body) ?? 'Project';
    const name = conflictCopyName(item, from, at_ms);
    const body = setProjectNameInBody(doc.body, name);
    const newId = newUuid();
    const originalId = doc.id.uuid;
    return {
      copy: { id: { kind: 'project', uuid: newId }, body, item, name },
      save: () => repo.putStoredDoc(newId, body),
      kept: () => deps.keptCopy(originalId, newId),
    };
  }

  function putConflictCopy(doc: LocalDoc, from: DeviceName, at_ms: number): KeptCopy | 'refused' {
    return keepPreparedCopy(prepareConflictCopy(doc, from, at_ms));
  }

  return {
    kind: 'project',
    nameOf: doc => projectNameOfBody(doc.body) ?? '',
    list,
    put,
    remove,
    migrate,
    prepareConflictCopy,
    putConflictCopy,
  };
}

function projectNameOfBody(body: string): string | null {
  try {
    const parsed: unknown = JSON.parse(body);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;
    if ('label' in parsed && typeof parsed.label === 'string') return parsed.label;
    if ('meta' in parsed && typeof parsed.meta === 'object' && parsed.meta !== null && 'name' in parsed.meta && typeof parsed.meta.name === 'string') {
      return parsed.meta.name;
    }
    return null;
  } catch {
    return null;
  }
}

/** Saves a prepared conflict copy and marks it kept; 'refused' when there was nothing to keep or the save failed. */
export function keepPreparedCopy(prepared: PreparedConflict | null): KeptCopy | 'refused' {
  if (prepared === null || prepared.save() === 'refused') return 'refused';
  prepared.kept();
  return prepared.copy;
}
