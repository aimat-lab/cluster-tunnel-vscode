import * as assert from "assert";
import { test } from "node:test";
import { ALL_TIME_SINCE, DEFAULT_FILTERS, effectiveSince, filterSummary, olderJobsHint } from "../../jobsFilters";

const NOW = new Date(2026, 11, 21, 10, 42);
const DEC_14 = new Date(2026, 11, 14).toLocaleString(undefined, { month: "short", day: "numeric" });
const ACTIVE_ONLY = { running: true, queued: true, completed: false, failed: false, cancelled: false };

test("the window goes to ctun unless no finished job is shown", () => {
  assert.strictEqual(effectiveSince({ ...DEFAULT_FILTERS, since: "7d" }), "7d");
  assert.strictEqual(effectiveSince({ ...DEFAULT_FILTERS, since: "7d", shownGroups: ACTIVE_ONLY }), "0");
});

test("the summary names what the filters leave out", () => {
  const summary = (filters = {}, showsWholeProject = false) =>
    filterSummary({ ...DEFAULT_FILTERS, ...filters }, "All projects", showsWholeProject, NOW);
  assert.deepStrictEqual(summary(), ["All projects", `finished since ${DEC_14}`]);
  assert.deepStrictEqual(summary({ since: ALL_TIME_SINCE, cluster: "kcist" }), ["All projects", "all time", "kcist"]);
  assert.deepStrictEqual(summary({}, true), ["All projects", "all its jobs"]);
  assert.deepStrictEqual(summary({ shownGroups: ACTIVE_ONLY }), ["All projects", "3 states hidden"]);
});

test("the hint about older jobs offers only longer windows", () => {
  const hint = (filters = {}, showsWholeProject = false) => olderJobsHint({ ...DEFAULT_FILTERS, ...filters }, showsWholeProject, NOW);
  assert.deepStrictEqual(hint(), {
    text: `Jobs that ended before ${DEC_14} are left out.`,
    windows: [{ since: "30d", label: "Show 30 days" }, { since: ALL_TIME_SINCE, label: "Show all time" }],
  });
  assert.strictEqual(hint({ since: ALL_TIME_SINCE }), undefined);
  assert.strictEqual(hint({ shownGroups: ACTIVE_ONLY }), undefined);
  assert.strictEqual(hint({}, true), undefined);
});
