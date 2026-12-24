import { isInProject } from "../../projectTree";
import type { SeriesColors } from "../colors";
import type { TimeRange } from "../period";
import type { PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import type { UsageJob } from "../usageJob";

export interface PlotInputs {
  /** The jobs of every cluster and project, unfiltered; the plot applies its settings. */
  jobs: readonly UsageJob[];
  /** The window's period, in the numbers of `UsageJob`. */
  range: TimeRange;
  /** From `seriesColors` with the same jobs and range. */
  colors: SeriesColors;
}

/** The jobs of the cluster and project a plot is limited to. */
export function chosenJobs(jobs: readonly UsageJob[], { cluster, project }: PlotSettings): UsageJob[] {
  return jobs.filter(
    (job) =>
      (cluster === undefined || job.cluster === cluster) && (project === undefined || isInProject(job.project, project)),
  );
}

/** A plot that says why it has nothing to draw. */
export function emptyPlot(title: string, emptyText: string): PlotModel {
  const axis = { title: "", ticks: [], hasGrid: false, hasNames: false };
  return { title, xAxis: axis, yAxis: axis, marks: [], legend: [], hoverAreas: [], caption: "", emptyText };
}
