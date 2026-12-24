export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;

/** The index in `WEEKDAYS` of a time given as in `UsageJob`. */
export function weekdayOf(time: number): number {
  const daysSinceSunday = new Date(time).getUTCDay();
  return (daysSinceSunday + 6) % 7;
}

/** E.g. `4 Dec`. */
export function dateText(time: number): string {
  const date = new Date(time);
  return `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`;
}
