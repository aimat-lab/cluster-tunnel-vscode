import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import type { ColorRole, Mark, PlotModel } from "../../usage/plotModel";
import type { UsageJob } from "../../usage/usageJob";
import { DEFAULT_USAGE_LAYOUT } from "../../usage/usageLayout";
import { buildUsageModel, UsageModel } from "../../usage/usageModel";
import { applyMessage, UsageMessage } from "../../usage/usageState";

const RENDERER = fs.readFileSync(path.resolve(__dirname, "../../../media/usage.js"), "utf8");
const NOW = new Date(2026, 11, 24, 12, 0);
/** The dashboard's size in px, so that 1 percent is 10 px. */
const DASHBOARD_PX = 1000;

function job(id: number, project = "htfm"): UsageJob {
  const submittedAt = Date.UTC(2026, 11, 1 + (id % 20), 8);
  return {
    cluster: "haicore",
    id: String(id),
    name: "train",
    project,
    state: "COMPLETED",
    isActive: false,
    submittedAt,
    eligibleAt: submittedAt,
    startedAt: submittedAt + 600_000 * (1 + (id % 5)),
    ranSeconds: 7200,
    limitSeconds: 14_400,
    cpus: 8,
    gpus: 1,
  };
}

const JOBS = Array.from({ length: 60 }, (_, index) => job(index));

function model(messages: UsageMessage[] = [], jobs: UsageJob[] = JOBS): UsageModel {
  const history = { cluster: "haicore", slurmCluster: "haic", coveredSince: NOW.getTime() - 200 * 86_400_000, fetchedAt: NOW.getTime(), jobs };
  return buildUsageModel({
    state: messages.reduce(applyMessage, { layout: DEFAULT_USAGE_LAYOUT }),
    clusters: [{ cluster: "haicore", isLive: true, isLoading: false, needsNewerCtun: false, history }],
    now: NOW,
  });
}

/** Loads the webview script into a DOM, posts `first`, and records what the script sends back. */
function render(first: UsageModel) {
  const dom = new JSDOM(`<main id="app"></main>`, { runScripts: "outside-only" });
  const { window } = dom;
  const sent: unknown[] = [];
  // A JSON round trip moves each message out of the jsdom realm, so deepStrictEqual compares plain objects.
  const postMessage = (message: unknown) => sent.push(JSON.parse(JSON.stringify(message)));
  Object.assign(window, { acquireVsCodeApi: () => ({ postMessage }), matchMedia: () => ({ matches: false }) });
  // jsdom does no layout and has no pointer capture.
  window.HTMLElement.prototype.setPointerCapture = () => {};
  window.HTMLElement.prototype.getBoundingClientRect = () => new window.DOMRect(0, 0, DASHBOARD_PX, DASHBOARD_PX);
  window.eval(RENDERER);
  const post = (posted: UsageModel) =>
    window.dispatchEvent(new window.MessageEvent("message", { data: { type: "model", model: posted } }));
  post(first);
  const app = window.document.getElementById("app")!;
  const get = <Kind extends HTMLElement>(selector: string): Kind => {
    const node = app.querySelector<Kind>(selector);
    assert.ok(node, `nothing matches ${selector}`);
    return node;
  };
  const pick = (selector: string, value: string) => {
    const field = get<HTMLSelectElement>(selector);
    field.value = value;
    field.dispatchEvent(new window.Event("change"));
  };
  const pointer = (node: Element, type: string, clientX: number, clientY: number) =>
    node.dispatchEvent(new window.MouseEvent(type, { bubbles: true, button: 0, clientX, clientY }));
  const press = (node: Element, key: string) => node.dispatchEvent(new window.KeyboardEvent("keydown", { key, bubbles: true }));
  return { app, sent, post, get, pick, pointer, press, document: window.document };
}

const key = (message: UsageMessage) => `[data-key='${JSON.stringify(message)}']`;

test("each control of the dashboard sends its message", () => {
  const { sent, get, pick } = render(model([{ type: "togglePane", pane: "1" }]));
  const buttons: UsageMessage[] = [
    { type: "pickTab", tab: "limitUse" },
    { type: "splitPane", pane: "1", side: "right" },
    { type: "splitPane", pane: "1", side: "bottom" },
    { type: "togglePane", pane: "1" },
    { type: "showFullSize", pane: "1" },
    { type: "closePane", pane: "1" },
  ];
  for (const message of buttons) {
    get(key(message)).click();
    assert.deepStrictEqual(sent.at(-1), message);
  }
  pick("[data-key='setting:1:unit']", "gpu");
  assert.deepStrictEqual(sent.at(-1), { type: "changePlot", pane: "1", setting: "unit", value: "gpu" });
  pick("[data-key='period']", "90");
  assert.deepStrictEqual(sent.at(-1), { type: "pickPeriod", days: 90 });
  pick("[data-key='period']", "custom");
  assert.deepStrictEqual(sent.at(-1), { type: "pickDates", firstDay: "2026-11-25", lastDay: "2026-12-24" });
  get("[data-key='refresh']").click();
  assert.deepStrictEqual(sent.at(-1), { type: "refresh" });
});

