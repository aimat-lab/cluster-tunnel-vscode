import "../fixtures/stubVscode";
import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, mock, test } from "node:test";
import type { ClusterData } from "../../clusterData";
import { ClusterJobsEntry, Ctun, CtunError, Job, JobsReport } from "../../ctun";
import { ClusterHistoryState, JobHistory } from "../../usage/jobHistory";
import { GUARDED_STATUS, LOGGED_OUT_STATUS, record } from "../fixtures/ctunOutput";

const NOW = Date.UTC(2026, 11, 24, 12);
const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;
const FULL_WINDOW_MINUTES = 180 * 24 * 60;
const KCIST_STATUS = { ...GUARDED_STATUS, cluster: "kcist" };

let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "ctun-job-history-"));
  mock.timers.enable({ apis: ["Date"], now: NOW });
});
afterEach(() => {
  mock.timers.reset();
  fs.rmSync(folder, { recursive: true });
});

function finished(jobid: string, project: string | null = "htfm"): Job {
  const times = { submit: "2026-12-24T08:00:00", eligible: "2026-12-24T08:00:00", start: "2026-12-24T09:00:00" };
  return {
    source: "done",
    jobid,
    state: "COMPLETED",
    elapsed: "01:00:00",
    timelimit: "02:00:00",
    partition: "normal",
    nodes: "1",
    ...times,
    end: "2026-12-24T10:00:00",
    cpus: "8",
    gpus: "1",
    name: "train",
    record: record(jobid, { project }),
  };
}

function running(jobid: string): Job {
  return { ...finished(jobid), source: "active", state: "RUNNING", end: "" };
}

/** What ctun answers for a cluster; a function may wait, or throw. */
type Answer = Partial<ClusterJobsEntry> | (() => Promise<Partial<ClusterJobsEntry>>);

/** A window's `JobHistory`, whose ctun gives `answers`, which a test may change, and keeps the `calls`. */
function openWindow(answers: Record<string, Answer>, statuses = [GUARDED_STATUS, LOGGED_OUT_STATUS]) {
  const calls: [cluster: string, sinceMinutes: number][] = [];
  const ctun = {
    async clusterJobs(cluster: string, sinceMinutes: number): Promise<JobsReport> {
      calls.push([cluster, sinceMinutes]);
      const answer = answers[cluster];
      const entry = typeof answer === "function" ? await answer() : answer;
      return { since_minutes: sinceMinutes, clusters: [{ cluster, live: true, error: null, jobs: [], ...entry }] };
    },
  };
  const history = new JobHistory(() => ctun as unknown as Ctun, { statuses } as ClusterData, folder);
  const state = (cluster = "haicore"): ClusterHistoryState => history.clusters.find((entry) => entry.cluster === cluster)!;
  const projects = () => Object.fromEntries((state().history?.jobs ?? []).map((job) => [job.id, job.project]));
  return { history, calls, answers, state, projects };
}

/** An answer that comes when the test calls `give`. */
function delayedAnswer() {
  let give: (entry: Partial<ClusterJobsEntry>) => void = () => {};
  const promise = new Promise<Partial<ClusterJobsEntry>>((resolve) => (give = resolve));
  return { answer: () => promise, give };
}

test("fetches 180 days of the live clusters, then only what is new", async () => {
  const { history, calls, answers, state, projects } = openWindow({ haicore: { jobs: [running("2"), finished("1")] } });
  assert.deepStrictEqual(state("bwuni3"), {
    cluster: "bwuni3",
    isLive: false,
    isLoading: false,
    needsNewerCtun: false,
    history: undefined,
  });
  await history.update();
  assert.strictEqual(state().history?.coveredSince, NOW - 180 * DAY_MS);

  mock.timers.tick(5 * MINUTE_MS);
  answers.haicore = { jobs: [finished("2")] };
  await history.update();
  assert.deepStrictEqual(calls, [["haicore", FULL_WINDOW_MINUTES], ["haicore", 65]]);
  assert.deepStrictEqual(projects(), { "1": "htfm", "2": "htfm" });
  assert.ok(state().history?.jobs.every((job) => !job.isActive));
  assert.deepStrictEqual(
    [state().history?.coveredSince, state().history?.fetchedAt],
    [NOW - 180 * DAY_MS, NOW + 5 * MINUTE_MS],
  );
});

