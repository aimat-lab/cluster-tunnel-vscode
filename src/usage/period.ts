import { DAY_MS, dateText } from "./calendar";
import type { UsagePeriod } from "./plotSettings";

/** Two times as in `UsageJob`: `from` is included, `to` is not. */
export interface TimeRange {
  from: number;
  to: number;
}

/** From midnight of the period's first day to midnight after its last. */
export function periodRange(period: UsagePeriod, now: Date): TimeRange {
  if ("days" in period) {
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    return { from: today - (period.days - 1) * DAY_MS, to: today + DAY_MS };
  }
  return { from: dayStart(period.firstDay), to: dayStart(period.lastDay) + DAY_MS };
}

export function dayCount(range: TimeRange): number {
  return Math.round((range.to - range.from) / DAY_MS);
}

export function isInRange(time: number, range: TimeRange): boolean {
  return time >= range.from && time < range.to;
}

/** E.g. `25 Nov to 24 Dec`, with the years when they differ. */
export function periodText(range: TimeRange): string {
  const lastDay = range.to - DAY_MS;
  if (range.from === lastDay) {
    return dateText(lastDay);
  }
  const [firstYear, lastYear] = [range.from, lastDay].map((day) => new Date(day).getUTCFullYear());
  return firstYear === lastYear
    ? `${dateText(range.from)} to ${dateText(lastDay)}`
    : `${dateText(range.from)} ${firstYear} to ${dateText(lastDay)} ${lastYear}`;
}

/** Midnight of a `YYYY-MM-DD` day. */
function dayStart(day: string): number {
  return Date.parse(`${day}T00:00:00Z`);
}