test("the second click of a double-click does not close the pane that took the space", () => {
  const { sent, get, document } = render(model());
  const click = (detail: number) =>
    get(key({ type: "closePane", pane: "1" })).dispatchEvent(new document.defaultView!.MouseEvent("click", { detail }));
  const sentBefore = sent.length;
  click(2);
  assert.strictEqual(sent.length, sentBefore);
  click(1);
  assert.deepStrictEqual(sent.at(-1), { type: "closePane", pane: "1" });
});

test("Refresh does nothing while the jobs load", () => {
  const { sent, get } = render({ ...model(), isLoading: true });
  assert.strictEqual(get("[data-key='refresh']").textContent, "Refreshing…");
  get("[data-key='refresh']").click();
  assert.deepStrictEqual(sent, [{ type: "ready" }]);
});

test("a plot tab sends its controls without a pane, and one in full size with it", () => {
  const tab = render(model([{ type: "pickTab", tab: "waitBySubmission" }]));
  tab.pick("[data-key='setting:tab:submissionAxis']", "both");
  assert.deepStrictEqual(tab.sent.at(-1), { type: "changePlot", setting: "submissionAxis", value: "both" });
  assert.strictEqual(tab.get(key({ type: "toggleOnDashboard" })).textContent, "Remove from dashboard");

  const full = render(model([{ type: "showFullSize", pane: "2" }]));
  full.pick("[data-key='setting:2:cluster']", "haicore");
  assert.deepStrictEqual(full.sent.at(-1), { type: "changePlot", pane: "2", setting: "cluster", value: "haicore" });
  full.get(key({ type: "leaveFullSize" })).click();
  assert.deepStrictEqual(full.sent.at(-1), { type: "leaveFullSize" });
});

test("dates are sent only when they are in range, and a bad one goes back", () => {
  const { sent, pick, get, document } = render(model([{ type: "pickDates", firstDay: "2026-12-01", lastDay: "2026-12-10" }]));
  const sentBefore = sent.length;
  for (const badDate of ["", "0002-12-05", "2026-12-11"]) {
    pick("[data-key='firstDay']", badDate);
  }
  assert.strictEqual(sent.length, sentBefore);
  const field = get<HTMLInputElement>("[data-key='firstDay']");
  field.focus();
  (document.activeElement as HTMLElement).blur();
  assert.strictEqual(field.value, "2026-12-01");
  pick("[data-key='firstDay']", "2026-12-05");
  assert.deepStrictEqual(sent.at(-1), { type: "pickDates", firstDay: "2026-12-05", lastDay: "2026-12-10" });
});

test("time limit bounds are sent only when they are valid, and bad ones go back", () => {
  const { sent, pick, get, document } = render(model([{ type: "pickTab", tab: "waitByLimit" }]));
  const selector = "[data-key='setting:tab:limitBounds']";
  const input = get<HTMLInputElement>(selector);
  assert.strictEqual(input.value, "1, 2, 3, 4, 12");
  const sentBefore = sent.length;
  for (const badBounds of ["", "two", "1, -2", "1 2 3 4 5 6 7 8 9 10"]) {
    pick(selector, badBounds);
    input.dispatchEvent(new document.defaultView!.Event("blur"));
    assert.strictEqual(input.value, "1, 2, 3, 4, 12");
  }
  assert.strictEqual(sent.length, sentBefore);
  pick(selector, "2, 2.5 12");
  assert.deepStrictEqual(sent.at(-1), { type: "changePlot", setting: "limitBounds", value: "2, 2.5 12" });
});

test("an empty pane offers the plots", () => {
  const split: UsageMessage = { type: "splitPane", pane: "1", side: "right" };
  const closed = render(model([split, { type: "togglePane", pane: "5" }]));
  assert.strictEqual(closed.get("[data-pane='5'] .add-plot").textContent, "Add plot");
  const { app, sent, get } = render(model([split]));
  assert.strictEqual(app.querySelectorAll(".plot-choice").length, 6);
  get(".plot-choice:last-child").click();
  assert.deepStrictEqual(sent.at(-1), { type: "changePlot", pane: "5", setting: "plot", value: "limitUse" });
});

