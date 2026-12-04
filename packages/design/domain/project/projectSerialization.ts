import { openISDProjectSessionJsonSchema } from '../openisdSchema.js';
import { withSlimModel } from '../slimModel.js';
import { withMovedChamberQicl } from './movedChamberQicl.js';
import { CURRENT_SCHEMA_VERSION, upgradeToCurrent } from '../schemaVersion.js';
import type { OpenISDProjectJson, OpenISDProjectSessionJson } from '../openisdSchema.js';
import { blankInvalidNumbers, parseRepairing, type FieldPath, type Repaired } from '../schemaRepair.js';
import { withoutDerivedMarks } from '../derivedMarks.js';
import { retireLossMode } from './retiredLossMode.js';
import { singleEnteredVentPairs } from './singleEnteredVentPairs.js';
import { PROJECT_DEFAULT_DRIVER_WIRING } from './driverWiringDefault.js';
import { CompatSwitch } from './compatSwitch.js';
import { stringifyWithOverflow } from '../../json/stringifyWithOverflow.js';

/** The project with "Driver wiring" and "Impedance of one driver" written out, as every save does (plan 519, 4.1), also at one
 *  driver, so a later change of the driver count brings back the user's choice. A key the project holds is kept. */
function withDrivingKeys(project: OpenISDProjectJson): OpenISDProjectJson {
    return {
        ...project,
        driverEmbedding: {...project.driverEmbedding, driverWiring: project.driverEmbedding.driverWiring ?? PROJECT_DEFAULT_DRIVER_WIRING},
        advanced: {...project.advanced, winisdOneDriverImpedance: project.advanced.winisdOneDriverImpedance ?? CompatSwitch.ONE_DRIVER_IMPEDANCE.winisdValue},
    };
}

/** Serialises saved and ordinary edited states for persistence. The transient what-if is absent. */
export function sessionOf(id: string, name: string, saved: OpenISDProjectJson, edited: OpenISDProjectJson | null): OpenISDProjectSessionJson {
    return {
        id,
        label: name,
        saved: withDrivingKeys(structuredClone(saved)),
        edited: edited ? withDrivingKeys(structuredClone(edited)) : null,
    };
}

/** The session with its keys in the schema's order, so one project is always one text however its
 *  records were built (a converter, an edit, a load). What the schema does not accept comes back
 *  as it was: the repo that owns the text reports it. */
function canonicalOrNull(session: unknown): unknown {
    const stamped = isRecord(session) ? {...session, schemaVersion: CURRENT_SCHEMA_VERSION} : session;
    const result = openISDProjectSessionJsonSchema.safeParse(stamped);
    return result.success ? result.data : null;
}

function canonicalSession(session: unknown): unknown {
    return canonicalOrNull(session) ?? session;
}

/** A session as `.owpr` text — openisd's own format. Lossless: there is nothing to drop and no
 *  error to report. */
export function owprTextOf(session: OpenISDProjectSessionJson): string {
    return stringifyWithOverflow(canonicalSession(session), {replacer: withoutDerivedMarks, indent: 2});
}

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** A session as the text browser storage holds it: one compact line, without what the load
 *  works out again. `.owpr` files keep their indented form with everything in it. */
export function storedTextOf(session: OpenISDProjectSessionJson): string {
    return stringifyWithOverflow(canonicalSession(session), {replacer: withoutDerivedMarks});
}

/** A text written before projects carried an id gets one here, once, when it is read; a text
 *  that has one is returned as it was. */
function withProjectId(parsed: unknown, newId: () => string): unknown {
    return isRecord(parsed) && !('id' in parsed) ? {id: newId(), ...parsed} : parsed;
}

/** A session text that holds no `edited` key (a hand-made or very old text, or a synced document from a build
 *  that dropped it) has no unsaved edits: it gets `edited: null`, never a refusal. A text that states its unsaved layer keeps it. */
function withEditedLayer(parsed: unknown): unknown {
    return isRecord(parsed) && isRecord(parsed.saved) && !('edited' in parsed) ? {...parsed, edited: null} : parsed;
}

