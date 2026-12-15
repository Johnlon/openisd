# WinISD parity goldens

Every file in `goldens/` is a WinISD project file **WinISD itself saved**, copied out
unmodified. Nothing in openisd produced any number in them. `../../winisd-parity-goldens.test.ts`
runs openisd over the same scenarios and diffs against these.

---

## Curve data as text — the answer, and the evidence

**WinISD cannot emit a plotted curve as text, and its plot control exposes nothing to read
one out of.** So this suite covers **field calculations only**. Charts are out of scope until
that changes — reading a chart off a screenshot is not an acceptable golden.

Four independent checks, all against `winisd.exe` 0.7.0.0:

1. **No chart component exists to query.** `EnumChildWindows` over the whole main window
   returns 23 `Window`, 7 `Edit`, 3 `Button`, 2 `LCLComboBox`, 1 `SysTabControl32` and
   1 `LCLCheckListBox` — and no chart control of any kind. The plot is a custom-drawn canvas
   inside `pnlPlotFrame`. Probe and full dump:
   `winisd_research/toys/probe_curve_text_channel.py`, `winisd_research/runs/curve_text_channel.json`.
2. **The two cursor read-outs have no window handle.** The binary declares
   `lblPlotFrequency` (hint "Cursor frequency") and `lblPlotValue` (hint "Cursor value")
   inside `pnlPlotFrame`, which looks like a text channel. Neither appears in the
   enumeration above: they are LCL `TLabel`s, i.e. `TGraphicControl`s, painted onto the
   parent's canvas with no HWND, so `WM_GETTEXT` cannot reach them. Reading them means
   cropping and OCR-ing pixels — the very thing ruled out.
3. **There is no export command anywhere in the program.** Neither top-level window returns
   an `HMENU` — WinISD has no menu bar at all — and the binary contains exactly three
   `TPopupMenu`s: `popPlotType` (the plot-type chooser), `popProject` (project-list
   right-click) and `popHelpMenu`. The only file-dialog filter strings in the entire
   executable are `WinISD project files (*.wpr)` and `WinISD driver file [*.wdr]`; there is
   no `*.csv`, `*.txt` or `*.dat` filter, so no "save data" dialog exists to open.
4. **The official help says the same by omission.** The 21 extracted help pages under
   `docs/winisd_helpfiles/help/`, including `graphs.html`, contain no occurrence of
   *export*, *clipboard* or *csv*.

What still guards the curves: `packages/design/test/engine/sweep-golden-master.test.ts`, which pins openisd's own
sweep output byte for byte. That is a different guarantee — it proves openisd has not changed,
not that it agrees with WinISD.

---

## What produced these goldens

| | |
|---|---|
| Program | `winisd.exe`, FileVersion **0.7.0.0**, ProductName WinISD, Juha Hartikainen |
| Binary | 2 473 472 bytes, sha256 `a7dab233…6df386ae` — the exact fingerprint is in `provenance.json` |
| Runs under | wine 10.0 on WSLg, prefix `~/.wine`, no VM |
| Harness | `winisd_research/scripts/qo8_parity_generator.py` on `winisd_research/lib/wine_control.py` |
| Harness commit | recorded per run in `provenance.json` (`harnessCommit`, plus `harnessWorkingTreeDirty`) |

The About box cannot be quoted for a build number: it reads one from `version.ini`, which is
absent from this install — that is why the title bar says `WinISD -error-`. The PE version
resource is the authority instead.

`winisd_research/` is git-ignored by the parent repo and is its own repository, so
`harnessCommit` refers to **that** repo, not to openisd.

---

## How a golden is made

A WinISD project holds every derived driver field at ~15 significant digits, but getting a
*fresh* one written takes two edits, in this order. Each does exactly half the job, and either
alone yields a silently useless file (measured 2026-08-13,
`winisd_research/WINE_HARNESS.md` §"Reading COMPUTED DRIVER fields"):

