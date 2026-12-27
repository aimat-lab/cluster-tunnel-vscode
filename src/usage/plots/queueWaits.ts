import type { SeriesColors } from "../colors";
import { queueWaitSeconds } from "../jobMeasures";
import { isInRange } from "../period";
import type { ColorRole } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { clusterSeries, Series, seriesColorOf } from "../series";
import { chosenJobs, PlotInputs } from "./plotInputs";

export const WAIT_DEFINITION =
  "Queue wait: start minus the time the job could first start, which is its submission unless it waits for another job or a begin time.";
export const NO_WAITS_TEXT = "No job with a known queue wait in this period.";

export interface QueueWait {
  seconds: number;
  eligibleAt: number;
  limitSeconds: number | undefined;
  clusterColor: ColorRole;
}

export interface ClusterWaits {
  cluster: Series;
  /** Shortest first. */
  seconds: number[];
}

/** The known waits of the chosen jobs that could first start in the period, shortest first. */
export function queueWaits(settings: PlotSettings, { jobs, range, colors }: PlotInputs): QueueWait[] {
  const waits: QueueWait[] = [];
  for (const job of chosenJobs(jobs, settings)) {
    const seconds = queueWaitSeconds(job);
    if (seconds !== undefined && job.eligibleAt !== undefined && isInRange(job.eligibleAt, range)) {
      const clusterColor = seriesColorOf(job, "cluster", colors);
      waits.push({ seconds, eligibleAt: job.eligibleAt, limitSeconds: job.limitSeconds, clusterColor });
    }
  }
  return waits.sort((a, b) => a.seconds - b.seconds);
}

/** `waits`, shortest first, of each cluster that has any. */
export function waitsPerCluster(waits: readonly QueueWait[], colors: SeriesColors): ClusterWaits[] {
  return clusterSeries(colors)
    .map((cluster) => ({
      cluster,
      seconds: waits.filter(({ clusterColor }) => clusterColor === cluster.color).map(({ seconds }) => seconds),
    }))
    .filter(({ seconds }) => seconds.length > 0);
}

/** `waits` divided over `groupCount` groups in their order; `groupOf` gives the index of a wait's group. */
export function grouped(
  waits: readonly QueueWait[],
  groupCount: number,
  groupOf: (wait: QueueWait) => number,
): QueueWait[][] {
  const groups = Array.from({ length: groupCount }, (): QueueWait[] => []);
  for (const wait of waits) {
    groups[groupOf(wait)].push(wait);
  }
  return groups;
}
