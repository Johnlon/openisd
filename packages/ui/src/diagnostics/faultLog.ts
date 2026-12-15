/**
 * Fault log — makes a runtime failure VISIBLE, and offers the smallest repair that fixes it.
 *
 * A thrown exception in a Vue computed kills that computed and nothing else. The page keeps
 * rendering, the console fills up, and the user sees a panel that is merely blank or stale.
 * That is how a build shipped with every driver-panel computation throwing and still looked
 * "loaded" — `bugs/archive/BUG_20260817_deploy_verifies_asset_freshness_but_never_that_the_app_runs.md`.
 *
 * Two jobs:
 *
 *  1. CATCH AND SHOW. Uncaught errors, unhandled rejections and `console.error` are recorded
 *     with the state that produced them, and the UI raises a dialog on the first one. Silence
 *     is not an option a diagnostic tool gets to choose.
 *  2. OFFER THE LEAST DESTRUCTIVE REPAIR THAT WORKS. Every fix declares what it KEEPS and what
 *     it LOSES, and they are presented smallest-blast-radius first. "Clear all saved state" is
 *     the last resort, never the first offer — an unexpected app state is still the user's
 *     work, and throwing it away to clear an error destroys the evidence too.
 */

import type {AppSettingsRepo, ProjectRepairReport, StoreName, ViewStateRepo} from '@openisd/persistence';

/** Writes a file the user keeps — the backup every repair takes before it changes stored state. */
export type SaveBackup = (fileName: string, text: string) => void;

/** Where a fault came from. Only a loader that names its store (`StoredDataFault`) blames stored
 *  data; a stack stamped by the dev server's hot reload is a half-reloaded page, not a bug; every
 *  other fault is running code. */
export type FaultOrigin =
  | { readonly kind: 'stored-data'; readonly store: StoreName }
  | { readonly kind: 'dev-reload' }
  | { readonly kind: 'code' };

export function originLabel(origin: FaultOrigin): string {
  switch (origin.kind) {
    case 'stored-data': return `stored data (${origin.store})`;
    case 'dev-reload': return 'dev reload';
    case 'code': return 'running code';
  }
}

/** Vite stamps a hot-reloaded module's URL with `?t=<timestamp>`. */
function hasHotReloadStamp(stack: string | undefined): boolean {
  return stack !== undefined && /[?&]t=\d+/.test(stack);
}

/** Names the store a thrown value came from, or null when it is not stored-data fault. Injected:
 *  the fault log is a service and may not import the persistence service that defines the type. */
export type StoreOfFault = (thrown: unknown) => StoreName | null;

function originOf(thrown: unknown, stack: string | undefined, storeOf: StoreOfFault): FaultOrigin {
  const store = storeOf(thrown);
  if (store !== null) return { kind: 'stored-data', store };
  if (hasHotReloadStamp(stack)) return { kind: 'dev-reload' };
  return { kind: 'code' };
}

/** The Cloud sync block, built where the cloud sync lives: the fault log may not import it. */
export interface CloudSyncText {
  lines(): readonly string[];
  /** The summary line when cloud sync holds an error, else null. */
  summary(): string | null;
}

/** The browser storage line, built where the storage port lives. */
export interface StorageText {
  lines(): readonly string[];
}

export interface Fault {
  /** Monotonic id so the UI can key a list without an index. */
  id: number;
  kind: 'exception' | 'rejection' | 'console';
  origin: FaultOrigin;
  /** `originLabel(origin)`, for a screen that may not import this module. */
  originLabel: string;
  message: string;
  stack?: string;
  /** When it happened, ISO, for the copyable report. */
  at: string;
  /** How many times this same message has fired — a throwing computed repeats on every tick. */
  count: number;
}

/**
 * One repair.
 *
 * `impact` orders the ladder and IS the user-facing promise: a fix must never destroy more
 * than its own line says. `probe` decides whether the fix is even applicable, so the dialog
 * offers only repairs that address the state actually on this machine.
 */
export interface QuickFix {
  id: string;
  /** The store this repair resets; it is offered only for a fault that names it. */
  store: StoreName;
  title: string;
  /** Smaller is safer. The list is sorted on this. */
  impact: number;
  /** What survives. Shown verbatim. */
  keeps: string;
  /** What does not. Shown verbatim; empty string means "nothing is lost". */
  loses: string;
  /** True when this machine's stored state has the defect this fix repairs. */
  probe: () => boolean;
  /** Repair it, after handing `saveBackup` everything it is about to change. Returns a
   *  human-readable account of what changed. */
  apply: (saveBackup: SaveBackup) => string;
}

