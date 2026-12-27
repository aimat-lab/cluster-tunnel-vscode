import type { Tick } from "../plotModel";

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A log scale has no 0, so it starts at this wait. */
const AXIS_START = 30;
const LEAST_AXIS_END = 2 * DAY;
const TICKS = [
  { seconds: MINUTE, label: "1 min" },
  { seconds: 10 * MINUTE, label: "10 min" },
  { seconds: HOUR, label: "1 h" },
  { seconds: 6 * HOUR, label: "6 h" },
  { seconds: DAY, label: "1 d" },
  { seconds: 7 * DAY, label: "7 d" },
  { seconds: 30 * DAY, label: "30 d" },
] as const;

export const WAIT_AXIS_TITLE = "Queue wait (log scale)";
export const WAIT_AXIS_NOTE = `Waits under ${AXIS_START} s are drawn at ${AXIS_START} s.`;

/** A logarithmic axis of queue waits in seconds. */
export interface WaitAxis {
  ticks: Tick[];
  /** The place of a wait on the axis, in percent. */
  placeOf(seconds: number): number;
  /** The wait at a place, in percent. */
  secondsAt(place: number): number;
}

/** An axis that reaches `longest` seconds, or two days if that is longer. */
export function waitAxis(longest: number): WaitAxis {
  const end = Math.max(LEAST_AXIS_END, longest);
  const logLength = Math.log(end / AXIS_START);
  const placeOf = (seconds: number) => (100 * Math.log(Math.max(seconds, AXIS_START) / AXIS_START)) / logLength;
  return {
    ticks: TICKS.filter(({ seconds }) => seconds <= end).map(({ seconds, label }) => ({ at: placeOf(seconds), label })),
    placeOf,
    secondsAt: (place) => AXIS_START * Math.exp((logLength * place) / 100),
  };
}
