/**
 * A file with two usable entered values for a vent's tuning and length keeps the tuning and lets
 * the solver calculate the length (QO178). An unusable tuning or a negative length stays entered
 * so it can be reported at its field. The sweep can use a separate working port. This applies
 * to the vented box, the bandpass4 front vent, and both chamber vents of bandpass6 and ABC.
 *
 * Two more pairs state one fact twice when a file enters both members: a vent's area with the
 * dimension its shape uses (diameter round, height slotted), and the drive power with the drive
 * voltage. The solve keeps the dimension and the voltage and writes the other member as calculated
 * (`resolveVentGeometry`, `SignalEngine.solve`), so the entered area or power is dropped here and
 * named, where the solve would overwrite it unreported. Every vent is covered, the ABC intra port too.
 */
import type {OpenISDProjectJson, OpenISDProjectSessionJson, SpecEntryJson} from '../openisdSchema.js';
import type {FieldPath} from '../schemaRepair.js';

interface TuningSide {readonly tuning_goal_hz?: SpecEntryJson | undefined}
interface LengthSide {readonly length_m?: SpecEntryJson | undefined}

const isUsableTuning = (entry: SpecEntryJson | undefined): boolean =>
    entry !== undefined && entry.state === 'E' && Number.isFinite(entry.value) && entry.value > 0;

/** Drop a conflicting usable length while retaining a negative length for diagnostics. */
function pairResolved<V extends LengthSide>(chamber: TuningSide, vent: V): {vent: V; dropped: boolean} {
    const length = vent.length_m;
    if (!isUsableTuning(chamber.tuning_goal_hz) || length?.state !== 'E' || length.value < 0) return {vent, dropped: false};
    return {vent: {...vent, length_m: undefined}, dropped: true};
}

interface AreaSide {
    readonly shape: 'round' | 'slotted';
    readonly diameter_m?: SpecEntryJson | undefined;
    readonly height_m?: SpecEntryJson | undefined;
    readonly area_m2?: SpecEntryJson | undefined;
}

/** Drop an entered area beside the entered dimension the vent's shape uses. */
function areaResolved<V extends AreaSide>(vent: V): {vent: V; dropped: boolean} {
    const dimension = vent.shape === 'round' ? vent.diameter_m : vent.height_m;
    if (dimension?.state !== 'E' || vent.area_m2?.state !== 'E') return {vent, dropped: false};
    return {vent: {...vent, area_m2: undefined}, dropped: true};
}

/** The project with every vent's area pair and the drive pair reduced to one entered member. */
function geometryAndDriveResolved(project: OpenISDProjectJson, where: 'saved' | 'edited'): {project: OpenISDProjectJson; repaired: FieldPath[]} {
    const {box, signal} = project;
    const repaired: FieldPath[] = [];
    const area = <V extends AreaSide>(vent: V, ...path: string[]): V => {
        const resolved = areaResolved(vent);
        if (resolved.dropped) repaired.push([where, 'box', ...path, 'area_m2']);
        return resolved.vent;
    };
    const resolvedBox: OpenISDProjectJson['box'] = {
        ...box,
        vented: {...box.vented, vent: area(box.vented.vent, 'vented', 'vent')},
        bandpass4: {...box.bandpass4, frontVent: area(box.bandpass4.frontVent, 'bandpass4', 'frontVent')},
        bandpass6: {
            ...box.bandpass6,
            rearVent: area(box.bandpass6.rearVent, 'bandpass6', 'rearVent'),
            frontVent: area(box.bandpass6.frontVent, 'bandpass6', 'frontVent'),
        },
        abc: {
            ...box.abc,
            rearVent: area(box.abc.rearVent, 'abc', 'rearVent'),
            frontVent: area(box.abc.frontVent, 'abc', 'frontVent'),
            intraVent: area(box.abc.intraVent, 'abc', 'intraVent'),
        },
    };
    const bothDrivesEntered = signal.power_W?.state === 'E' && signal.voltage_V?.state === 'E';
    if (bothDrivesEntered) repaired.push([where, 'signal', 'power_W']);
    if (repaired.length === 0) return {project, repaired};
    return {project: {...project, box: resolvedBox, signal: bothDrivesEntered ? {...signal, power_W: undefined} : signal}, repaired};
}

function tuningResolvedProject(project: OpenISDProjectJson, where: 'saved' | 'edited'): {project: OpenISDProjectJson; repaired: FieldPath[]} {
    const {box} = project;
    const repaired: FieldPath[] = [];
    const note = (dropped: boolean, ...path: string[]): void => { if (dropped) repaired.push([where, 'box', ...path]); };
    const vented = pairResolved(box.vented.chamber, box.vented.vent);
    const bp4Front = pairResolved(box.bandpass4.front, box.bandpass4.frontVent);
    const bp6Rear = pairResolved(box.bandpass6.rear, box.bandpass6.rearVent);
    const bp6Front = pairResolved(box.bandpass6.front, box.bandpass6.frontVent);
    const abcRear = pairResolved(box.abc.rear, box.abc.rearVent);
    const abcFront = pairResolved(box.abc.front, box.abc.frontVent);
    note(vented.dropped, 'vented', 'vent', 'length_m');
    note(bp4Front.dropped, 'bandpass4', 'frontVent', 'length_m');
    note(bp6Rear.dropped, 'bandpass6', 'rearVent', 'length_m');
    note(bp6Front.dropped, 'bandpass6', 'frontVent', 'length_m');
    note(abcRear.dropped, 'abc', 'rearVent', 'length_m');
    note(abcFront.dropped, 'abc', 'frontVent', 'length_m');
    if (repaired.length === 0) return {project, repaired};
    return {
        project: {
            ...project,
            box: {
                ...box,
                vented: {...box.vented, vent: vented.vent},
                bandpass4: {...box.bandpass4, frontVent: bp4Front.vent},
                bandpass6: {...box.bandpass6, rearVent: bp6Rear.vent, frontVent: bp6Front.vent},
                abc: {...box.abc, rearVent: abcRear.vent, frontVent: abcFront.vent},
            },
        },
        repaired,
    };
}

function resolvedProject(project: OpenISDProjectJson, where: 'saved' | 'edited'): {project: OpenISDProjectJson; repaired: FieldPath[]} {
    const tuning = tuningResolvedProject(project, where);
    const rest = geometryAndDriveResolved(tuning.project, where);
    return {project: rest.project, repaired: [...tuning.repaired, ...rest.repaired]};
}

/** The session with each pair entered twice reduced to one entered member, and the dropped fields. */
export function singleEnteredVentPairs(session: OpenISDProjectSessionJson): {session: OpenISDProjectSessionJson; repaired: FieldPath[]} {
    const saved = resolvedProject(session.saved, 'saved');
    const edited = session.edited === null ? null : resolvedProject(session.edited, 'edited');
    return {
        session: {...session, saved: saved.project, edited: edited === null ? null : edited.project},
        repaired: [...saved.repaired, ...(edited === null ? [] : edited.repaired)],
    };
}
