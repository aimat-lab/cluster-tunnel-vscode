/** Bounds are the time limits, in hours, at which one group ends and the next begins. */
export const DEFAULT_LIMIT_BOUNDS = "1, 2, 3, 4, 12";

const MOST_BOUNDS = 9;
const HOURS = "\\d{1,4}(\\.\\d{1,2})?";
const SEPARATOR = "[,;\\s]";
/** What a text of bounds must match as a whole, also as the `pattern` of an input. */
export const LIMIT_BOUNDS_PATTERN = `${SEPARATOR}*${HOURS}(${SEPARATOR}+${HOURS}){0,${MOST_BOUNDS - 1}}${SEPARATOR}*`;
export const LIMIT_BOUNDS_HINT = `Where the groups end, in hours: up to ${MOST_BOUNDS} numbers, e.g. 1, 2.5, 12`;

export interface LimitGroup {
  label: string;
  /** A limit of exactly this belongs to the group. */
  mostHours: number;
}

/** `value` as rising bounds, e.g. `1, 2, 12` for `12 2,1`, or `fallback` when it has none. */
export function normalizeLimitBounds(value: unknown, fallback: string): string {
  if (typeof value !== "string" || !new RegExp(`^${LIMIT_BOUNDS_PATTERN}$`).test(value)) {
    return fallback;
  }
  const bounds = [...new Set(hoursIn(value))].filter((hours) => hours > 0).sort((a, b) => a - b);
  return bounds.length === 0 ? fallback : bounds.join(", ");
}

/** The groups between normalized bounds: `1, 4` gives up to 1 h, 1–4 h and over 4 h. */
export function limitGroups(normalizedBounds: string): LimitGroup[] {
  const bounds = hoursIn(normalizedBounds);
  return [
    { label: `up to ${bounds[0]} h`, mostHours: bounds[0] },
    ...bounds.slice(1).map((mostHours, index) => ({ label: `${bounds[index]}–${mostHours} h`, mostHours })),
    { label: `over ${bounds[bounds.length - 1]} h`, mostHours: Infinity },
  ];
}

function hoursIn(text: string): number[] {
  return (text.match(new RegExp(HOURS, "g")) ?? []).map(Number);
}
