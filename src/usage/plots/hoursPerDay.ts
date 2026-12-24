import { DAY_MS, dateText, WEEKDAYS, weekdayOf } from "../calendar";
import type { SeriesColors } from "../colors";
import { endOf, hoursWithin } from "../jobMeasures";
import { dayCount, TimeRange } from "../period";
import type { HoverArea, Mark, PlotModel, Tick } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, hoursText } from "../plotText";
import { Series, seriesColorOf, seriesOf } from "../series";
import { niceTicks, sum } from "../statistics";
import type { UsageJob } from "../usageJob";
import { hoverColumn } from "./hoverColumns";
import { chosenJobs, emptyPlot, PlotInputs } from "./plotInputs";
import { addHours, jobsWithHours, noHoursText, SeriesHours, unitLabel, unknownCountText } from "./seriesHours";

const MOST_DATE_TICKS = 7;
/** Days between two date ticks. */
const DATE_TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 90, 180, 365] as const;
const BAR_SHARE_OF_DAY = 0.8;
const MAX_BAR_PX = 24;
const LEAST_AXIS_HOURS = 1;

export function hoursPerDay(settings: PlotSettings, { jobs, range, colors }: PlotInputs): PlotModel {
  const title = `${unitLabel(settings.unit)} per day`;
  const chosen = chosenJobs(jobs, settings);
  const { days, unknownJobs } = hoursOfDays(chosen, range, settings, colors);
  const dayTotals = days.map((day) => sum(day.values()));
  const total = sum(dayTotals);
  if (total === 0) {
    return emptyPlot(title, noHoursText(unknownJobs, settings.unit));
  }

  const { top, ticks } = niceTicks(Math.max(LEAST_AXIS_HOURS, ...dayTotals));
  const shownSeries = seriesOf(settings.splitBy, colors, jobsWithHours(chosen, range, settings.unit)).filter(({ color }) =>
    days.some((day) => hasHours(day, color)),
  );
  return {
    title,
    xAxis: { title: "Date", ticks: dateTicks(range), hasGrid: false, hasNames: false },
    yAxis: { title: `${title} (h)`, ticks, hasGrid: true, hasNames: false },
    marks: days.flatMap((day, index) => dayBars(day, index, days.length, top, shownSeries)),
    legend: shownSeries.map(({ name, color }) => ({ name, color })),
    hoverAreas: days.map((day, index) => dayHoverArea(day, index, range, dayTotals[index], shownSeries)),
    caption: captionOf(
      `Total ${hoursText(total)} h, mean ${hoursText(total / days.length)} h per day.`,
      "A job that runs past midnight is split between the days.",
      unknownCountText(unknownJobs, settings.unit),
    ),
  };
}

/** The hours of each day of `range`, and how many jobs ran in it with an unknown GPU or core count. */
function hoursOfDays(
  jobs: readonly UsageJob[],
  range: TimeRange,
  { splitBy, unit }: PlotSettings,
  colors: SeriesColors,
): { days: SeriesHours[]; unknownJobs: number } {
  const days = Array.from({ length: dayCount(range) }, (): SeriesHours => new Map());
  let unknownJobs = 0;
  for (const job of jobs) {
    if (hoursWithin(job, range, unit) === undefined) {
      unknownJobs += 1;
      continue;
    }
    const color = seriesColorOf(job, splitBy, colors);
    for (const index of daysRun(job, range)) {
      const dayStart = range.from + index * DAY_MS;
      addHours(days[index], color, hoursWithin(job, { from: dayStart, to: dayStart + DAY_MS }, unit) ?? 0);
    }
  }
  return { days, unknownJobs };
}

/** The days of `range`, counted from 0, on which the job ran. */
function daysRun(job: UsageJob, range: TimeRange): number[] {
  const end = endOf(job);
  if (job.startedAt === undefined || end === undefined) {
    return [];
  }
  const firstDay = Math.max(0, Math.floor((job.startedAt - range.from) / DAY_MS));
  const dayAfterLast = Math.min(dayCount(range), Math.ceil((end - range.from) / DAY_MS));
  return Array.from({ length: Math.max(0, dayAfterLast - firstDay) }, (_, index) => firstDay + index);
}

/** One bar per series with hours, stacked in the order of `shownSeries`. */
function dayBars(day: SeriesHours, index: number, days: number, top: number, shownSeries: readonly Series[]): Mark[] {
  const stacked = shownSeries.filter(({ color }) => hasHours(day, color));
  const slot = 100 / days;
  let bottom = 0;
  return stacked.map(({ color }, position) => {
    const height = (100 * (day.get(color) ?? 0)) / top;
    const bar: Mark = {
      type: "bar",
      left: slot * (index + (1 - BAR_SHARE_OF_DAY) / 2),
      bottom,
      width: slot * BAR_SHARE_OF_DAY,
      height,
      color,
      growsTo: "top",
      isEnd: position === stacked.length - 1,
      maxThicknessPx: MAX_BAR_PX,
    };
    bottom += height;
    return bar;
  });
}

/** The day's column, with its series listed from the top of the stack down. */
function dayHoverArea(
  day: SeriesHours,
  index: number,
  range: TimeRange,
  dayTotal: number,
  shownSeries: readonly Series[],
): HoverArea {
  const date = range.from + index * DAY_MS;
  return {
    ...hoverColumn(index, dayCount(range)),
    title: `${WEEKDAYS[weekdayOf(date)]} ${dateText(date)}, ${hoursText(dayTotal)} h`,
    lines: shownSeries
      .filter(({ color }) => hasHours(day, color))
      .reverse()
      .map(({ name, color }) => ({ name, color, value: `${hoursText(day.get(color) ?? 0)} h` })),
  };
}

function dateTicks(range: TimeRange): Tick[] {
  const days = dayCount(range);
  const leastStep = days / MOST_DATE_TICKS;
  const step = DATE_TICK_STEPS.find((candidate) => candidate >= leastStep) ?? Math.ceil(leastStep);
  return Array.from({ length: Math.ceil(days / step) }, (_, index) => ({
    at: (100 * (index * step + 0.5)) / days,
    label: dateText(range.from + index * step * DAY_MS),
  }));
}

function hasHours(day: SeriesHours, color: Series["color"]): boolean {
  return (day.get(color) ?? 0) > 0;
}
