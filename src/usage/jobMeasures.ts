import { STATE_GROUPS } from "../jobStates";
import { HOUR_MS } from "./calendar";
import type { TimeRange } from "./period";
import type { UnitId } from "./plotSettings";
import type { UsageJob } from "./usageJob";

/** `other` is a finished job in a state that `STATE_GROUPS` does not know. */
export type FinalState = "completed" | "timed-out" | "failed" | "cancelled" | "running" | "other";

/** When the job stopped, or for a running job, the time of its last fetch; undefined if it never started. */
export function endOf(job: UsageJob): number | undefined {
  return job.startedAt === undefined ? undefined : job.startedAt + job.ranSeconds * 1000;
}

/** The hours the job ran within `range`, times its GPUs or cores; undefined when it ran there with an unknown number of them. */
export function hoursWithin(job: UsageJob, range: TimeRange, unit: UnitId): number | undefined {
  const runHours = runHoursWithin(job, range);
  if (runHours === 0) {
    return 0;
  }
  const multiplier = { job: 1, gpu: job.gpus, core: job.cpus }[unit];
  return multiplier === undefined ? undefined : runHours * multiplier;
}

/** Undefined for a job that has not started or whose eligible time is unknown. */
export function queueWaitSeconds(job: UsageJob): number | undefined {
  if (job.startedAt === undefined || job.eligibleAt === undefined) {
    return undefined;
  }
  return Math.max(0, (job.startedAt - job.eligibleAt) / 1000);
}

export function finalState(job: UsageJob): FinalState {
  if (job.isActive) {
    return "running";
  }
  if (job.state === "TIMEOUT") {
    return "timed-out";
  }
  const group = STATE_GROUPS.find(({ states }) => states.includes(job.state))?.id;
  return group === "completed" || group === "failed" || group === "cancelled" ? group : "other";
}

function runHoursWithin(job: UsageJob, range: TimeRange): number {
  const end = endOf(job);
  if (job.startedAt === undefined || end === undefined) {
    return 0;
  }
  return Math.max(0, Math.min(end, range.to) - Math.max(job.startedAt, range.from)) / HOUR_MS;
}
