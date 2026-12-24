import { WEEKDAYS } from "../calendar";
import type { HoverArea, Mark, PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText, jobsText, waitText } from "../plotText";
import { emptyPlot, PlotInputs } from "./plotInputs";
import { grouped, NO_WAITS_TEXT, queueWaits, WAIT_DEFINITION } from "./queueWaits";
import { DAY_SLOTS, WEEK_CELL_COUNT, weekCellOf } from "./submissionTimes";
import { FEWEST_JOBS, WAIT_STATISTICS, WaitStatistic } from "./waitStatistics";

/** One per heat level, shortest waits first. */
const HEAT_STEPS = [
  { name: "under 5 min", belowMinutes: 5 },
  { name: "5–20 min", belowMinutes: 20 },
  { name: "20–60 min", belowMinutes: 60 },
  { name: "1–4 h", belowMinutes: 240 },
  { name: "over 4 h", belowMinutes: Infinity },
] as const;
const CELL_WIDTH = 100 / DAY_SLOTS.length;
const CELL_HEIGHT = 100 / WEEKDAYS.length;

/** The mean or median wait of each weekday and time of day, over all chosen clusters together. */
export function waitHeatmap(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  const statistic = WAIT_STATISTICS[settings.statistic];
  const title = `${statistic.name} queue wait by weekday and time of day`;
  const waits = queueWaits(settings, inputs);
  if (waits.length === 0) {
    return emptyPlot(title, NO_WAITS_TEXT);
  }
  const cells = grouped(waits, WEEK_CELL_COUNT, weekCellOf).map((cell) => cell.map(({ seconds }) => seconds));
  if (cells.every((seconds) => seconds.length < FEWEST_JOBS)) {
    return emptyPlot(title, `No weekday and time of day has ${FEWEST_JOBS} jobs with a known queue wait.`);
  }

  const dayHours = [...DAY_SLOTS.map(({ start }) => start), 24];
  return {
    title,
    xAxis: {
      title: "Time of submission (cluster time)",
      ticks: dayHours.map((hour) => ({ at: (100 * hour) / 24, label: `${hour}:00` })),
      hasGrid: false,
      hasNames: false,
    },
    yAxis: {
      title: "Weekday of submission",
      ticks: WEEKDAYS.map((label, index) => ({ at: 100 - CELL_HEIGHT * (index + 0.5), label })),
      hasGrid: false,
      hasNames: false,
    },
    marks: cells.map((seconds, index) => cellMark(seconds, index, statistic)),
    legend: HEAT_STEPS.map(({ name }, heatLevel) => ({ name, color: { heatLevel } })),
    hoverAreas: cells.map(cellHoverArea),
    caption: captionOf(
      settings.cluster === undefined
        ? `n = ${jobsText(waits.length)} from all clusters together; pick one cluster to compare times without that mix.`
        : `n = ${jobsText(waits.length)} on ${settings.cluster}.`,
      WAIT_DEFINITION,
      "Jobs are grouped by the time they could first start.",
      `Gray: fewer than ${FEWEST_JOBS} jobs.`,
    ),
  };
}

function cellMark(sorted: readonly number[], index: number, statistic: WaitStatistic): Mark {
  if (sorted.length < FEWEST_JOBS) {
    return { type: "cell", ...cellPlace(index), text: "" };
  }
  const { center } = statistic.intervalOf(sorted);
  return {
    type: "cell",
    ...cellPlace(index),
    level: HEAT_STEPS.findIndex(({ belowMinutes }) => center < belowMinutes * 60),
    text: waitText(center).replace(" min", "m").replace(" ", ""),
  };
}

function cellHoverArea(sorted: readonly number[], index: number): HoverArea {
  const weekday = WEEKDAYS[Math.floor(index / DAY_SLOTS.length)];
  const statistics = sorted.length < FEWEST_JOBS ? [] : Object.values(WAIT_STATISTICS);
  return {
    ...cellPlace(index),
    title: `${weekday} ${DAY_SLOTS[index % DAY_SLOTS.length].title}`,
    lines: [
      { name: "Jobs", value: countText(sorted.length) },
      ...statistics.map(({ name, textOf }) => ({ name, value: textOf(sorted) })),
    ],
  };
}

/** Monday is the top row, midnight the left column. */
function cellPlace(index: number): { left: number; bottom: number; width: number; height: number } {
  const row = Math.floor(index / DAY_SLOTS.length);
  return {
    left: CELL_WIDTH * (index % DAY_SLOTS.length),
    bottom: CELL_HEIGHT * (WEEKDAYS.length - 1 - row),
    width: CELL_WIDTH,
    height: CELL_HEIGHT,
  };
}
