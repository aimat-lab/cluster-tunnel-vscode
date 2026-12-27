import { projectLabel, sortProjects } from "../jobsTable";
import { selfAndAncestors } from "../projectTree";
import { clockText } from "../timeText";
import { DAY_MS, dateText } from "./calendar";
import { seriesColors } from "./colors";
import type { ClusterHistory, ClusterHistoryState } from "./jobHistory";
import { dockPane, PaneTree, placeLines, PlacedPane, placePanes, Rectangle, Side, splitPane, unusedPaneId } from "./paneTree";
import { periodRange, TimeRange } from "./period";
import { Choice, Field, OPTIONS_OF_PLOT, PLOT_CHOICES, PLOT_OPTIONS, SettingId } from "./plotControls";
import type { PlotModel } from "./plotModel";
import { PERIOD_DAYS, PLOTS, PlotSettings } from "./plotSettings";
import { buildPlot, PlotInputs } from "./plots";
import type { TabId } from "./usageLayout";
import { panesWithPlot, shownPlot, toggledOnDashboard, UsageState } from "./usageState";

/** Changes one setting of a plot. */
export type Control = Field & { setting: SettingId; value: string };

export interface PaneModel {
  id: string;
  box: Rectangle;
  canSplitRight: boolean;
  canSplitBelow: boolean;
  /** False for a lone empty pane: closing it would change nothing. */
  canClose: boolean;
  /** Undefined for an empty pane. */
  plot?: PlotModel;
  /** The cluster and project the plot is limited to. */
  scopeText: string;
  /** The controls of the edit panel while it is open. */
  editControls?: Control[];
  /** The plots to pick from, while an empty pane offers them. */
  plotChoices?: readonly Choice[];
  /** Per other pane, by its ID, the sides where this pane has room to dock. */
  dockSides: Record<string, Side[]>;
}

/** In percent of the dashboard, as in `PlacedLine`. */
export interface LineModel {
  direction: "row" | "column";
  at: number;
  lowest: number;
  highest: number;
  box: Rectangle;
}

/** One plot over the whole tab. */
export interface PlotTabModel {
  plot: PlotModel;
  controls: Control[];
  /** The dashboard pane whose plot this is, when it is shown full size. */
  fullSizePane?: string;
  /** What the dashboard button does; `full` when there is no room. */
  dashboardAction: "add" | "remove" | "full";
}

export interface PeriodModel {
  /** The days of the last `n` days, or `CUSTOM_PERIOD`. */
  value: string;
  choices: readonly Choice[];
  /** The days shown, as `YYYY-MM-DD`. */
  firstDay: string;
  lastDay: string;
  earliestDay: string;
  today: string;
}

export interface StatusText {
  text: string;
  isError: boolean;
}

export interface UsageModel {
  tabs: { id: TabId; label: string; isSelected: boolean }[];
  period: PeriodModel;
  isLoading: boolean;
  updatedText: string;
  /** What is special about the data, e.g. a cluster that is down. */
  statusTexts: StatusText[];
  /** Shown in place of the plots while no cluster has a history. */
  placeholder?: { text: string; hint: string };
  dashboard?: { panes: PaneModel[]; lines: LineModel[] };
  plotTab?: PlotTabModel;
}

export interface UsageInputs {
  state: UsageState;
  clusters: readonly ClusterHistoryState[];
  now: Date;
}

export const CUSTOM_PERIOD = "custom";
const PERIOD_CHOICES: readonly Choice[] = [
  ...PERIOD_DAYS.map((days) => ({ value: String(days), label: `Last ${days} days` })),
  { value: CUSTOM_PERIOD, label: "Custom dates" },
];
const TABS: { id: TabId; label: string }[] = [{ id: "dashboard", label: "Dashboard" }, ...PLOTS];
const FIRST_FETCH_TEXT = `Loading ${Math.max(...PERIOD_DAYS)} days of jobs`;
const OLD_CTUN_TEXT = "Cluster usage needs ctun 0.12 or newer";
const UPDATE_CTUN_HINT = "Update ctun, then press Refresh.";
const SIDES: readonly Side[] = ["left", "right", "top", "bottom"];

