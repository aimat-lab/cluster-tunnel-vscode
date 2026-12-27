import type { ColorRole, HoverArea, Mark, PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText, leftOutText, waitText } from "../plotText";
import type { Series } from "../series";
import { sum } from "../statistics";
import { LIMIT_AXIS_TITLE, limitAxis } from "./limitAxis";
import { emptyPlot, PlotInputs } from "./plotInputs";
import { NO_WAITS_TEXT, QueueWait, queueWaits, WAIT_DEFINITION, waitsPerCluster } from "./queueWaits";
import { WAIT_AXIS_NOTE, WAIT_AXIS_TITLE, waitAxis } from "./waitAxis";
import { FEWEST_JOBS, WAIT_STATISTICS, WaitInterval } from "./waitStatistics";

const TITLE = "Queue wait by time limit";
const MEDIAN = WAIT_STATISTICS.median;

/** The waits of one cluster's jobs that asked for exactly the same time limit. */
interface LimitSummary {
  limitSeconds: number;
  cluster: Series;
  /** Shortest first. */
  seconds: number[];
  interval: WaitInterval;
}

/** The median and quartiles of a summary, as places in the plot. */
interface MedianPoint {
  x: number;
  low: number;
  center: number;
  high: number;
}

export function waitByLimit(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  const allWaits = queueWaits(settings, inputs);
  if (allWaits.length === 0) {
    return emptyPlot(TITLE, NO_WAITS_TEXT);
  }
  const waitsByLimit = groupedByLimit(allWaits);
  const summaries = [...waitsByLimit].flatMap(([limitSeconds, waits]) =>
    waitsPerCluster(waits, inputs.colors)
      .filter(({ seconds }) => seconds.length >= FEWEST_JOBS)
      .map(({ cluster, seconds }): LimitSummary => ({ limitSeconds, cluster, seconds, interval: MEDIAN.intervalOf(seconds) })),
  );
  if (summaries.length === 0) {
    return emptyPlot(TITLE, `No time limit has ${FEWEST_JOBS} jobs of one cluster with a known queue wait.`);
  }

  const xAxis = limitAxis(summaries.map(({ limitSeconds }) => limitSeconds));
  const yAxis = waitAxis(Math.max(...summaries.map(({ interval }) => interval.high)));
  const clusters = waitsPerCluster(allWaits, inputs.colors).filter(({ cluster }) =>
    summaries.some((summary) => summary.cluster.color === cluster.color),
  );
  const pointsOf = (color: ColorRole): MedianPoint[] =>
    summaries
      .filter(({ cluster }) => cluster.color === color)
      .map(({ limitSeconds, interval }) => ({
        x: xAxis.placeOf(limitSeconds),
        low: yAxis.placeOf(interval.low),
        center: yAxis.placeOf(interval.center),
        high: yAxis.placeOf(interval.high),
      }));
  const limitedCount = sum([...waitsByLimit.values()].map((waits) => waits.length));
  const shownCount = sum(summaries.map(({ seconds }) => seconds.length));
  return {
    title: TITLE,
    xAxis: { title: LIMIT_AXIS_TITLE, ticks: xAxis.ticks, hasGrid: true, hasNames: false },
    yAxis: { title: WAIT_AXIS_TITLE, ticks: yAxis.ticks, hasGrid: true, hasNames: false },
    marks: clusters.flatMap(({ cluster }) => trendMarks(pointsOf(cluster.color), cluster.color)),
    legend: clusters.map(({ cluster, seconds }) => ({ ...cluster, detail: `n = ${countText(seconds.length)}` })),
    hoverAreas: nearestLimitAreas(summaries, xAxis.placeOf),
    caption: captionOf(
      "One point per requested time limit.",
      "Line and points: median. Band, or bar for a cluster with one limit: 25th to 75th percentile (IQR).",
      WAIT_DEFINITION,
      WAIT_AXIS_NOTE,
      leftOutText(limitedCount - shownCount, `with a time limit that fewer than ${FEWEST_JOBS} jobs of the cluster have`),
      leftOutText(allWaits.length - limitedCount, "without a time limit"),
    ),
  };
}

/** The waits per exact time limit in seconds, shortest limit first, without those that have none. */
function groupedByLimit(waits: readonly QueueWait[]): Map<number, QueueWait[]> {
  const groups = new Map<number, QueueWait[]>();
  for (const wait of waits) {
    if (wait.limitSeconds) {
      const group = groups.get(wait.limitSeconds) ?? [];
      group.push(wait);
      groups.set(wait.limitSeconds, group);
    }
  }
  return new Map([...groups].sort(([a], [b]) => a - b));
}

/** A band, a line and dots through the points; a single point has no band, so it is an interval. */
function trendMarks(points: readonly MedianPoint[], color: ColorRole): Mark[] {
  if (points.length === 1) {
    return [{ type: "interval", ...points[0], hasLowCap: true, color }];
  }
  return [
    { type: "band", points: points.map(({ x, low, high }) => ({ x, low, high })), color },
    { type: "line", points: points.map(({ x, center }) => ({ x, y: center })), color },
    ...points.map(({ x, center }): Mark => ({ type: "dot", x, y: center, color })),
  ];
}

/** One area per time limit, which reaches halfway to the limits next to it. */
function nearestLimitAreas(summaries: readonly LimitSummary[], placeOf: (limitSeconds: number) => number): HoverArea[] {
  const limits = [...new Set(summaries.map(({ limitSeconds }) => limitSeconds))];
  const places = limits.map(placeOf);
  const edges = [0, ...places.slice(1).map((place, index) => (places[index] + place) / 2), 100];
  return limits.map((limit, index) => ({
    left: edges[index],
    bottom: 0,
    width: edges[index + 1] - edges[index],
    height: 100,
    title: `Median wait (IQR), limit ${waitText(limit)}`,
    lines: summaries
      .filter(({ limitSeconds }) => limitSeconds === limit)
      .map(({ cluster, seconds }) => ({
        color: cluster.color,
        name: `${cluster.name} (n = ${countText(seconds.length)})`,
        value: MEDIAN.textOf(seconds),
      })),
  }));
}
