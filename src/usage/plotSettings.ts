import { DEFAULT_LIMIT_BOUNDS } from "./limitGroups";

/** The plots of the "Cluster usage" window, in the order of its tabs. */
export const PLOTS = [
  { id: "hoursPerDay", label: "Hours per day" },
  { id: "totalHours", label: "Total hours" },
  { id: "waitDistribution", label: "Wait distribution" },
  { id: "waitBySubmission", label: "Wait by submission time" },
  { id: "waitByLimit", label: "Wait by time limit" },
  { id: "limitUse", label: "Time limit use" },
] as const;

/** What the bars of an hours plot are split by. */
export const SPLITS = [
  { id: "project", label: "Project" },
  { id: "cluster", label: "Cluster" },
  { id: "state", label: "Final state" },
] as const;

export const UNITS = [
  { id: "job", label: "Job hours" },
  { id: "gpu", label: "GPU hours" },
  { id: "core", label: "Core hours" },
] as const;

export const SUBMISSION_AXES = [
  { id: "weekday", label: "Weekday" },
  { id: "hour", label: "Time of day" },
  { id: "both", label: "Weekday and time" },
] as const;

export const STATISTICS = [
  { id: "mean", label: "Mean ± SD" },
  { id: "median", label: "Median, IQR" },
] as const;

export type PlotId = (typeof PLOTS)[number]["id"];
export type SplitId = (typeof SPLITS)[number]["id"];
export type UnitId = (typeof UNITS)[number]["id"];
export type SubmissionAxisId = (typeof SUBMISSION_AXES)[number]["id"];
export type StatisticId = (typeof STATISTICS)[number]["id"];

/** What a person chose for one plot; a plot ignores the settings it has no use for. */
export interface PlotSettings {
  plot: PlotId;
  splitBy: SplitId;
  unit: UnitId;
  submissionAxis: SubmissionAxisId;
  statistic: StatisticId;
  /** Normalized by `normalizeLimitBounds`. */
  limitBounds: string;
  /** Undefined is every cluster. */
  cluster?: string;
  /** This project and those nested in it; undefined is every project. */
  project?: string;
}

export const DEFAULT_PLOT_SETTINGS: PlotSettings = {
  plot: "hoursPerDay",
  splitBy: "project",
  unit: "job",
  submissionAxis: "weekday",
  statistic: "mean",
  limitBounds: DEFAULT_LIMIT_BOUNDS,
};

/** The lengths the period select offers, in days. */
export const PERIOD_DAYS = [7, 30, 90, 180] as const;

/** The last `days` days, today included, or two dates as `YYYY-MM-DD`, both included. */
export type UsagePeriod = { days: (typeof PERIOD_DAYS)[number] } | { firstDay: string; lastDay: string };

export const DEFAULT_PERIOD: UsagePeriod = { days: 30 };
