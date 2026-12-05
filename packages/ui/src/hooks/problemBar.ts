/**
 * The bottom bar's state for a shell: its sentences, which one it shows, and what a click does.
 * The sentences themselves are decided in `logic/problemBar.ts`.
 */
import {computed, inject, provide, ref, watch, type ComputedRef, type InjectionKey, type Ref} from 'vue';
import type {ChartId, DriverError} from '@openisd/design/engine';
import {
  chartRefusals, noteAreas, problemBarEntries, problemBarNote, problemBoxIds,
  type BarEntry, type BarNote, type ChartRefusal, type RefusalPlace, type RefusalTarget,
} from '../logic/problemBar.js';
import type {ProjectProblemAction} from '../logic/projectProblemSummary.js';
import type {ProjectProblemArea} from '@openisd/design';
import {NumberField} from '@openisd/design/fields';

/** How long the box a click went to stays lit. */
const BOX_LIT_MS = 1600;
/** The lit box's animation: `BOX_LIT_MS`, as CSS states it. */
const BOX_LIT_ANIMATION = 'problem-box-lit 1.6s ease-out';
/** The red of the bar and of a problem box's outline. */
export const PROBLEM_RED = '#b3261e';

export interface ProblemBarApi {
  readonly entries: ComputedRef<readonly BarEntry[]>;
  /** The sentence showing; null when the project has no error. */
  readonly shown: ComputedRef<BarEntry | null>;
  /** How many errors there are besides the one showing. */
  readonly more: ComputedRef<number>;
  readonly note: ComputedRef<BarNote | null>;
  readonly noteAreas: ComputedRef<ReadonlySet<ProjectProblemArea>>;
  readonly boxIds: ComputedRef<ReadonlySet<string>>;
  /** The caution that the radiator exceeds its Xmax at the signal level: the radiator count box carries it as its amber mark. */
  readonly radiatorCautions: ComputedRef<readonly string[]>;
  /** The rules that outline each problem box and light the one just gone to. */
  readonly boxCss: ComputedRef<string>;
  /** Goes to one sentence's box and lights it, as a click on the bar does for the one showing. */
  open(entry: BarEntry): void;
  /** Goes where a refusal that names this place is put right (what a click on such a sentence does). */
  goToPlace(place: RefusalPlace): void;
  /** A click on the bar: go to the sentence showing; a second click steps to the next one. */
  activate(): void;
}

export interface ProblemBarSources {
  readonly problems: Readonly<Ref<readonly ProjectProblemAction[]>>;
  readonly openCharts: Readonly<Ref<readonly ChartId[]>>;
  readonly issues: Readonly<Ref<readonly DriverError[]>>;
  readonly hasCurves: Readonly<Ref<boolean>>;
  readonly hasMaxCurves: Readonly<Ref<boolean>>;
  readonly onPhone: boolean;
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
  const entries = computed(() => problemBarEntries(sources.problems.value,
    chartRefusals(sources.openCharts.value, sources.issues.value, sources.hasCurves.value, sources.hasMaxCurves.value, sources.onPhone),
    sources.goToPlace, sources.refusalTarget, NumberField.VENT_L_CM.unitTokenFor(sources.unitTokens?.value ?? {})));
  const index = ref(0);
  /** The sentence the last click went to: a click while it still shows steps on. */
  const visited = ref<string | null>(null);
  const lit = ref<string | null>(null);
  let litTimer: ReturnType<typeof setTimeout> | undefined;
  watch(() => entries.value.map(entry => entry.text).join('\n'), () => { index.value = 0; visited.value = null; });
  const shown = computed(() => entries.value[Math.min(index.value, entries.value.length - 1)] ?? null);
  const boxIds = computed(() => problemBoxIds(entries.value));
  provide(PROBLEM_BOXES, boxIds);
  const radiatorCautions = computed(() => sources.problems.value.filter(problem => problem.kind === 'radiator-excursion').map(problem => problem.text));
  provide(RADIATOR_CAUTIONS, radiatorCautions);

  function activate(): void {
    const count = entries.value.length;
    if (count === 0) return;
    if (visited.value === shown.value?.text && count > 1) index.value = (Math.min(index.value, count - 1) + 1) % count;
    const entry = shown.value;
    if (entry === null) return;
    visited.value = entry.text;
    open(entry);
  }

  function open(entry: BarEntry): void {
    entry.go();
    lit.value = null;
    if (litTimer !== undefined) clearTimeout(litTimer);
    if (entry.boxId === null) return;
    const id = entry.boxId;
    // Next frame, so a box lit twice running starts its flash again.
    requestAnimationFrame(() => {
      lit.value = id;
      litTimer = setTimeout(() => { lit.value = null; }, BOX_LIT_MS);
    });
  }

  const boxCss = computed(() => {
    const ids = [...boxIds.value];
    if (ids.length === 0) return '';
    const outlined = ids.map(cssId).join(', ');
    const flash = lit.value === null ? '' : `
@keyframes problem-box-lit { 0%, 100% { box-shadow: 0 0 0 0 #b3261e00; } 20%, 70% { box-shadow: 0 0 0 7px #b3261e59; } }
${cssId(lit.value)} { animation: ${BOX_LIT_ANIMATION}; }
@media (prefers-reduced-motion: reduce) { ${cssId(lit.value)} { animation: none; box-shadow: 0 0 0 7px #b3261e59; } }`;
    return `:is(${outlined}) { outline: 2px solid ${PROBLEM_RED}; outline-offset: 0; }${flash}`;
  });

  const api: ProblemBarApi = {
    entries, shown,
    more: computed(() => Math.max(0, entries.value.length - 1)),
    note: computed(() => entries.value.length > 0 ? null
      : problemBarNote(sources.problems.value, sources.openCharts.value, sources.issues.value, sources.hasCurves.value, sources.hasMaxCurves.value, sources.onPhone)),
    noteAreas: computed(() => noteAreas(sources.problems.value)),
    boxIds, boxCss, radiatorCautions, activate, open, goToPlace: place => sources.goToPlace(place),
  };
  provide(PROBLEM_BAR, api);
  return api;
}
