import { STATE_GROUPS, StateGroupId } from "./jobStates";

/** ctun's `--since` has no "unlimited", so ten years stand in for it. */
export const ALL_TIME_SINCE = "520w";

/** The windows for finished jobs, shortest first; `days` is undefined for all time. */
export const SINCE_OPTIONS = [
  { value: "24h", label: "24 hours", days: 1 },
  { value: "7d", label: "7 days", days: 7 },
  { value: "30d", label: "30 days", days: 30 },
  { value: ALL_TIME_SINCE, label: "All time", days: undefined },
] as const;

export const ALL_CLUSTERS = "all";
const FINISHED_GROUPS: readonly StateGroupId[] = ["completed", "failed", "cancelled"];
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the person picked above the table. */
export interface JobsFilters {
  shownGroups: Record<StateGroupId, boolean>;
  /** One of `SINCE_OPTIONS`; the window for finished jobs. */
  since: string;
  /** A cluster name, or `ALL_CLUSTERS`. */
  cluster: string;
}

export const DEFAULT_FILTERS: JobsFilters = {
  shownGroups: { running: true, queued: true, completed: true, failed: true, cancelled: true },
  since: "7d",
  cluster: ALL_CLUSTERS,
};

/** The end of a list that leaves out older jobs: from when on it goes, and the longer windows. */
export interface OlderJobsHint {
  text: string;
  windows: { since: string; label: string }[];
}

/** The `--since` value for ctun: `0` skips `sacct` when no finished jobs are shown. */
export function effectiveSince(filters: JobsFilters): string {
  return showsFinished(filters) ? filters.since : "0";
}

/** The filters in a few words, for the closed filter panel. `showsWholeProject`: the window does not apply. */
export function filterSummary(filters: JobsFilters, projects: string, showsWholeProject: boolean, now: Date): string[] {
  const hiddenStates = STATE_GROUPS.filter((group) => !filters.shownGroups[group.id]).length;
  return [
    projects,
    ...(showsFinished(filters) ? [showsWholeProject ? "all its jobs" : windowText(filters.since, now)] : []),
    ...(hiddenStates > 0 ? [`${hiddenStates} ${hiddenStates === 1 ? "state" : "states"} hidden`] : []),
    ...(filters.cluster === ALL_CLUSTERS ? [] : [filters.cluster]),
  ];
}

/** Undefined when the window leaves out no finished job the person wants to see. */
export function olderJobsHint(filters: JobsFilters, showsWholeProject: boolean, now: Date): OlderJobsHint | undefined {
  const start = windowStart(filters.since, now);
  if (start === undefined || showsWholeProject || !showsFinished(filters)) {
    return undefined;
  }
  const current = SINCE_OPTIONS.findIndex((option) => option.value === filters.since);
  return {
    text: `Jobs that ended before ${start} are left out.`,
    windows: SINCE_OPTIONS.slice(current + 1).map(({ value, label }) => ({
      since: value,
      label: value === ALL_TIME_SINCE ? "Show all time" : `Show ${label}`,
    })),
  };
}

function showsFinished(filters: JobsFilters): boolean {
  return FINISHED_GROUPS.some((group) => filters.shownGroups[group]);
}

function windowText(since: string, now: Date): string {
  const start = windowStart(since, now);
  return start === undefined ? "all time" : `finished since ${start}`;
}

/** When the window `since` starts, e.g. `Dec 14`, with the time for a single day; undefined for all time. */
function windowStart(since: string, now: Date): string | undefined {
  const days = SINCE_OPTIONS.find((option) => option.value === since)?.days;
  if (days === undefined) {
    return undefined;
  }
  const start = new Date(now.getTime() - days * DAY_MS);
  const clock = days === 1 ? ({ hour: "2-digit", minute: "2-digit" } as const) : {};
  return start.toLocaleString(undefined, { month: "short", day: "numeric", ...clock });
}
