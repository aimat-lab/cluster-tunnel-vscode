import * as assert from "assert";
import { test } from "node:test";
import { UNASSIGNED } from "../../jobsTable";
import { seriesColors } from "../../usage/colors";
import { finalState, hoursWithin, queueWaitSeconds } from "../../usage/jobMeasures";
import { dayCount, periodRange, periodText } from "../../usage/period";
import { hoursText, jobsText, leftOutText, percentText, waitText } from "../../usage/plotText";
import { seriesOf } from "../../usage/series";
import { mean, niceTicks, quantile, standardDeviation, sum } from "../../usage/statistics";
import { at, DAY_S, HOUR_S, MINUTE_S, usageJob } from "../fixtures/usageJobs";

const MONDAY = { from: at("2026-12-21 00:00"), to: at("2026-12-22 00:00") };
const TUESDAY = { from: MONDAY.to, to: at("2026-12-23 00:00") };

test("a job's hours are those within the range", () => {
  const overnight = usageJob({ startedAt: at("2026-12-21 22:00"), ranSeconds: 4 * HOUR_S });
  assert.strictEqual(hoursWithin(overnight, MONDAY, "job"), 2);
  assert.strictEqual(hoursWithin(overnight, TUESDAY, "job"), 2);
});

test("hours are multiplied by the GPUs or cores", () => {
  const job = usageJob({ startedAt: at("2026-12-21 08:00"), ranSeconds: 10 * HOUR_S, gpus: 4, cpus: 32 });
  assert.strictEqual(hoursWithin(job, MONDAY, "job"), 10);
  assert.strictEqual(hoursWithin(job, MONDAY, "gpu"), 40);
  assert.strictEqual(hoursWithin(job, MONDAY, "core"), 320);
});

test("hours are undefined only for a job that ran in the range with an unknown count", () => {
  assert.strictEqual(hoursWithin(usageJob({ gpus: undefined }), MONDAY, "gpu"), undefined);
  assert.strictEqual(hoursWithin(usageJob({ gpus: undefined }), TUESDAY, "gpu"), 0);
  assert.strictEqual(hoursWithin(usageJob({ gpus: undefined, startedAt: undefined }), MONDAY, "gpu"), 0);
  assert.strictEqual(hoursWithin(usageJob({ gpus: 0 }), MONDAY, "gpu"), 0);
});

test("the queue wait counts from the eligible time and is never negative", () => {
  const startedAt = at("2026-12-21 09:30");
  const submittedAt = at("2026-12-20 09:30");
  assert.strictEqual(queueWaitSeconds(usageJob({ submittedAt, eligibleAt: at("2026-12-21 08:00"), startedAt })), 90 * MINUTE_S);
  assert.strictEqual(queueWaitSeconds(usageJob({ eligibleAt: at("2026-12-21 10:00"), startedAt })), 0);
  assert.strictEqual(queueWaitSeconds(usageJob({ eligibleAt: undefined })), undefined);
  assert.strictEqual(queueWaitSeconds(usageJob({ startedAt: undefined })), undefined);
});

test("final states are grouped", () => {
  const groups = ["COMPLETED", "TIMEOUT", "OUT_OF_MEMORY", "CANCELLED", "REVOKED"].map((state) => finalState(usageJob({ state })));
  assert.deepStrictEqual(groups, ["completed", "timed-out", "failed", "cancelled", "other"]);
  assert.strictEqual(finalState(usageJob({ state: "RUNNING", isActive: true })), "running");
});

test("a period of days ends with today, by the local clock", () => {
  const lateEvening = new Date(2026, 11, 24, 23, 59);
  assert.deepStrictEqual(periodRange({ days: 7 }, lateEvening), { from: at("2026-12-18 00:00"), to: at("2026-12-25 00:00") });
});

test("a custom period includes both its days", () => {
  const oneDay = periodRange({ firstDay: "2026-12-21", lastDay: "2026-12-21" }, new Date());
  assert.deepStrictEqual(oneDay, MONDAY);
  assert.strictEqual(dayCount(oneDay), 1);
  assert.strictEqual(periodText(oneDay), "21 Dec");
});

