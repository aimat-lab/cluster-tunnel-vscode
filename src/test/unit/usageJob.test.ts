import * as assert from "assert";
import { test } from "node:test";
import type { Job } from "../../ctun";
import { toUsageJob } from "../../usage/usageJob";
import { record } from "../fixtures/ctunOutput";

/** Ran 10 hours on 4 GPUs after waiting 90 minutes. */
const FINISHED: Job = {
  source: "done",
  jobid: "4817985",
  state: "COMPLETED",
  elapsed: "10:00:00",
  timelimit: "1-00:00:00",
  partition: "normal",
  nodes: "1",
  submit: "2026-10-13T08:00:00",
  eligible: "2026-10-13T08:00:00",
  start: "2026-10-13T09:30:00",
  end: "2026-10-13T19:30:00",
  cpus: "32",
  gpus: "4",
  name: "train_htfm",
  record: record("4817985", { project: "htfm//multihead" }),
};

test("gives a finished job's times as the cluster's clock showed them, in any time zone", () => {
  assert.deepStrictEqual(toUsageJob("haicore", FINISHED), {
    cluster: "haicore",
    id: "4817985",
    name: "train_htfm",
    project: "htfm/multihead",
    state: "COMPLETED",
    isActive: false,
    submittedAt: Date.UTC(2026, 9, 13, 8, 0),
    eligibleAt: Date.UTC(2026, 9, 13, 8, 0),
    startedAt: Date.UTC(2026, 9, 13, 9, 30),
    ranSeconds: 36_000,
    limitSeconds: 86_400,
    cpus: 32,
    gpus: 4,
  });
});

test("a job that never ran has no start, though Slurm prints one", () => {
  const cancelled = toUsageJob("haicore", { ...FINISHED, state: "CANCELLED by 504768", elapsed: "00:00:00" });
  assert.deepStrictEqual([cancelled.state, cancelled.startedAt], ["CANCELLED", undefined]);
  const pending = toUsageJob("haicore", { ...FINISHED, source: "active", state: "PENDING", elapsed: "0:00" });
  assert.deepStrictEqual([pending.isActive, pending.startedAt, pending.ranSeconds], [true, undefined, 0]);
});

test("a job that started this second has a start", () => {
  const running = toUsageJob("haicore", { ...FINISHED, source: "active", state: "RUNNING", elapsed: "0:00" });
  assert.strictEqual(running.startedAt, Date.UTC(2026, 9, 13, 9, 30));
});

test("what Slurm does not know is undefined", () => {
  for (const unknown of ["Unknown", "None", "N/A", "", undefined]) {
    const job = toUsageJob("haicore", { ...FINISHED, submit: unknown, eligible: unknown, start: unknown });
    assert.deepStrictEqual([job.submittedAt, job.eligibleAt, job.startedAt], [undefined, undefined, undefined], unknown);
  }
  for (const timelimit of ["UNLIMITED", "Partition_Limit", ""]) {
    assert.strictEqual(toUsageJob("haicore", { ...FINISHED, timelimit }).limitSeconds, undefined, timelimit);
  }
  const uncounted = toUsageJob("haicore", { ...FINISHED, cpus: "", gpus: "" });
  assert.deepStrictEqual([uncounted.cpus, uncounted.gpus], [undefined, undefined]);
  assert.strictEqual(toUsageJob("haicore", { ...FINISHED, gpus: "0" }).gpus, 0);
});

test("a job without a record is unassigned", () => {
  assert.strictEqual(toUsageJob("haicore", { ...FINISHED, record: null }).project, "unassigned");
  assert.strictEqual(toUsageJob("haicore", { ...FINISHED, record: undefined }).project, "unassigned");
});