test("a pane without room says so", () => {
  const { app } = render(model([{ type: "splitPane", pane: "1", side: "right" }]));
  const split = app.querySelector<HTMLButtonElement>("[data-pane='1'] .split")!;
  assert.strictEqual(split.disabled, true);
  assert.strictEqual(split.title, "No room to split here");
});

test("a line moves by key, by pointer within its range, and evens out", () => {
  const { sent, get, pointer, press } = render(model());
  const line = get("[data-key='line:0']");
  assert.deepStrictEqual(["now", "min", "max"].map((name) => line.getAttribute(`aria-value${name}`)), ["56", "30", "70"]);
  press(line, "ArrowRight");
  assert.strictEqual(Math.round((sent.at(-1) as { at: number }).at), 58);

  const sentBefore = sent.length;
  pointer(line, "pointerdown", 560, 100);
  pointer(line, "pointermove", 500, 100);
  assert.strictEqual(Math.round(parseFloat(get("[data-pane='1']").style.getPropertyValue("--width"))), 50);
  assert.strictEqual(Math.round(parseFloat(get("[data-pane='3']").style.getPropertyValue("--left"))), 50);
  pointer(line, "pointermove", 0, 100);
  assert.strictEqual(sent.length, sentBefore);
  pointer(line, "pointerup", 0, 100);
  assert.deepStrictEqual(sent.at(-1), { type: "moveLine", line: 0, at: 30 });

  line.dispatchEvent(new line.ownerDocument.defaultView!.MouseEvent("dblclick"));
  assert.deepStrictEqual(sent.at(-1), { type: "evenOut", line: 0 });
});

test("a model that comes during a drag waits for its end", () => {
  const { get, post, pointer, press, app } = render(model());
  const line = get("[data-key='line:0']");
  pointer(line, "pointerdown", 560, 100);
  pointer(line, "pointermove", 500, 100);
  post(model([{ type: "pickTab", tab: "limitUse" }]));
  assert.ok(app.querySelector(".dashboard"));
  press(line, "Escape");
  assert.strictEqual(app.querySelector(".dashboard"), null);
  assert.strictEqual(get("h1").textContent, "Share of the time limit used");
});

test("a pane drops in the middle or on a side of another, but not on itself", () => {
  const { app, sent, get, pointer } = render(model());
  const drag = (x: number, y: number) => {
    const bar = get("[data-pane='1'] .pane-bar");
    pointer(bar, "pointerdown", 100, 10);
    pointer(bar, "pointermove", x, y);
    const zone = app.querySelector<HTMLElement>(".drop-zone");
    pointer(bar, "pointerup", x, y);
    assert.strictEqual(app.querySelector(".drop-zone"), null);
    return zone;
  };
  assert.ok(drag(780, 250));
  assert.deepStrictEqual(sent.at(-1), { type: "movePane", pane: "1", target: "3", place: "middle" });
  assert.strictEqual(drag(780, 990)?.style.getPropertyValue("--height"), "25%");
  assert.deepStrictEqual(sent.at(-1), { type: "movePane", pane: "1", target: "4", place: "bottom" });
  const sentBefore = sent.length;
  assert.strictEqual(drag(300, 250), null);
  assert.strictEqual(sent.length, sentBefore);
});

test("a refresh keeps what did not change, with its focus", () => {
  const open: UsageMessage[] = [{ type: "togglePane", pane: "1" }];
  const { post, get, document } = render(model(open));
  const select = get("[data-key='setting:1:unit']");
  const plot = get("[data-pane='1'] .plot");
  select.focus();
  post(model(open));
  assert.strictEqual(get("[data-pane='1'] .plot"), plot);
  post(model(open, [...JOBS, job(61, "new-project")]));
  assert.notStrictEqual(get("[data-pane='1'] .plot"), plot);
  assert.match(get("[data-key='setting:1:project']").textContent!, /new-project/);
  assert.strictEqual(document.activeElement, select);
});

test("a select in use gets its new choices once it loses the focus", () => {
  const open: UsageMessage[] = [{ type: "togglePane", pane: "1" }];
  const { post, get, document } = render(model(open));
  const select = get("[data-key='setting:1:project']");
  select.focus();
  post(model(open, [...JOBS, job(61, "new-project")]));
  assert.strictEqual(document.activeElement, select);
  assert.doesNotMatch(select.textContent!, /new-project/);
  select.blur();
  assert.match(get("[data-key='setting:1:project']").textContent!, /new-project/);
});

