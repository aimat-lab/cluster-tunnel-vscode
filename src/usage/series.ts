import { projectLabel } from "../jobsTable";
import type { SeriesColors } from "./colors";
import { finalState } from "./jobMeasures";
import type { ColorRole } from "./plotModel";
import type { SplitId } from "./plotSettings";
import type { UsageJob } from "./usageJob";

/** Jobs drawn together; within one split, each series has its own color. */
export interface Series {
  name: string;
  color: ColorRole;
}

const OTHER_NAME = "Other";
const STATE_SERIES: readonly Series[] = [
  { name: "Completed", color: "completed" },
  { name: "Timed out", color: "timed-out" },
  { name: "Failed", color: "failed" },
  { name: "Cancelled", color: "cancelled" },
  { name: "Running", color: "running" },
  { name: OTHER_NAME, color: "other" },
];

/** The color of the series that `job` belongs to. */
export function seriesColorOf(job: UsageJob, splitBy: SplitId, colors: SeriesColors): ColorRole {
  switch (splitBy) {
    case "project":
      return colors.projects.get(job.project) ?? "other";
    case "cluster":
      return colors.clusters.get(job.cluster) ?? "other";
    case "state":
      return finalState(job);
  }
}

/** The series that `jobs` can belong to, in the order plots list them. */
export function seriesOf(splitBy: SplitId, colors: SeriesColors, jobs: readonly UsageJob[]): readonly Series[] {
  switch (splitBy) {
    case "project": {
      const projects = new Set(jobs.map((job) => job.project));
      return namedSeries([...colors.projects].filter(([project]) => projects.has(project)), projectLabel);
    }
    case "cluster":
      return clusterSeries(colors);
    case "state":
      return STATE_SERIES;
  }
}

export function clusterSeries(colors: SeriesColors): readonly Series[] {
  return namedSeries([...colors.clusters], (cluster) => cluster);
}

/** One series per color; two or more names that share one become "Other". */
function namedSeries(colors: readonly [name: string, color: ColorRole][], labelOf: (name: string) => string): Series[] {
  const nameByColor = new Map<ColorRole, string>();
  for (const [name, color] of colors) {
    nameByColor.set(color, nameByColor.has(color) ? OTHER_NAME : labelOf(name));
  }
  return [...nameByColor].map(([color, name]) => ({ name, color }));
}
