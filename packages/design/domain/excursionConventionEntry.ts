import type {SimpleField} from './cell.js';
import type {ExcursionConvention, ExcursionConventionEntryJson} from './openisdSchema.js';
import type {ExcursionFigure} from './excursionConventionDisplay.js';

/** A spec section that can say how its Xmax and Xlim were measured: a driver's or a passive radiator's. */
interface ConventionSection {
    readonly Xmax_convention?: ExcursionConventionEntryJson;
    readonly Xlim_convention?: ExcursionConventionEntryJson;
}

const conventionKey = (figure: ExcursionFigure) => figure === 'Xmax' ? 'Xmax_convention' : 'Xlim_convention';

/** How the section's `figure` was measured, as stored; undefined when it does not say. */
export function excursionConventionOf<S extends ConventionSection>(section: SimpleField<S>, figure: ExcursionFigure): ExcursionConventionEntryJson | undefined {
    return section.value[conventionKey(figure)];
}

/** A calculated excursion already expresses travel in one direction. */
export function excursionConventionForCalculation(
    stored: ExcursionConventionEntryJson | undefined, calculated: boolean,
): ExcursionConventionEntryJson | undefined {
    if (calculated && (stored === undefined || stored.state === 'N')) return {state: 'C', value: 'one-way'};
    return stored;
}

/** Store how `figure` was measured as entered; null removes it. */
export function setExcursionConventionOf<S extends ConventionSection>(section: SimpleField<S>, figure: ExcursionFigure, value: ExcursionConvention | null): void {
    const key = conventionKey(figure);
    const next: {-readonly [K in keyof S]: S[K]} = {...section.value};
    if (value === null) delete next[key];
    else next[key] = {state: 'E', value};
    section.set(next);
}