test("a replaced control hands its focus on, and a closed edit panel to the edit button", () => {
  const { post, get, document } = render(model());
  const editButton = key({ type: "togglePane", pane: "1" });
  get(editButton).focus();
  post(model([{ type: "togglePane", pane: "1" }]));
  assert.strictEqual(document.activeElement, get(editButton));
  get("[data-key='setting:1:unit']").focus();
  post(model());
  assert.strictEqual(document.activeElement, get(editButton));
});

test("hover areas have a label and a tooltip, and the arrow keys go through them", () => {
  const { app, get, press, document } = render(model());
  const area = get("[data-key='hover:1:10']");
  assert.match(area.getAttribute("aria-label")!, /^Sat 5 Dec, \d+(\.\d)? h, htfm \d+(\.\d)? h$/);
  area.focus();
  assert.match(get("[data-pane='1'] .tooltip").textContent!, /^Sat 5 Dec/);
  press(area, "ArrowRight");
  assert.strictEqual(document.activeElement, get("[data-key='hover:1:11']"));
  assert.strictEqual(app.querySelectorAll(".tooltip").length, 1);
  assert.strictEqual(app.querySelectorAll("[data-pane='1'] .hover-area[tabindex='0']").length, 1);
});

test("every type of mark, a heatmap's legend and a plot without data are drawn", () => {
  const color: ColorRole = "series-2";
  const marks: Mark[] = [
    { type: "bar", left: 0, bottom: 0, width: 10, height: 40, color, growsTo: "top", isEnd: false, maxThicknessPx: 24 },
    { type: "bar", left: 0, bottom: 40, width: 10, height: 5, color, growsTo: "right", isEnd: true },
    { type: "line", points: [{ x: 0, y: 0 }, { x: 50, y: 25 }], color },
    { type: "interval", x: 5, low: 0, center: 10, high: 20, hasLowCap: false, color },
    { type: "box", x: 5, width: 4, whiskerLow: 1, boxLow: 2, median: 3, boxHigh: 4, whiskerHigh: 5, color },
    { type: "cell", left: 0, bottom: 0, width: 10, height: 10, level: 3, text: "2h" },
    { type: "cell", left: 10, bottom: 0, width: 10, height: 10, text: "" },
    { type: "label", x: 5, y: 5, text: "<b>12 h</b>" },
  ];
  const axis = { title: "Hours", ticks: [{ at: 50, label: "5" }], hasGrid: true, hasNames: false };
  const legend = [{ name: "1–4 h", color: { heatLevel: 3 } }];
  const plot: PlotModel = { title: "All", xAxis: axis, yAxis: axis, marks, legend, hoverAreas: [], caption: "What it means." };
  const tab = model([{ type: "pickTab", tab: "limitUse" }]);
  const { app, get, post } = render({ ...tab, plotTab: { ...tab.plotTab!, plot } });

  assert.strictEqual(app.querySelectorAll(".mark").length, marks.length);
  assert.strictEqual(get(".bar.to-top").style.getPropertyValue("--max-thickness"), "24px");
  assert.ok(!get(".bar.to-top").classList.contains("end"));
  assert.ok(get(".bar.to-right").classList.contains("end"));
  assert.strictEqual(app.querySelector(".curve path")!.getAttribute("d"), "M0 100L50 75");
  assert.strictEqual(app.querySelectorAll(".interval .cap").length, 1);
  assert.strictEqual(get(".box").style.getPropertyValue("--median"), "3%");
  assert.strictEqual(get(".cell.heat-3").textContent, "2h");
  assert.ok(app.querySelector(".cell.heat-none"));
  assert.strictEqual(get(".label").textContent, "<b>12 h</b>");
  assert.ok(app.querySelector(".legend .swatch.heat-3"));
  assert.strictEqual(app.querySelectorAll(".grid-line").length, 2);
  assert.strictEqual(get(".caption").textContent, "What it means.");

  post({ ...tab, plotTab: { ...tab.plotTab!, plot: { ...plot, emptyText: "No jobs." } } });
  assert.strictEqual(get(".plot").textContent, "No jobs.");
});

test("the status line and the placeholder show what the model says", () => {
  const status = render({ ...model(), statusTexts: [{ text: "kcist: down", isError: true }, { text: "kcist since 20 Dec", isError: false }] });
  assert.strictEqual(status.get(".status").children.length, 2);
  assert.strictEqual(status.get(".status .error").textContent, "kcist: down");
  const empty = render({ ...model(), dashboard: undefined, placeholder: { text: "Log in to a cluster", hint: "In the sidebar." } });
  assert.strictEqual(empty.get(".placeholder").textContent, "Log in to a clusterIn the sidebar.");
  assert.strictEqual(empty.app.querySelector(".dashboard"), null);
});
