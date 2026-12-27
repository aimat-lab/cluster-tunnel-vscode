import {
  addPlot,
  closePane,
  dockPane,
  evenOut,
  findPane,
  moveLine,
  Pane,
  PaneTree,
  panesOf,
  placeLines,
  Side,
  splitPane,
  swapPanes,
  unusedPaneId,
  withSettings,
} from "./paneTree";
import { isSamePlot, SettingId } from "./plotControls";
import { DEFAULT_PLOT_SETTINGS, PlotSettings } from "./plotSettings";
import { isTab, normalizePeriod, normalizeSettings, TabId, UsageLayout } from "./usageLayout";

/** What the window shows; only the layout is remembered once it closes. */
export interface UsageState {
  layout: UsageLayout;
  /** The pane with its edit panel open, or with the plots to pick from when it is empty. */
  openPane?: string;
  /** The dashboard pane shown on its plot's tab. */
  fullSizePane?: string;
}

/** Where a dragged pane is dropped: the middle trades places, a side docks there. */
export type DropPlace = Side | "middle";

/** The messages of the webview that change what the window shows. */
export type UsageMessage =
  | { type: "pickTab"; tab: TabId }
  | { type: "pickPeriod"; days: number }
  | { type: "pickDates"; firstDay: string; lastDay: string }
  /** Without a pane it changes the plot tab on screen; an empty value is every cluster or project. */
  | { type: "changePlot"; pane?: string; setting: SettingId; value: string }
  | { type: "toggleOnDashboard" }
  | { type: "splitPane"; pane: string; side: "right" | "bottom" }
  | { type: "closePane"; pane: string }
  | { type: "togglePane"; pane: string }
  | { type: "movePane"; pane: string; target: string; place: DropPlace }
  | { type: "showFullSize"; pane: string }
  | { type: "leaveFullSize" }
  /** A line by its index in `placeLines`; `at` is in percent of the dashboard. */
  | { type: "moveLine"; line: number; at: number }
  | { type: "evenOut"; line: number };

/** The state after `message`; the same state when the message fits nothing, e.g. a pane that is gone. */
export function applyMessage(state: UsageState, message: UsageMessage): UsageState {
  const { layout } = state;
  const { dashboard } = layout;
  switch (message.type) {
    case "pickTab":
      return isTab(message.tab) ? { layout: { ...layout, tab: message.tab } } : state;
    case "pickPeriod":
      return withLayout(state, { period: normalizePeriod({ days: message.days }, layout.period) });
    case "pickDates":
      return withLayout(state, { period: normalizePeriod(message, layout.period) });
    case "changePlot":
      return changePlot(state, message.pane, message.setting, message.value);
    case "toggleOnDashboard":
      return withDashboard(state, toggledOnDashboard(state));
    case "splitPane": {
      const added: Pane = { id: unusedPaneId(dashboard) };
      const split = splitPane(dashboard, message.pane, added, message.side);
      return split ? { ...withDashboard(state, split), openPane: added.id } : state;
    }
    case "closePane":
      return { ...withDashboard(state, closePane(dashboard, message.pane)), openPane: undefined };
    case "togglePane":
      return { ...state, openPane: state.openPane === message.pane ? undefined : message.pane };
    case "movePane":
      return withDashboard(
        state,
        message.place === "middle"
          ? swapPanes(dashboard, message.pane, message.target)
          : dockPane(dashboard, message.pane, message.target, message.place),
      );
    case "showFullSize":
      return findPane(dashboard, message.pane)?.settings ? { layout, fullSizePane: message.pane } : state;
    case "leaveFullSize":
      return { layout };
    case "moveLine": {
      const line = placeLines(dashboard).at(message.line);
      return withDashboard(state, line && Number.isFinite(message.at) ? moveLine(dashboard, line, message.at) : undefined);
    }
    case "evenOut": {
      const line = placeLines(dashboard).at(message.line);
      return withDashboard(state, line && evenOut(dashboard, line));
    }
  }
}

/** The settings of the plot tab on screen: those of the pane shown full size, or the tab's own; undefined on the dashboard. */
export function shownPlot({ layout, fullSizePane }: UsageState): PlotSettings | undefined {
  if (fullSizePane !== undefined) {
    return findPane(layout.dashboard, fullSizePane)?.settings;
  }
  return layout.tab === "dashboard" ? undefined : layout.plotTabs[layout.tab];
}

/** The dashboard with the plot on screen added or, when it is there already, removed; undefined when it is full. */
export function toggledOnDashboard(state: UsageState): PaneTree | undefined {
  const { dashboard } = state.layout;
  const settings = shownPlot(state);
  if (!settings) {
    return undefined;
  }
  const same = panesWithPlot(dashboard, settings);
  return same.length > 0 ? same.reduce((tree, pane) => closePane(tree, pane.id), dashboard) : addPlot(dashboard, settings);
}

export function panesWithPlot(dashboard: PaneTree, settings: PlotSettings): Pane[] {
  return panesOf(dashboard).filter((pane) => pane.settings && isSamePlot(pane.settings, settings));
}

function changePlot(state: UsageState, paneId: string | undefined, setting: SettingId, value: string): UsageState {
  const { layout } = state;
  if (paneId === undefined) {
    if (layout.tab === "dashboard") {
      return state;
    }
    const current = layout.plotTabs[layout.tab];
    const changed = { ...normalizeSettings({ ...current, [setting]: value }, current), plot: layout.tab };
    return withLayout(state, { plotTabs: { ...layout.plotTabs, [layout.tab]: changed } });
  }
  const pane = findPane(layout.dashboard, paneId);
  if (!pane) {
    return state;
  }
  const current = pane.settings ?? DEFAULT_PLOT_SETTINGS;
  const changed = normalizeSettings({ ...current, [setting]: value }, current);
  // Picking the plot of an empty pane is done with one click; an edit goes on.
  const openPane = pane.settings ? state.openPane : undefined;
  return { ...withDashboard(state, withSettings(layout.dashboard, paneId, changed)), openPane };
}

function withDashboard(state: UsageState, dashboard: PaneTree | undefined): UsageState {
  return dashboard ? withLayout(state, { dashboard }) : state;
}

function withLayout(state: UsageState, changes: Partial<UsageLayout>): UsageState {
  return { ...state, layout: { ...state.layout, ...changes } };
}
