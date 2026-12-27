import type { ClusterStatus, Job } from "./ctun";
import { ActiveCounts, activeCounts } from "./jobStates";

/** The texts the Clusters view shows for a live cluster. */
export interface ClusterSummary {
  session: string | undefined;
  budget: string;
  /** Share of the session limit used, 0–1; undefined without a limit or a measurement. */
  budgetFraction: number | undefined;
  commands: string;
  jobs: string;
  /** Undefined while the jobs are not known. */
  jobCounts: ActiveCounts | undefined;
}

/** The jobs ctun reported for one cluster, or the error it hit fetching them. */
export interface ClusterJobs {
  jobs: Job[];
  error: string | null;
}

export function summarize(status: ClusterStatus, clusterJobs: ClusterJobs | undefined): ClusterSummary {
  const fraction = budgetFraction(status);
  return {
    session: status.session ? `connected since ${formatEpoch(status.session.start_epoch)}` : undefined,
    budget: budgetText(status),
    budgetFraction: fraction,
    commands: `Commands sent this session: ${status.commands.count}`,
    jobs: jobsText(clusterJobs),
    jobCounts: clusterJobs && clusterJobs.error === null ? activeCounts(clusterJobs.jobs) : undefined,
  };
}

function budgetFraction(status: ClusterStatus): number | undefined {
  if (status.limit === null || status.used === null || status.limit <= 0) {
    return undefined;
  }
  return status.used / status.limit;
}

function budgetText(status: ClusterStatus): string {
  const unit = status.unit ?? "units";
  if (status.limit === null) {
    return "no limit";
  }
  if (status.used_error !== null) {
    return `unknown of ${status.limit} ${unit}: ${status.used_error}`;
  }
  if (status.used === null) {
    return `? / ${status.limit} ${unit}`;
  }
  return `${status.used.toFixed(1)} / ${status.limit} ${unit}`;
}

function jobsText(clusterJobs: ClusterJobs | undefined): string {
  if (clusterJobs === undefined) {
    return "loading jobs…";
  }
  if (clusterJobs.error !== null) {
    return `could not list jobs: ${clusterJobs.error}`;
  }
  const { running, queued } = activeCounts(clusterJobs.jobs);
  return `${running} running · ${queued} queued`;
}

function formatEpoch(epochSeconds: number): string {
  return new Date(epochSeconds * 1000).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
