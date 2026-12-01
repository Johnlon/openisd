# One calculation route for drivers (QO2260, QO2259)

Status: design, not yet built. This page states what the app will do; the code still has the two routes described under
"Today". It is the design record for this work: the model, the reasons, the build order, the tests and the progress.

## Why

- Results disagreed with each other: a What-if change could leave the chart unmoved, the vented suggestion used a cold coil
  while the sealed figures used a hot one, and radiators followed their mass and compliance boxes while drivers followed Fs,
  Vas and Q. One set of figures read from one place removes every such case and a test keeps it removed.
- The stated behaviour figures (Fs, Vas, the Q's) are what a maker prints and what a reader judges a driver by; when they
  conflict with stated parts, the behaviour figures win and the part carries the note. Parts drive the result only when the
  behaviour figure is not stated, so a user who trusts the parts clears the behaviour figure and the dots show the change.
- A user must never get a different result from typing the same figures in a different order, and must be able to see
  which entries drive the result (the dots) without knowing the solver's internal order.
- Readouts and charts describe the same box only if they are calculated from the same circuit elements.

## Progress

- What-if pinning mock-up built, with its solver and self-tests.
- Step 1 tests added (`test/domain/driver-entry-order.test.ts`, `driver-entry-combinations.test.ts`, uncommitted). Against
  today's code: no entry-order differences in 7 driver sets (every order for small sets, 200 seeded orders for large ones,
  with a clear and retype). The combination test covered 4 sets and 7,168 subsets with no non-finite values and named
  blockers, but every set carried disagreement notes, so the "agreeing driver gives one graph for every drawable subset"
  check has not yet run; it needs a driver built to agree exactly.
- Strict order is needed within one solve, shown by a case (`test/domain/driver-route-priority.test.ts`, failing today):
  Mms 26.6 g, Vas 38.98 L, Sd 214 cm², Qes 0.6, BL 10 T·m, Re 6 Ω. Fs from Mms and the Cms implied by Vas and Sd
  (highest priority) is 39.84 Hz; today the lower-priority Fs from Qes, BL, Mms and Re (59.83 Hz) overwrites it, because
  `RouteGroup` assigns each satisfiable route in turn without checking the target is already set (its comment says it
  only writes empty targets).
- Exactly agreeing driver (parts Sd 214 cm², Cms 0.60 mm/N, Mms 26.6 g, Rms 1.34 kg/s, BL 9.5 T·m, Re 6 Ω, Le 0.5 mH and
  the Fs, Vas, Qes, Qms, Qts they imply): of 4,096 subsets, 1,088 draw. 1,060 give the same chart figures; the other 28 are
  the subsets with Qts stated, Qes and Qms both missing and too few parts to calculate them (no BL, or no Rms), where the
  even split (Qes = Qms = 2·Qts = 0.813) applies. That is the model's stated approximation, so the combination
  test must expect it for those subsets and say so on the chart (the split Qs show as calculated, dot on Qts).

## The model

1. **One route.** Every result (response, impedance, excursion, port, group delay, the sealed and vented box figures, the
   box suggestions, the driver problem checks and What-if) is calculated from one set of driver figures, the starting set:
   Sd, Fs, Vas, Qes, Qms, Re, Le. This is WinISD's conventional set. The "Chart with Fs, Vas, Qms (WinISD)" option
   (`CHART_FROM_FS_VAS_QMS`) is retired, with the path that starts from Mms, Cms, Rms and BL (`DriverEngine.circuitValues`).
2. **Stated figures are used; missing ones are calculated.** A starting figure the user entered is used as entered. A
   missing one is calculated from the other entries, by either kind of figure: from the parts (Mms, Cms, Rms, BL) or from
   other behaviour figures (for example Qes from Qts and Qms). A calculated figure is shown as calculated (C) and never saved.
3. **Strict route order.** Each missing figure is filled by a fixed priority of routes, WinISD's order
   (`engine/driver/routes/`). WinISD's habit of keeping the first route that became ready, even when a higher-priority route
   is ready later, is not copied: the same entries give the same results whatever order they were typed in, and nothing
   keeps an old value. A WinISD-exact behaviour, if ever wanted, belongs in a WinISD fault switch.
4. **Stated figures outside the starting set** (Mms, Cms, Rms, BL, Qts when Qes and Qms are known, and others) are shown and
   saved as entered and are not used. When one disagrees with what the starting set implies by more than the printed
   rounding allows (`ConsistencyCheck`), its box carries a note. Rounding alone never raises a note.
