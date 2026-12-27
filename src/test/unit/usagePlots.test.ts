import * as assert from "assert";
import { test } from "node:test";
import { UNASSIGNED } from "../../jobsTable";
import { seriesColors } from "../../usage/colors";
import type { TimeRange } from "../../usage/period";
import { HEAT_LEVELS, Mark, PlotModel } from "../../usage/plotModel";
import { DEFAULT_PLOT_SETTINGS, PLOTS, PlotSettings, SPLITS, SUBMISSION_AXES } from "../../usage/plotSettings";
import { buildPlot } from "../../usage/plots";
import type { UsageJob } from "../../usage/usageJob";
import { at, DAY_S, HOUR_S, jobsWaiting, MINUTE_S, usageJob } from "../fixtures/usageJobs";

const MONDAY = at("2026-12-21 00:00");
const NEXT_MONDAY = at("2026-12-28 00:00");
const WEEK: TimeRange = { from: MONDAY, to: NEXT_MONDAY };

function plot(jobs: readonly UsageJob[], settings: Partial<PlotSettings>, range = WEEK): PlotModel {
  return buildPlot({ ...DEFAULT_PLOT_SETTINGS, ...settings }, { jobs, range, colors: seriesColors(jobs, range) });
}

function marksOf<Type extends Mark["type"]>(model: PlotModel, type: Type): Extract<Mark, { type: Type }>[] {
  return model.marks.filter((mark): mark is Extract<Mark, { type: Type }> => mark.type === type);
}

function minutes(...values: number[]): number[] {
  return values.map((value) => value * MINUTE_S);
}

