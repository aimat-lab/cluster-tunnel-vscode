import type { UsageJob } from "./usageJob";

/** The jobs of one cluster, as fetched over time. */
export interface ClusterHistory {
  cluster: string;
  /** Slurm's own name of the cluster, which stays when it is renamed in ctun's config; null when unknown. */
  slurmCluster: string | null;
  /** Real instants (`Date.now()`): since when jobs are complete, and when they were last fetched. */
  coveredSince: number;
  fetchedAt: number;
  /** Finished jobs ever fetched, and the jobs that ran or waited at the last fetch. */
  jobs: UsageJob[];
}

export const MINUTE_MS = 60_000;
/** The 180 days of the first fetch and of a reload. */
export const LONGEST_FETCH_MINUTES = 180 * 24 * 60;
/** Slurm's accounting can list a finished job late, so each fetch goes back this far behind the last one. */
const OVERLAP_MINUTES = 60;

/** How far back to ask for the jobs `stored` does not have yet. */
export function minutesToFetch(stored: ClusterHistory | undefined, now: number): number {
  if (stored === undefined) {
    return LONGEST_FETCH_MINUTES;
  }
  const minutesSinceFetch = Math.ceil((now - lastFetch(stored, now)) / MINUTE_MS);
  return Math.min(minutesSinceFetch + OVERLAP_MINUTES, LONGEST_FETCH_MINUTES);
}

/** Both histories of one cluster as one; where both have a job, and for the active jobs, the later fetch counts. */
export function mergeHistories(one: ClusterHistory, other: ClusterHistory, now: number): ClusterHistory {
  const [older, newer] = lastFetch(one, now) <= lastFetch(other, now) ? [one, other] : [other, one];
  const newerIds = new Set(newer.jobs.map((job) => job.id));
  const isGapless = newer.coveredSince <= lastFetch(older, now);
  return {
    cluster: newer.cluster,
    slurmCluster: newer.slurmCluster ?? older.slurmCluster,
    coveredSince: isGapless ? Math.min(older.coveredSince, newer.coveredSince) : newer.coveredSince,
    fetchedAt: newer.fetchedAt,
    jobs: [...older.jobs.filter((job) => !job.isActive && !newerIds.has(job.id)), ...newer.jobs],
  };
}

/** `history` under the name its cluster has now. */
export function withClusterName(history: ClusterHistory, cluster: string): ClusterHistory {
  return { ...history, cluster, jobs: history.jobs.map((job) => ({ ...job, cluster })) };
}

/** When `history` was fetched; a time in the future comes from a PC clock that was wrong, and counts as long ago. */
function lastFetch({ fetchedAt }: ClusterHistory, now: number): number {
  return fetchedAt > now ? 0 : fetchedAt;
}
