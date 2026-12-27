import type { ClusterStatus, Job, JobRecord, LoggedCommand } from "../../ctun";
import { demoHistory } from "./demoHistory";

/** One invented cluster: its row in `ctun status`, its jobs and the commands sent to it. */
export interface DemoCluster {
  status: ClusterStatus;
  slurmCluster: string;
  jobs: Job[];
  /** Older jobs, which only "Cluster usage" asks for: in the table they would bury `jobs`. */
  history: Job[];
  commands: LoggedCommand[];
}

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;
const LOGGED_IN_HOURS_AGO = 8;
const DEFAULT_LIMIT_HOURS = 8;
const DEFAULT_WAIT_MINUTES = 5;

/** The commits of the invented repository, oldest first. */
export const DEMO_COMMITS = [
  { hash: "9be07d3c51f2a86e4d10b7359ac8e2f64170bd95", subject: "Add the cosine learning-rate schedule" },
  { hash: "c25a81f07e94b3d6825fc01e7ab9643d18e50f7a", subject: "Keep each molecule in one split only" },
  { hash: "71d4e6b92c08fa35e1b7d64c90f2835a7be1064d", subject: "Normalize the targets per dataset" },
  { hash: "4f1c9d27ab03e6581c2d94f07be3a86d15c7e092", subject: "Log the validation loss every epoch" },
];
const [OLD_COMMIT] = DEMO_COMMITS;
const NEW_COMMIT = DEMO_COMMITS[DEMO_COMMITS.length - 1];

/** What the invented jobs differ in; the rest is the same for all of them. */
export interface DemoJob {
  id: string;
  name: string;
  project: string | null;
  note: string;
  state: "RUNNING" | "PENDING" | "COMPLETED" | "FAILED" | "TIMEOUT";
  submittedHoursAgo: number;
  ranMinutes: number;
  /** The old commit without one. */
  commit?: string;
  /** `DEFAULT_WAIT_MINUTES` without it; a running job's wait follows from its other times. */
  waitedMinutes?: number;
  /** `DEFAULT_LIMIT_HOURS` without it. */
  limitHours?: number;
  /** One without it. */
  gpus?: number;
}

interface DemoCommand {
  hoursAgo: number;
  command: string[];
  submitted?: string;
}

/** The clusters every image starts with, their times counted back from `now`. */
export function demoClusters(now: Date): DemoCluster[] {
  return [
    demoCluster(now, "atlas", { limit: 200, used: 61.4 }, ATLAS_JOBS, ATLAS_COMMANDS),
    demoCluster(now, "nimbus", { limit: 100, used: 23.8 }, NIMBUS_JOBS, NIMBUS_COMMANDS),
  ];
}

const ATLAS_JOBS: DemoJob[] = [
  { id: "48237", name: "evaluate", project: "solubility/baseline", note: "Test-set errors of job:48236, starts when it is done", state: "PENDING", submittedHoursAgo: 1.95, ranMinutes: 0, commit: NEW_COMMIT.hash },
  {
    id: "48236",
    name: "train",
    project: "solubility/baseline",
    note: "Rerun of job:48212 with normalized targets and a split without shared molecules. Expect a higher, but honest, validation loss.",
    state: "RUNNING",
    submittedHoursAgo: 2,
    ranMinutes: 96,
    commit: NEW_COMMIT.hash,
  },
  { id: "48212", name: "train", project: "solubility/baseline", note: "Baseline with 4 layers, seed 1", state: "COMPLETED", submittedHoursAgo: 7.5, ranMinutes: 214 },
  { id: "48211", name: "train", project: "solubility/baseline", note: "Baseline with 4 layers, seed 0", state: "COMPLETED", submittedHoursAgo: 11, ranMinutes: 209 },
  { id: "48228", name: "train", project: "solubility/learning-rate", note: "Learning rate 1e-3: the loss diverges", state: "FAILED", submittedHoursAgo: 6.5, ranMinutes: 8 },
  { id: "48231", name: "train", project: null, note: "Learning rate 3e-4, cosine decay", state: "RUNNING", submittedHoursAgo: 5.98, ranMinutes: 161 },
  { id: "48230", name: "train", project: null, note: "Learning rate 1e-4, cosine decay", state: "COMPLETED", submittedHoursAgo: 5.99, ranMinutes: 187 },
  { id: "48229", name: "train", project: null, note: "Learning rate 3e-5, cosine decay", state: "COMPLETED", submittedHoursAgo: 6, ranMinutes: 192 },
];

const ATLAS_COMMANDS: DemoCommand[] = [
  { hoursAgo: 7.52, command: ["git", "-C", "molecules", "pull"] },
  { hoursAgo: 7.5, command: ["sbatch", "scripts/train.sh", "--seed", "1"], submitted: "48212" },
  { hoursAgo: 6.5, command: ["sbatch", "scripts/train.sh", "--lr", "1e-3"], submitted: "48228" },
  { hoursAgo: 6.02, command: ["tail", "-n", "20", "runs/48228/slurm.out"] },
  { hoursAgo: 6, command: ["sbatch", "scripts/train.sh", "--lr", "3e-5"], submitted: "48229" },
  { hoursAgo: 5.99, command: ["sbatch", "scripts/train.sh", "--lr", "1e-4"], submitted: "48230" },
  { hoursAgo: 5.98, command: ["sbatch", "scripts/train.sh", "--lr", "3e-4"], submitted: "48231" },
  { hoursAgo: 2.02, command: ["git", "-C", "molecules", "pull"] },
  { hoursAgo: 2, command: ["sbatch", "scripts/train.sh", "--normalize"], submitted: "48236" },
  { hoursAgo: 1.95, command: ["sbatch", "--dependency=afterok:48236", "scripts/evaluate.sh"], submitted: "48237" },
];

