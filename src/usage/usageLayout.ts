import { renamedProject } from "../projectTree";
import { DAY_MS } from "./calendar";
import { normalizeLimitBounds } from "./limitGroups";
import { Branch, fitted, Pane, PaneTree, panesOf, withSettings } from "./paneTree";
import {
  DEFAULT_PERIOD,
  DEFAULT_PLOT_SETTINGS,
  PERIOD_DAYS,
  PlotId,
  PLOTS,
  PlotSettings,
  SPLITS,
  STATISTICS,
  SUBMISSION_AXES,
  UNITS,
  UsagePeriod,
} from "./plotSettings";

export type TabId = "dashboard" | PlotId;

/** What the "Cluster usage" window remembers. */
export interface UsageLayout {
  tab: TabId;
  period: UsagePeriod;
  dashboard: PaneTree;
  /** The settings of each plot's own tab. */
  plotTabs: Record<PlotId, PlotSettings>;
}

/** Far more than a history has; keeps a mistyped year from asking for a plot of a million days. */
const LONGEST_PERIOD_DAYS = 3 * 366;

const DEFAULT_DASHBOARD: Branch = {
  direction: "row",
  parts: [
    { size: 0.56, node: stacked(pane("1", { plot: "hoursPerDay" }), pane("2", { plot: "waitBySubmission" })) },
    { size: 0.44, node: stacked(pane("3", { plot: "waitDistribution" }), pane("4", { plot: "waitByLimit" })) },
  ],
};

export const DEFAULT_USAGE_LAYOUT: UsageLayout = {
  tab: "dashboard",
  period: DEFAULT_PERIOD,
  dashboard: DEFAULT_DASHBOARD,
  plotTabs: normalizePlotTabs(undefined),
};

/** A stored layout made valid: what can't be read gets its default. */
export function normalizeUsageLayout(stored: unknown): UsageLayout {
  const { tab, period, dashboard, plotTabs } = asRecord(stored);
  return {
    tab: isTab(tab) ? tab : DEFAULT_USAGE_LAYOUT.tab,
    period: normalizePeriod(period, DEFAULT_PERIOD),
    dashboard: normalizeDashboard(dashboard),
    plotTabs: normalizePlotTabs(plotTabs),
  };
}

/** `layout` once `project` is renamed: the panes and plot tabs limited to it, or to one nested in it, follow. */
export function layoutAfterRename(layout: UsageLayout, project: string, renamed: string): UsageLayout {
  const follow = (settings: PlotSettings): PlotSettings => {
    const newName = settings.project === undefined ? undefined : renamedProject(settings.project, project, renamed);
    return newName === undefined ? settings : { ...settings, project: newName };
  };
  const plotTabs = Object.fromEntries(Object.entries(layout.plotTabs).map(([plot, settings]) => [plot, follow(settings)]));
  return {
    ...layout,
    dashboard: panesOf(layout.dashboard).reduce(
      (tree, { id, settings }) => (settings ? withSettings(tree, id, follow(settings)) : tree),
      layout.dashboard,
    ),
    plotTabs: plotTabs as UsageLayout["plotTabs"],
  };
}

export function isTab(value: unknown): value is TabId {
  return value === "dashboard" || isIdOf(PLOTS, value);
}

/** `value` as a period, or `fallback` when it is none, e.g. for dates in the wrong order. */
export function normalizePeriod(value: unknown, fallback: UsagePeriod): UsagePeriod {
  const { days, firstDay, lastDay } = asRecord(value);
  const knownDays = PERIOD_DAYS.find((length) => length === days);
  if (knownDays !== undefined) {
    return { days: knownDays };
  }
  if (!isDay(firstDay) || !isDay(lastDay)) {
    return fallback;
  }
  const daysBetween = (Date.parse(lastDay) - Date.parse(firstDay)) / DAY_MS;
  return daysBetween >= 0 && daysBetween < LONGEST_PERIOD_DAYS ? { firstDay, lastDay } : fallback;
}

/** `value` as plot settings; a choice that does not exist becomes that of `fallback`. */
export function normalizeSettings(value: unknown, fallback: PlotSettings): PlotSettings {
  const { plot, splitBy, unit, submissionAxis, statistic, limitBounds, cluster, project } = asRecord(value);
  return {
    plot: isIdOf(PLOTS, plot) ? plot : fallback.plot,
    splitBy: isIdOf(SPLITS, splitBy) ? splitBy : fallback.splitBy,
    unit: isIdOf(UNITS, unit) ? unit : fallback.unit,
    submissionAxis: isIdOf(SUBMISSION_AXES, submissionAxis) ? submissionAxis : fallback.submissionAxis,
    statistic: isIdOf(STATISTICS, statistic) ? statistic : fallback.statistic,
    limitBounds: normalizeLimitBounds(limitBounds, fallback.limitBounds),
    ...(isName(cluster) && { cluster }),
    ...(isName(project) && { project }),
  };
}

function normalizePlotTabs(value: unknown): Record<PlotId, PlotSettings> {
  const stored = asRecord(value);
  const settingsOf = (plot: PlotId) => ({ ...normalizeSettings(stored[plot], DEFAULT_PLOT_SETTINGS), plot });
  return Object.fromEntries(PLOTS.map(({ id }) => [id, settingsOf(id)])) as Record<PlotId, PlotSettings>;
}

/** The stored tree without what can't be read, or the default when nothing is left or its panes don't fit. */
function normalizeDashboard(value: unknown): PaneTree {
  let paneCount = 0;
  const readNode = (stored: unknown): PaneTree | undefined => {
    const { id, settings, direction, parts } = asRecord(stored);
    if (Array.isArray(parts) && (direction === "row" || direction === "column")) {
      return readBranch(direction, parts);
    }
    if (typeof id !== "string") {
      return undefined;
    }
    paneCount += 1;
    const newId = String(paneCount);
    return settings === undefined ? { id: newId } : { id: newId, settings: normalizeSettings(settings, DEFAULT_PLOT_SETTINGS) };
  };
  const readBranch = (direction: Branch["direction"], storedParts: unknown[]): Branch | undefined => {
    const parts = storedParts.flatMap((stored) => {
      const { size, node: storedNode } = asRecord(stored);
      const node = isPositive(size) ? readNode(storedNode) : undefined;
      return isPositive(size) && node ? [{ size, node }] : [];
    });
    const total = parts.reduce((sum, { size }) => sum + size, 0);
    return parts.length === 0 ? undefined : { direction, parts: parts.map(({ size, node }) => ({ size: size / total, node })) };
  };
  const tree = readNode(value);
  return (tree && fitted(tree)) ?? DEFAULT_DASHBOARD;
}

function pane(id: string, chosen: Partial<PlotSettings>): Pane {
  return { id, settings: { ...DEFAULT_PLOT_SETTINGS, ...chosen } };
}

function stacked(above: Pane, below: Pane): Branch {
  return { direction: "column", parts: [above, below].map((node) => ({ size: 0.5, node })) };
}

function asRecord(value: unknown): Record<string, unknown> {
  return (typeof value === "object" && value !== null ? value : {}) as Record<string, unknown>;
}

function isIdOf<Id extends string>(all: readonly { id: Id }[], value: unknown): value is Id {
  return all.some(({ id }) => id === value);
}

function isName(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isPositive(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

/** True for a date that exists, as `YYYY-MM-DD`. */
function isDay(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }
  const time = Date.parse(value);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(value);
}
