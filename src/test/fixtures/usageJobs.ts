import type { UsageJob } from "../../usage/usageJob";

export const MINUTE_S = 60;
export const HOUR_S = 60 * MINUTE_S;
export const DAY_S = 24 * HOUR_S;

/** Cluster time as in `UsageJob`, e.g. `at("2026-12-21 22:00")`, which is a Monday. */
export function at(text: string): number {
  return Date.parse(`${text.replace(" ", "T")}:00Z`);
}

/** A completed job of `htfm` on haicore: 1 h on Monday 21 December, with 1 GPU and 8 cores, without a wait. */
export function usageJob(overrides: Partial<UsageJob> = {}): UsageJob {
  const startedAt = "startedAt" in overrides ? overrides.startedAt : at("2026-12-21 10:00");
  return {
    cluster: "haicore",
    id: "1",
    name: "train",
    project: "htfm",
    state: "COMPLETED",
    isActive: false,
    submittedAt: startedAt,
    eligibleAt: startedAt,
    startedAt,
    ranSeconds: HOUR_S,
    limitSeconds: 2 * HOUR_S,
    cpus: 8,
    gpus: 1,
    ...overrides,
  };
}

/** One job per wait in seconds, each of which could first start at `eligibleAt`. */
export function jobsWaiting(eligibleAt: number, waits: readonly number[], overrides: Partial<UsageJob> = {}): UsageJob[] {
  return waits.map((wait) => usageJob({ eligibleAt, startedAt: eligibleAt + wait * 1000, ...overrides }));
}
