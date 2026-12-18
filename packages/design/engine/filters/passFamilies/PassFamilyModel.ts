/**
 * One WinISD pass-family's response, at normalised frequency x = f/fc — the strategy
 * `PassFilter` holds, one implementation per WinISD Filter Editor "Subtype".
 */
import type {Complex} from '../../types.js';
import type {PassPrototype} from '../digital.js';

export interface PassFamilyModel {
  /** The family's display word inside a Filters-list caption, e.g. "Butterworth". */
  readonly label: string;
  lowpass(x: number): Complex;
  highpass(x: number): Complex;
  /** The sections this family is made of, or `null` when it has no section form. */
  digitalPrototype(): PassPrototype | null;
}
