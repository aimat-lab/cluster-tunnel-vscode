import { LimitGroup, limitGroups } from "../limitGroups";
import type { PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText, leftOutText, waitText } from "../plotText";
import { quantile } from "../statistics";
import { hoverColumn } from "./hoverColumns";
import { emptyPlot, PlotInputs } from "./plotInputs";
import { grouped, NO_WAITS_TEXT, queueWaits, WAIT_DEFINITION, waitsPerCluster } from "./queueWaits";
import { WAIT_AXIS_NOTE, WAIT_AXIS_TITLE, waitAxis } from "./waitAxis";

const TITLE = "Queue wait by time limit";
/** The fewest jobs for which a box is drawn. */
const FEWEST_JOBS_PER_BOX = 5;
const MAX_BOX_SLOT = 5.5;
const BOXES_SHARE_OF_GROUP = 0.9;
const BOX_SHARE_OF_SLOT = 0.84;

export function waitByLimit(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  const allWaits = queueWaits(settings, inputs);
  if (allWaits.length === 0) {
    return emptyPlot(TITLE, NO_WAITS_TEXT);
  }
  const waits = allWaits.filter(({ limitSeconds }) => limitSeconds !== undefined);
  const groups = limitGroups(settings.limitBounds);
  const groupWidth = 100 / groups.length;
  const boxesPerGroup = grouped(waits, groups.length, ({ limitSeconds }) =>
    groupIndexOf(limitSeconds ?? Infinity, groups),
  ).map((groupWaits) =>
    waitsPerCluster(groupWaits, inputs.colors)
      .filter(({ seconds }) => seconds.length >= FEWEST_JOBS_PER_BOX)
      .map(({ cluster, seconds }) => ({ cluster, jobCount: seconds.length, ...boxOf(seconds) })),
  );
  if (boxesPerGroup.every((boxes) => boxes.length === 0)) {
    return emptyPlot(TITLE, `No time limit group has ${FEWEST_JOBS_PER_BOX} jobs of one cluster with a known queue wait.`);
  }

  const axis = waitAxis(Math.max(...boxesPerGroup.flat().map(({ whiskerHigh }) => whiskerHigh)));
  return {
    title: TITLE,
    xAxis: {
      title: "Requested time limit",
      ticks: groups.map(({ label }, index) => ({ at: groupWidth * (index + 0.5), label })),
      hasGrid: false,
      hasNames: false,
    },
    yAxis: { title: WAIT_AXIS_TITLE, ticks: axis.ticks, hasGrid: true, hasNames: false },
    marks: boxesPerGroup.flatMap((boxes, groupIndex) => {
      const slot = Math.min(MAX_BOX_SLOT, (groupWidth * BOXES_SHARE_OF_GROUP) / boxes.length);
      return boxes.map((box, index) => ({
        type: "box" as const,
        x: groupWidth * (groupIndex + 0.5) + (index - (boxes.length - 1) / 2) * slot,
        width: slot * BOX_SHARE_OF_SLOT,
        whiskerLow: axis.placeOf(box.whiskerLow),
        boxLow: axis.placeOf(box.boxLow),
        median: axis.placeOf(box.median),
        boxHigh: axis.placeOf(box.boxHigh),
        whiskerHigh: axis.placeOf(box.whiskerHigh),
        color: box.cluster.color,
      }));
    }),
    legend: waitsPerCluster(waits, inputs.colors).map(({ cluster, seconds }) => ({
      ...cluster,
      detail: `n = ${countText(seconds.length)}`,
    })),
    hoverAreas: boxesPerGroup
      .map((boxes, index) => ({
        ...hoverColumn(index, groups.length),
        title: `Median wait, limit ${groups[index].label}`,
        lines: boxes.map(({ cluster, jobCount, median }) => ({
          color: cluster.color,
          name: `${cluster.name} (n = ${countText(jobCount)})`,
          value: waitText(median),
        })),
      }))
      .filter(({ lines }) => lines.length > 0),
    caption: captionOf(
      "Line in the box: median. Box: 25th to 75th percentile. Whiskers: 10th to 90th percentile.",
      "A limit equal to a group's bound is in the group that ends there.",
      WAIT_DEFINITION,
      WAIT_AXIS_NOTE,
      `Groups with fewer than ${FEWEST_JOBS_PER_BOX} jobs are left out.`,
      leftOutText(allWaits.length - waits.length, "without a time limit"),
    ),
  };
}

function groupIndexOf(limitSeconds: number, groups: readonly LimitGroup[]): number {
  return groups.findIndex(({ mostHours }) => limitSeconds <= mostHours * 3600);
}

/** The box and its whiskers, in seconds. */
function boxOf(sorted: readonly number[]) {
  return {
    whiskerLow: quantile(sorted, 0.1),
    boxLow: quantile(sorted, 0.25),
    median: quantile(sorted, 0.5),
    boxHigh: quantile(sorted, 0.75),
    whiskerHigh: quantile(sorted, 0.9),
  };
}
