import * as assert from "assert";
import { test } from "node:test";
import { panesOf, placePanes } from "../../usage/paneTree";
import { DEFAULT_PERIOD, DEFAULT_PLOT_SETTINGS } from "../../usage/plotSettings";
import { DEFAULT_USAGE_LAYOUT, layoutAfterRename, normalizePeriod, normalizeSettings, normalizeUsageLayout } from "../../usage/usageLayout";

test("the default dashboard has two plots on the left and two on the right", () => {
  const placed = placePanes(DEFAULT_USAGE_LAYOUT.dashboard);
  assert.deepStrictEqual(
    placed.map(({ pane, box }) => [pane.settings?.plot, Math.round(box.left), Math.round(box.top), Math.round(box.width)]),
    [
      ["hoursPerDay", 0, 0, 56],
      ["waitBySubmission", 0, 50, 56],
      ["waitDistribution", 56, 0, 44],
      ["waitByLimit", 56, 50, 44],
    ],
  );
});

test("garbage becomes the default layout", () => {
  const garbage = [undefined, null, 7, "x", [], {}, { tab: "gone", period: [], dashboard: 3, plotTabs: null }, { dashboard: { parts: [] } }];
  for (const stored of garbage) {
    assert.deepStrictEqual(normalizeUsageLayout(stored), DEFAULT_USAGE_LAYOUT, JSON.stringify(stored));
  }
});

test("a stored layout comes back as it was", () => {
  const layout = normalizeUsageLayout({
    ...DEFAULT_USAGE_LAYOUT,
    tab: "totalHours",
    period: { firstDay: "2026-11-01", lastDay: "2026-11-30" },
    plotTabs: { totalHours: { ...DEFAULT_PLOT_SETTINGS, unit: "gpu", cluster: "haicore", project: "htfm/multihead" } },
  });
  assert.strictEqual(layout.plotTabs.totalHours.project, "htfm/multihead");
  assert.strictEqual(layout.plotTabs.totalHours.plot, "totalHours");
  assert.deepStrictEqual(normalizeUsageLayout(JSON.parse(JSON.stringify(layout))), layout);
});

test("a stored tree keeps what can be read, with sizes that add up and panes that are large enough", () => {
  const { dashboard } = normalizeUsageLayout({
    dashboard: {
      direction: "row",
      parts: [
        { size: 9, node: { id: "a", settings: { plot: "limitUse", unit: "gone" } } },
        { size: "wide", node: { id: "b" } },
        { size: 1, node: { direction: "column", parts: [{ size: 1, node: { id: "a" } }, { size: 1, node: "gone" }] } },
        { size: -1, node: { id: "c" } },
      ],
    },
  });
  const placed = placePanes(dashboard);
  assert.deepStrictEqual(placed.map(({ box }) => Math.round(box.width)), [70, 30]);
  assert.deepStrictEqual(panesOf(dashboard), [
    { id: "1", settings: { ...DEFAULT_PLOT_SETTINGS, plot: "limitUse" } },
    { id: "2" },
  ]);
});

test("a tree with more panes than fit becomes the default dashboard", () => {
  const parts = [1, 2, 3, 4].map((id) => ({ size: 1, node: { id: String(id) } }));
  assert.strictEqual(normalizeUsageLayout({ dashboard: { direction: "row", parts } }).dashboard, DEFAULT_USAGE_LAYOUT.dashboard);
});

test("only a known length or two real dates in order are a period", () => {
  const dates = { firstDay: "2026-11-01", lastDay: "2026-11-01" };
  assert.deepStrictEqual(normalizePeriod({ days: 90 }, DEFAULT_PERIOD), { days: 90 });
  assert.deepStrictEqual(normalizePeriod(dates, DEFAULT_PERIOD), dates);
  const invalid = [
    { days: 31 },
    { firstDay: "2026-11-02", lastDay: "2026-11-01" },
    { firstDay: "2026-02-31", lastDay: "2026-11-01" },
    { firstDay: "", lastDay: "2026-11-01" },
    { firstDay: "2026-11-01" },
    { firstDay: "0002-11-01", lastDay: "2026-11-01" },
  ];
  for (const period of invalid) {
    assert.strictEqual(normalizePeriod(period, DEFAULT_PERIOD), DEFAULT_PERIOD, JSON.stringify(period));
  }
});

test("a setting that does not exist keeps the current one; an empty cluster is every cluster", () => {
  const current = { ...DEFAULT_PLOT_SETTINGS, unit: "gpu" as const, cluster: "haicore" };
  assert.deepStrictEqual(normalizeSettings({ ...current, unit: "gone", cluster: "", project: 3 }, current), {
    ...DEFAULT_PLOT_SETTINGS,
    unit: "gpu",
  });
});

test("a renamed project keeps its panes and plot tabs, with those of the projects nested in it", () => {
  const limitedTo = (project?: string) => ({ ...DEFAULT_PLOT_SETTINGS, project });
  const layout = normalizeUsageLayout({
    dashboard: {
      direction: "row",
      parts: [limitedTo("htfm"), limitedTo("htfm-2"), limitedTo()].map((settings, id) => ({ size: 1, node: { id: String(id), settings } })),
    },
    plotTabs: { limitUse: limitedTo("htfm/multihead"), totalHours: limitedTo("legacy") },
  });
  const renamed = layoutAfterRename(layout, "htfm", "archive/htfm");
  assert.deepStrictEqual(panesOf(renamed.dashboard).map(({ settings }) => settings?.project), ["archive/htfm", "htfm-2", undefined]);
  assert.strictEqual(renamed.plotTabs.limitUse.project, "archive/htfm/multihead");
  assert.strictEqual(renamed.plotTabs.totalHours.project, "legacy");
  assert.deepStrictEqual(layoutAfterRename(renamed, "archive/htfm", "htfm"), layout);
});
