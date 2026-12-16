import {computed, onMounted, onUnmounted, ref, watch} from 'vue';
import {NumberField} from '@openisd/design/fields';
import {TAB_META, FrequencyAxis, LevelAxis} from '@openisd/design/chart';
import type {ModernRange as Range, ModernSeries as Series} from './ModernCharts-hooks.js';

export type ModernResponseChartProps = {
  name: string; unit: string; range: Range; series: Series[];
  levelAxis?: LevelAxis;
  reference?: {value: number; label: string};
};

export function useModernResponseChart(props: ModernResponseChartProps) {
  const canvas = ref<HTMLCanvasElement>();
  const cursor = ref<number | null>(null);
  let observer: ResizeObserver | undefined;
  const border = {left: 51, top: 12, right: 16, bottom: 37};

  function nearest(frequencies: readonly number[], target: number) {
    let low = 0;
    let high = frequencies.length - 1;
    while (high - low > 1) {
      const pivot = Math.floor((low + high) / 2);
      if (frequencies[pivot] < target) low = pivot;
      else high = pivot;
    }
    return target - frequencies[low] < frequencies[high] - target ? low : high;
  }

  const readings = computed(() => cursor.value === null ? [] : props.series.map(trace => {
    const index = nearest(trace.frequency, cursor.value!);
    return {name: trace.name, value: trace.values[index]};
  }));

  function paint() {
    const element = canvas.value;
    if (!element) return;
    const ctx = element.getContext('2d');
    if (!ctx) return;
    const width = element.clientWidth, height = element.clientHeight;
    if (width <= border.left + border.right || height <= border.top + border.bottom) return;
    const pixelRatio = window.devicePixelRatio || 1;
    element.width = Math.round(width * pixelRatio);
    element.height = Math.round(height * pixelRatio);
    ctx.scale(pixelRatio, pixelRatio);
    const w = width - border.left - border.right, h = height - border.top - border.bottom;
    const frequencyAxis = new FrequencyAxis(props.range.min, props.range.max);
    const x = (f: number) => border.left + frequencyAxis.fraction(f) * w;
    const points = props.series.flatMap(s => s.values.filter((v, i) =>
      Number.isFinite(v) && s.frequency[i] >= props.range.min && s.frequency[i] <= props.range.max));
    if (props.reference) points.push(props.reference.value);
    let min = points.length ? Infinity : 0;
    let max = points.length ? -Infinity : 10;
    for (const value of points) {
      min = Math.min(min, value);
      max = Math.max(max, value);
    }
    const pad = Math.max((max - min) * .055, .001);
    const axis = props.levelAxis ?? new LevelAxis(min - pad, max + pad, false);
    const y = (value: number) => border.top + h * (1 - axis.fraction(value));
    const bottom = height - border.bottom;
    const right = width - border.right;
    ctx.font = '11px system-ui';
    ctx.fillStyle = '#546760';
    ctx.strokeStyle = '#dce5e0';
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    const drawLevelTick = (value: number, label: string) => {
      const position = y(value);
      if (!Number.isFinite(position)) return;
      if (label) ctx.fillText(label, border.left - 7, position);
      ctx.beginPath();
      ctx.moveTo(border.left, position);
      ctx.lineTo(right, position);
      ctx.stroke();
    };

    for (const tick of axis.ticks(h)) drawLevelTick(tick.value, tick.labelled ? tick.label : '');

    ctx.textAlign = 'center';
    ctx.textBaseline = 'top';
    let previousX = -Infinity;
    const grid = [10, 20, 30, 50, 80, 100, 150, 200, 300, 500, 800, 1000, 2000, 5000, 10000, 20000].filter(f =>
      f >= props.range.min && f <= props.range.max);
    for (const f of grid) {
      const position = x(f);
      if (position - previousX < 34) continue;
      ctx.beginPath();
      ctx.moveTo(position, border.top);
      ctx.lineTo(position, bottom);
      ctx.stroke();
      ctx.fillText(String(f), position, bottom + 7);
      previousX = position;
    }
    ctx.fillText('Frequency (' + NumberField.PLOT_FMAX_HZ.unitLabel() + ')', border.left + w / 2, height - 14);
    ctx.fillText(props.unit, 14, border.top);

    ctx.save();
    ctx.beginPath();
    ctx.rect(border.left, border.top, w, h);
    ctx.clip();
    if (props.reference) {
      ctx.strokeStyle = '#778984';
      ctx.setLineDash([4,4]);
      ctx.beginPath();
      ctx.moveTo(border.left, y(props.reference.value));
      ctx.lineTo(right, y(props.reference.value));
      ctx.stroke();
    }
    const primary = props.series[0];
    if (primary && (props.unit === TAB_META.SPL.unit || props.unit === TAB_META.Excursion.unit)) {
      const fill = ctx.createLinearGradient(0,border.top,0,bottom);
      fill.addColorStop(0,'rgba(18,120,112,.16)');
      fill.addColorStop(1,'rgba(18,120,112,.015)');
      ctx.fillStyle = fill;
      const valid = primary.frequency.map((f,i) => [f,primary.values[i]]).filter(([f,value]) => f > 0 && Number.isFinite(value));
      if (valid.length > 1) {
        ctx.beginPath();
        ctx.moveTo(x(valid[0][0]),bottom);
        for (const [f,value] of valid) ctx.lineTo(x(f),y(value));
        ctx.lineTo(x(valid[valid.length-1][0]),bottom);
        ctx.closePath();
        ctx.fill();
      }
    }
    for (const s of props.series) {
      ctx.strokeStyle = s.color;
      ctx.lineWidth = 2.2;
      ctx.setLineDash(s.dashed ? [6,4] : []);
      ctx.beginPath();
      let connecting = false;
      s.frequency.forEach((f, i) => {
        const val = s.values[i];
        if (!Number.isFinite(val) || !(f > 0) || (axis?.logy && val <= 0)) {connecting = false; return;}
        if (connecting) ctx.lineTo(x(f), y(val));
        else ctx.moveTo(x(f),y(val));
        connecting = true;
      });
      ctx.stroke();
    }
    if (cursor.value !== null) {
      ctx.strokeStyle = '#7c8986';
      ctx.lineWidth = 1;
      ctx.setLineDash([3,3]);
      ctx.beginPath();
      ctx.moveTo(x(cursor.value), border.top);
      ctx.lineTo(x(cursor.value), bottom);
      ctx.stroke();
    }
    ctx.restore();
  }
  function point(event: PointerEvent) {
    const bounds = canvas.value!.getBoundingClientRect();
    const position = (event.clientX - bounds.left - border.left) / (bounds.width - border.left - border.right);
    const hz = new FrequencyAxis(props.range.min, props.range.max).at(Math.max(0, Math.min(1, position)));
    cursor.value = hz;
  }
  function step(event: KeyboardEvent) {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const hz = cursor.value ?? props.range.min;
    cursor.value = event.key === 'Home' ? props.range.min : event.key === 'End' ? props.range.max
      : Math.max(props.range.min, Math.min(props.range.max, hz * (event.key === 'ArrowRight' ? 1.07 : 1 / 1.07)));
  }
  watch(() => [props.series, props.range, props.levelAxis, props.reference, cursor.value], paint, {flush:'post'});
  onMounted(() => {
    observer = new ResizeObserver(paint);
    observer.observe(canvas.value!);
    paint();
  });
  onUnmounted(() => observer?.disconnect());
  return {canvas, cursor, readings, point, step};
}
