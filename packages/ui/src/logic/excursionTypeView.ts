/**
 * What the Xmax / Xlim type select shows, built from the figure's stored entry, so the component
 * takes primitives only and the domain's option list and wording stay behind this layer.
 */
import {EXCURSION_TYPES, excursionType, excursionTypeNote} from '@openisd/design';
import type {ExcursionConvention, ExcursionConventionEntryJson, ExcursionFigure} from '@openisd/design';

export interface ExcursionTypeView {
  /** The select's label, e.g. "Xmax type". */
  readonly label: string;
  readonly options: readonly {readonly value: string; readonly label: string}[];
  /** The chosen option's value; '' when the type is not stated. */
  readonly value: string;
  /** The tooltip / description; '' when there is nothing to say. */
  readonly note: string;
  /** True when the type is not stated, so the box shows its warning mark. */
  readonly unstated: boolean;
}

export function excursionTypeView(figure: ExcursionFigure, entry: ExcursionConventionEntryJson | undefined): ExcursionTypeView {
  const type = excursionType(entry);
  return {
    label: `${figure} type`,
    options: EXCURSION_TYPES,
    value: type.value,
    note: excursionTypeNote(figure, entry),
    unstated: type.value === '',
  };
}

/** The convention an option value stands for; null for the blank option, undefined for an unknown value. */
export function excursionChoiceOf(value: string): ExcursionConvention | null | undefined {
  const option = EXCURSION_TYPES.find(o => o.value === value);
  if (option === undefined) return undefined;
  return option.value === '' ? null : option.value;
}
