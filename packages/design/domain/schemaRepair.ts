import type {z} from 'zod';

/** Where a field sits in a stored record: the keys from the record's root down to it. */
export type FieldPath = readonly (string | number)[];

/** A record that parsed after `repaired` fields were given a default, or removed so the schema's own applies. */
export interface Repaired<T> {
    readonly value: T;
    readonly repaired: readonly FieldPath[];
}

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** The issue's path as record keys, or null when it holds a symbol (not a stored key). */
function keysOf(path: readonly PropertyKey[]): FieldPath | null {
    const keys: (string | number)[] = [];
    for (const key of path) {
        if (typeof key === 'symbol') return null;
        keys.push(key);
    }
    return keys;
}

function valueAt(root: unknown, path: FieldPath): unknown {
    let here = root;
    for (const key of path) {
        if (Array.isArray(here) && typeof key === 'number') here = here[key];
        else if (isRecord(here) && typeof key === 'string') here = here[key];
        else return undefined;
    }
    return here;
}

/** Remove the value at `path`. False when there is nothing there to remove. */
function removeAt(root: unknown, path: FieldPath): boolean {
    const last = path[path.length - 1];
    const parent = valueAt(root, path.slice(0, -1));
    if (Array.isArray(parent) && typeof last === 'number' && last < parent.length) {
        parent.splice(last, 1);
        return true;
    }
    if (isRecord(parent) && typeof last === 'string' && last in parent) {
        return Reflect.deleteProperty(parent, last);
    }
    return false;
}

/** Write `value` at `path`, present or not. False when the parent is not there to hold it. */
function writeAt(root: unknown, path: FieldPath, value: unknown): boolean {
    const last = path[path.length - 1];
    const parent = valueAt(root, path.slice(0, -1));
    if (isRecord(parent) && typeof last === 'string') {
        parent[last] = value;
        return true;
    }
    return false;
}

/** A number field, including a dimension that also accepts signed overflow. */
function numericIssue(issue: z.core.$ZodIssue): boolean {
    if (issue.code === 'invalid_type') return issue.expected === 'number';
    return issue.code === 'invalid_union' && issue.errors.some(branch =>
        branch.some(problem => problem.path.length === 0 && numericIssue(problem)));
}

/** Blank malformed values only where the existing format represents an empty number.
 *  A required scalar with no empty representation is left to the caller's normal validation. */
export function blankInvalidNumbers(
    schema: z.ZodType, input: unknown, blankAt: (path: FieldPath) => boolean,
): {value: unknown; blanked: FieldPath[]} {
    const result = schema.safeParse(input);
    if (result.success) return {value: input, blanked: []};
    const value: unknown = structuredClone(input);
    const blanked: FieldPath[] = [];
    for (const issue of result.error.issues) {
        const path = keysOf(issue.path);
        if (path === null || path.length === 0 || !numericIssue(issue)) continue;
        const supplied = valueAt(value, path);
        // A finite number is not malformed; an overflowing one (`1e999` in the file, read as
        // Infinity) is, where the field holds finite numbers only.
        if (supplied === undefined || (typeof supplied === 'number' && Number.isFinite(supplied))) continue;
        const entryPath = path.slice(0, -1);
        const entry = valueAt(value, entryPath);
        const key = path[path.length - 1];
        const optionalNumber = entryPath.at(-1) === 'nominal_size_cm'
            || (isRecord(entry) && (entry.state === 'E' || entry.state === 'C'));
        if (key === 'value' && optionalNumber) {
            if (removeAt(value, entryPath)) blanked.push(entryPath);
        } else if (blankAt(path) && writeAt(value, path, null)) {
            blanked.push(path);
        }
    }
    return {value, blanked};
}

/** The value a field the record must hold is given when the stored one fails: `{value}`, or null
 *  where the field has none, so it is removed (and, when the record requires it, its parent with it).
 *  `'refuse'`: nothing can stand in for this field, and the record is refused with its messages. */
export type DefaultAt = (path: FieldPath) => { readonly value: unknown } | 'refuse' | null;

function messagesOf(issues: readonly z.core.$ZodIssue[]): string[] {
    return issues.map(issue => issue.path.length === 0
        ? issue.message
        : `'${issue.path.map(String).join('.')}': ${issue.message}`);
}

/**
 * Parse `input` against `schema`, removing each field that fails so the schema's own default
 * (or absence) applies, until it parses. A failing or missing field `defaultAt` has a value for
 * is given that value instead, once; any other missing required field removes its parent.
 * A key the schema does not know is removed too but not listed in `repaired`.
 * Refused (the messages) only when the failure is at the record's root — the input is not this
 * kind of record at all.
 */
export function parseRepairing<S extends z.ZodType>(schema: S, input: unknown, defaultAt: DefaultAt = () => null): Repaired<z.output<S>> | string[] {
    const working: unknown = structuredClone(input);
    const repaired: FieldPath[] = [];
    // A default that itself fails is not written twice: the field is then removed like any other.
    const defaulted = new Set<string>();
    for (;;) {
        const result = schema.safeParse(working);
        if (result.success) return {value: result.data, repaired};
        let progressed = false;
        for (const issue of result.error.issues) {
            const path = keysOf(issue.path);
            if (path === null) return messagesOf(result.error.issues);
            if (issue.code === 'unrecognized_keys') {
                // A key a later build wrote: dropped silently, nothing this build reads was lost.
                for (const key of issue.keys) progressed = removeAt(working, [...path, key]) || progressed;
                continue;
            }
            if (path.length === 0) return messagesOf(result.error.issues);
            const fallback = defaulted.has(JSON.stringify(path)) ? null : defaultAt(path);
            if (fallback === 'refuse') return messagesOf(result.error.issues);
            if (fallback !== null && writeAt(working, path, structuredClone(fallback.value))) {
                defaulted.add(JSON.stringify(path));
                repaired.push(path);
                progressed = true;
            } else if (removeAt(working, path)) {
                repaired.push(path);
                progressed = true;
            } else if (path.length > 1 && removeAt(working, path.slice(0, -1))) {
                repaired.push(path.slice(0, -1));
                progressed = true;
            }
        }
        if (!progressed) return messagesOf(result.error.issues);
    }
}
