/**
 * What the Xmax / Xlim type select shows, built from the figure's stored entry, so the component
 * takes primitives only and the domain's option list and wording stay behind this layer.
 */
import {EXCURSION_TYPES, excursionType, excursionTypeForDisplay} from '@openisd/design';
import type {ExcursionConvention, ExcursionConventionEntryJson, ExcursionFigure, Readable} from '@openisd/design';
import type {ExcursionDefault} from '@openisd/design/engine';
import {type CellClass, provenanceClassOf} from './driverCells.js';

const OPTIONS = [
  {value: '', label: 'Default'},
  ...EXCURSION_TYPES.filter(option => option.value !== ''),
] as const;

export interface ExcursionTypeView {
  /** The select's label, e.g. "Xmax type". */
  readonly label: string;
  readonly options: readonly {readonly value: string; readonly label: string}[];
  /** The chosen option's value; '' when the figure follows the app setting. */
  readonly value: string;
  /** The actual convention shown in the closed control when no override is set. */
  readonly inferredLabel: string;
  readonly provenanceClass: CellClass;
  /** The tooltip / description; '' when there is nothing to say. */
  readonly note: string;
  /** True when the type is not stated, so the box shows its warning mark. */
  readonly unstated: boolean;
}

export function excursionTypeView(
  figure: ExcursionFigure, entry: ExcursionConventionEntryJson | undefined,
  amount: Readable<number | null>, fallback: ExcursionDefault,
): ExcursionTypeView {
  const selected = excursionType(entry).value;
  const effective = excursionTypeForDisplay(figure, entry, amount.value !== null, fallback, amount.provenance === 'C');
  return {
    label: `${figure} type`,
    options: OPTIONS,
    value: selected,
    inferredLabel: selected === '' ? effective.label : '',
    provenanceClass: provenanceClassOf(effective.provenance),
    note: effective.note,
    unstated: effective.value === '' && amount.value !== null,
  };
}

/** The convention an option value stands for; null for Default, undefined for an unknown value. */
export function excursionChoiceOf(value: string): ExcursionConvention | null | undefined {
  const option = OPTIONS.find(o => o.value === value);
  if (option === undefined) return undefined;
  return option.value === '' ? null : option.value;
}