export function buildUsageModel({ state, clusters, now }: UsageInputs): UsageModel {
  const { layout, fullSizePane } = state;
  const range = periodRange(layout.period, now);
  const histories = clusters.flatMap(({ history }) => history ?? []);
  const settings = shownPlot(state);
  const page: Pick<UsageModel, "tabs" | "period" | "isLoading" | "updatedText"> = {
    tabs: TABS.map((tab) => ({ ...tab, isSelected: tab.id === (settings?.plot ?? "dashboard") })),
    period: periodModel(state, range, histories, now),
    isLoading: clusters.some(({ isLoading }) => isLoading),
    updatedText: updatedText(clusters, now),
  };
  if (histories.length === 0) {
    return { ...page, statusTexts: [], placeholder: placeholder(clusters) };
  }

  const statusTexts = statusTextsOf(clusters, range);
  const jobs = histories.flatMap((history) => history.jobs);
  const inputs: PlotInputs = { jobs, range, colors: seriesColors(jobs, range) };
  const choices: ScopeChoices = {
    clusters: histories.map(({ cluster }) => cluster),
    projects: [...new Set(jobs.map(({ project }) => project))],
  };
  if (!settings) {
    return { ...page, statusTexts, dashboard: dashboardModel(state, inputs, choices) };
  }
  const plotTab: PlotTabModel = {
    plot: buildPlot(settings, inputs),
    controls: controlsOf(settings, choices),
    fullSizePane,
    dashboardAction: dashboardAction(state, settings),
  };
  return { ...page, statusTexts, plotTab };
}

/** The clusters and projects that have jobs. */
interface ScopeChoices {
  clusters: readonly string[];
  projects: readonly string[];
}

function dashboardModel(
  { layout, openPane }: UsageState,
  inputs: PlotInputs,
  choices: ScopeChoices,
): NonNullable<UsageModel["dashboard"]> {
  const tree = layout.dashboard;
  const placedPanes = placePanes(tree);
  return {
    panes: placedPanes.map((placed) => paneModel(tree, placed, placedPanes, placed.pane.id === openPane, inputs, choices)),
    lines: placeLines(tree).map(({ branch, at, lowest, highest, box }) => ({
      direction: branch.direction,
      at,
      lowest,
      highest,
      box,
    })),
  };
}

function paneModel(
  tree: PaneTree,
  { pane, box }: PlacedPane,
  placedPanes: readonly PlacedPane[],
  isOpen: boolean,
  inputs: PlotInputs,
  choices: ScopeChoices,
): PaneModel {
  const { id, settings } = pane;
  const canSplit = (side: Side) => splitPane(tree, id, { id: unusedPaneId(tree) }, side) !== undefined;
  const place = {
    id,
    box,
    canSplitRight: canSplit("right"),
    canSplitBelow: canSplit("bottom"),
    canClose: placedPanes.length > 1 || settings !== undefined,
  };
  if (!settings) {
    return { ...place, scopeText: "", plotChoices: isOpen ? PLOT_CHOICES : undefined, dockSides: {} };
  }
  const plotControl: Control = { setting: "plot", label: "Plot", value: settings.plot, choices: PLOT_CHOICES };
  return {
    ...place,
    plot: buildPlot(settings, inputs),
    scopeText: scopeText(settings),
    editControls: isOpen ? [plotControl, ...controlsOf(settings, choices)] : undefined,
    dockSides: dockSidesOf(tree, id, placedPanes),
  };
}

/** An empty pane has no sides to dock at: a pane dropped anywhere on it fills it. */
function dockSidesOf(tree: PaneTree, id: string, placedPanes: readonly PlacedPane[]): Record<string, Side[]> {
  const targets = placedPanes.map(({ pane }) => pane).filter((pane) => pane.id !== id && pane.settings);
  return Object.fromEntries(
    targets.map((target) => [target.id, SIDES.filter((side) => dockPane(tree, id, target.id, side) !== undefined)]),
  );
}

/** E.g. `haicore · fm-pretrain`. */
function scopeText({ cluster, project }: PlotSettings): string {
  const parts = [cluster, project === undefined ? undefined : projectLabel(project)].filter((part) => part !== undefined);
  return parts.length === 0 ? "all clusters" : parts.join(" · ");
}

function dashboardAction(state: UsageState, settings: PlotSettings): PlotTabModel["dashboardAction"] {
  if (panesWithPlot(state.layout.dashboard, settings).length > 0) {
    return "remove";
  }
  return toggledOnDashboard(state) ? "add" : "full";
}

/** The controls of a plot: its options, then its cluster and project. */
function controlsOf(settings: PlotSettings, { clusters, projects }: ScopeChoices): Control[] {
  const { cluster = "", project = "" } = settings;
  const parentsToo = projects.flatMap(selfAndAncestors);
  return [
    ...OPTIONS_OF_PLOT[settings.plot].map((setting) => ({ setting, value: settings[setting], ...PLOT_OPTIONS[setting] })),
    { setting: "cluster", label: "Cluster", value: cluster, choices: scopeChoices("All clusters", [...clusters].sort(), cluster, String) },
    { setting: "project", label: "Project", value: project, choices: scopeChoices("All projects", sortProjects(parentsToo), project, projectLabel) },
  ];
}

