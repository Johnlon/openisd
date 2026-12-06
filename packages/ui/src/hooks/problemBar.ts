/**
 * The bottom bar's state for a shell: its sentences, which one it shows, and what a click does.
 * The sentences themselves are decided in `logic/problemBar.ts`.
 */
import {computed, inject, onScopeDispose, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref} from 'vue';
import type {ChartId, DriverError} from '@openisd/design/engine';
import {
  chartRefusals, noteAreas, problemBarEntries, problemBarNote, problemBoxIds, withoutDriverDirections,
  type BarEntry, type BarNote, type ChartRefusal, type RefusalPlace, type RefusalTarget,
} from '../logic/problemBar.js';
import type {ProjectProblemAction} from '../logic/projectProblemSummary.js';
import type {ProjectProblemArea} from '@openisd/design';
import {NumberField} from '@openisd/design/fields';

/** How long the box a click went to stays lit. */
const BOX_LIT_MS = 1600;
/** The lit box's animation: `BOX_LIT_MS`, as CSS states it. */
const BOX_LIT_ANIMATION = 'problem-box-lit 1.6s ease-out';
/** The red outline on a box containing an invalid value. */
export const PROBLEM_RED = '#b3261e';

export interface ProblemBarApi {
  readonly entries: ComputedRef<readonly BarEntry[]>;
  readonly selectedBox: Readonly<Ref<string | null>>;
  /** The sentence showing; null when the project has no error. */
  readonly shown: ComputedRef<BarEntry | null>;
  /** How many other problems there are beside the one showing. */
  readonly more: ComputedRef<number>;
  readonly position: ComputedRef<number>;
  readonly quietBlanks: boolean;
  readonly chartEntries: ComputedRef<readonly BarEntry[]>;
  /** The first driver-figure problem when blank or invalid driver figures stop the charts; the refused chart offers one button to it. */
  readonly driverProblem: ComputedRef<BarEntry | null>;
  readonly note: ComputedRef<BarNote | null>;
  readonly noteAreas: ComputedRef<ReadonlySet<ProjectProblemArea>>;
  readonly boxIds: ComputedRef<ReadonlySet<string>>;
  /** The caution that the radiator exceeds its Xmax at the signal level: the radiator count box carries it as its amber mark. */
  readonly radiatorCautions: ComputedRef<readonly string[]>;
  /** The rules that outline each problem box and light the one just gone to. */
  readonly boxCss: ComputedRef<string>;
  /** Goes to one sentence's box and lights it, as a click on the bar does for the one showing. */
  open(entry: BarEntry): void;
  move(offset: number): void;
  /** Goes where a refusal that names this place is put right (what a click on such a sentence does). */
  goToPlace(place: RefusalPlace): void;
  /** A second press on the same sentence steps to the next problem. */
  activate(): void;
}

export interface ProblemBarSources {
  readonly problems: Readonly<Ref<readonly ProjectProblemAction[]>>;
  readonly openCharts: Readonly<Ref<readonly ChartId[]>>;
  readonly issues: Readonly<Ref<readonly DriverError[]>>;
  readonly hasCurves: Readonly<Ref<boolean>>;
  readonly hasMaxCurves: Readonly<Ref<boolean>>;
  readonly onPhone: boolean;
  readonly quietBlanks?: boolean;
  driverChartProblems?(): readonly ProjectProblemAction[];
  readonly unitTokens?: Readonly<Ref<Readonly<Record<string, string>>>>;
  goToPlace(place: RefusalPlace | null): void;
  /** Where a refusal that no project problem states goes, when it names a field of its own. */
  refusalTarget?(refusal: ChartRefusal): RefusalTarget | null;
}

const PROBLEM_BAR: InjectionKey<ProblemBarApi> = Symbol('openisd.problemBar');

/** The bar a chart refused inside a shell lists its problems from; null outside a shell. */
export function useProblemBarApi(): ProblemBarApi | null {
  return inject(PROBLEM_BAR, null);
}

const PROBLEM_BOXES: InjectionKey<ComputedRef<ReadonlySet<string>>> = Symbol('openisd.problemBoxes');
const RADIATOR_CAUTIONS: InjectionKey<ComputedRef<readonly string[]>> = Symbol('openisd.radiatorCautions');

/** The radiator excursion cautions to show on the radiator count box (the note a mark on that box carries). */
export function useRadiatorCautions(): ComputedRef<readonly string[]> {
  return inject(RADIATOR_CAUTIONS, computed(() => []));
}

/** The boxes the bar speaks for; a field outside a shell has none. */
export function useProblemBoxes(): ComputedRef<ReadonlySet<string>> | null {
  return inject(PROBLEM_BOXES, null);
}

const cssId = (id: string): string => `#${id.replace(/[^\w-]/g, char => `\\${char}`)}`;

