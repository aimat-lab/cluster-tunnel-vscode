import type { ClusterJobs } from "./clusterSummary";
import { summarize } from "./clusterSummary";
import type { ClusterStatus } from "./ctun";
import type { ActiveCounts } from "./jobStates";

export type ClusterState = "live" | "loggingIn" | "loggedOut";

/** What a card shows of a live cluster. */
export interface LiveDetails {
  jobs: string;
  /** Undefined while the jobs are not known; `jobs` says why. */
  jobCounts?: ActiveCounts;
  budget: string;
  /** Share of the session budget used, 0–1; undefined without a limit or a measurement. */
  budgetFraction?: number;
  commands: string;
}

/** One cluster card of the Clusters view. */
export interface ClusterCard {
  name: string;
  tooltip: string;
  state: ClusterState;
  /** Set exactly when `state` is "live". */
  live?: LiveDetails;
}

/** What the Clusters webview renders; it gets nothing else. */
export interface ClustersModel {
  clusters: ClusterCard[];
  /** False until ctun first answered, so no clusters yet means "loading", not "none configured". */
  loaded: boolean;
  error?: string;
}

export interface ClustersModelInput {
  /** In the order the view shows them. */
  statuses: readonly ClusterStatus[];
  loggingIn: ReadonlySet<string>;
  jobsOf: (cluster: string) => ClusterJobs | undefined;
  loaded: boolean;
  error?: string;
}

export function buildClustersModel(input: ClustersModelInput): ClustersModel {
  return {
    clusters: input.statuses.map((status) => clusterCard(status, input)),
    loaded: input.loaded,
    error: input.error,
  };
}

function clusterCard(status: ClusterStatus, input: ClustersModelInput): ClusterCard {
  const card = { name: status.cluster, tooltip: `${status.cluster}\n${status.target}` };
  if (input.loggingIn.has(status.cluster)) {
    return { ...card, state: "loggingIn" };
  }
  if (!status.live) {
    return { ...card, state: "loggedOut" };
  }
  const summary = summarize(status, input.jobsOf(status.cluster));
  return {
    ...card,
    state: "live",
    tooltip: summary.session ? `${card.tooltip}\n${summary.session}` : card.tooltip,
    live: {
      jobs: summary.jobs,
      jobCounts: summary.jobCounts,
      budget: summary.budget,
      budgetFraction: summary.budgetFraction,
      commands: summary.commands,
    },
  };
}
