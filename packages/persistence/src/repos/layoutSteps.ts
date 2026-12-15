/** The layout steps, in order, one per layout the store has moved through. A step is never edited
 *  once shipped: a later layout adds a step. Each is proved against its golden dumps by
 *  `storageUpgrade.test.ts`. */
import type {FileJson, LayoutStep, StoreData} from './layoutMigration.js';
import {OpenISDDriver, OpenISDPassiveRadiatorStandalone, OpenISDProject} from '@openisd/design';
import type {Engine} from '@openisd/design/engine';
import {
  OPENISD_MY_DRIVERS_KEY, OPENISD_MY_PASSIVE_RADIATORS_KEY, OPENISD_OPEN_SESSIONS_KEY, OPENISD_PROJECTS_KEY, OPENISD_QUARANTINE_SESSION_KEY, OPENISD_STATE_KEY,
} from './storageKeys.js';

function parsed(text: string): unknown {
  try { return JSON.parse(text); } catch { return undefined; }
}

function isUnknownArray(value: unknown): value is readonly unknown[] {
  return Array.isArray(value);
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The list a layout-1 saved-entries bucket holds: a bare array, or `{schema, entries}`. */
function entriesOfBucket(value: unknown): readonly unknown[] | null {
  if (isUnknownArray(value)) return value;
  if (isRecord(value) && isUnknownArray(value.entries)) return value.entries;
  return null;
}

/** Layout 1 -> 2: in-store records drop their own version. My Drivers and My Passive Radiators
 *  were `{schema: 1, entries}` (or a bare array before that); saved projects were
 *  `{version: 1, entries}`. All are `{entries}` now; the store's layout covers them. A text that
 *  is not a readable bucket stays exactly as it is: the repo that owns it reports it. */
const STEP_1_TO_2: LayoutStep = {
  from: 1,
  migrate(data: StoreData): StoreData {
    const next: Record<string, string> = {...data};
    for (const key of [OPENISD_MY_DRIVERS_KEY, OPENISD_MY_PASSIVE_RADIATORS_KEY, OPENISD_PROJECTS_KEY]) {
      const text = data[key];
      if (text === undefined) continue;
      const entries = entriesOfBucket(parsed(text));
      if (entries !== null) next[key] = JSON.stringify({entries});
    }
    return next;
  },
  /** Exported `.owpr` and `.owdr` files did not change between layouts 1 and 2. */
  migrateFile: (file: FileJson): FileJson => file,
};

/** A project id this app writes: a UUID. Every build since July 2026 keys entries this way. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `entry` (`{id, text, ...}`) with its project text carrying `id` as the project id, and `id` as its key. */
function entryWithProjectId(entry: unknown, id: string, engine: Engine): unknown {
  if (!isRecord(entry) || typeof entry.id !== 'string' || typeof entry.text !== 'string') return entry;
  const text = OpenISDProject.textWithId(entry.text, id, engine);
  return text === null ? entry : {...entry, id, text};
}

/** The bucket text `value` (`{entries: [...]}` plus any other fields) with every entry's project
 *  text carrying its entry id; a text that is not a readable bucket stays exactly as it is. */
function bucketWithProjectIds(value: string | undefined, engine: Engine, newId: () => string): string | undefined {
  if (value === undefined) return undefined;
  const bucket = parsed(value);
  if (!isRecord(bucket) || !isUnknownArray(bucket.entries)) return value;
  // A key that is not a UUID (hand-made or damaged data) is replaced by a new one, in the key and the text alike.
  const renamed = new Map<string, string>();
  const entries = bucket.entries.map(entry => {
    if (!isRecord(entry) || typeof entry.id !== 'string') return entry;
    const id = UUID_PATTERN.test(entry.id) ? entry.id : (renamed.get(entry.id) ?? newId());
    if (id !== entry.id) renamed.set(entry.id, id);
    return entryWithProjectId(entry, id, engine);
  });
  const focusedId = typeof bucket.focusedId === 'string' ? renamed.get(bucket.focusedId) : undefined;
  return JSON.stringify({...bucket, entries, ...(focusedId === undefined ? {} : {focusedId})});
}

/** The id of the saved project entry whose text is `text`, or a new id from `newId` when no saved
 *  entry holds that text: two such autosaves (or two devices) never share an id. */
function savedEntryIdOf(text: string, savedBucket: string | undefined, newId: () => string): string {
  const bucket = savedBucket === undefined ? undefined : parsed(savedBucket);
  if (!isRecord(bucket) || !isUnknownArray(bucket.entries)) return newId();
  const same = bucket.entries.find(entry => isRecord(entry) && entry.text === text && typeof entry.id === 'string');
  return isRecord(same) && typeof same.id === 'string' ? same.id : newId();
}

/** Layout 2 -> 3: every stored project carries a durable id inside its text (QO312). A
 *  saved project and an open-session project take the id of the entry that holds them, the one
 *  key they were already found by; the autosave text takes the id of the saved entry with the
 *  same text, or a new id from `newId` when none matches. The same pass loads and writes each project the way every later write does: the
 *  embedded driver id is the null GUID, the keys are in the canonical order and calculated values
 *  are present. A text that is not a readable project stays exactly as it is. Exported `.owpr` files are not touched: a file with no id is given one when it is opened. */
function stepTwoToThree(engine: Engine, newId: () => string): LayoutStep {
  return {
    from: 2,
    migrate(data: StoreData): StoreData {
      const next: Record<string, string> = {...data};
      const saved = bucketWithProjectIds(data[OPENISD_PROJECTS_KEY], engine, newId);
      if (saved !== undefined) next[OPENISD_PROJECTS_KEY] = saved;
      const open = bucketWithProjectIds(data[OPENISD_OPEN_SESSIONS_KEY], engine, newId);
      if (open !== undefined) next[OPENISD_OPEN_SESSIONS_KEY] = open;
      const quarantined = bucketWithProjectIds(data[OPENISD_QUARANTINE_SESSION_KEY], engine, newId);
      if (quarantined !== undefined) next[OPENISD_QUARANTINE_SESSION_KEY] = quarantined;
      const autosave = data[OPENISD_STATE_KEY];
      if (autosave !== undefined) {
        const text = OpenISDProject.textWithId(autosave, savedEntryIdOf(autosave, data[OPENISD_PROJECTS_KEY], newId), engine);
        if (text !== null) next[OPENISD_STATE_KEY] = text;
      }
      return next;
    },
    migrateFile: (file: FileJson): FileJson => file,
  };
}

/** `text` (a stored project) written again as the current app writes it, under its own id; a text
 *  that is not a readable project stays exactly as it is. */
function projectTextResaved(text: string, engine: Engine): string {
  const project = parsed(text);
  if (!isRecord(project) || typeof project.id !== 'string') return text;
  return OpenISDProject.textWithId(text, project.id, engine) ?? text;
}

/** The bucket text `value` (`{entries: [{text, ...}]}`) with each project text written again. */
function bucketResaved(value: string | undefined, engine: Engine): string | undefined {
  if (value === undefined) return undefined;
  const bucket = parsed(value);
  if (!isRecord(bucket) || !isUnknownArray(bucket.entries)) return value;
  const entries = bucket.entries.map((entry): unknown =>
    isRecord(entry) && typeof entry.text === 'string' ? {...entry, text: projectTextResaved(entry.text, engine)} : entry);
  return JSON.stringify({...bucket, entries});
}

/** A library bucket text (`{entries: [{uuid, record}]}`) with each record read and written again by `resave`;
 *  a record it cannot read stays as it is. */
function libraryResaved(value: string | undefined, resave: (record: unknown) => unknown): string | undefined {
  if (value === undefined) return undefined;
  const bucket = parsed(value);
  if (!isRecord(bucket) || !isUnknownArray(bucket.entries)) return value;
  const entries = bucket.entries.map((entry): unknown =>
    isRecord(entry) && 'record' in entry ? {...entry, record: resave(entry.record)} : entry);
  return JSON.stringify({...bucket, entries});
}

/** Every stored project, driver and passive radiator read through the upgrade and written again the
 *  way every later write does it. Layout 3 -> 4: each carries `schemaVersion` (QO395). Layout 4 -> 5:
 *  each is in the slim model, so a record the layout-4 build wrote with readings, quality and the
 *  rest sheds them once. Layout 5 -> 6: each project is at data version 5, where the project's `wiring` key is
 *  named `VCCon`, value kept (QO941, QO946.c18). Layout 6 -> 7: records gain excursion conventions
 *  and retain their stored excursion values. Layout 7 -> 8: a driver that states Mms but not Mmd gains a calculated
 *  Mmd marked C; no stated value changes. Exported files are upgraded by the domain when opened. */
function stepResavingEverything(from: number, engine: Engine): LayoutStep {
  return {
    from,
    migrate(data: StoreData): StoreData {
      const next: Record<string, string> = {...data};
      for (const key of [OPENISD_PROJECTS_KEY, OPENISD_OPEN_SESSIONS_KEY, OPENISD_QUARANTINE_SESSION_KEY]) {
        const resaved = bucketResaved(data[key], engine);
        if (resaved !== undefined) next[key] = resaved;
      }
      const autosave = data[OPENISD_STATE_KEY];
      if (autosave !== undefined) next[OPENISD_STATE_KEY] = projectTextResaved(autosave, engine);
      const drivers = libraryResaved(data[OPENISD_MY_DRIVERS_KEY], record => {
        const driver = OpenISDDriver.fromConformingRecord(record, engine);
        if (Array.isArray(driver)) return record;
        // Read the written record once more: a field the first read calculated (layout 8: Mmd) then takes its place among the others.
        const settled = OpenISDDriver.fromConformingRecord(driver.cloneDriver(), engine);
        return Array.isArray(settled) ? driver.cloneDriver() : settled.cloneDriver();
      });
      if (drivers !== undefined) next[OPENISD_MY_DRIVERS_KEY] = drivers;
      const radiators = libraryResaved(data[OPENISD_MY_PASSIVE_RADIATORS_KEY], record => {
        const radiator = OpenISDPassiveRadiatorStandalone.fromConformingRecord(record);
        return Array.isArray(radiator) ? record : radiator.clonePassiveRadiator();
      });
      if (radiators !== undefined) next[OPENISD_MY_PASSIVE_RADIATORS_KEY] = radiators;
      return next;
    },
    migrateFile: (file: FileJson): FileJson => file,
  };
}

/** The steps that bring an older store up to the current layout. Step 2 to 3 loads and writes each
 *  stored project, so it takes an engine from the caller. The app gives it one with
 *  default settings: the store (and so the app's settings) is not readable until it is migrated.
 *  It also takes the source of new project ids. */
export function createLayoutSteps(engine: Engine, newId: () => string): readonly LayoutStep[] {
  return [
    STEP_1_TO_2, stepTwoToThree(engine, newId),
    stepResavingEverything(3, engine), stepResavingEverything(4, engine),
    stepResavingEverything(5, engine), stepResavingEverything(6, engine), stepResavingEverything(7, engine),
  ];
}
