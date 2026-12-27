import * as assert from "assert";
import { test } from "node:test";
import type { Job, JobsReport } from "../../ctun";
import { withProjectJobs } from "../../projectJobs";
import { JOBS, JOBS_REPORT, record, reportWith } from "../fixtures/ctunOutput";

const job = (jobid: string, source: Job["source"], state: string): Job => ({ ...JOBS[0], source, jobid, state, record: record(jobid) });
const idsAndStates = (report: JobsReport | undefined) => report!.clusters[0].jobs.map(({ jobid, state }) => `${jobid} ${state}`);

test("adds the project's older jobs to the window; the window's entry wins", () => {
  const window = reportWith([job("3", "active", "RUNNING"), job("2", "done", "FAILED")]);
  const project = reportWith([job("4", "active", "RUNNING"), job("2", "done", "COMPLETED"), job("1", "done", "COMPLETED")]);
  // 4 ran when the project loaded; the window, which lists every running job, no longer has it.
  assert.deepStrictEqual(idsAndStates(withProjectJobs(window, project)), ["3 RUNNING", "2 FAILED", "1 COMPLETED"]);
});

test("a record counts as unlisted once, and not when its job is listed", () => {
  const window = reportWith([]);
  window.clusters[0].records_without_job = [record("1"), record("80")];
  const project = reportWith([job("1", "done", "COMPLETED")]);
  project.clusters[0].records_without_job = [record("80")];
  assert.deepStrictEqual(withProjectJobs(window, project)!.clusters[0].records_without_job!.map((item) => item.job_id), ["80"]);
});

test("a cluster that logged out keeps no project jobs", () => {
  const [haicore, bwuni3] = JOBS_REPORT.clusters;
  const window = { ...JOBS_REPORT, clusters: [{ ...haicore, live: false, jobs: [] }, bwuni3] };
  assert.deepStrictEqual(withProjectJobs(window, JOBS_REPORT)!.clusters[0].jobs, []);
});

test("shows what is there while the other report loads", () => {
  assert.strictEqual(withProjectJobs(JOBS_REPORT, undefined), JOBS_REPORT);
  assert.strictEqual(withProjectJobs(undefined, JOBS_REPORT), JOBS_REPORT);
});