/** Every name once, after an entry for all; the chosen one stays listed even when it has no jobs. */
function scopeChoices(allLabel: string, names: string[], chosen: string, labelOf: (name: string) => string): Choice[] {
  const listed = [...new Set(chosen === "" ? names : [...names, chosen])];
  return [{ value: "", label: allLabel }, ...listed.map((name) => ({ value: name, label: labelOf(name) }))];
}

function periodModel({ layout }: UsageState, range: TimeRange, histories: readonly ClusterHistory[], now: Date): PeriodModel {
  const firstDay = dayText(range.from);
  const historyStarts = histories.map(({ coveredSince }) => dayText(asClusterTime(coveredSince)));
  return {
    value: "days" in layout.period ? String(layout.period.days) : CUSTOM_PERIOD,
    choices: PERIOD_CHOICES,
    firstDay,
    lastDay: dayText(range.to - DAY_MS),
    earliestDay: [firstDay, ...historyStarts].sort()[0],
    today: dayText(asClusterTime(now.getTime())),
  };
}

/** The oldest of the live clusters' fetches, so no cluster looks newer than it is. */
function updatedText(clusters: readonly ClusterHistoryState[], now: Date): string {
  const fetches = clusters.flatMap(({ isLive, history }) => (isLive && history ? [history.fetchedAt] : []));
  return fetches.length === 0 ? "" : `updated ${clockText(new Date(Math.min(...fetches)), now)}`;
}

function placeholder(clusters: readonly ClusterHistoryState[]): UsageModel["placeholder"] {
  const live = clusters.filter(({ isLive }) => isLive);
  if (live.length === 0) {
    return { text: "Log in to a cluster to see its usage", hint: "Log in from the Clusters view in the sidebar." };
  }
  if (live.some(({ needsNewerCtun }) => needsNewerCtun)) {
    return { text: OLD_CTUN_TEXT, hint: UPDATE_CTUN_HINT };
  }
  const failed = live.filter(({ error }) => error !== undefined);
  if (failed.length === live.length) {
    return { text: "The jobs could not be loaded", hint: failed.map(({ cluster, error }) => `${cluster}: ${error}`).join(" · ") };
  }
  return { text: `${FIRST_FETCH_TEXT}…`, hint: "Later updates ask only for the new jobs." };
}

function statusTextsOf(clusters: readonly ClusterHistoryState[], range: TimeRange): StatusText[] {
  const isCtunOld = clusters.some(({ needsNewerCtun }) => needsNewerCtun);
  return [
    ...(isCtunOld ? [{ text: `${OLD_CTUN_TEXT}. ${UPDATE_CTUN_HINT}`, isError: true }] : []),
    ...clusters.flatMap((state) => clusterStatusTexts(state, range)),
  ];
}

function clusterStatusTexts({ cluster, isLive, isLoading, error, history }: ClusterHistoryState, range: TimeRange): StatusText[] {
  const texts: StatusText[] = [];
  if (isLive && error !== undefined) {
    texts.push({ text: `${cluster}: ${error}`, isError: true });
  }
  if (isLive && isLoading && !history) {
    texts.push({ text: `${FIRST_FETCH_TEXT} from ${cluster}…`, isError: false });
  }
  if (history && (!isLive || error !== undefined)) {
    texts.push({ text: `${cluster} as of ${dateAndTimeText(asClusterTime(history.fetchedAt))}`, isError: false });
  }
  if (history && startOfDay(asClusterTime(history.coveredSince)) > range.from) {
    texts.push({ text: `${cluster} since ${dateText(asClusterTime(history.coveredSince))}`, isError: false });
  }
  return texts;
}

/** A real instant in this PC's local time, as the jobs' times count: see `UsageJob`. */
function asClusterTime(instant: number): number {
  const date = new Date(instant);
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), date.getHours(), date.getMinutes());
}

function startOfDay(time: number): number {
  return time - (time % DAY_MS);
}

/** `YYYY-MM-DD`. */
function dayText(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/** E.g. `22 Dec, 14:10`. */
function dateAndTimeText(time: number): string {
  return `${dateText(time)}, ${new Date(time).toISOString().slice(11, 16)}`;
}
