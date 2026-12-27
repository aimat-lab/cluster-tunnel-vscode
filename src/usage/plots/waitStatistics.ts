import type { StatisticId } from "../plotSettings";
import { waitText } from "../plotText";
import { mean, quantile, standardDeviation } from "../statistics";

/** The fewest jobs for which a mean or median is shown. */
export const FEWEST_JOBS = 3;

export interface WaitInterval {
  low: number;
  center: number;
  high: number;
  /** False where the interval is cut off at 0. */
  hasLowCap: boolean;
}

export interface WaitStatistic {
  name: string;
  /** Says what the point and its bar are. */
  note: string;
  /** Of waits in seconds, shortest first. */
  intervalOf(sorted: readonly number[]): WaitInterval;
  textOf(sorted: readonly number[]): string;
}

export const WAIT_STATISTICS: Record<StatisticId, WaitStatistic> = {
  mean: {
    name: "Mean",
    note: "Point: mean. Bar: ± 1 sample standard deviation (SD); no lower cap where it would pass 0.",
    intervalOf: (sorted) => {
      const center = mean(sorted);
      const deviation = standardDeviation(sorted);
      return {
        low: Math.max(0, center - deviation),
        center,
        high: center + deviation,
        hasLowCap: center >= deviation,
      };
    },
    textOf: (sorted) => `${waitText(mean(sorted))} ± ${waitText(standardDeviation(sorted))}`,
  },
  median: {
    name: "Median",
    note: "Point: median. Bar: 25th to 75th percentile (IQR).",
    intervalOf: (sorted) => ({
      low: quantile(sorted, 0.25),
      center: quantile(sorted, 0.5),
      high: quantile(sorted, 0.75),
      hasLowCap: true,
    }),
    textOf: (sorted) => {
      const [low, median, high] = [0.25, 0.5, 0.75].map((share) => waitText(quantile(sorted, share)));
      return `${median} (${low} to ${high})`;
    },
  },
};
