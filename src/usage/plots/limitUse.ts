import { isInRange, TimeRange } from "../period";
import type { Mark, PlotModel } from "../plotModel";
import type { PlotSettings } from "../plotSettings";
import { captionOf, countText, hoursText, jobsText, leftOutText } from "../plotText";
import type { Series } from "../series";
import { niceTicks, quantile, sum } from "../statistics";
import type { UsageJob } from "../usageJob";
import { hoverColumn } from "./hoverColumns";
import { chosenJobs, emptyPlot, PlotInputs } from "./plotInputs";

const TITLE = "Share of the time limit used";
const BIN_COUNT = 10;
const BIN_WIDTH = 100 / BIN_COUNT;
const LEAST_AXIS_JOBS = 4;
const SHARE_TICKS = [0, 20, 40, 60, 80, 100] as const;
const ENDED_BEFORE: Series = { name: "Ended before the limit", color: "completed" };
const STOPPED: Series = { name: "Stopped by the limit", color: "timed-out" };

interface LimitedRun {
  ranSeconds: number;
  limitSeconds: number;
  wasStopped: boolean;
}

interface Bin {
  endedBefore: number;
  stopped: number;
}

export function limitUse(settings: PlotSettings, { jobs, range }: PlotInputs): PlotModel {
  const finished = chosenJobs(jobs, settings).filter((job) => isFinishedIn(job, range));
  const runs = finished.flatMap(limitedRun);
  if (runs.length === 0) {
    return emptyPlot(TITLE, "No finished job with a time limit started in this period.");
  }

  const bins = binned(runs);
  const { top, ticks } = niceTicks(Math.max(LEAST_AXIS_JOBS, ...bins.map((bin) => bin.endedBefore + bin.stopped)), {
    wholeNumbers: true,
  });
  const ranHours = sum(runs.map(({ ranSeconds }) => ranSeconds)) / 3600;
  const reservedHours = sum(runs.map(({ limitSeconds }) => limitSeconds)) / 3600;
  const stoppedCount = sum(bins.map(({ stopped }) => stopped));
  return {
    title: TITLE,
    xAxis: {
      title: "Run time as a share of the time limit (%)",
      ticks: SHARE_TICKS.map((share) => ({ at: share, label: String(share) })),
      hasGrid: false,
      hasNames: false,
    },
    yAxis: { title: "Number of jobs", ticks, hasGrid: true, hasNames: false },
    marks: bins.flatMap((bin, index) => binBars(bin, index, top)),
    legend: [
      { ...ENDED_BEFORE, detail: `n = ${countText(runs.length - stoppedCount)}` },
      { ...STOPPED, detail: `n = ${countText(stoppedCount)}` },
    ],
    hoverAreas: bins.map(({ endedBefore, stopped }, index) => ({
      ...hoverColumn(index, BIN_COUNT),
      title: `${BIN_WIDTH * index} to ${BIN_WIDTH * (index + 1)}% of the limit`,
      lines: [
        { ...ENDED_BEFORE, value: countText(endedBefore) },
        { ...STOPPED, value: countText(stopped) },
      ],
    })),
    caption: captionOf(
      `n = ${jobsText(runs.length)}, finished and with a time limit.`,
      `Median ${Math.round(100 * medianShare(runs))}%.`,
      `Run time in total: ${hoursText(ranHours)} h of ${hoursText(reservedHours)} h reserved.`,
      leftOutText(finished.length - runs.length, "without a time limit"),
    ),
  };
}

/** Whether the job is over and started within `range`. */
function isFinishedIn(job: UsageJob, range: TimeRange): boolean {
  return !job.isActive && job.startedAt !== undefined && isInRange(job.startedAt, range);
}

/** The job's run and its limit; empty without a limit. */
function limitedRun({ ranSeconds, limitSeconds, state }: UsageJob): LimitedRun[] {
  const hasLimit = limitSeconds !== undefined && limitSeconds > 0;
  return hasLimit ? [{ ranSeconds, limitSeconds, wasStopped: state === "TIMEOUT" }] : [];
}

/** Jobs per tenth of the limit; the last bin also has those that ran over it. */
function binned(runs: readonly LimitedRun[]): Bin[] {
  const bins = Array.from({ length: BIN_COUNT }, (): Bin => ({ endedBefore: 0, stopped: 0 }));
  for (const { ranSeconds, limitSeconds, wasStopped } of runs) {
    const bin = bins[Math.min(BIN_COUNT - 1, Math.floor((BIN_COUNT * ranSeconds) / limitSeconds))];
    bin[wasStopped ? "stopped" : "endedBefore"] += 1;
  }
  return bins;
}

function binBars({ endedBefore, stopped }: Bin, index: number, top: number): Mark[] {
  const place = { type: "bar", left: BIN_WIDTH * index, width: BIN_WIDTH, growsTo: "top" } as const;
  const endedHeight = (100 * endedBefore) / top;
  const bars: Mark[] = [];
  if (endedBefore > 0) {
    bars.push({ ...place, bottom: 0, height: endedHeight, color: ENDED_BEFORE.color, isEnd: stopped === 0 });
  }
  if (stopped > 0) {
    bars.push({ ...place, bottom: endedHeight, height: (100 * stopped) / top, color: STOPPED.color, isEnd: true });
  }
  return bars;
}

function medianShare(runs: readonly LimitedRun[]): number {
  const shares = runs.map(({ ranSeconds, limitSeconds }) => ranSeconds / limitSeconds).sort((a, b) => a - b);
  return quantile(shares, 0.5);
}
