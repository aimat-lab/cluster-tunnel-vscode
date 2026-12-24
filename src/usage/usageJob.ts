import type { Job } from "../ctun";
import { baseState, stateGroup } from "../jobStates";
import { projectOf, slurmDurationSeconds } from "../jobsTable";

/**
 * One job in numbers. Times are `Date.UTC` of the cluster's local time as Slurm
 * prints it, so read them with the `getUTC…` methods; they are not real instants.
 */
export interface UsageJob {
  cluster: string;
  /** Slurm's job ID; an array's task is `123_4`. */
  id: string;
  name: string;
  /** `UNASSIGNED` without one. */
  project: string;
  /** Slurm's base state, e.g. `TIMEOUT`. */
  state: string;
  isActive: boolean;
  submittedAt?: number;
  /** When it could have started: after its dependencies and its `--begin` time. */
  eligibleAt?: number;
  /** Undefined for a job that never started. */
  startedAt?: number;
  /** For a running job, as of the fetch. */
  ranSeconds: number;
  /** Undefined without a time limit. */
  limitSeconds?: number;
  cpus?: number;
  gpus?: number;
}

export function toUsageJob(cluster: string, job: Job): UsageJob {
  const ranSeconds = slurmDurationSeconds(job.elapsed) ?? 0;
  // Slurm also prints a start for a job that never ran: its estimate, or when it was cancelled in the queue.
  const hasStarted = ranSeconds > 0 || stateGroup(job) === "running";
  return {
    cluster,
    id: job.jobid,
    name: job.name,
    project: projectOf(job.record),
    state: baseState(job),
    isActive: job.source === "active",
    submittedAt: printedTime(job.submit),
    eligibleAt: printedTime(job.eligible),
    startedAt: hasStarted ? printedTime(job.start) : undefined,
    ranSeconds,
    limitSeconds: slurmDurationSeconds(job.timelimit),
    cpus: printedCount(job.cpus),
    gpus: printedCount(job.gpus),
  };
}

/** `2026-10-13T14:02:11` as if it were UTC; undefined for `Unknown`, `N/A` and the like. */
function printedTime(text = ""): number | undefined {
  const time = Date.parse(`${text}Z`);
  return Number.isNaN(time) ? undefined : time;
}

function printedCount(text = ""): number | undefined {
  return /^\d+$/.test(text) ? Number(text) : undefined;
}