/** The stored records a repair may reset — each through its own repo. */
export interface ResettableRecords {
  readonly view: ViewStateRepo;
  readonly appSettings: AppSettingsRepo;
}

/** How a reset ended: the record was reset, nothing was stored, or the whole-store backup that
 *  must come first did not fit and the record was kept. */
type ResetOutcome = 'reset' | 'nothingStored' | 'noRoom';

/** Hand a record's stored text to `saveBackup`, then reset it. */
function backUpAndReset(record: ViewStateRepo | AppSettingsRepo, fileName: string, saveBackup: SaveBackup): ResetOutcome {
  const raw = record.exportRaw();
  if (raw === null) return 'nothingStored';
  saveBackup(fileName, raw);
  return record.reset() ? 'reset' : 'noRoom';
}

/** What the repair tells the user for each way a reset ended. */
function resetAccount(outcome: ResetOutcome, done: string, nothing: string): string {
  switch (outcome) {
    case 'reset': return done;
    case 'nothingStored': return nothing;
    case 'noRoom': return 'Nothing was reset. There is no room in this browser to back up your saved data first. Export it, then try again.';
  }
}

/**
 * The built-in ladder.
 *
 * Ordered by what the user loses. Every rung backs up what it changes before changing it, and no
 * rung deletes a design, a project or a saved driver: those are the user's work, and a fault in
 * the running code is never a reason to lose them.
 */
export function repairLadder({ view, appSettings }: ResettableRecords): readonly QuickFix[] {
  return [
    {
      id: 'reset-view',
      store: 'view',
      title: 'Reset the chart layout and panels',
      impact: 2,
      keeps: 'every project, design, filter, My Drivers and your Options',
      loses: 'chart layout, open panels and which tab is shown (a backup file is saved first)',
      probe: () => view.exportRaw() !== null,
      apply: (saveBackup) => resetAccount(backUpAndReset(view, 'openisd_view.backup.json', saveBackup),
        'Saved a backup of the chart layout, then reset it.', 'There was no stored chart layout.'),
    },
    {
      id: 'reset-app-settings',
      store: 'options',
      title: 'Reset Options to their defaults',
      impact: 3,
      keeps: 'every project, design, filter, chart layout and My Drivers',
      loses: 'Options settings such as the environment defaults (a backup file is saved first)',
      probe: () => appSettings.exportRaw() !== null,
      apply: (saveBackup) => resetAccount(backUpAndReset(appSettings, 'openisd_app_settings.backup.json', saveBackup),
        'Saved a backup of Options, then reset them.', 'There were no stored Options.'),
    },
  ];
}

/** A project that loaded only after fields were reset — shown to the user, never silent. */
export interface RepairNotice {
  readonly projectName: string;
  /** Each reset field as a dotted path, e.g. `saved.box.portVelocityLimit_m_per_s`. */
  readonly fields: readonly string[];
  readonly blanked?: readonly string[];
  /** Where the text as it was is kept; null when the source (a file, a link) still has it. */
  readonly backupKey: string | null;
}

export interface FaultLog {
  /** Every distinct fault, newest last. */
  faults: Fault[];
  /** Every project repaired while loading, oldest first. */
  repairs: RepairNotice[];
  /** Record a load-time repair and raise the dialog. */
  recordRepair: (report: ProjectRepairReport) => void;
  /** Save the backed-up original of a repaired project as a file. False when none is kept. */
  downloadOriginal: (notice: RepairNotice) => boolean;
  /** Repairs whose `probe()` says they apply to this machine, least destructive first. */
  applicable: () => QuickFix[];
  /** Run one repair, giving it the backup writer. */
  repair: (fix: QuickFix) => string;
  /** A copyable report: the faults, the last cloud sync error, the stored-state shape, and the build. */
  report: () => string;
  /** The Cloud sync block: the connection, the last attempt and the last error in full. */
  cloudSyncLines: () => readonly string[];
  /** "Persistent storage: granted". */
  storageLines: () => readonly string[];
  /** The summary line when cloud sync holds an error, else null. */
  cloudSyncSummary: () => string | null;
  /** Start listening. Idempotent. */
  install: () => void;
  /** Called whenever a repair is recorded — raises the dialog too. */
  onRepair: (fn: () => void) => void;
  /** Called whenever a NEW fault is recorded — the UI hook that raises the dialog. */
  onFault: (fn: (f: Fault) => void) => void;
}

/** `records` is a thunk: the fault log is created before the repos (so a fault while the app is
 *  being wired is still caught); until they exist, no repair is offered. */
