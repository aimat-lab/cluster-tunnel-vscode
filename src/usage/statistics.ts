import type { Tick } from "./plotModel";

const TICK_INTERVALS = 4;
/** Times a power of ten, the steps between ticks that are easy to read. */
const NICE_STEPS = [1, 1.5, 2, 2.5, 5, 7.5, 10] as const;

export function sum(values: Iterable<number>): number {
  let total = 0;
  for (const value of values) {
    total += value;
  }
  return total;
}

export function mean(values: readonly number[]): number {
  return sum(values) / values.length;
}

/** The sample standard deviation (n − 1), which needs at least two values. */
export function standardDeviation(values: readonly number[]): number {
  const center = mean(values);
  return Math.sqrt(sum(values.map((value) => (value - center) ** 2)) / (values.length - 1));
}

/** The value below which `share` (0–1) of the ascending `sorted` lies, interpolated between neighbours. */
export function quantile(sorted: readonly number[], share: number): number {
  const position = share * (sorted.length - 1);
  const below = sorted[Math.floor(position)];
  const above = sorted[Math.ceil(position)];
  return below + (above - below) * (position % 1);
}

/** Ticks from 0 to `top`, the axis end, which is `highest` (above 0) or a little more. */
export function niceTicks(highest: number, { wholeNumbers = false } = {}): { top: number; ticks: Tick[] } {
  const leastStep = highest / TICK_INTERVALS;
  const power = 10 ** Math.floor(Math.log10(leastStep));
  const steps = NICE_STEPS.map((step) => step * power).filter((step) => !wholeNumbers || Number.isInteger(step));
  const step = steps.find((candidate) => candidate >= leastStep) ?? leastStep;
  const ticks = Array.from({ length: TICK_INTERVALS + 1 }, (_, index) => ({
    at: (100 * index) / TICK_INTERVALS,
    label: (step * index).toLocaleString("en-US"),
  }));
  return { top: step * TICK_INTERVALS, ticks };
}
