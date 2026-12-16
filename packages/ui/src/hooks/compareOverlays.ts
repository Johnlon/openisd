/**
 * The compare-overlay curves: a Design per OTHER open project, swept on its own frequency range,
 * following each row's show/hide checkbox. The focused project is the primary design; every
 * other open project contributes a trace (BUG_20260917_nonfocused-project-traces-never-drawn).
 * A project the engine cannot sweep (bandpass6/abc, or an incomplete driver) contributes
 * nothing — `buildPlotData` would crash on an overlay without curves.
 * Re-sweeps an overlay project only when its own sweep job changes: editing the focused project
 * re-runs this computed, and re-sweeping every other project per spinner step blocked the page.
 */
import {workingFrequencyRange} from '../logic/plotWindow.js';
import {computed, type ComputedRef} from 'vue';
import type {OpenISDProject} from '@openisd/design';
import type {SimulationEngine} from '@openisd/design/engine';
import type {AppState} from '../logic/appState.js';
import type {PresentationState} from '../logic/presentationState.js';
import {traceColor} from '../logic/presentationState.js';
import {SweepCache} from '../logic/sweepCache.js';
import {isStandInIssue} from '../logic/sweepIssueMessage.js';
import {SweepComputer} from '../logic/sweepRequest.js';
import type {Design, PlotParams} from '@openisd/design/chart';

export function useCompareOverlays(
  simulation: SimulationEngine,
  focusedProject: ComputedRef<OpenISDProject>,
  appState: AppState,
  presentationState: PresentationState,
): ComputedRef<Design[]> {
  const {isTraceVisible, traceVisibilityRevision, boxTypeIsSimulatable, openProjects, projectChanged, projectDisplayName} = appState;
  const sweeps = new SweepCache(new SweepComputer(simulation));
  return computed<Design[]>(() => {
    void projectChanged.value;
    void traceVisibilityRevision.value;
    const focused = focusedProject.value;
    // Baselines share the same sweep, limits and plot settings as any other comparison.
    // They stay outside the project registry and saved library.
    const baseline = appState.pinnedBaseline.value;
    const projects = baseline ? [...openProjects(), baseline] : openProjects();
    const out: Design[] = [];
    for (const p of projects) {
      if (p === focused) continue;
      const box = p.box.boxType.value;
      if (!boxTypeIsSimulatable(box)) continue;
      const prXmax = box === 'box-passive-radiator'
        ? (p.passiveRadiatorOneWayXmax_m ?? undefined)
        : undefined;
      const P: PlotParams = {
        fmin: workingFrequencyRange(presentationState.sweepRange).min,
        fmax: workingFrequencyRange(presentationState.sweepRange).max,
        splXmaxLimited: p.splGraphIsXmaxLimited.value,
        prXmax,
        portVelocityLimit_m_per_s: p.portVelocityLimit_m_per_s.value,
      };
      const swept = sweeps.sweep(p, { fmin: P.fmin, fmax: P.fmax });
      const sw = swept?.sweep, mx = swept?.max;
      if (!sw?.values) continue;
      out.push({
        driver: p.driver.specs.sweepDriver(),
        box,
        P,
        curves: sw.values,
        maxCurves: mx?.values ?? undefined,
        standIn: sw.issues.some(isStandInIssue),
        name: p === baseline ? 'Before changes' : projectDisplayName(p),
        color: p === baseline ? '#bd5927' : traceColor(p),
        visible: p === baseline || isTraceVisible(p),
        // Legend/draw order follows the sidebar's project list order, not "current first"
        sortIndex: projects.indexOf(p),
      });
    }
    return out;
  });
}
