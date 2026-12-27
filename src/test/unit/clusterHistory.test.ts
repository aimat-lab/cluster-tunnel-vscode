import * as assert from "assert";
import { test } from "node:test";
import { ClusterHistory, mergeHistories, minutesToFetch } from "../../usage/clusterHistory";
import type { UsageJob } from "../../usage/usageJob";

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const NOW = Date.UTC(2026, 11, 24, 12);

function job(id: string, state: string, isActive = false): UsageJob {
  return { cluster: "haicore", id, name: "train", project: "htfm", state, isActive, ranSeconds: 60 };
}

function history(coveredSince: number, fetchedAt: number, jobs: UsageJob[] = []): ClusterHistory {
  return { cluster: "haicore", slurmCluster: "haic", coveredSince, fetchedAt, jobs };
}

function statesById({ jobs }: ClusterHistory): Record<string, string> {
  return Object.fromEntries(jobs.map(({ id, state }) => [id, state]));
}

test("asks for 180 days first, then since the last fetch and an hour, in whole minutes, but never for more", () => {
  const fetchedBefore = (ms: number) => history(0, NOW - ms);
  assert.strictEqual(minutesToFetch(undefined, NOW), 259_200);
  assert.strictEqual(minutesToFetch(fetchedBefore(5 * 60_000 + 1), NOW), 66);
  assert.strictEqual(minutesToFetch(fetchedBefore(200 * DAY_MS), NOW), 259_200);
});

test("keeps old finished jobs, replaces fetched ones and takes the active jobs from the later fetch", () => {
  const stored = history(NOW - 180 * DAY_MS, NOW - HOUR_MS, [
    job("1", "COMPLETED"),
    job("2", "FAILED"),
    job("3", "RUNNING", true),
    job("4", "PENDING", true),
    job("5_[1-9]", "PENDING", true),
    job("6", "NODE_FAIL"),
  ]);
  const fetched = history(NOW - 2 * HOUR_MS, NOW, [
    job("2", "TIMEOUT"),
    job("3", "COMPLETED"),
    job("5_1", "RUNNING", true),
    job("5_[2-9]", "PENDING", true),
    job("6", "PENDING", true), // requeued under the same ID
  ]);
  const merged = mergeHistories(stored, fetched, NOW);
  assert.deepStrictEqual(statesById(merged), {
    "1": "COMPLETED",
    "2": "TIMEOUT",
    "3": "COMPLETED",
    "5_1": "RUNNING",
    "5_[2-9]": "PENDING",
    "6": "PENDING",
  });
  assert.strictEqual(merged.jobs.length, 6);
  assert.deepStrictEqual([merged.coveredSince, merged.fetchedAt], [NOW - 180 * DAY_MS, NOW]);
});

test("a slow fetch does not undo a later one another window stored meanwhile", () => {
  const slow = history(NOW - 180 * DAY_MS, NOW - HOUR_MS, [job("1", "COMPLETED"), job("2", "RUNNING", true)]);
  const later = history(NOW - 2 * HOUR_MS, NOW, [job("2", "COMPLETED")]);
  const merged = mergeHistories(later, slow, NOW);
  assert.deepStrictEqual(merged, mergeHistories(slow, later, NOW));
  assert.deepStrictEqual(statesById(merged), { "1": "COMPLETED", "2": "COMPLETED" });
  assert.deepStrictEqual([merged.coveredSince, merged.fetchedAt], [NOW - 180 * DAY_MS, NOW]);
});

test("after a gap the jobs are complete only since the later fetch's window", () => {
  const stored = history(NOW - 400 * DAY_MS, NOW - 200 * DAY_MS, [job("1", "COMPLETED")]);
  const merged = mergeHistories(stored, history(NOW - 180 * DAY_MS, NOW), NOW);
  assert.strictEqual(merged.coveredSince, NOW - 180 * DAY_MS);
  assert.deepStrictEqual(statesById(merged), { "1": "COMPLETED" });
});

test("a history from the future, after the PC clock was set back, is fetched again and replaced", () => {
  const stored = history(NOW - 180 * DAY_MS, NOW + DAY_MS, [job("1", "COMPLETED"), job("2", "RUNNING", true)]);
  assert.strictEqual(minutesToFetch(stored, NOW), 259_200);
  const merged = mergeHistories(stored, history(NOW - 180 * DAY_MS, NOW, [job("2", "FAILED")]), NOW);
  assert.deepStrictEqual(statesById(merged), { "1": "COMPLETED", "2": "FAILED" });
  assert.strictEqual(merged.fetchedAt, NOW);
});

test("a fetch that could not read Slurm's cluster name keeps the known one", () => {
  const fetched = { ...history(NOW - HOUR_MS, NOW), slurmCluster: null };
  assert.strictEqual(mergeHistories(history(0, NOW - HOUR_MS), fetched, NOW).slurmCluster, "haic");
});