test("a job that ends while ctun lists them is not claimed as fetched", async () => {
  const slow = delayedAnswer();
  const { history, state } = openWindow({ haicore: slow.answer });
  const update = history.update();
  mock.timers.tick(2 * MINUTE_MS);
  slow.give({ jobs: [] });
  await update;
  assert.strictEqual(state().history?.fetchedAt, NOW);
});

test("reload fetches 180 days again and keeps the jobs the cluster no longer lists", async () => {
  const { history, calls, answers, projects } = openWindow({ haicore: { jobs: [finished("1"), finished("2")] } });
  await history.update();
  answers.haicore = { jobs: [finished("2", "legacy")] };
  await history.reload();
  assert.deepStrictEqual(calls.at(-1), ["haicore", FULL_WINDOW_MINUTES]);
  assert.deepStrictEqual(projects(), { "1": "htfm", "2": "legacy" });
});

test("each cluster shows as soon as it is there; a second update joins its running fetch", async () => {
  const slow = delayedAnswer();
  const { history, calls, state } = openWindow({ haicore: { jobs: [finished("1")] }, kcist: slow.answer }, [GUARDED_STATUS, KCIST_STATUS]);
  const haicoreShows = new Promise<void>((resolve) => history.onDidChange(() => state().history && resolve()));
  const updates = [history.update(), history.update()];
  await haicoreShows;
  assert.deepStrictEqual([state().isLoading, state("kcist").isLoading, state("kcist").history], [false, true, undefined]);
  slow.give({ jobs: [] });
  await Promise.all(updates);
  assert.strictEqual(calls.length, 2);
  assert.strictEqual(state("kcist").isLoading, false);
});

test("a cluster that connects while another one loads is fetched at once", async () => {
  const slow = delayedAnswer();
  const statuses = [GUARDED_STATUS];
  const { history, calls, state } = openWindow({ haicore: slow.answer, kcist: { jobs: [finished("1")] } }, statuses);
  const update = history.update();
  statuses.push(KCIST_STATUS);
  const secondUpdate = history.update();
  assert.deepStrictEqual(calls.map(([cluster]) => cluster), ["haicore", "kcist"]);
  slow.give({ jobs: [] });
  await Promise.all([update, secondUpdate]);
  assert.strictEqual(state("kcist").history?.jobs.length, 1);
});

test("a reload waits for a running fetch, then fetches 180 days", async () => {
  const { history, calls, answers } = openWindow({ haicore: { jobs: [finished("1")] } });
  await history.update();
  const slow = delayedAnswer();
  answers.haicore = slow.answer;
  const update = history.update();
  const reload = history.reload();
  assert.deepStrictEqual(calls.at(-1), ["haicore", 60]);
  slow.give({ jobs: [] });
  await Promise.all([update, reload]);
  assert.deepStrictEqual(calls.slice(1), [["haicore", 60], ["haicore", FULL_WINDOW_MINUTES]]);
});

test("stores nothing without the finished jobs, which would then look complete, and says why", async () => {
  const { history, answers, state } = openWindow({ haicore: { jobs: [finished("1")] } });
  await history.update();
  mock.timers.tick(10 * MINUTE_MS);
  answers.haicore = { jobs: [running("2")], accounting_error: "sacct: error: Too wide of a date range in query" };
  await history.update();
  assert.strictEqual(state().error, "sacct: error: Too wide of a date range in query");
  assert.strictEqual(state().history?.fetchedAt, NOW);
});

test("stores nothing without the job records, and says why until a fetch works", async () => {
  const { history, calls, answers, state, projects } = openWindow({ haicore: { jobs: [finished("1")] } });
  await history.update();
  answers.haicore = { jobs: [{ ...finished("1"), record: null }], records_error: "could not read the job records" };
  await history.update();
  assert.deepStrictEqual([state().error, state().isLoading], ["could not read the job records", false]);
  assert.deepStrictEqual(projects(), { "1": "htfm" });

  mock.timers.tick(10 * MINUTE_MS);
  answers.haicore = { jobs: [] };
  await history.update();
  assert.strictEqual(state().error, undefined);
  assert.deepStrictEqual(calls.at(-1), ["haicore", 70]);
});