export function useProblemBar(sources: ProblemBarSources): ProblemBarApi {
  const refusals = computed(() => chartRefusals(sources.openCharts.value, sources.issues.value, sources.hasCurves.value, sources.hasMaxCurves.value, sources.onPhone));
  const driverProblems = computed(() => refusals.value.some(refusal => refusal.place === 'DriverEditor')
    ? sources.driverChartProblems?.() ?? [] : []);
  const ventLengthToken = computed(() => NumberField.VENT_L_CM.unitTokenFor(sources.unitTokens?.value ?? {}));
  const originalEntries = computed(() => problemBarEntries(sources.problems.value, refusals.value,
    sources.goToPlace, sources.refusalTarget, ventLengthToken.value));
  const entries = computed(() => {
    const problems = driverProblems.value.length === 0 ? originalEntries.value : problemBarEntries(
      [...sources.problems.value, ...driverProblems.value], refusals.value.filter(refusal => refusal.place !== 'DriverEditor'),
      sources.goToPlace, sources.refusalTarget, ventLengthToken.value);
    return problems.map(entry => ({...entry, text: withoutDriverDirections(entry.text)}));
  });
  // The refused chart names the circuit figures from the sweep. The main line lists figures the user can enter.
  const chartEntries = computed(() => driverProblems.value.length === 0 ? entries.value : problemBarEntries(sources.problems.value,
    refusals.value.filter(refusal => refusal.place !== 'DriverEditor'), sources.goToPlace, sources.refusalTarget, ventLengthToken.value));
  const driverProblem = computed(() => driverProblems.value.length === 0 ? null : entries.value.find(entry => entry.boxId?.startsWith('de-in-')) ?? null);
  const index = ref(0);
  const visited = ref<string | null>(null);
  const selectedBox = ref<string | null>(null);
  const lit = ref<string | null>(null);
  let litTimer: ReturnType<typeof setTimeout> | undefined;
  let flashFrame: number | undefined;
  onScopeDispose(stopFlash);
  function stopFlash(): void {
    if (flashFrame !== undefined) cancelAnimationFrame(flashFrame);
    if (litTimer !== undefined) clearTimeout(litTimer);
  }
  watch(() => entries.value.map(entry => entry.text).join('\n'), () => { index.value = 0; visited.value = null; });
  const shown = computed(() => entries.value[Math.min(index.value, entries.value.length - 1)] ?? null);
  const boxIds = computed(() => problemBoxIds(entries.value));
  provide(PROBLEM_BOXES, boxIds);
  const radiatorCautions = computed(() => sources.problems.value.filter(problem => problem.kind === 'radiator-excursion').map(problem => problem.text));
  provide(RADIATOR_CAUTIONS, radiatorCautions);

  function activate(): void {
    if (shown.value === null) return;
    if (visited.value === shown.value.text && entries.value.length > 1) move(1);
    else open(shown.value);
    visited.value = shown.value?.text ?? null;
  }

  function move(offset: number): void {
    const count = entries.value.length;
    if (count === 0) return;
    const entry = entries.value[(index.value + offset + count) % count];
    if (entry !== undefined) open(entry);
  }

  function open(entry: BarEntry): void {
    const selected = entries.value.indexOf(entry);
    if (selected !== -1) index.value = selected;
    selectedBox.value = entry.boxId;
    entry.go();
    lit.value = null;
    stopFlash();
    if (sources.quietBlanks === true && entry.missing && entry.guidance === undefined) return;
    // Dialog destinations may only have a focus target after their editor opens.
    flashFrame = requestAnimationFrame(() => {
      flashFrame = undefined;
      const focused = document.activeElement;
      const id = entry.boxId ?? (focused?.matches('input, select, textarea') ? focused.id : '');
      if (!id) return;
      lit.value = id;
      litTimer = setTimeout(() => { lit.value = null; }, BOX_LIT_MS);
    });
  }

  const boxCss = computed(() => {
    const ids = [...boxIds.value];
    const outlined = ids.map(cssId).join(', ');
    const flash = lit.value === null ? '' : `
@keyframes problem-box-lit { 0%, 100% { box-shadow: 0 0 0 0 #b3261e00; } 20%, 70% { box-shadow: 0 0 0 7px #b3261e59; } }
${cssId(lit.value)} { animation: ${BOX_LIT_ANIMATION}; }
@media (prefers-reduced-motion: reduce) { ${cssId(lit.value)} { animation: none; box-shadow: 0 0 0 7px #b3261e59; } }`;
    const outlines = ids.length === 0 ? '' : `:is(${outlined}) { outline: 2px solid ${PROBLEM_RED}; outline-offset: 0; }`;
    const selected = entries.value.find(entry => selectedBox.value !== null && entry.boxId === selectedBox.value && entry.missing);
    const routeColorsByBox = new Map<string, Set<string>>();
    if (sources.quietBlanks === true) {
      for (const route of selected?.guidance?.routes ?? []) {
        for (const field of route.fields) {
          const id = `de-in-${field}`;
          if (boxIds.value.has(id)) continue;
          const colors = routeColorsByBox.get(id) ?? new Set<string>();
          colors.add(route.color);
          routeColorsByBox.set(id, colors);
        }
      }
    }
    const routeOutlines = Array.from(routeColorsByBox, ([id, colors]) => {
      const [first, ...others] = colors;
      // Shared inputs keep the first route's outline, with additional 2 px rings outside it.
      const rings = others.map((color, i) => `0 0 0 ${4 + i * 2}px ${color}`).join(', ');
      return `${cssId(id)} { outline: 2px solid ${first}; outline-offset: 0; ${rings ? `box-shadow: ${rings};` : ''} }`;
    }).join('\n');
    return outlines + flash + routeOutlines;
  });

  const api: ProblemBarApi = {
    entries, shown, selectedBox, chartEntries, driverProblem,
    position: computed(() => index.value + 1), quietBlanks: sources.quietBlanks === true,
    more: computed(() => Math.max(0, entries.value.length - 1)),
    note: computed(() => entries.value.length > 0 ? null
      : problemBarNote(sources.problems.value, sources.openCharts.value, sources.issues.value, sources.hasCurves.value, sources.hasMaxCurves.value, sources.onPhone)),
    noteAreas: computed(() => noteAreas(sources.problems.value)),
    boxIds, boxCss, radiatorCautions, activate, open, move, goToPlace: place => sources.goToPlace(place),
  };
  provide(PROBLEM_BAR, api);
  return api;
}
