import type { SeriesColors } from "../colors";
import { hoursWithin } from "../jobMeasures";
import { periodText, TimeRange } from "../period";
import type { PlotModel } from "../plotModel";
import { PlotSettings, SPLITS } from "../plotSettings";
import { captionOf, hoursText, percentText } from "../plotText";
import { seriesColorOf, seriesOf } from "../series";
import { niceTicks, sum } from "../statistics";
import type { UsageJob } from "../usageJob";
import { chosenJobs, emptyPlot, PlotInputs } from "./plotInputs";
import { addHours, jobsWithHours, noHoursText, SeriesHours, unitLabel, unknownCountText } from "./seriesHours";

const BAR_SHARE_OF_ROW = 0.7;
const MAX_BAR_PX = 24;
const LEAST_AXIS_HOURS = 1;

export function totalHours(settings: PlotSettings, { jobs, range, colors }: PlotInputs): PlotModel {
  const { splitBy, unit } = settings;
  const title = `${unitLabel(unit)}, ${periodText(range)}`;
  const chosen = chosenJobs(jobs, settings);
  const { seriesHours, unknownJobs } = hoursOfPeriod(chosen, range, settings, colors);
  const rows = seriesOf(splitBy, colors, jobsWithHours(chosen, range, unit))
    .map(({ name, color }) => ({ name, color, hours: seriesHours.get(color) ?? 0 }))
    .filter(({ hours }) => hours > 0)
    .sort((a, b) => b.hours - a.hours);
  if (rows.length === 0) {
    return emptyPlot(title, noHoursText(unknownJobs, unit));
  }

  const total = sum(rows.map(({ hours }) => hours));
  const { top, ticks } = niceTicks(Math.max(LEAST_AXIS_HOURS, rows[0].hours));
  const rowHeight = 100 / rows.length;
  const rowCenter = (index: number) => 100 - rowHeight * (index + 0.5);
  const barHeight = rowHeight * BAR_SHARE_OF_ROW;
  return {
    title,
    xAxis: { title: `${unitLabel(unit)} (h)`, ticks, hasGrid: true, hasNames: false },
    yAxis: {
      title: SPLITS.find(({ id }) => id === splitBy)?.label ?? splitBy,
      ticks: rows.map(({ name }, index) => ({ at: rowCenter(index), label: name })),
      hasGrid: false,
      hasNames: true,
    },
    marks: rows.flatMap(({ color, hours }, index) => [
      {
        type: "bar",
        left: 0,
        bottom: rowCenter(index) - barHeight / 2,
        width: (100 * hours) / top,
        height: barHeight,
        color,
        growsTo: "right",
        isEnd: true,
        maxThicknessPx: MAX_BAR_PX,
      },
      {
        type: "label",
        x: (100 * hours) / top,
        y: rowCenter(index),
        text: `${hoursText(hours)} h (${percentText(hours, total)})`,
      },
    ]),
    legend: [],
    hoverAreas: [],
    caption: captionOf(`Total ${hoursText(total)} h.`, unknownCountText(unknownJobs, unit)),
  };
}

/** The hours in the period, and how many jobs ran in it with an unknown GPU or core count. */
function hoursOfPeriod(
  jobs: readonly UsageJob[],
  range: TimeRange,
  { splitBy, unit }: PlotSettings,
  colors: SeriesColors,
): { seriesHours: SeriesHours; unknownJobs: number } {
  const seriesHours: SeriesHours = new Map();
  let unknownJobs = 0;
  for (const job of jobs) {
    const hours = hoursWithin(job, range, unit);
    if (hours === undefined) {
      unknownJobs += 1;
    } else {
      addHours(seriesHours, seriesColorOf(job, splitBy, colors), hours);
    }
  }
  return { seriesHours, unknownJobs };
}