test("a cluster that keeps no records has unassigned jobs", async () => {
  const { record: _, ...jobWithoutRecord } = finished("1");
  const { history, projects } = openWindow({ haicore: { jobs: [jobWithoutRecord] } });
  await history.update();
  assert.deepStrictEqual(projects(), { "1": "unassigned" });
});

test("reports a cluster's failure and still fetches the others", async () => {
  const fails = async () => {
    throw new CtunError("timeout", "ctun timed out after 300 s");
  };
  const { history, state } = openWindow({ haicore: fails, kcist: { error: "squeue not found" }, justus2: {} }, [
    GUARDED_STATUS,
    KCIST_STATUS,
    { ...GUARDED_STATUS, cluster: "justus2" },
  ]);
  await history.update();
  assert.strictEqual(state().error, "ctun timed out after 300 s");
  assert.strictEqual(state("kcist").error, "squeue not found");
  assert.deepStrictEqual([state().history, state("kcist").history], [undefined, undefined]);
  assert.strictEqual(state("justus2").history?.fetchedAt, NOW);
});

test("stores nothing from a ctun that does not say when jobs were submitted, and asks it again only on reload", async () => {
  const { submit: _, ...jobOfOldCtun } = finished("1");
  const { history, calls, answers, state } = openWindow({ haicore: { jobs: [jobOfOldCtun] } });
  await history.update();
  assert.deepStrictEqual([state().needsNewerCtun, state().history, state().error], [true, undefined, undefined]);
  await history.update();
  assert.strictEqual(calls.length, 1, "asked the old ctun for 180 days again");
  answers.haicore = { jobs: [finished("1")] };
  await history.reload();
  assert.deepStrictEqual([state().needsNewerCtun, state().history?.jobs.length], [false, 1]);
});

test("a cluster whose tunnel is down shows its stored history and claims no fetch", async () => {
  await openWindow({ haicore: { jobs: [finished("1")] } }).history.update();
  mock.timers.tick(DAY_MS);

  const wentDown = openWindow({ haicore: { live: false } });
  await wentDown.history.update();
  assert.deepStrictEqual([wentDown.state().history?.fetchedAt, wentDown.state().error], [NOW, undefined]);

  const isDown = openWindow({}, [{ ...GUARDED_STATUS, live: false }]);
  await isDown.history.update();
  assert.deepStrictEqual(isDown.calls, []);
  assert.deepStrictEqual([isDown.state().isLive, isDown.projects()], [false, { "1": "htfm" }]);

  const isRemoved = openWindow({}, []);
  assert.deepStrictEqual(isRemoved.projects(), { "1": "htfm" });
});

test("two windows keep each other's jobs and projects", async () => {
  const slow = delayedAnswer();
  const one = openWindow({ haicore: slow.answer });
  const two = openWindow({ haicore: { jobs: [finished("1")] } });
  const slowUpdate = one.history.update();
  mock.timers.tick(MINUTE_MS);
  await two.history.update();
  await two.history.setProject("haicore", ["1"], "legacy");
  slow.give({ jobs: [finished("2"), running("3")] });
  await slowUpdate;
  assert.deepStrictEqual(one.projects(), { "1": "legacy", "2": "htfm" });
  assert.strictEqual(one.state().history?.fetchedAt, NOW + MINUTE_MS);

  mock.timers.tick(MINUTE_MS);
  await two.history.update();
  assert.deepStrictEqual(two.calls.at(-1), ["haicore", 61]);
  assert.deepStrictEqual(Object.keys(two.projects()).sort(), ["1", "2"]);
});