function assertClose(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} is not ${expected}`);
}

function assertNumbersAreFinite(value: unknown): void {
  if (typeof value === "number") {
    assert.ok(Number.isFinite(value), "a number of the model is not finite");
  } else if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(assertNumbersAreFinite);
  }
}

/** Every plot, with every way to divide its x axis. */
const ALL_SETTINGS: Partial<PlotSettings>[] = [
  ...PLOTS.map(({ id }) => ({ plot: id })),
  ...SUBMISSION_AXES.map(({ id }) => ({ plot: "waitBySubmission" as const, submissionAxis: id })),
];

test("hours per day: a job past midnight is split between the days", () => {
  const model = plot([usageJob({ startedAt: at("2026-12-21 22:00"), ranSeconds: 4 * HOUR_S })], {});
  assert.strictEqual(model.title, "Job hours per day");
  assert.deepStrictEqual(
    model.hoverAreas.slice(0, 3).map(({ title, lines }) => [title, lines.map(({ name, value }) => `${name} ${value}`)]),
    [
      ["Mon 21 Dec, 2.0 h", ["htfm 2.0 h"]],
      ["Tue 22 Dec, 2.0 h", ["htfm 2.0 h"]],
      ["Wed 23 Dec, 0 h", []],
    ],
  );
  // The axis ends at 2 h, so both bars are full.
  assert.deepStrictEqual(marksOf(model, "bar").map(({ height }) => height), [100, 100]);
  assert.match(model.caption, /^Total 4\.0 h, mean 0\.6 h per day\./);
});

test("hours per day: a job over the edges of the period counts inside it", () => {
  const model = plot([usageJob({ startedAt: at("2026-12-20 12:00"), ranSeconds: 30 * DAY_S })], {});
  assert.strictEqual(marksOf(model, "bar").length, 7);
  assert.match(model.caption, /^Total 168 h, mean 24 h per day\./);
});

test("hours per day: series are stacked in one order, and the last is the end", () => {
  const jobs = [
    usageJob({ project: UNASSIGNED, ranSeconds: HOUR_S }),
    usageJob({ project: "small", ranSeconds: HOUR_S }),
    usageJob({ project: "large", ranSeconds: 2 * HOUR_S }),
  ];
  const model = plot(jobs, {});
  assert.deepStrictEqual(
    marksOf(model, "bar").map(({ color, bottom, height, isEnd }) => [color, bottom, height, isEnd]),
    [
      ["series-1", 0, 50, false],
      ["series-2", 50, 25, false],
      ["unassigned", 75, 25, true],
    ],
  );
  assert.deepStrictEqual(model.legend.map(({ name }) => name), ["large", "small", "Unassigned"]);
  assert.deepStrictEqual(model.hoverAreas[0].lines.map(({ name }) => name), ["Unassigned", "small", "large"]);
});

test("hours per day: at most seven dates, for one day and for 400", () => {
  const datesOf = (range: TimeRange) => plot([usageJob()], {}, range).xAxis.ticks;
  assert.deepStrictEqual(datesOf({ from: MONDAY, to: MONDAY + DAY_S * 1000 }), [{ at: 50, label: "21 Dec" }]);
  assert.strictEqual(datesOf(WEEK).length, 7);
  assert.strictEqual(datesOf({ from: NEXT_MONDAY - 180 * DAY_S * 1000, to: NEXT_MONDAY }).length, 6);
  assert.strictEqual(datesOf({ from: NEXT_MONDAY - 400 * DAY_S * 1000, to: NEXT_MONDAY }).length, 7);
});

test("hours plots say how many jobs have an unknown GPU count", () => {
  const jobs = [usageJob({ gpus: 4, ranSeconds: 10 * HOUR_S }), usageJob({ gpus: undefined })];
  for (const id of ["hoursPerDay", "totalHours"] as const) {
    const { caption } = plot(jobs, { plot: id, unit: "gpu" });
    assert.match(caption, /^Total 40 h/);
    assert.match(caption, /1 job with an unknown GPU count is left out\.$/);
    assert.doesNotMatch(plot(jobs, { plot: id }).caption, /left out/);
    assert.strictEqual(
      plot([usageJob({ gpus: undefined })], { plot: id, unit: "gpu" }).emptyText,
      "No known GPU hours in this period: 1 job with an unknown GPU count.",
    );
    assert.strictEqual(plot([usageJob({ gpus: 0 })], { plot: id, unit: "gpu" }).emptyText, "No GPU hours in this period.");
  }
});

test("hours plots name the one project they draw without a color of its own; from two on it is Other", () => {
  const jobs = Array.from({ length: 9 }, (_, index) => usageJob({ project: `p${index}`, ranSeconds: (9 - index) * HOUR_S }));
  const ranEarlier = usageJob({ project: "p7/part", startedAt: at("2026-12-01 10:00") });
  const namesOf = (id: "hoursPerDay" | "totalHours", settings: Partial<PlotSettings>) => {
    const model = plot([...jobs, ranEarlier], { plot: id, ...settings });
    return id === "totalHours" ? model.yAxis.ticks.map(({ label }) => label) : model.legend.map(({ name }) => name);
  };
  for (const id of ["hoursPerDay", "totalHours"] as const) {
    assert.deepStrictEqual(namesOf(id, { project: "p7" }), ["p7"]);
    assert.ok(namesOf(id, {}).includes("Other"));
    assert.ok(!namesOf(id, {}).includes("p7"));
  }
});

test("total hours: rows from the most hours, with their share", () => {
  const jobs = [
    usageJob({ ranSeconds: HOUR_S }),
    usageJob({ ranSeconds: 3 * HOUR_S, state: "TIMEOUT" }),
    usageJob({ ranSeconds: 5 * HOUR_S, project: "other project" }),
  ];
  const model = plot(jobs, { plot: "totalHours", splitBy: "state", project: "htfm" });
  assert.strictEqual(model.title, "Job hours, 21 Dec to 27 Dec");
  assert.deepStrictEqual(model.yAxis.ticks, [
    { at: 75, label: "Timed out" },
    { at: 25, label: "Completed" },
  ]);
  assert.deepStrictEqual(marksOf(model, "label").map(({ text }) => text), ["3.0 h (75%)", "1.0 h (25%)"]);
  // The axis ends at the longest bar's 3 h: the renderer makes room for its label.
  assert.deepStrictEqual(marksOf(model, "bar").map(({ width }) => width), [100, 100 / 3]);
});

test("a project includes those nested in it, a cluster only itself", () => {
  const jobs = [
    usageJob({ project: "htfm/multihead" }),
    usageJob({ project: "htfm-2" }),
    usageJob({ project: "htfm", cluster: "kcist" }),
  ];
  const { yAxis } = plot(jobs, { plot: "totalHours", project: "htfm", cluster: "haicore" });
  assert.deepStrictEqual(yAxis.ticks.map(({ label }) => label), ["htfm › multihead"]);
});

test("wait distribution: the line steps up at each wait", () => {
  const model = plot(jobsWaiting(MONDAY, minutes(10, 60)), { plot: "waitDistribution" });
  const [{ points }] = marksOf(model, "line");
  const [tenMinutes, oneHour] = ["10 min", "1 h"].map((label) => model.xAxis.ticks.find((tick) => tick.label === label)?.at ?? NaN);
  assert.deepStrictEqual(points.map(({ y }) => y), [0, 0, 50, 50, 100, 100]);
  assert.ok(Math.abs(points[1].x - tenMinutes) <= 0.05 && Math.abs(points[3].x - oneHour) <= 0.05);
  assert.strictEqual(model.legend[0].detail, "n = 2, median 35 min, IQR 23 min to 48 min");
  assert.deepStrictEqual([model.hoverAreas[0], model.hoverAreas[39]].map(({ lines }) => lines[0].value), ["0%", "100%"]);
});

test("wait distribution: the axis covers waits of 0 s and of 30 days", () => {
  const model = plot(jobsWaiting(MONDAY, [0, 30 * DAY_S]), { plot: "waitDistribution" });
  const [{ points }] = marksOf(model, "line");
  assert.deepStrictEqual(points, [
    { x: 0, y: 0 },
    { x: 0, y: 0 },
    { x: 0, y: 50 },
    { x: 100, y: 50 },
    { x: 100, y: 100 },
    { x: 100, y: 100 },
  ]);
  assert.deepStrictEqual(model.xAxis.ticks.at(-1), { at: 100, label: "30 d" });
  assert.strictEqual(plot(jobsWaiting(MONDAY, [0]), { plot: "waitDistribution" }).xAxis.ticks.at(-1)?.label, "1 d");
});

test("waits count in the period in which the job could first start", () => {
  const outsidePeriod = [MONDAY - 1000, NEXT_MONDAY].flatMap((eligibleAt) => jobsWaiting(eligibleAt, [HOUR_S]));
  const startsAfterPeriod = jobsWaiting(NEXT_MONDAY - 1000, [HOUR_S]);
  const { caption } = plot([...outsidePeriod, ...startsAfterPeriod], { plot: "waitDistribution" });
  assert.match(caption, /^n = 1 job\./);
});

test("wait by weekday: mean and SD of each cluster", () => {
  const jobs = [
    ...jobsWaiting(MONDAY, minutes(10, 20, 30)),
    ...jobsWaiting(MONDAY, minutes(0, 0, 60), { cluster: "kcist" }),
    ...jobsWaiting(at("2026-12-22 00:00"), minutes(5, 5)),
  ];
  const model = plot(jobs, { plot: "waitBySubmission" });
  const [haicore, kcist, ...others] = marksOf(model, "interval");
  assert.strictEqual(model.title, "Mean queue wait by weekday");
  assert.deepStrictEqual(others, []);
  // Mean 20 min, SD 10 min; kcist's 20 ± 35 min passes 0 and sets the axis end, 60 min.
  assert.strictEqual(model.yAxis.ticks.at(-1)?.label, "60");
  assertClose(haicore.low, 100 / 6);
  assertClose(haicore.center, 100 / 3);
  assertClose(haicore.high, 50);
  assert.deepStrictEqual([haicore.hasLowCap, kcist.hasLowCap, kcist.low], [true, false, 0]);
  assert.ok(haicore.x < kcist.x && kcist.x < 100 / 7);
  assert.deepStrictEqual(model.hoverAreas.map(({ title, lines }) => [title, lines[0].name, lines[0].value]), [
    ["Mon", "haicore (n = 3)", "20 min ± 10 min"],
  ]);
});

test("wait by time of day: median and quartiles in three-hour groups", () => {
  const jobs = jobsWaiting(at("2026-12-21 13:00"), minutes(10, 20, 30, 40, 50));
  const model = plot(jobs, { plot: "waitBySubmission", submissionAxis: "hour", statistic: "median" });
  assert.strictEqual(model.title, "Median queue wait by time of day");
  assert.deepStrictEqual(model.hoverAreas.map(({ title, lines }) => [title, lines[0].value]), [
    ["12:00 to 15:00", "30 min (20 min to 40 min)"],
  ]);
});

test("wait by submission: long waits change the axis to hours, then days", () => {
  const axisTitle = (wait: number) =>
    plot(jobsWaiting(MONDAY, [wait, wait, wait]), { plot: "waitBySubmission" }).yAxis.title;
  assert.deepStrictEqual([HOUR_S, 3 * HOUR_S, 30 * DAY_S].map(axisTitle), ["Queue wait (min)", "Queue wait (h)", "Queue wait (d)"]);
});

test("wait by submission: nine clusters stay within their group", () => {
  const jobs = Array.from({ length: 9 }, (_, index) => jobsWaiting(MONDAY, minutes(1, 2, 3), { cluster: `c${index}` })).flat();
  const places = marksOf(plot(jobs, { plot: "waitBySubmission", submissionAxis: "hour" }), "interval").map(({ x }) => x);
  assert.strictEqual(places.length, 9);
  assert.ok(Math.min(...places) > 0 && Math.max(...places) < 12.5);
});

test("heatmap: Monday is the top row, and a cell needs three jobs", () => {
  const jobs = [...jobsWaiting(at("2026-12-21 13:00"), minutes(10, 12, 14)), ...jobsWaiting(at("2026-12-27 01:00"), minutes(5, 5))];
  const model = plot(jobs, { plot: "waitBySubmission", submissionAxis: "both" });
  const cells = marksOf(model, "cell");
  assert.strictEqual(cells.length, 7 * 8);
  assert.deepStrictEqual(cells.filter(({ level }) => level !== undefined).map(({ left, level, text }) => [left, level, text]), [[50, 1, "12m"]]);
  assertClose(cells[4].bottom + cells[4].height, 100);
  assert.deepStrictEqual(model.hoverAreas[4], {
    left: cells[4].left,
    bottom: cells[4].bottom,
    width: cells[4].width,
    height: cells[4].height,
    title: "Mon 12:00 to 15:00",
    lines: [
      { name: "Jobs", value: "3" },
      { name: "Mean", value: "12 min ± 2 min" },
      { name: "Median", value: "12 min (11 min to 13 min)" },
    ],
  });
  assert.deepStrictEqual(model.hoverAreas[48].lines, [{ name: "Jobs", value: "2" }]);
  assert.strictEqual(model.legend.length, HEAT_LEVELS);
});

test("wait by time limit: the median and quartiles per cluster and exact limit, from three jobs", () => {
  const jobs = [
    ...jobsWaiting(MONDAY, minutes(10, 20, 30, 40, 50), { limitSeconds: HOUR_S }),
    ...jobsWaiting(MONDAY, minutes(1, 1), { limitSeconds: HOUR_S + 1 }),
    ...jobsWaiting(MONDAY, minutes(7), { limitSeconds: undefined }),
  ];
  const model = plot(jobs, { plot: "waitByLimit" });
  assert.deepStrictEqual(model.marks.map(({ type }) => type), ["interval"]);
  const [interval] = marksOf(model, "interval");
  assertClose(interval.low, waitPlace(20));
  assertClose(interval.center, waitPlace(30));
  assertClose(interval.high, waitPlace(40));
  assert.deepStrictEqual(model.hoverAreas.map(({ title, lines }) => [title, lines[0].name, lines[0].value]), [
    ["Median wait (IQR), limit 1.0 h", "haicore (n = 5)", "30 min (20 min to 40 min)"],
  ]);
  assert.match(model.caption, /2 jobs with a time limit that .* are left out\. 1 job without a time limit is left out\.$/);
});

test("wait by time limit: the x axis is logarithmic, and one line and band go through all limits", () => {
  const limitHours = [24, 2, 4, 1];
  const jobs = limitHours.flatMap((hours) => jobsWaiting(MONDAY, minutes(1, 2, 3), { limitSeconds: hours * HOUR_S }));
  const model = plot(jobs, { plot: "waitByLimit" });
  const [line, ...otherLines] = marksOf(model, "line");
  const [band, ...otherBands] = marksOf(model, "band");
  assert.deepStrictEqual([otherLines, otherBands], [[], []]);
  const places = line.points.map(({ x }) => x);
  assert.deepStrictEqual(band.points.map(({ x }) => x), places);
  assert.deepStrictEqual(marksOf(model, "dot").map(({ x }) => x), places);
  assert.deepStrictEqual(marksOf(model, "interval"), []);
  const [atOneHour, atTwoHours, atFourHours, atOneDay] = places;
  assertClose(atTwoHours - atOneHour, atFourHours - atTwoHours);
  assertClose((atOneDay - atOneHour) / (atTwoHours - atOneHour), Math.log2(24));
  assert.deepStrictEqual(model.xAxis.ticks.map(({ label }) => label), ["1 h", "2 h", "4 h", "12 h", "1 d"]);
});

test("wait by time limit: the hover areas fill the plot and meet halfway between the limits", () => {
  const jobs = [1, 4].flatMap((hours) => jobsWaiting(MONDAY, minutes(1, 2, 3), { limitSeconds: hours * HOUR_S }));
  const model = plot(jobs, { plot: "waitByLimit" });
  const [first, second] = model.hoverAreas;
  const twoHours = model.xAxis.ticks.find(({ label }) => label === "2 h")!;
  assert.strictEqual(first.left, 0);
  assertClose(first.width, twoHours.at);
  assertClose(second.left, twoHours.at);
  assertClose(second.left + second.width, 100);
});

/** Percent of a log axis from 0.5 min to 2 days, which are 2880 min. */
function waitPlace(waitMinutes: number): number {
  return (100 * Math.log(waitMinutes / 0.5)) / Math.log(2880 / 0.5);
}

test("time limit use: jobs per tenth of the limit", () => {
  const limitSeconds = 10 * HOUR_S;
  const jobs = [
    usageJob({ limitSeconds, ranSeconds: HOUR_S }),
    usageJob({ limitSeconds, ranSeconds: 9.5 * HOUR_S }),
    usageJob({ limitSeconds, ranSeconds: 10.5 * HOUR_S, state: "TIMEOUT" }),
    usageJob({ limitSeconds: undefined }),
    usageJob({ limitSeconds, isActive: true, state: "RUNNING" }),
    usageJob({ limitSeconds, startedAt: undefined, state: "CANCELLED" }),
    usageJob({ limitSeconds, startedAt: MONDAY - 1000 }),
  ];
  const model = plot(jobs, { plot: "limitUse" });
  assert.deepStrictEqual(
    marksOf(model, "bar").map(({ left, bottom, height, color, isEnd }) => [left, bottom, height, color, isEnd]),
    [
      [10, 0, 25, "completed", true],
      [90, 0, 25, "completed", false],
      [90, 25, 25, "timed-out", true],
    ],
  );
  assert.deepStrictEqual(model.legend.map(({ detail }) => detail), ["n = 2", "n = 1"]);
  assert.strictEqual(
    model.caption,
    "n = 3 jobs, finished and with a time limit. Median 95%. Run time in total: 21 h of 30 h reserved. 1 job without a time limit is left out.",
  );
});

test("time limit use: the ticks are whole jobs", () => {
  const model = plot(Array.from({ length: 5 }, () => usageJob()), { plot: "limitUse" });
  assert.deepStrictEqual(model.yAxis.ticks.map(({ label }) => label), ["0", "2", "4", "6", "8"]);
});

test("every plot says what is missing without jobs, and with a job that never started", () => {
  for (const jobs of [[], [usageJob({ startedAt: undefined, eligibleAt: MONDAY, ranSeconds: 0, state: "PENDING", isActive: true })]]) {
    for (const settings of ALL_SETTINGS) {
      const model = plot(jobs, settings);
      assert.match(model.emptyText ?? "", /^No .*\.$/);
      assert.notStrictEqual(model.title, "");
      assert.deepStrictEqual(model.marks, []);
    }
  }
});

test("wait plots say when every group is too small", () => {
  for (const settings of ALL_SETTINGS.filter(({ plot: id }) => id === "waitBySubmission" || id === "waitByLimit")) {
    assert.match(plot([usageJob()], settings).emptyText ?? "", /has 3 jobs/);
  }
});

test("one job gives finite numbers in every plot", () => {
  for (const settings of ALL_SETTINGS) {
    assertNumbersAreFinite(plot([usageJob()], settings));
  }
});

test("25,000 jobs are fast and send a short line", () => {
  const range = { from: NEXT_MONDAY - 180 * DAY_S * 1000, to: NEXT_MONDAY };
  const jobs = Array.from({ length: 25_000 }, (_, index) => {
    const eligibleAt = range.from + ((index * 617) % (180 * 24 * 60)) * MINUTE_S * 1000;
    return usageJob({
      cluster: `cluster-${index % 10}`,
      project: `project-${index % 40}/part-${index % 3}`,
      eligibleAt,
      startedAt: eligibleAt + ((index * 7919) % (30 * DAY_S)) * 1000,
      ranSeconds: (index * 31) % (3 * DAY_S),
      limitSeconds: 3 * DAY_S,
    });
  });
  const start = performance.now();
  const colors = seriesColors(jobs, range);
  const models = [...ALL_SETTINGS, ...SPLITS.map(({ id }) => ({ splitBy: id }))].map((settings) =>
    buildPlot({ ...DEFAULT_PLOT_SETTINGS, ...settings }, { jobs, range, colors }),
  );
  const elapsedMs = performance.now() - start;
  assert.ok(elapsedMs < 3000, `took ${Math.round(elapsedMs)} ms`);

  models.forEach(assertNumbersAreFinite);
  const lines = models.flatMap((model) => marksOf(model, "line"));
  assert.strictEqual(lines.length, 9);
  assert.ok(lines.every(({ points }) => points.length <= 2100 && points.at(-1)?.y === 100));
});
