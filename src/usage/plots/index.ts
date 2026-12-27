import type { PlotModel } from "../plotModel";
import type { PlotId, PlotSettings } from "../plotSettings";
import { hoursPerDay } from "./hoursPerDay";
import { limitUse } from "./limitUse";
import type { PlotInputs } from "./plotInputs";
import { totalHours } from "./totalHours";
import { waitByLimit } from "./waitByLimit";
import { waitBySubmission } from "./waitBySubmission";
import { waitDistribution } from "./waitDistribution";

export type { PlotInputs } from "./plotInputs";

const PLOT_BUILDERS: Record<PlotId, (settings: PlotSettings, inputs: PlotInputs) => PlotModel> = {
  hoursPerDay,
  totalHours,
  waitDistribution,
  waitBySubmission,
  waitByLimit,
  limitUse,
};

/** What the webview draws for one plot with its settings. */
export function buildPlot(settings: PlotSettings, inputs: PlotInputs): PlotModel {
  return PLOT_BUILDERS[settings.plot](settings, inputs);
}
