/**
 * What the webview draws for one plot. Positions and sizes are percent of the plot
 * area, measured from its left and bottom edge, unless a name ends in `Px`.
 */
export interface PlotModel {
  title: string;
  xAxis: Axis;
  yAxis: Axis;
  marks: Mark[];
  legend: LegendEntry[];
  /** The areas that show a tooltip, which together cover the marks. */
  hoverAreas: HoverArea[];
  /** Defines the statistics shown, under the plot. */
  caption: string;
  /** Why there is nothing to draw; the axes and marks are then not shown. */
  emptyText?: string;
}

export interface Axis {
  title: string;
  ticks: Tick[];
  /** Whether each tick draws a line across the plot area. */
  hasGrid: boolean;
  /** Whether the ticks are names, e.g. projects, which need more room than numbers. */
  hasNames: boolean;
}

export interface Tick {
  at: number;
  label: string;
}

/** A color by its job; `media/usage.css` gives each its value per theme. */
export type ColorRole =
  | `series-${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8}`
  | "unassigned"
  | "other"
  | "completed"
  | "failed"
  | "timed-out"
  | "cancelled"
  | "running";

export type Mark =
  /** A bar in its slot; `maxThicknessPx` keeps it slim and centered across `growsTo`. */
  | {
      type: "bar";
      left: number;
      bottom: number;
      width: number;
      height: number;
      color: ColorRole;
      growsTo: "top" | "right";
      /** False for a segment with another one on its end. */
      isEnd: boolean;
      maxThicknessPx?: number;
    }
  /** A line through the points in order. */
  | { type: "line"; points: { x: number; y: number }[]; color: ColorRole }
  /** A shaded area between `low` and `high`, through the points in order. */
  | { type: "band"; points: { x: number; low: number; high: number }[]; color: ColorRole }
  | { type: "dot"; x: number; y: number; color: ColorRole }
  /** A dot at `center` with a bar from `low` to `high`; `hasLowCap` is false where the bar passes below 0. */
  | { type: "interval"; x: number; low: number; center: number; high: number; hasLowCap: boolean; color: ColorRole }
  /** A heatmap cell; `level` counts from 0, the lowest, to `HEAT_LEVELS - 1`; undefined has too few jobs. */
  | { type: "cell"; left: number; bottom: number; width: number; height: number; level?: number; text: string }
  /** Text that starts just right of the point. */
  | { type: "label"; x: number; y: number; text: string };

export const HEAT_LEVELS = 5;

export interface LegendEntry {
  /** A heatmap's legend names its levels. */
  color: ColorRole | { heatLevel: number };
  name: string;
  /** E.g. `n = 41, median 12 min`. */
  detail?: string;
}

export interface HoverArea {
  left: number;
  bottom: number;
  width: number;
  height: number;
  title: string;
  lines: { color?: ColorRole; name: string; value: string }[];
}
