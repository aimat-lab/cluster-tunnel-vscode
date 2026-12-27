import { hoursWithin } from "../jobMeasures";
import type { TimeRange } from "../period";
import type { ColorRole } from "../plotModel";
import { UNITS, UnitId } from "../plotSettings";
import { jobsText, leftOutText } from "../plotText";
import type { UsageJob } from "../usageJob";

/** Hours of each series, by its color. */
export type SeriesHours = Map<ColorRole, number>;

/** What a job's hours are multiplied by, as a text names it. */
const MULTIPLIERS: Record<UnitId, string> = { job: "job", gpu: "GPU", core: "core" };

export function addHours(seriesHours: SeriesHours, color: ColorRole, hours: number): void {
  seriesHours.set(color, (seriesHours.get(color) ?? 0) + hours);
}

/** The jobs that have hours in `range`. */
export function jobsWithHours(jobs: readonly UsageJob[], range: TimeRange, unit: UnitId): UsageJob[] {
  return jobs.filter((job) => (hoursWithin(job, range, unit) ?? 0) > 0);
}

/** E.g. `GPU hours`, as it starts a title. */
export function unitLabel(unit: UnitId): string {
  return UNITS.find(({ id }) => id === unit)?.label ?? unit;
}

/** Says how many jobs have no known GPU or core count; empty for none. */
export function unknownCountText(unknownJobs: number, unit: UnitId): string {
  return leftOutText(unknownJobs, `with an unknown ${MULTIPLIERS[unit]} count`);
}

/** Why an hours plot has nothing to draw. */
export function noHoursText(unknownJobs: number, unit: UnitId): string {
  return unknownJobs === 0
    ? `No ${MULTIPLIERS[unit]} hours in this period.`
    : `No known ${MULTIPLIERS[unit]} hours in this period: ${jobsText(unknownJobs)} with an unknown ${MULTIPLIERS[unit]} count.`;
}
