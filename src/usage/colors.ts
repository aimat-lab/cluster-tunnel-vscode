import { UNASSIGNED } from "../jobsTable";
import { hoursWithin } from "./jobMeasures";
import type { TimeRange } from "./period";
import type { ColorRole } from "./plotModel";
import type { UsageJob } from "./usageJob";

const CLUSTER_COLORS: readonly ColorRole[] = [
  "series-1",
  "series-2",
  "series-3",
  "series-4",
  "series-5",
  "series-6",
  "series-7",
  "series-8",
];
const PROJECT_COLORS = CLUSTER_COLORS.slice(0, 7);

/** The color of each cluster and project, in the order plots list them; those without their own have `other`. */
export interface SeriesColors {
  clusters: ReadonlyMap<string, ColorRole>;
  projects: ReadonlyMap<string, ColorRole>;
}

/**
 * Colors for every plot of the window, from all its jobs: clusters by name, projects
 * by their job hours in `range`, most first, and Unassigned last.
 */
export function seriesColors(jobs: readonly UsageJob[], range: TimeRange): SeriesColors {
  const clusters = [...new Set(jobs.map((job) => job.cluster))].sort(byName);
  const projects = withColors(projectsByHours(jobs, range), PROJECT_COLORS);
  return { clusters: withColors(clusters, CLUSTER_COLORS), projects: projects.set(UNASSIGNED, "unassigned") };
}

function projectsByHours(jobs: readonly UsageJob[], range: TimeRange): string[] {
  const hours = new Map<string, number>();
  for (const job of jobs) {
    if (job.project !== UNASSIGNED) {
      hours.set(job.project, (hours.get(job.project) ?? 0) + (hoursWithin(job, range, "job") ?? 0));
    }
  }
  return [...hours].sort(([nameA, hoursA], [nameB, hoursB]) => hoursB - hoursA || byName(nameA, nameB)).map(([name]) => name);
}

function withColors(names: readonly string[], colors: readonly ColorRole[]): Map<string, ColorRole> {
  return new Map(names.map((name, index) => [name, colors[index] ?? "other"]));
}

function byName(a: string, b: string): number {
  return a.localeCompare(b);
}
