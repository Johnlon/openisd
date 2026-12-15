type PlainRecord = Record<string, unknown>;

function isRecord(value: unknown): value is PlainRecord {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Version 6 to 7: retain every excursion value and mark its convention as legacy-origin. */
export function withUnknownExcursionConventions(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(withUnknownExcursionConventions);
    if (!isRecord(value)) return value;
    const result: PlainRecord = {};
    for (const [key, child] of Object.entries(value)) {
        if (key !== 'specs' || !isRecord(child)) {
            result[key] = withUnknownExcursionConventions(child);
            continue;
        }
        const specs: PlainRecord = {};
        for (const [sectionName, sectionValue] of Object.entries(child)) {
            if (!isRecord(sectionValue)) {
                specs[sectionName] = sectionValue;
                continue;
            }
            const section: PlainRecord = {...sectionValue};
            for (const limit of ['Xmax', 'Xlim'] as const) {
                if (`${limit}_m` in section && !(`${limit}_convention` in section)) {
                    section[`${limit}_convention`] = {state: 'L'};
                }
            }
            specs[sectionName] = section;
        }
        result[key] = specs;
    }
    return result;
}