1. **A Driver-editor edit fires the derived-field pass** — `Gloss`, `SPLmaxLF`, `Mcost`,
   `Rme`, `gamma`, `Mpow`, `EBP`, `SPLmax`, `USPL`, `no`, `Dd`, `Vd`. A Box-tab edit does not:
   it saves a file in which every one of those reads `0`.
2. **A Box-tab edit dirties the project.** A driver-editor edit alone does not, so the
   toolbar Save is a no-op and the file is never rewritten.

Both edits **retype a value as itself, spelled differently** — `0.00050` over `0.0005`,
`0.020` over `0.0200`. WinISD recalculates on keystrokes, so the pass fires, while the number
it recalculates from is the scenario's own. `Le` is the driver-side trigger because it appears
in none of WinISD's 22 consistency groups, so it cannot perturb anything under test; the box
volume is the box-side trigger for the same reason.

The generator stops on the first scenario WinISD will not answer and records it as failed. It
never substitutes a computed value: a golden synthesised from openisd would make this suite a
tautology that can only ever pass.

A scenario that leaves `Fs` and `Vas` to be derived (`solve-from-mms-cms`) crashes WinISD when its
project is loaded. It is captured through the toolbar's standalone Driver editor instead, which
draws no chart: load a `.wdr` holding only the entered values, retype `Le` as itself, save the
driver, then run the usual steps on a project built from the result
(`winisd_research/toys/probe_mms_cms_editor_route.py`, `winisd_research/archive/PROBE_FINDINGS.md`).

---

## Refreshing them

```bash
cd ../winisd_research
python3 scripts/qo8_parity_generator.py            # only scenarios with no golden yet
python3 scripts/qo8_parity_generator.py --force    # all of them, from scratch
python3 scripts/qo8_parity_generator.py --only env  # id substring filter
```

Then run the comparison:

```bash
cd ../openisd
npx vitest run --project winisd packages/design/test/winisd/winisd-parity-goldens.test.ts
```

**One WinISD at a time.** The harness attaches to the app by window title, so a second
instance — another agent's probe campaign, or a second copy of this generator — makes both
runs address the wrong window. Check with `pgrep -f winisd/winisd.exe` before starting.

Each scenario costs one launch, about 25–40 s. The whole set is minutes, not hours.

---

## `scenarios.json` — what every parameter means

Keys are **WinISD's own** `.wdr`/`.wpr` key names, so the generator writes them straight into a
project file and the goldens read back in the same vocabulary.

Scenarios are **parameterised by explicit values and name no driver from the database**. A
fixture that said "Dayton RS180-8" would silently re-baseline itself the next time the scraper
pipeline regenerated that record; one that says `Fs=37.2, Qts=0.3718…, Vas=0.02918…, Re=6.4`
does not.

### `driver` — only the fields ENTERED into WinISD

Everything absent is left for WinISD's own consistency solver, which is the thing under test.

| key | meaning | unit |
|---|---|---|
| `Fs` | free-air resonance | Hz |
| `Qts` `Qes` `Qms` | total / electrical / mechanical Q | — |
| `Cms` | suspension compliance | m/N |
| `Mms` | moving mass including air load | kg |
| `Rms` | mechanical loss | N·s/m |
| `BL` | motor force factor | T·m |
| `Re` | voice-coil DC resistance | Ω |
| `Le` | voice-coil inductance | H |
| `Sd` | piston area | m² |
| `Vas` | equivalent compliance volume | m³ |
| `Xmax` | linear one-way excursion | m |
| `Hc` `Hg` | voice-coil winding height, magnet gap height | m |
| `Pe` | thermal power handling | W |
| `SPL` | reference sensitivity, 1 W / 1 m | dB |
| `Znom` | nominal impedance — a label, not used in simulation | Ω |
| `numVC` | voice-coil count | — |
| `VCCon` | voice-coil connection code | — |

### `box`

