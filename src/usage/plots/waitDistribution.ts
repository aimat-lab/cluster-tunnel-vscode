import type { HoverArea, PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText, jobsText, percentText, waitText } from "../plotText";
import { quantile } from "../statistics";
import { hoverColumn } from "./hoverColumns";
import { emptyPlot, PlotInputs } from "./plotInputs";
import { ClusterWaits, NO_WAITS_TEXT, queueWaits, WAIT_DEFINITION, waitsPerCluster } from "./queueWaits";
import { WAIT_AXIS_NOTE, WAIT_AXIS_TITLE, WaitAxis, waitAxis } from "./waitAxis";

const TITLE = "Queue wait distribution";
const SHARE_TICKS = [0, 25, 50, 75, 100] as const;
/** Steps closer than a thousandth of the axis, about a pixel, are drawn as one. */
const LINE_PLACES_PER_PERCENT = 10;
const HOVER_SLICES = 40;

export function waitDistribution(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  const waits = queueWaits(settings, inputs);
  const longest = waits.at(-1);
  if (longest === undefined) {
    return emptyPlot(TITLE, NO_WAITS_TEXT);
  }

  const axis = waitAxis(longest.seconds);
  const clusters = waitsPerCluster(waits, inputs.colors);
  return {
    title: TITLE,
    xAxis: { title: WAIT_AXIS_TITLE, ticks: axis.ticks, hasGrid: true, hasNames: false },
    yAxis: {
      title: "Jobs started (%)",
      ticks: SHARE_TICKS.map((share) => ({ at: share, label: String(share) })),
      hasGrid: true,
      hasNames: false,
    },
    marks: clusters.map(({ cluster, seconds }) => ({
      type: "line",
      points: cumulativeSteps(seconds, axis),
      color: cluster.color,
    })),
    legend: clusters.map(({ cluster, seconds }) => ({ ...cluster, detail: spreadText(seconds) })),
    hoverAreas: Array.from({ length: HOVER_SLICES }, (_, index) => sliceHoverArea(index, clusters, axis)),
    caption: captionOf(
      `n = ${jobsText(waits.length)}.`,
      WAIT_DEFINITION,
      "A curve further left means shorter waits.",
      "IQR: the middle half of the jobs.",
      WAIT_AXIS_NOTE,
    ),
  };
}

/** The percentage of jobs that started within each wait, as a line that steps up at the waits in `sorted`. */
function cumulativeSteps(sorted: readonly number[], axis: WaitAxis): { x: number; y: number }[] {
  const places = sorted.map((seconds) => Math.round(axis.placeOf(seconds) * LINE_PLACES_PER_PERCENT) / LINE_PLACES_PER_PERCENT);
  const points = [{ x: 0, y: 0 }];
  let started = 0;
  places.forEach((x, index) => {
    if (x === places[index + 1]) {
      return;
    }
    points.push({ x, y: started });
    started = (100 * (index + 1)) / places.length;
    points.push({ x, y: started });
  });
  return [...points, { x: 100, y: 100 }];
}

function sliceHoverArea(index: number, clusters: readonly ClusterWaits[], axis: WaitAxis): HoverArea {
  const column = hoverColumn(index, HOVER_SLICES);
  const wait = axis.secondsAt(column.left + column.width / 2);
  return {
    ...column,
    title: `Started within ${waitText(wait)}`,
    lines: clusters.map(({ cluster, seconds }) => ({
      ...cluster,
      value: percentText(seconds.filter((other) => other <= wait).length, seconds.length),
    })),
  };
}

function spreadText(sorted: readonly number[]): string {
  const [low, median, high] = [0.25, 0.5, 0.75].map((share) => waitText(quantile(sorted, share)));
  return `n = ${countText(sorted.length)}, median ${median}, IQR ${low} to ${high}`;
}
