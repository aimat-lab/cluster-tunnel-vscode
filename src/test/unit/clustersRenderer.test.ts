import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { buildClustersModel, ClustersModel } from "../../clustersModel";
import { GUARDED_STATUS, JOBS, LOGGED_OUT_STATUS } from "../fixtures/ctunOutput";

const RENDERER = fs.readFileSync(path.resolve(__dirname, "../../../media/clusters.js"), "utf8");

/** Loads the webview script into a DOM, posts `model`, and records what the script sends back. */
function render(model: ClustersModel) {
  const dom = new JSDOM(`<main id="app"></main>`, { runScripts: "outside-only" });
  const sent: unknown[] = [];
  // A JSON round trip moves each message out of the jsdom realm, so deepStrictEqual compares plain objects.
  const postMessage = (message: unknown) => sent.push(JSON.parse(JSON.stringify(message)));
  Object.assign(dom.window, { acquireVsCodeApi: () => ({ postMessage }) });
  dom.window.eval(RENDERER);
  dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data: { type: "model", model } }));
  const app = dom.window.document.getElementById("app")!;
  const card = (cluster: string) => app.querySelector<HTMLElement>(`[data-cluster="${cluster}"]`)!;
  return { window: dom.window, app, sent, card };
}

const KCIST = { ...LOGGED_OUT_STATUS, cluster: "kcist" };
const MODEL = buildClustersModel({
  statuses: [GUARDED_STATUS, LOGGED_OUT_STATUS, KCIST],
  loggingIn: new Set(["kcist"]),
  jobsOf: () => ({ jobs: JOBS, error: null }),
  loaded: true,
});

test("a logged-out cluster gets a Log in button; one logging in gets it disabled", () => {
  const { window, sent, card } = render(MODEL);
  const login = card("bwuni3").querySelector("button")!;
  assert.strictEqual(login.textContent, "Log in");
  const screen = { availLeft: -1920, availTop: 155, availWidth: 1920, availHeight: 1080 };
  Object.defineProperty(window, "screen", { value: screen });
  login.click();
  const monitor = { left: -1920, top: 155, width: 1920, height: 1080 };
  assert.deepStrictEqual(sent.at(-1), { type: "login", cluster: "bwuni3", monitor });
  const waiting = card("kcist").querySelector("button")!;
  assert.deepStrictEqual([waiting.textContent, waiting.disabled], ["Logging in…", true]);
});

test("the button above the clusters opens the usage, and is not there without clusters", () => {
  const { app, sent } = render(MODEL);
  const usage = app.querySelector("button")!;
  assert.strictEqual(usage.textContent, "Cluster usage");
  usage.click();
  assert.deepStrictEqual(sent.at(-1), { type: "showUsage" });
  assert.strictEqual(render({ ...MODEL, clusters: [] }).app.querySelector("button"), null);
});

test("a live cluster shows its job counts, a budget ring that holds the hours, Log out and the commands button", () => {
  const { sent, card } = render(MODEL);
  const haicore = card("haicore");
  assert.strictEqual(haicore.querySelector('[title="2 running · 1 queued"]')!.textContent, "21");
  assert.strictEqual(haicore.querySelector(".budget-hours")!.textContent, "Budget: 18.5 / 50 job-h");
  assert.strictEqual(haicore.querySelector(".ring .used")!.getAttribute("stroke-dasharray"), "37 100");
  const buttons = [...haicore.querySelectorAll("button")];
  buttons.find((button) => button.title === "Log out")!.click();
  buttons.find((button) => button.title === "Commands sent this session: 24")!.click();
  assert.deepStrictEqual(sent.slice(-2), [
    { type: "logout", cluster: "haicore" },
    { type: "showCommands", cluster: "haicore" },
  ]);
});

test("a count of 0 is left out, and without jobs the whole button", () => {
  const jobsButton = (jobs: typeof JOBS) => {
    const model = buildClustersModel({ statuses: [GUARDED_STATUS], loggingIn: new Set(), jobsOf: () => ({ jobs, error: null }), loaded: true });
    return render(model).card("haicore").querySelector<HTMLElement>('[title*="running"]');
  };
  const queuedOnly = jobsButton(JOBS.filter((job) => job.state === "PENDING"))!;
  assert.deepStrictEqual([queuedOnly.title, queuedOnly.textContent], ["0 running · 1 queued", "1"]);
  assert.strictEqual(jobsButton([]), null);
});

test("unknown job counts show as a question mark, with the reason in the tooltip", () => {
  const jobsOf = () => ({ jobs: [], error: "squeue failed" });
  const model = buildClustersModel({ statuses: [GUARDED_STATUS], loggingIn: new Set(), jobsOf, loaded: true });
  const jobs = render(model).card("haicore").querySelector('[title="could not list jobs: squeue failed"]')!;
  assert.strictEqual(jobs.textContent, "?");
});

test("dropping a cluster on the upper half of another moves it before that one", () => {
  const { window, sent, card } = render(MODEL);
  card("kcist").dispatchEvent(new window.MouseEvent("dragstart"));
  const drop = new window.MouseEvent("drop", { clientY: 0, cancelable: true });
  card("haicore").dispatchEvent(drop);
  assert.ok(drop.defaultPrevented);
  assert.deepStrictEqual(sent.at(-1), { type: "move", cluster: "kcist", before: "haicore" });
});

test("a cluster dragged over anything but another card shows the no-drop cursor", () => {
  const { window, app, card } = render(MODEL);
  card("kcist").dispatchEvent(new window.MouseEvent("dragstart"));
  const dataTransfer = { dropEffect: "move" };
  const dragover = Object.assign(new window.Event("dragover", { bubbles: true, cancelable: true }), { dataTransfer });
  app.dispatchEvent(dragover);
  assert.deepStrictEqual([dragover.defaultPrevented, dataTransfer.dropEffect], [true, "none"]);
});

test("Alt+Up and Alt+Down move the focused cluster", () => {
  const { window, sent, card } = render(MODEL);
  const press = (cluster: string, key: string) =>
    card(cluster).dispatchEvent(new window.KeyboardEvent("keydown", { key, altKey: true, cancelable: true }));
  press("bwuni3", "ArrowUp");
  press("haicore", "ArrowDown");
  press("bwuni3", "ArrowDown");
  assert.deepStrictEqual(sent.slice(-3), [
    { type: "move", cluster: "bwuni3", before: "haicore" },
    { type: "move", cluster: "haicore", before: "kcist" },
    { type: "move", cluster: "bwuni3", before: null },
  ]);
});

test("says when there are no clusters, and shows ctun's error", () => {
  const { app } = render({ clusters: [], loaded: true, error: "ctun failed: boom" });
  assert.strictEqual(app.textContent, "ctun failed: boomNo clusters in your ctun config.");
});