| key | meaning |
|---|---|
| `BType` | **0** sealed · **1** vented · **2** 4th-order bandpass · **4** passive radiator |
| `Vr` `Fr` | rear (main) chamber volume m³, and its frequency — for a sealed box WinISD **writes the computed Fsc back into `Fr`** |
| `Vf` `Ff` | front chamber volume m³ and tuning Hz — bandpass only |
| `Qlr` `Qar` `Qpr` | rear-chamber leakage / absorption / port Q |
| `Qlf` `Qaf` `Qpf` | the same for the front chamber |

### `ventRear` / `ventFront`

`Num` vent count · `Shape` 1 = round · `Fb` tuning Hz · `Vb` chamber m³ · `dia1`/`dia2` end
diameters m · `carea` cross-section m² (0 = derive from diameter) · `len` duct length m ·
`endcorrection` end-correction coefficient per open end · `crosscalc` 1 = the cross-section
was calculated rather than typed.

### `passiveRadiator`

`Vas` m³ · `Qms` · `Fs` Hz · `Sd` m² · `Xmax` m · `Me` added mass kg.

### `environment`

`T` kelvin · `p` pascal · `phi` relative humidity as a **fraction** (WinISD's own unit —
openisd's `humidityPct` is a percentage, and the single conversion lives at the `.wpr`
boundary).

### `signal`

`Rg` source resistance Ω (WinISD's default is 0.1, and its sealed Fsc/Qtc read-outs are
computed with `Re+Rg`, not bare `Re`) · `P` drive power W.

---

## Where openisd is right and WinISD is not

Every field must agree with WinISD, except where the test states openisd's own right value:

- **ParState marks** (`openisdOwnMark`). The goldens were made by opening a 22-key `.wdr` with no
  ParState line. On that path WinISD marks E every slot it neither read nor calculated. openisd
  marks those slots N (nothing to show) or C (c and roo, worked out from the air; Mcost where a gap
  is stated), and the test asserts openisd's mark, with the reason for each slot.
- **Air.** WinISD stores the air of its Options environment, never a project's own. The stored
  pair is compared with openisd's air at those Options conditions (20 °C, 30 %, 101325 Pa), in
  every scenario. openisd's air for a project at another temperature follows that temperature:
  env-t-303's is asserted exactly (`PROJECT_AIR`, c 349.8713343332376 m/s, ρ 1.1588518688101408
  kg/m³), with ρ checked again as γ·p/c². Those values come from the moist-air model, which
  reproduces real WinISD exactly at 273.15, 293.15 and 313.15 K (`engine/air.test.ts`). No WinISD
  capture exists at 303.15 K.

There is no list of let-through differences.

---

## The tolerance, and why it is that number

`1e-9` relative, with a `1e-12` absolute floor for values at or near zero.

**The floor it has to clear.** WinISD writes each value as ~15 significant decimal digits, so
the file itself costs up to ~`1e-15` relative on the round trip, and both programs evaluate in
IEEE-754 doubles (eps `2.2e-16`) over at most a few dozen operations — generously `1e-14` of
accumulated rounding. `1e-9` is five orders above that, so no difference in evaluation order
or associativity between two implementations of the same formula can trip it.

**The ceiling it has to stay under.** The smallest thing that actually matters is a different
*formula*, and every such difference measured in this codebase is far bigger: `Rme`'s two
candidate routes differ by `3.1e-3` relative on a real record; WinISD's frozen air versus
physically derived air is 0.077 dB of SPL, `8.6e-4`; the 6-significant-figure truncation of
`RHO`/`C` in `packages/engine/src/constants.ts` is `1.8e-6`. `1e-9` is three orders below the
smallest of those.

The band between float noise and a real difference is about five orders wide, and `1e-9` sits
in the middle of it. Looser would hide the constant truncation; tighter would start reporting
decimal round-trip as a defect.

---

## Environment mode — the suite runs WinISD-compatible

openisd computes ρ and c with WinISD's own air model, its only one (the CIPM-2007
alternative was removed 2026-10-05). openisd scales ρ and c with the project's temperature,
and WinISD's stored pair does not move with a project's temperature, so the stored pair is
compared with openisd's air at WinISD's Options conditions (see above).
