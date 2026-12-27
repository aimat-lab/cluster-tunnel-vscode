import { WEEKDAYS, weekdayOf } from "../calendar";
import { dayCount } from "../period";
import type { PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText } from "../plotText";
import { niceTicks } from "../statistics";
import { hoverColumn } from "./hoverColumns";
import { emptyPlot, PlotInputs } from "./plotInputs";
import { grouped, NO_WAITS_TEXT, QueueWait, queueWaits, WAIT_DEFINITION, waitsPerCluster } from "./queueWaits";
import { DAY_SLOTS, daySlotOf } from "./submissionTimes";
import { waitHeatmap } from "./waitHeatmap";
import { FEWEST_JOBS, WAIT_STATISTICS, WaitStatistic } from "./waitStatistics";

/** How the x axis divides the waits. */
interface Grouping {
  titleEnd: string;
  axisTitle: string;
  groups: readonly { label: string; title: string }[];
  groupOf(wait: QueueWait): number;
}

const BY_WEEKDAY: Grouping = {
  titleEnd: "weekday",
  axisTitle: "Weekday of submission",
  groups: WEEKDAYS.map((weekday) => ({ label: weekday, title: weekday })),
  groupOf: ({ eligibleAt }) => weekdayOf(eligibleAt),
};
const BY_TIME_OF_DAY: Grouping = {
  titleEnd: "time of day",
  axisTitle: "Time of submission (hour, cluster time)",
  groups: DAY_SLOTS,
  groupOf: daySlotOf,
};

const MINUTE_UNIT = { name: "min", seconds: 60 };
/** The y axis has the first of these units of which its highest wait has more than `above`, else minutes. */
const LONG_UNITS = [
  { name: "d", seconds: 86_400, above: 4 },
  { name: "h", seconds: 3600, above: 2 },
] as const;
const LEAST_AXIS_SECONDS = 4 * 60;
const MAX_CLUSTER_GAP = 3.4;

export function waitBySubmission(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  if (settings.submissionAxis === "both") {
    return waitHeatmap(settings, inputs);
  }
  const { titleEnd, axisTitle, groups, groupOf } = settings.submissionAxis === "weekday" ? BY_WEEKDAY : BY_TIME_OF_DAY;
  const statistic = WAIT_STATISTICS[settings.statistic];
  const title = `${statistic.name} queue wait by ${titleEnd}`;
  const waits = queueWaits(settings, inputs);
  if (waits.length === 0) {
    return emptyPlot(title, NO_WAITS_TEXT);
  }

  const clusters = waitsPerCluster(waits, inputs.colors);
  const summaries = grouped(waits, groups.length, groupOf).map((groupWaits) =>
    waitsPerCluster(groupWaits, inputs.colors)
      .filter(({ seconds }) => seconds.length >= FEWEST_JOBS)
      .map(({ cluster, seconds }) => ({ cluster, seconds, interval: statistic.intervalOf(seconds) })),
  );
  if (summaries.every((group) => group.length === 0)) {
    return emptyPlot(title, `No ${titleEnd} has ${FEWEST_JOBS} jobs of one cluster with a known queue wait.`);
  }

  const days = dayCount(inputs.range);
  const highest = Math.max(LEAST_AXIS_SECONDS, ...summaries.flat().map(({ interval }) => interval.high));
  const unit = LONG_UNITS.find(({ seconds, above }) => highest > above * seconds) ?? MINUTE_UNIT;
  const { top, ticks } = niceTicks(highest / unit.seconds);
  const placeOf = (seconds: number) => (100 * seconds) / (top * unit.seconds);
  const groupWidth = 100 / groups.length;
  const clusterGap = Math.min(MAX_CLUSTER_GAP, groupWidth / (clusters.length + 1));
  const clusterOffsets = new Map(
    clusters.map(({ cluster }, index) => [cluster.color, (index - (clusters.length - 1) / 2) * clusterGap]),
  );
  return {
    title,
    xAxis: {
      title: axisTitle,
      ticks: groups.map(({ label }, index) => ({ at: groupWidth * (index + 0.5), label })),
      hasGrid: false,
      hasNames: false,
    },
    yAxis: { title: `Queue wait (${unit.name})`, ticks, hasGrid: true, hasNames: false },
    marks: summaries.flatMap((group, index) =>
      group.map(({ cluster, interval }) => ({
        type: "interval" as const,
        x: groupWidth * (index + 0.5) + (clusterOffsets.get(cluster.color) ?? 0),
        low: placeOf(interval.low),
        center: placeOf(interval.center),
        high: placeOf(interval.high),
        hasLowCap: interval.hasLowCap,
        color: cluster.color,
      })),
    ),
    legend: clusters.map(({ cluster, seconds }) => ({ ...cluster, detail: legendDetail(seconds, statistic) })),
    hoverAreas: summaries
      .map((group, index) => ({
        ...hoverColumn(index, groups.length),
        title: groups[index].title,
        lines: group.map(({ cluster, seconds }) => ({
          color: cluster.color,
          name: `${cluster.name} (n = ${countText(seconds.length)})`,
          value: statistic.textOf(seconds),
        })),
      }))
      .filter(({ lines }) => lines.length > 0),
    caption: captionOf(
      statistic.note,
      WAIT_DEFINITION,
      "Jobs are grouped by the time they could first start.",
      `Period: ${days} ${days === 1 ? "day" : "days"}.`,
      `Groups under ${FEWEST_JOBS} jobs are left out.`,
    ),
  };
}

/** The statistic is left out for too few jobs. */
function legendDetail(sorted: readonly number[], statistic: WaitStatistic): string {
  const jobCount = `n = ${countText(sorted.length)}`;
  return sorted.length < FEWEST_JOBS ? jobCount : `${jobCount}, ${statistic.textOf(sorted)}`;
}