const NIMBUS_JOBS: DemoJob[] = [
  { id: "9054", name: "relax", project: "crystals", note: "Relaxation of the 120 best candidates", state: "PENDING", submittedHoursAgo: 1, ranMinutes: 0 },
  { id: "9051", name: "screen", project: "crystals", note: "Screening of 5,000 generated structures", state: "COMPLETED", submittedHoursAgo: 9, ranMinutes: 322 },
  { id: "9047", name: "screen", project: "crystals", note: "Test run on 50 structures", state: "COMPLETED", submittedHoursAgo: 13, ranMinutes: 6 },
];

const NIMBUS_COMMANDS: DemoCommand[] = [
  { hoursAgo: 1.02, command: ["head", "runs/9051/ranking.csv"] },
  { hoursAgo: 1, command: ["sbatch", "scripts/relax.sh", "--top", "120"], submitted: "9054" },
];

function demoCluster(
  now: Date,
  cluster: string,
  budget: { limit: number; used: number },
  jobs: DemoJob[],
  demoCommands: DemoCommand[],
): DemoCluster {
  const epochOf = (hoursAgo: number) => Math.floor((now.getTime() - hoursAgo * HOUR_MS) / 1000);
  const startEpoch = epochOf(LOGGED_IN_HOURS_AGO);
  const commands = demoCommands.map(({ hoursAgo, command, submitted }): LoggedCommand => ({
    epoch: epochOf(hoursAgo),
    command,
    ...(submitted === undefined ? {} : { job_ids: [submitted] }),
  }));
  return {
    slurmCluster: cluster,
    status: {
      cluster,
      target: `demo@${cluster}.example.org`,
      live: true,
      session: { session_id: `${cluster}-${startEpoch}`, start_epoch: startEpoch, limit: budget.limit, unit: "gpu-h" },
      limit: budget.limit,
      unit: "gpu-h",
      commands: { count: commands.length, last_epoch: commands[commands.length - 1].epoch },
      login: { requires_otp: true, requires_password: true, budget_unit: "gpu-h", session_limit: budget.limit },
      used: budget.used,
      used_error: null,
    },
    jobs: jobs.map((job) => slurmJob(now, cluster, job)),
    history: demoHistory(cluster).map((job) => slurmJob(now, cluster, job)),
    commands,
  };
}

function slurmJob(now: Date, slurmCluster: string, job: DemoJob): Job {
  const isActive = job.state === "RUNNING" || job.state === "PENDING";
  const submitted = new Date(now.getTime() - job.submittedHoursAgo * HOUR_MS);
  const started = isActive ? new Date(now.getTime() - job.ranMinutes * MINUTE_MS) : new Date(submitted.getTime() + (job.waitedMinutes ?? DEFAULT_WAIT_MINUTES) * MINUTE_MS);
  const ended = new Date(started.getTime() + job.ranMinutes * MINUTE_MS);
  return {
    source: isActive ? "active" : "done",
    jobid: job.id,
    state: job.state,
    elapsed: slurmDuration(job.ranMinutes),
    timelimit: slurmDuration((job.limitHours ?? DEFAULT_LIMIT_HOURS) * 60),
    partition: "gpu",
    nodes: "1",
    start: job.state === "PENDING" ? "N/A" : slurmTime(started),
    submit: slurmTime(submitted),
    eligible: slurmTime(submitted),
    end: isActive ? "" : slurmTime(ended),
    cpus: "8",
    gpus: String(job.gpus ?? 1),
    name: job.name,
    record: jobRecord(slurmCluster, job, submitted),
  };
}

function jobRecord(slurmCluster: string, job: DemoJob, submitted: Date): JobRecord {
  return {
    schema_version: 1,
    slurm_cluster: slurmCluster,
    job_id: job.id,
    job_name: job.name,
    project: job.project,
    note: job.note || null,
    note_confirmed: false,
    submitted_at: submitted.toISOString(),
    submitted_from: "laptop",
    code: { workdir: "/home/demo/molecules", commit: job.commit ?? OLD_COMMIT.hash, branch: "main", pushed: true, uncommitted: [] },
    command: ["sbatch", `scripts/${job.name}.sh`],
    changes: [],
  };
}

/** Slurm prints local time without a zone, e.g. `2026-10-13T16:14:41`. */
function slurmTime(date: Date): string {
  const localAsUtc = new Date(date.getTime() - date.getTimezoneOffset() * MINUTE_MS);
  return localAsUtc.toISOString().slice(0, "2026-10-13T16:14:41".length);
}

/** Hours may pass 24: Slurm takes `48:00:00` like `2-00:00:00`. */
function slurmDuration(minutes: number): string {
  const twoDigits = (value: number) => String(value).padStart(2, "0");
  return `${twoDigits(Math.floor(minutes / 60))}:${twoDigits(minutes % 60)}:00`;
}