5. **Q split.** Qts stated with neither Qes nor Qms, and no parts to calculate them from: Qes = Qms = 2·Qts, shown as
   calculated, Qts marked. One of Qes or Qms stated with Qts: the other is calculated (Qes = Qts·Qms/(Qms − Qts)), never
   replaced by the split; a warning shows when small rounding in the inputs moves the result a lot (Qms close to Qts, for example Qts
   0.38 and Qms 0.45 give Qes 2.44).
6. **Red dots** mark the entered figures the results depend on, directly or through a calculated starting figure, and
   move as entries change. Example: Fs missing, Mms and Cms stated: Fs is calculated, Mms and Cms carry dots; typing an Fs
   moves the dots to Fs and leaves Mms and Cms as unused stated figures. A calculated figure never carries a dot.
7. **Xmax and power handling (Pe)** do not change the small-signal physics. They set ceilings applied after it: the limit
   line on the excursion chart, the Xmax-limited SPL, and the maximum SPL and maximum power curves
   (`SimulationEngine`, maximum curves). Stated, they are used directly and carry a dot; missing, those curves say which
   figure to state. Xmax can also come from Hc and Hg, which falls under the strict route order.
8. **Passive radiators** follow the same route: Sd, Fpr (Fs), Vas, Qms. Added mass is a part: the radiator's resonance is
   recalculated from its mass plus the added mass.
9. **Saved calculated values are a record only.** Files keep calculated values, marked C; they are never used as inputs, and
   opening recalculates everything. Files that carry the retired option still open.
10. **Every result for every box type uses the same circuit elements:** the same driver figures, heated coil (as WinISD's
    resonance routine does), driver and radiator added mass, project air, box losses, and one array and Iso-Barik scaling
    function. Readouts (sealed Fsc and Qtc, vented tuning, radiator tuning) are calculated from those elements and tested
    against the graph's circuit. Where WinISD's own readout formula differs, its version becomes a WinISD fault switch.
11. **Added mass as typed.** A negative driver added mass is used as shown and flagged, not replaced by 0; when the total
    moving mass is zero or less, the charts say so and name the box.

## What-if

What-if is a temporary experiment on the project's driver for learning; nothing in it is ever saved, and closing it leaves
the project unchanged.

- It opens from the figures the calculations use, every box filled and consistent, not from the stated boxes (some of
  which may be empty or disagree). This is what makes every change move the chart: today a change can do nothing when a
  box it must move is empty (for example Qts typed while Qms is empty, `whatIfMoves`), and the proportional moves carry
  a stated mismatch along unchanged.
- Changing a figure keeps the others of its kind and moves the other kind (`whatIfMoves`): change Fs and Vas, Qes and Qms
  hold while Mms moves; change Mms and Cms, Rms and BL hold while Fs and the Q's move.
- Pins: a pinned figure never moves; the change moves something else. A change that every route blocks (Fs typed with Mms
  and Vas pinned) is refused on its box with the reason.
- The project's own curve is drawn faintly behind the What-if curve.
- No "was" values and no separate reset: closing and reopening starts again.

## Today (to be removed)

- Two routes chosen by `CHART_FROM_FS_VAS_QMS` (`DriverEngine.chartValues`).
- The vented box suggestion (`openISDDriver.ventedDesign`) takes Fs and Vas from the chart's figures (`#ownFigures`) but the
  cold source-loaded Qts, while the sealed readout uses the heated one; the starting and reset vented volume
  (`openISDBox` `#ventedAlignmentVolume`, `resetVentedAlignment`) inherit it.
- The chart's figures are themselves today's route: with the option off they are derived from Mms, Cms, Rms and BL
  (`DriverEngine.chartResonanceFigures`), so results "consistent with the chart" follow the route being retired.
- The driver problem checks (`circuitDiagnostics` `CIRCUIT_FIELDS`, `openISDDriver.chartFieldIssues`) demand Mms, Cms, Rms
  and BL even when the starting set is complete.
- The chart blocking text (`openISDDriver.chartBlockingReasons`) blocks on a blank Fs, Vas, Re or Sd box even when the figure
  can be calculated; the starting passive radiator (`openISDBox` `#startDummyRadiator`) is skipped while the Fs box is blank.