/** `keptCopy` reads the record text a repair kept under `key`, or null when none is held. */
export function createFaultLog(
  saveBackup: SaveBackup, records: () => ResettableRecords, storeOf: StoreOfFault, cloudSync: CloudSyncText,
  storage: StorageText, keptCopy: (key: string) => string | null,
  storedSizes: () => string,
): FaultLog {
  function ladder(): readonly QuickFix[] {
    try { return repairLadder(records()); } catch { return []; }
  }
  const faults: Fault[] = [];
  const listeners: Array<(f: Fault) => void> = [];
  const repairListeners: Array<() => void> = [];
  const repairs: RepairNotice[] = [];
  let nextId = 1;
  let installed = false;

  function record(kind: Fault['kind'], message: string, thrown: unknown, stack?: string): void {
    // A throwing computed re-throws on every reactive tick. Counting repeats keeps the dialog
    // readable instead of showing the same line two hundred times.
    const same = faults.find(f => f.message === message && f.kind === kind);
    if (same) { same.count++; return; }
    const origin = originOf(thrown, stack, storeOf);
    const fault: Fault = { id: nextId++, kind, origin, originLabel: originLabel(origin), message, stack, at: new Date().toISOString(), count: 1 };
    faults.push(fault);
    // A half-reloaded dev page is recorded but never interrupts the user.
    if (fault.origin.kind !== 'dev-reload') for (const fn of listeners) fn(fault);
  }

  return {
    faults,
    repair: (fix) => fix.apply(saveBackup),
    repairs,
    recordRepair: (report) => {
      const blanked = report.blanked?.map(path => path.join('.')) ?? [];
      repairs.push({
        projectName: report.projectName,
        fields: report.repaired.map(path => path.join('.')).filter(field => !blanked.includes(field)),
        ...(blanked.length ? {blanked} : {}),
        backupKey: report.backupKey,
      });
      for (const fn of repairListeners) fn();
    },
    downloadOriginal: (notice) => {
      if (notice.backupKey === null) return false;
      const text = keptCopy(notice.backupKey);
      if (text === null) return false;
      saveBackup(`${notice.backupKey}.json`, text);
      return true;
    },
    onRepair: (fn) => { repairListeners.push(fn); },
    applicable: () => ladder()
      .filter(f => faults.some(x => x.origin.kind === 'stored-data' && x.origin.store === f.store))
      .filter(f => { try { return f.probe(); } catch { return false; } })
      .slice().sort((a, b) => a.impact - b.impact),
    cloudSyncLines: () => cloudSync.lines(),
    storageLines: () => storage.lines(),
    cloudSyncSummary: () => cloudSync.summary(),
    report: () => {
      const stored = (() => {
        try { return storedSizes(); } catch { return '(localStorage unavailable)'; }
      })();
      return [
        `OpenISD diagnostics — ${new Date().toISOString()}`,
        `url: ${location.href}`,
        `agent: ${navigator.userAgent}`,
        '',
        `faults (${faults.length}):`,
        ...faults.map(f => `  [${f.kind}] origin: ${originLabel(f.origin)} ×${f.count} ${f.message}\n${f.stack ? '    ' + f.stack.split('\n').slice(0, 6).join('\n    ') : ''}`),
        '',
        ...cloudSync.lines(),
        '',
        ...storage.lines(),
        '',
        'stored keys:',
        `  ${stored || '(none)'}`].join('\n');
    },
    install: () => {
      if (installed) return;
      installed = true;

      window.addEventListener('error', e => {
        // `ErrorEvent.error` is typed `any` by the DOM lib — it is whatever was thrown. Only an
        // Error carries a stack worth recording.
        const thrown: unknown = e.error;
        record('exception', e.message || String(thrown), thrown, thrown instanceof Error ? thrown.stack : undefined);
      });
      window.addEventListener('unhandledrejection', e => {
        const r: unknown = e.reason;
        record('rejection', r instanceof Error ? r.message : String(r), r,
          r instanceof Error ? r.stack : undefined);
      });

      // Vue swallows a throw inside a computed into console.error rather than letting it reach
      // window.onerror, so without this hook the exact fault class that started all of this
      // would be invisible here. The original is still called — the console stays intact.
      const original = console.error.bind(console);
      console.error = (...args: unknown[]) => {
        original(...args);
        const err = args.filter((a): a is Error => a instanceof Error)[0];
        record('console', err ? err.message : args.map(a => String(a)).join(' '), err, err?.stack);
      };
    },
    onFault: fn => { listeners.push(fn); },
  };
}
