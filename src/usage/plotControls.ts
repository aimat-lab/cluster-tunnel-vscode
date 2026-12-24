import { LIMIT_BOUNDS_HINT, LIMIT_BOUNDS_PATTERN } from "./limitGroups";
import { PlotId, PLOTS, PlotSettings, SPLITS, STATISTICS, SUBMISSION_AXES, UNITS } from "./plotSettings";

/** One entry of a select. */
export interface Choice {
  value: string;
  label: string;
}

/** How a setting is changed: a select, or a text that must match `pattern`. */
export type Field = { label: string } & ({ choices: readonly Choice[] } | { pattern: string; hint: string });

export type SettingId = keyof PlotSettings;
/** The settings that only some plots use. */
type OptionId = "splitBy" | "unit" | "submissionAxis" | "statistic" | "limitBounds";

export const PLOT_CHOICES: readonly Choice[] = choices(PLOTS);

export const PLOT_OPTIONS: Record<OptionId, Field> = {
  splitBy: { label: "Split by", choices: choices(SPLITS) },
  unit: { label: "Unit", choices: choices(UNITS) },
  submissionAxis: { label: "X axis", choices: choices(SUBMISSION_AXES) },
  statistic: { label: "Show", choices: choices(STATISTICS) },
  limitBounds: { label: "Limits (h)", pattern: LIMIT_BOUNDS_PATTERN, hint: LIMIT_BOUNDS_HINT },
};

/** The options each plot uses, in the order of their controls. */
export const OPTIONS_OF_PLOT: Record<PlotId, readonly OptionId[]> = {
  hoursPerDay: ["splitBy", "unit"],
  totalHours: ["splitBy", "unit"],
  waitDistribution: [],
  waitBySubmission: ["submissionAxis", "statistic"],
  waitByLimit: ["limitBounds"],
  limitUse: [],
};

/** True when both draw the same plot; options the plot does not use may differ. */
export function isSamePlot(a: PlotSettings, b: PlotSettings): boolean {
  const compared: SettingId[] = ["plot", "cluster", "project", ...OPTIONS_OF_PLOT[a.plot]];
  return compared.every((setting) => a[setting] === b[setting]);
}

function choices(all: readonly { id: string; label: string }[]): Choice[] {
  return all.map(({ id, label }) => ({ value: id, label }));
}