test("moves jobs to a project at once and for later windows", async () => {
  const { history, projects } = openWindow({ haicore: { jobs: [finished("1"), finished("2"), finished("3")] } });
  await history.update();
  let changes = 0;
  history.onDidChange(() => changes++);
  await history.setProject("haicore", ["1", "2"], "legacy");
  await history.setProject("haicore", ["2"], "");
  assert.strictEqual(changes, 2);
  assert.deepStrictEqual(projects(), { "1": "legacy", "2": "unassigned", "3": "htfm" });
  assert.deepStrictEqual(openWindow({}).projects(), projects());
});

test("renames a project with those nested in it; doing it again changes nothing", async () => {
  const jobs = [finished("1", "htfm"), finished("2", "htfm/mh"), finished("3", "htfm2"), finished("4", null)];
  const { history, projects } = openWindow({ haicore: { jobs } });
  await history.update();
  const renamed = { "1": "htfm/old", "2": "htfm/old/mh", "3": "htfm2", "4": "unassigned" };
  await history.renameProject("haicore", "htfm", "htfm/old");
  assert.deepStrictEqual(projects(), renamed);
  await history.renameProject("haicore", "htfm", "htfm/old");
  assert.deepStrictEqual(projects(), renamed);
  await history.renameProject("haicore", "htfm/old", "htfm");
  assert.deepStrictEqual(projects(), { ...renamed, "1": "htfm", "2": "htfm/mh" });
});

test("a fetch that read the records before an edit does not undo it", async () => {
  const slow = delayedAnswer();
  const { history, projects } = openWindow({ haicore: slow.answer });
  const update = history.update();
  await history.setProject("haicore", ["1"], "legacy");
  await history.renameProject("haicore", "legacy", "archive");
  slow.give({ jobs: [finished("1"), finished("2")] });
  await update;
  assert.deepStrictEqual(projects(), { "1": "archive", "2": "htfm" });
});

test("a history that can't be written still shows, with the error", async () => {
  const { history, state } = openWindow({ haicore: { jobs: [finished("1")] } });
  fs.writeFileSync(path.join(folder, "job-history-1"), "a file where the folder should be");
  await history.update();
  assert.strictEqual(state().history?.jobs.length, 1);
  assert.match(state().error ?? "", /EEXIST/);
});

test("a cluster renamed in ctun's config takes its history over", async () => {
  await openWindow({ haicore: { jobs: [finished("1"), finished("2")], slurm_cluster: "haic" } }).history.update();
  const afterRename = [{ ...GUARDED_STATUS, cluster: "hc" }];
  const { history, calls, state } = openWindow({ hc: { jobs: [finished("2", "legacy")], slurm_cluster: "haic" } }, afterRename);
  await history.update();
  assert.deepStrictEqual(calls, [["hc", FULL_WINDOW_MINUTES]]);
  const jobsOf = (entry?: ClusterHistoryState) => entry?.history?.jobs.map((job) => [job.cluster, job.id, job.project]);
  const expected = [["hc", "1", "htfm"], ["hc", "2", "legacy"]];
  assert.deepStrictEqual(jobsOf(state("hc")), expected);
  assert.deepStrictEqual(history.clusters.map(({ cluster }) => cluster), ["hc"]);

  const nextWindow = openWindow({}, afterRename).history;
  assert.deepStrictEqual(nextWindow.clusters.map(jobsOf), [expected]);
});

test("a history stays under its name while configured, or without the same known Slurm cluster", async () => {
  const cases = [
    { slurmClusters: ["haic", "haic"], statuses: [GUARDED_STATUS, KCIST_STATUS] },
    { slurmClusters: ["haic", "kcist"], statuses: [KCIST_STATUS] },
    { slurmClusters: [null, null], statuses: [KCIST_STATUS] },
  ];
  for (const { slurmClusters: [haicore, kcist], statuses } of cases) {
    fs.rmSync(path.join(folder, "job-history-1"), { recursive: true, force: true });
    await openWindow({ haicore: { jobs: [finished("1")], slurm_cluster: haicore } }).history.update();
    const { history, state } = openWindow({ haicore: { live: false }, kcist: { jobs: [finished("1")], slurm_cluster: kcist } }, statuses);
    await history.update();
    assert.deepStrictEqual([state("haicore").history?.jobs.length, state("kcist").history?.jobs.length], [1, 1]);
  }
});