test("a period names its years only when they differ", () => {
  const textOf = (firstDay: string, lastDay: string) => periodText(periodRange({ firstDay, lastDay }, new Date()));
  assert.strictEqual(textOf("2026-11-25", "2026-12-24"), "25 Nov to 24 Dec");
  assert.strictEqual(textOf("2025-12-24", "2026-01-02"), "24 Dec 2025 to 2 Jan 2026");
});

test("statistics match a calculation by hand", () => {
  assert.strictEqual(sum([1, 2, 3]), 6);
  assert.strictEqual(mean([2, 4, 9]), 5);
  // Distances from the mean 20 are 10, 0 and 10: √(200 / 2) = 10.
  assert.strictEqual(standardDeviation([10, 20, 30]), 10);
  assert.strictEqual(quantile([10, 20, 30, 40], 0.5), 25);
  assert.strictEqual(quantile([10, 20, 30, 40, 50], 0.25), 20);
  assert.strictEqual(quantile([7], 0.9), 7);
});

test("axis ticks have a readable step and cover the highest value", () => {
  const labels = (highest: number, wholeNumbers = false) => niceTicks(highest, { wholeNumbers }).ticks.map(({ label }) => label);
  assert.deepStrictEqual(labels(9), ["0", "2.5", "5", "7.5", "10"]);
  assert.deepStrictEqual(labels(9, true), ["0", "5", "10", "15", "20"]);
  assert.deepStrictEqual(labels(1), ["0", "0.25", "0.5", "0.75", "1"]);
  assert.deepStrictEqual(labels(4000), ["0", "1,000", "2,000", "3,000", "4,000"]);
  assert.strictEqual(niceTicks(4001).top, 6000);
});

test("waits are written in their unit", () => {
  const texts = [0, 30, 12 * MINUTE_S, 59.7 * MINUTE_S, 3.4 * HOUR_S, 23 * HOUR_S, 1.2 * DAY_S].map(waitText);
  assert.deepStrictEqual(texts, ["0 min", "<1 min", "12 min", "1.0 h", "3.4 h", "23 h", "1.2 d"]);
});

test("small, large and single numbers read well", () => {
  assert.deepStrictEqual([0, 0.01, 3.44, 9.96, 1234.5].map(hoursText), ["0", "<0.1", "3.4", "10", "1,235"]);
  assert.deepStrictEqual([percentText(1, 200), percentText(1, 4), percentText(0, 4)], ["<1%", "25%", "0%"]);
  assert.deepStrictEqual([jobsText(1), jobsText(1200)], ["1 job", "1,200 jobs"]);
  assert.strictEqual(leftOutText(0, "without a time limit"), "");
  assert.strictEqual(leftOutText(1, "without a time limit"), "1 job without a time limit is left out.");
});

test("projects get colors by their hours in the period, on every cluster together", () => {
  const jobs = [
    usageJob({ project: "a", ranSeconds: 2 * HOUR_S }),
    usageJob({ project: "b", ranSeconds: 1.5 * HOUR_S }),
    usageJob({ project: "b", ranSeconds: 1.5 * HOUR_S, cluster: "kcist" }),
    usageJob({ project: "c", ranSeconds: 9 * HOUR_S, startedAt: TUESDAY.from }),
    usageJob({ project: UNASSIGNED, ranSeconds: 5 * HOUR_S }),
  ];
  const { projects, clusters } = seriesColors(jobs, MONDAY);
  assert.deepStrictEqual([...projects], [["b", "series-1"], ["a", "series-2"], ["c", "series-3"], [UNASSIGNED, "unassigned"]]);
  assert.deepStrictEqual([...clusters], [["haicore", "series-1"], ["kcist", "series-2"]]);
});

test("projects from the 8th and clusters from the 9th are one series, Other", () => {
  const jobs = Array.from({ length: 10 }, (_, index) =>
    usageJob({ project: `p${index}`, cluster: `c${index}`, ranSeconds: (10 - index) * 60 }),
  );
  const colors = seriesColors(jobs, MONDAY);
  assert.deepStrictEqual(
    seriesOf("project", colors, jobs).map(({ name }) => name),
    ["p0", "p1", "p2", "p3", "p4", "p5", "p6", "Other"],
  );
  assert.deepStrictEqual(
    seriesOf("cluster", colors, jobs).map(({ name }) => name),
    ["c0", "c1", "c2", "c3", "c4", "c5", "c6", "c7", "Other"],
  );
});