/** Cursor text was briefly written by an unreleased build. Cursor position is transient, so
 * discard that legacy draft on load; it is never a project field and is never written back. */
function withoutLegacyCursorDraft(parsed: unknown): unknown {
    if (!isRecord(parsed)) return parsed;
    const strip = (state: unknown): unknown => {
        if (!isRecord(state) || !('cursorDraft' in state)) return state;
        const {cursorDraft: _discarded, ...project} = state;
        return project;
    };
    return {...parsed, saved: strip(parsed.saved), edited: strip(parsed.edited)};
}

/** A stored or `.owpr` project text as `storedTextOf` writes it; null when the text is not a
 *  project session, which the repo that owns it reports and this leaves untouched. */
export function compactedStoredText(text: string): string | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return null;
    }
    if (!isRecord(parsed) || !isRecord(parsed.saved)) return null;
    const upgraded = upgradeToCurrent(withoutLegacyCursorDraft(parsed));
    if ('refusal' in upgraded) return null;
    const canonical = canonicalOrNull(upgraded.value) ?? withSlimModel(
        typeof parsed.id === 'string' && typeof parsed.label === 'string' && 'edited' in parsed
            ? upgraded.value
            : parsed,
    );
    return stringifyWithOverflow(canonical, {replacer: withoutDerivedMarks});
}

/** `.owpr` text parsed and validated, or everything wrong with it. Stops short of building an
 *  `OpenISDProject`: minting its identity and attaching the engine is
 *  `OpenISDProject.fromOwprText`'s own job, not this function's. */
export function parseOwprSession(text: string, newId: () => string): { session: OpenISDProjectSessionJson } | { errors: string[] } {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {errors: ['not valid JSON']};
    }
    const upgraded = upgradeToCurrent(withoutLegacyCursorDraft(withEditedLayer(withProjectId(parsed, newId))));
    if ('refusal' in upgraded) return {errors: [upgraded.refusal]};
    const result = openISDProjectSessionJsonSchema.safeParse(withMovedChamberQicl(upgraded.value));
    if (!result.success) {
        return {errors: result.error.issues.map(issue => issue.path.length === 0
            ? issue.message
            : `'${issue.path.join('.')}': ${issue.message}`)};
    }
    return {session: singleEnteredVentPairs(retireLossMode(result.data).session).session};
}

import {withoutImportSku} from './withoutImportSku.js';
import {sessionFieldDefault} from './sessionFieldDefaults.js';

/** `.owpr` text parsed with every failing field given its default (`sessionFieldDefault`), or removed so the
 *  schema's own applies, and which ones were; an unsaved layer that cannot be repaired is dropped, so the saved
 *  design still opens. Refused only when the text is not JSON or its saved design cannot be read at all. */
export function parseOwprSessionRepairing(text: string, newId: () => string): (Repaired<OpenISDProjectSessionJson> & {blanked: readonly FieldPath[]}) | string[] {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return ['not valid JSON'];
    }
    const upgraded = upgradeToCurrent(withoutLegacyCursorDraft(withEditedLayer(withProjectId(parsed, newId))));
    if ('refusal' in upgraded) return [upgraded.refusal];
    const {value, blanked} = blankInvalidNumbers(
        openISDProjectSessionJsonSchema, withMovedChamberQicl(upgraded.value), path => {
            const fallback = sessionFieldDefault(path);
            return fallback !== null && fallback !== 'refuse' && fallback.value === null;
        },
    );
    const repaired = parseRepairing(openISDProjectSessionJsonSchema, value, sessionFieldDefault);
    if (Array.isArray(repaired)) return repaired;
    const retired = retireLossMode(repaired.value);
    const paired = singleEnteredVentPairs(retired.session);
    const unstated = withoutImportSku(paired.session);
    return {value: unstated.session, blanked, repaired: [...blanked, ...repaired.repaired, ...retired.repaired, ...paired.repaired, ...unstated.repaired]};
}
