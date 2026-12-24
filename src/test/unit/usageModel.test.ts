import * as assert from "assert";
import { test } from "node:test";
import type { ClusterHistoryState } from "../../usage/jobHistory";
import type { UsageJob } from "../../usage/usageJob";
import { DEFAULT_USAGE_LAYOUT } from "../../usage/usageLayout";
import { buildUsageModel, UsageModel } from "../../usage/usageModel";
import { applyMessage, UsageMessage } from "../../usage/usageState";

/** Local time, as `periodRange` reads it. */
const NOW = new Date(2026, 11, 24, 12, 0);
const DAY_MS = 24 * 3_600_000;

const JOB: UsageJob = {
  cluster: "haicore",
  id: "1",
  name: "train",
  project: "htfm/multihead",
  state: "COMPLETED",
  isActive: false,
  submittedAt: Date.UTC(2026, 11, 23, 8),
  eligibleAt: Date.UTC(2026, 11, 23, 8),
  startedAt: Date.UTC(2026, 11, 23, 9),
  ranSeconds: 7200,
  limitSeconds: 14_400,
  cpus: 8,
  gpus: 1,
};

function cluster(overrides: Partial<ClusterHistoryState> = {}): ClusterHistoryState {
  return {
    cluster: "haicore",
    isLive: true,
    isLoading: false,
    needsNewerCtun: false,
    history: { cluster: "haicore", slurmCluster: "haic", coveredSince: NOW.getTime() - 180 * DAY_MS, fetchedAt: NOW.getTime(), jobs: [JOB] },
    ...overrides,
  };
}

function model(clusters: ClusterHistoryState[], ...messages: UsageMessage[]): UsageModel {
  return buildUsageModel({ state: messages.reduce(applyMessage, { layout: DEFAULT_USAGE_LAYOUT }), clusters, now: NOW });
}

function statusTexts(clusters: ClusterHistoryState[]): string[] {
  return model(clusters).statusTexts.map(({ text }) => text);
}

test("the dashboard has every pane with its plot, scope and range of its lines", () => {
  const { dashboard, plotTab, tabs } = model([cluster()], { type: "changePlot", pane: "1", setting: "project", value: "htfm" });
  assert.strictEqual(plotTab, undefined);
  assert.strictEqual(tabs.find(({ isSelected }) => isSelected)?.id, "dashboard");
  const [first] = dashboard!.panes;
  assert.strictEqual(first.plot?.title, "Job hours per day");
  assert.ok(first.plot.marks.length > 0);
  assert.strictEqual(first.scopeText, "htfm");
  assert.strictEqual(dashboard!.panes[1].scopeText, "all clusters");
  assert.deepStrictEqual(dashboard!.lines.map(({ direction, lowest, highest }) => [direction, lowest, Math.round(highest)]), [
    ["row", 30, 70],
    ["column", 30, 70],
    ["column", 30, 70],
  ]);
});

test("only the open pane has controls: its plot, the options of that plot, cluster and project", () => {
  const { dashboard } = model([cluster()], { type: "togglePane", pane: "2" });
  const [closed, open] = dashboard!.panes;
  assert.strictEqual(closed.editControls, undefined);
  assert.deepStrictEqual(open.editControls?.map(({ label }) => label), ["Plot", "X axis", "Show", "Cluster", "Project"]);
});

test("the project choices have the parents of nested projects, and the chosen one even without jobs", () => {
  const { plotTab } = model(
    [cluster()],
    { type: "pickTab", tab: "waitByLimit" },
    { type: "changePlot", setting: "project", value: "gone" },
  );
  const project = plotTab!.controls.find(({ setting }) => setting === "project")!;
  assert.strictEqual(project.value, "gone");
  assert.ok("choices" in project);
  assert.deepStrictEqual(project.choices.map(({ label }) => label), ["All projects", "htfm", "htfm › multihead", "gone"]);
});

test("split buttons and docking follow the room that is left", () => {
  const { dashboard } = model(
    [cluster()],
    { type: "splitPane", pane: "1", side: "right" },
    { type: "changePlot", pane: "5", setting: "plot", value: "limitUse" },
  );
  const first = dashboard!.panes[0];
  assert.deepStrictEqual([first.canSplitRight, first.canSplitBelow], [false, true]);
  assert.deepStrictEqual(first.dockSides["5"], ["left", "right", "top", "bottom"]);
  assert.deepStrictEqual(first.dockSides["3"], ["left", "right", "top", "bottom"]);
  assert.strictEqual(first.dockSides["1"], undefined);
});

test("a plot tab can go to the dashboard, and a pane in full size cannot", () => {
  assert.strictEqual(model([cluster()], { type: "pickTab", tab: "limitUse" }).plotTab?.dashboardAction, "add");
  assert.strictEqual(model([cluster()], { type: "pickTab", tab: "hoursPerDay" }).plotTab?.dashboardAction, "remove");
  const full = model([cluster()], { type: "showFullSize", pane: "3" });
  assert.strictEqual(full.plotTab?.fullSizePane, "3");
  assert.strictEqual(full.tabs.find(({ isSelected }) => isSelected)?.id, "waitDistribution");
});

test("the period has its dates, and custom ones choose Custom dates", () => {
  const { period } = model([cluster()]);
  assert.deepStrictEqual([period.value, period.firstDay, period.lastDay, period.today], ["30", "2026-11-25", "2026-12-24", "2026-12-24"]);
  const custom = model([cluster()], { type: "pickDates", firstDay: "2026-12-01", lastDay: "2026-12-05" }).period;
  assert.deepStrictEqual([custom.value, custom.firstDay, custom.lastDay], ["custom", "2026-12-01", "2026-12-05"]);
});

test("without a history, the window says what it waits for", () => {
  const placeholderText = (state: Partial<ClusterHistoryState>) => model([cluster({ history: undefined, ...state })]).placeholder?.text;
  assert.strictEqual(placeholderText({ isLoading: true }), "Loading 180 days of jobs…");
  assert.strictEqual(placeholderText({ isLive: false }), "Log in to a cluster to see its usage");
  assert.strictEqual(placeholderText({ needsNewerCtun: true }), "Cluster usage needs ctun 0.12 or newer");
  assert.strictEqual(placeholderText({ error: "sacct: down" }), "The jobs could not be loaded");
  assert.strictEqual(model([]).placeholder?.text, "Log in to a cluster to see its usage");
});

test("with a history, one line says what is special about the data", () => {
  assert.deepStrictEqual(statusTexts([cluster()]), []);
  const oldFetch = new Date(2026, 11, 22, 14, 10).getTime();
  const { history } = cluster();
  assert.deepStrictEqual(statusTexts([cluster({ isLive: false, history: { ...history!, fetchedAt: oldFetch } })]), [
    "haicore as of 22 Dec, 14:10",
  ]);
  const lateStart = new Date(2026, 11, 20).getTime();
  assert.deepStrictEqual(statusTexts([cluster({ history: { ...history!, coveredSince: lateStart } })]), ["haicore since 20 Dec"]);
  assert.deepStrictEqual(
    statusTexts([cluster(), cluster({ cluster: "kcist", history: undefined, isLoading: true })]),
    ["Loading 180 days of jobs from kcist…"],
  );
  assert.deepStrictEqual(statusTexts([cluster({ needsNewerCtun: true })]), [
    "Cluster usage needs ctun 0.12 or newer. Update ctun, then press Refresh.",
  ]);
  assert.deepStrictEqual(statusTexts([cluster({ error: "sacct: down" })]), ["haicore: sacct: down", "haicore as of 24 Dec, 12:00"]);
});
