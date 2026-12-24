import * as assert from "assert";
import { test } from "node:test";
import { findPane, panesOf, placePanes } from "../../usage/paneTree";
import { DEFAULT_USAGE_LAYOUT } from "../../usage/usageLayout";
import { applyMessage, shownPlot, UsageMessage, UsageState } from "../../usage/usageState";

const START: UsageState = { layout: DEFAULT_USAGE_LAYOUT };

function after(...messages: UsageMessage[]): UsageState {
  return messages.reduce(applyMessage, START);
}

function plots(state: UsageState): (string | undefined)[] {
  return panesOf(state.layout.dashboard).map((pane) => pane.settings?.plot);
}

test("a split opens the new pane's plots; picking one fills it and closes the choice", () => {
  const split = after({ type: "splitPane", pane: "1", side: "right" });
  assert.strictEqual(split.openPane, "5");
  assert.deepStrictEqual(plots(split), ["hoursPerDay", undefined, "waitBySubmission", "waitDistribution", "waitByLimit"]);
  const filled = applyMessage(split, { type: "changePlot", pane: "5", setting: "plot", value: "limitUse" });
  assert.strictEqual(findPane(filled.layout.dashboard, "5")?.settings?.plot, "limitUse");
  assert.strictEqual(filled.openPane, undefined);
});

test("the edit panel stays open while its pane changes", () => {
  const state = after(
    { type: "togglePane", pane: "1" },
    { type: "changePlot", pane: "1", setting: "unit", value: "gpu" },
    { type: "changePlot", pane: "1", setting: "cluster", value: "haicore" },
  );
  assert.strictEqual(state.openPane, "1");
  assert.deepStrictEqual(
    [findPane(state.layout.dashboard, "1")?.settings?.unit, findPane(state.layout.dashboard, "1")?.settings?.cluster],
    ["gpu", "haicore"],
  );
  assert.strictEqual(applyMessage(state, { type: "togglePane", pane: "1" }).openPane, undefined);
});

test("a plot tab changes only its own settings and keeps its plot", () => {
  const state = after(
    { type: "pickTab", tab: "totalHours" },
    { type: "changePlot", setting: "splitBy", value: "state" },
    { type: "changePlot", setting: "plot", value: "limitUse" },
  );
  assert.strictEqual(shownPlot(state)?.plot, "totalHours");
  assert.strictEqual(shownPlot(state)?.splitBy, "state");
  assert.strictEqual(state.layout.plotTabs.hoursPerDay.splitBy, "project");
});

test("a pane in full size changes on the dashboard, and leaving returns there", () => {
  const full = after({ type: "showFullSize", pane: "3" }, { type: "changePlot", pane: "3", setting: "cluster", value: "kcist" });
  assert.strictEqual(shownPlot(full)?.cluster, "kcist");
  const left = applyMessage(full, { type: "leaveFullSize" });
  assert.strictEqual(shownPlot(left), undefined);
  assert.strictEqual(findPane(left.layout.dashboard, "3")?.settings?.cluster, "kcist");
});

test("a plot tab is added to the dashboard once and removed again", () => {
  const added = after({ type: "pickTab", tab: "limitUse" }, { type: "toggleOnDashboard" });
  assert.strictEqual(plots(added).filter((plot) => plot === "limitUse").length, 1);
  assert.deepStrictEqual(plots(applyMessage(added, { type: "toggleOnDashboard" })), plots(START));
});

test("a pane moves by the middle, by a side, and a line within its range", () => {
  assert.deepStrictEqual(plots(after({ type: "movePane", pane: "1", target: "4", place: "middle" })), [
    "waitByLimit",
    "waitBySubmission",
    "waitDistribution",
    "hoursPerDay",
  ]);
  assert.deepStrictEqual(plots(after({ type: "movePane", pane: "1", target: "4", place: "top" })), [
    "waitBySubmission",
    "waitDistribution",
    "hoursPerDay",
    "waitByLimit",
  ]);
  const widthOfFirst = (state: UsageState) => Math.round(placePanes(state.layout.dashboard)[0].box.width);
  assert.strictEqual(widthOfFirst(after({ type: "moveLine", line: 0, at: 90 })), 70);
  assert.strictEqual(widthOfFirst(after({ type: "evenOut", line: 0 })), 50);
});

test("a message that fits nothing changes nothing", () => {
  const messages = [
    { type: "pickTab", tab: "gone" },
    { type: "splitPane", pane: "9", side: "right" },
    { type: "changePlot", pane: "9", setting: "unit", value: "gpu" },
    { type: "changePlot", setting: "unit", value: "gpu" },
    { type: "toggleOnDashboard" },
    { type: "movePane", pane: "1", target: "9", place: "middle" },
    { type: "movePane", pane: "1", target: "1", place: "top" },
    { type: "showFullSize", pane: "9" },
    { type: "moveLine", line: 9, at: 50 },
    { type: "moveLine", line: 0, at: NaN },
    { type: "evenOut", line: 9 },
  ] as UsageMessage[];
  for (const message of messages) {
    assert.strictEqual(applyMessage(START, message), START, JSON.stringify(message));
  }
});

test("invalid dates keep the period", () => {
  const state = after({ type: "pickPeriod", days: 90 }, { type: "pickDates", firstDay: "2026-12-24", lastDay: "2026-12-01" });
  assert.deepStrictEqual(state.layout.period, { days: 90 });
});
