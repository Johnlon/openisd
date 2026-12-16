import type {OpenISDProject} from '@openisd/design';

type Edit = ReturnType<OpenISDProject['captureEdit']>;
type History = {latest: Edit; undo: Edit[]; redo: Edit[]};

/** In-memory history for open projects. What-if edits have their own lifetime. */
export function createProjectEditHistory() {
    const history = new WeakMap<object, History>();
    const baselines = new WeakMap<OpenISDProject, OpenISDProject>();
    let restoring = false;

    function historyOf(project: OpenISDProject): History {
        const latest = project.captureEdit();
        const existing = history.get(latest.scope);
        if (existing) return existing;
        const initial = {latest, undo: [], redo: []};
        history.set(latest.scope, initial);
        return initial;
    }

    function observe(project: OpenISDProject): void {
        const entry = historyOf(project);
        if (!restoring && entry.latest.changed()) {
            entry.undo = [...entry.undo.slice(-29), entry.latest];
            entry.redo = [];
        }
        entry.latest = project.captureEdit();
    }

    function restore(project: OpenISDProject, direction: 'undo' | 'redo'): void {
        const entry = historyOf(project);
        const saved = entry[direction].pop();
        if (!saved?.active()) return;
        const opposite = direction === 'undo' ? 'redo' : 'undo';
        entry[opposite].push(project.captureEdit());
        restoring = true;
        try { saved.restore(); }
        finally { restoring = false; }
    }

    return {observe, historyOf, restore, baselines};
}
