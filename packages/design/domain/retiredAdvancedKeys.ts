/**
 * Advanced-settings keys the project no longer has, removed from a parsed project before the
 * strict schema reads it, so a project saved while it had one still opens instead of being refused.
 *
 * `winisdChartFromFsVasQms`: the retired chart-route switch. Charts always use the Fs, Vas and Qms
 * route, so the saved value changes nothing.
 */
const RETIRED_ADVANCED_KEYS: readonly string[] = Object.freeze(['winisdChartFromFsVasQms']);

function isRecord(v: unknown): v is Record<string, unknown> {
    return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/** `value`, parsed from JSON and not yet validated, as a copy with every retired key removed from
 *  every `advanced` it holds at any depth (the saved layer and the edited layer of a project).
 *  `value` itself is not changed. */
export function withoutRetiredAdvancedKeys(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withoutRetiredAdvancedKeys);
    if (!isRecord(value)) return value;
    return Object.fromEntries(Object.entries(value).map(([key, v]) =>
        [key, key === 'advanced' && isRecord(v)
            ? Object.fromEntries(Object.entries(v).filter(([k]) => !RETIRED_ADVANCED_KEYS.includes(k)))
            : withoutRetiredAdvancedKeys(v)]));
}