- Passive radiator tuning, natural tuning, added mass for a tuning and the radiator charts (`openISDBox.chartMechanics`,
  `projectResolve`, `projectSweep`) follow the Mms, Cms and Rms boxes with the option off; the radiator's calculated figures
  treat Mms, Cms and Rms as starting inputs, and `preserveReadouts` keeps an old Fs or Mms.
- What-if opens from the shown driver boxes (`sheetSlots.readSheetSlot`), not the figures the calculations use.
- The sealed picker volume with the WinISD picker switch uses the stated boxes, a cold coil and a fixed Rg: deliberate, as
  a WinISD fault switch.
- Coil-wiring conversion (`projectCoilWiring.driverAtMine`) converts Re, BL, Le and Znom but not fLe and KLe (unverified).
- Port length, tuning, end correction and port impedance read no driver figures; bandpass and vented boxes take the driver
  side from the circuit. Not yet read: the maximum curves, the 6th-order bandpass, ABC boxes, `sweepDriverIn`,
  `isobarikPair` and `hotRe_ohm`.
- The Q split is applied by both routes whenever Qes and Qms are both missing.
- Red dots follow the option only, not the entries.

## Build order

1. Order and combination tests first, run against today's code to show which drivers differ by entry order. Then the
   strict route order, the Q split in the solver, and one function that hands out driver and radiator figures with a
   record of which entries each came from.
2. Every result reads that function (table under "Today"); an architecture test fails if any other code reads a figure
   box for a calculation.
3. Retire the option.
4. Dots that follow entries.
5. What-if: opening state from the one source, pins (the solver from the mock-up: the six parts are the unknowns; the
   changed and pinned figures are hard limits; default holds give way in a fixed order; Sd and Re move only when typed;
   impossible changes refused with the reason), faint project curve.
6. Test that nonsense calculated values in a saved file change nothing on opening.

### Tests

- **Order (permutations):** each test driver's stated figures entered one at a time through the editor's own path, in
  every order for small sets and 200 seeded orders for large ones, including a clear and retype midway. Every box,
  entered or calculated state, note and dot must be identical. One browser test types a driver in two orders.
- **Combinations:** every subset of a driver's stated small-signal figures (about 4,096). Each subset fills what it can
  by the highest-priority route, never derives a figure from itself, dots exactly the entries used, and names what is
  missing when it cannot draw. For a driver whose figures agree, every subset that can draw gives the same graph.
- **Across box types:** the same driver in sealed, vented, radiator, bandpass and transmission-line boxes, with 1, 2 and
  Iso-Barik drivers and with added mass: every readout equals the same property of the graph's circuit.
- **Catalogue sweep:** a 10% change to any What-if box either changes the graph or shows the reason on that box.

## Further anomalies found (code reading, 1 Dec 2026)

Confirmed by reading the lines named:

- The vented suggestion's cold Qts (see "Today"). With Re 4 Ω, alfaVC 0.00393/K, a 100 K rise,
  Rg 0.1 Ω, Qes 0.4 and Qms 4.0, the sealed side works with Qts 0.50 and the vented suggestion with 0.37.
- Xmax from Hc and Hg (`XMAX_ROUTES`, first route) is in no consistency relation: Hc 20 mm, Hg 10 mm and a stated Xmax of 8 mm
  raise no note, although the coil and gap give 5 mm.

Found by reading the code; each is to be confirmed by a test:

- fLe and KLe are passed into the sweep input but the circuit appears to use only Le; KLe has no consistency relation, so a
  KLe that disagrees with Le and fLe raises no note.
- Several targets have more than one route (Fs 5, Mms 3, Re 3, Qes 2, Vas 2, and the efficiency figures), all subject to
  the "first ready wins" fixpoint that the strict order replaces.
- The Qts split lives only in the chart paths; the editor's Qes and Qms boxes stay blank. In the one route it moves into the
  solver so the boxes show the calculated values.
- What-if scales the editor's shown boxes while the box readouts use the chart's figures, so the two start from different
  numbers when stated figures disagree.
- A cached calculated coil wiring (`VCCon`) is kept while Re is unchanged, even when re-inference would give another answer:
  a value that sticks.
- F3, F6 and F10 are measured against the passband level (`passbandRef`), while the flat-model normalisation uses the
  high-frequency asymptote; to check whether both should use one reference.

Known and deliberate: a passive radiator figure at or below zero is left out and a placeholder mass, compliance or area
stands in, with a warning on screen naming the placeholder, so the charts never go blank.
