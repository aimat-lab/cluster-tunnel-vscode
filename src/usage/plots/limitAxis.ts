import type { Tick } from "../plotModel";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** The axis covers at least these limits. */
const LEAST_RANGE = { shortest: HOUR, longest: DAY };
/** Keeps the outer points off the edges of the plot. */
const EDGE_FACTOR = 1.3;
const TICKS = [
  { seconds: MINUTE, label: "1 min" },
  { seconds: 10 * MINUTE, label: "10 min" },
  { seconds: 30 * MINUTE, label: "30 min" },
  { seconds: HOUR, label: "1 h" },
  { seconds: 2 * HOUR, label: "2 h" },
  { seconds: 4 * HOUR, label: "4 h" },
  { seconds: 12 * HOUR, label: "12 h" },
  { seconds: DAY, label: "1 d" },
  { seconds: 3 * DAY, label: "3 d" },
  { seconds: 7 * DAY, label: "7 d" },
  { seconds: 30 * DAY, label: "30 d" },
] as const;

export const LIMIT_AXIS_TITLE = "Requested time limit (log scale)";

/** A logarithmic axis of time limits in seconds. */
export interface LimitAxis {
  ticks: Tick[];
  /** The place of a limit on the axis, in percent. */
  placeOf(limitSeconds: number): number;
}

/** An axis that shows all `limits`, in seconds and above 0. */
export function limitAxis(limits: readonly number[]): LimitAxis {
  const start = Math.min(LEAST_RANGE.shortest, ...limits) / EDGE_FACTOR;
  const end = Math.max(LEAST_RANGE.longest, ...limits) * EDGE_FACTOR;
  const placeOf = (limitSeconds: number) => (100 * Math.log(limitSeconds / start)) / Math.log(end / start);
  return {
    ticks: TICKS.filter(({ seconds }) => seconds >= start && seconds <= end).map(({ seconds, label }) => ({
      at: placeOf(seconds),
      label,
    })),
    placeOf,
  };
}
