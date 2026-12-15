import type {IssueEngine} from '../../engine/index.js';
import {shownVolume} from './shownVolume.js';
import { focus } from '../cell.js';
import type { Clearable, Entered, Precise, Readable, SimpleField, Writable } from '../cell.js';
import type { TuningField } from './box.js';
import type { VentedLosses } from '../losses.js';
import type { VentedChamber } from './ventedChamber.js';
import type { ChamberJson } from '../openisdSchema.js';
import {volumeField} from './volumeEntry.js';
import { VentedLossesWindow } from './ventedLossesWindow.js';

/** A chamber with both a volume and a tuning of its own and no Qicl — bandpass6's and ABC's
 *  front, and the shape `VentedChamber` names. */
export class VentedChamberWindow {
    readonly volume_m3: Readable<number | null> & Entered & Precise & Writable<number> & Clearable;
    readonly tuning_goal_hz: TuningField;
    readonly losses: VentedLosses;

    /** `volumeLabel`: what the ⚠ of a blank volume calls it, e.g. 'Front chamber volume'. */
    constructor(
        lens: SimpleField<ChamberJson>,
        /** The tuning target, paired with the chamber's vent length by the box that owns both. */
        tuning: VentedChamber['tuning_goal_hz'],
        volumeLabel: string, issues: IssueEngine,
        /** What a cleared volume settles to — the chamber's starting volume. */
        startVolume: () => number,
    ) {
        this.volume_m3 = volumeField(lens, startVolume, (v) => issues.requiredPositiveIssue(volumeLabel, v, 'none', shownVolume(v)));
        this.tuning_goal_hz = tuning;
        this.losses = new VentedLossesWindow(focus(lens, 'losses'));
    }
}
