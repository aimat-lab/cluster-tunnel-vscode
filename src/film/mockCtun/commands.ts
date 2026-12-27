import { parseArgs } from "util";
import type { ClusterJobsEntry, ClusterStatus, Job, JobRecord, JobsReport, ProjectsReport } from "../../ctun";
import { isInProject } from "../../projectTree";
import type { ClusterFiles } from "./clusterFiles";
import { DEMO_COMMITS, DemoCluster } from "./demoClusters";

const MOCK_VERSION = "0.12.0";
/** Long enough to see that the login runs. */
const LOGIN_MS = 1500;

/** Answers one ctun call with what the real CLI would print; throws for a command no clip needs yet. */
export function runCommand(args: string[], clusterFiles: ClusterFiles): string {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      target: { type: "string", short: "t" },
      json: { type: "boolean" },
      version: { type: "boolean" },
      since: { type: "string" },
      project: { type: "string" },
      "credentials-stdin": { type: "boolean" },
      verbose: { type: "boolean" },
    },
  });
  if (values.version) {
    return MOCK_VERSION;
  }
  const clusters = values.target === undefined ? clusterFiles.readAll() : [clusterFiles.read(values.target)];
  const [group, action, ...rest] = positionals;
  switch ([group, action].filter(Boolean).join(" ")) {
    case "status":
      return JSON.stringify(statuses(clusters, values.target !== undefined));
    case "jobs list":
      return JSON.stringify(jobsReport(clusters, values.project, values.target !== undefined));
    case "projects list":
      return JSON.stringify(projectsReport(clusters));
    case "jobs edit":
      return JSON.stringify(moveJobs(clusterFiles, clusters[0], rest, values.project ?? ""));
    case "login":
      logIn(clusterFiles, clusters[0]);
      return "";
    case "logs":
      return JSON.stringify({ cluster: clusters[0].status.cluster, commands: clusters[0].commands });
    case "run git":
      return gitLog(rest[rest.length - 1]);
    default:
      throw new Error(`mock ctun has no command: ${args.join(" ")}`);
  }
}

/** Like ctun, measures the budget only for a targeted cluster. */
function statuses(clusters: DemoCluster[], isTargeted: boolean): ClusterStatus[] {
  return clusters.map(({ status }) => {
    if (!status.live) {
      return { ...status, session: null, limit: null, unit: null, used: null, commands: { count: 0, last_epoch: null } };
    }
    return isTargeted ? status : { ...status, used: null };
  });
}

/** Accepts any OTP and password, and starts a new session. */
function logIn(clusterFiles: ClusterFiles, cluster: DemoCluster): void {
  sleep(LOGIN_MS);
  const startEpoch = Math.floor(Date.now() / 1000);
  const { status } = cluster;
  status.live = true;
  status.session = { session_id: `${status.cluster}-${startEpoch}`, start_epoch: startEpoch, limit: status.limit, unit: "gpu-h" };
  status.used = 0;
  status.commands = { count: 0, last_epoch: null };
  clusterFiles.write({ ...cluster, commands: [] });
}

function sleep(milliseconds: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, milliseconds);
}

/**
 * Ignores `--since`: every job of `jobs` is younger than the shortest window an image shows. The
 * extension targets one cluster only to fill "Cluster usage", so only then the history is included.
 */
function jobsReport(clusters: DemoCluster[], project: string | undefined, withHistory: boolean): JobsReport {
  const isWanted = ({ record }: Job) => project === undefined || (!!record?.project && isInProject(record.project, project));
  return {
    since_minutes: null,
    clusters: clusters.map(
      ({ status, slurmCluster, jobs, history }): ClusterJobsEntry => ({
        cluster: status.cluster,
        slurm_cluster: slurmCluster,
        live: status.live,
        error: null,
        jobs: status.live ? [...jobs, ...(withHistory ? history : [])].filter(isWanted) : [],
        records_without_job: [],
        records_error: null,
        accounting_error: null,
      }),
    ),
  };
}

function projectsReport(clusters: DemoCluster[]): ProjectsReport {
  return {
    clusters: clusters.map(({ status, jobs }) => ({
      cluster: status.cluster,
      live: status.live,
      job_records: true,
      error: null,
      projects: status.live ? jobCounts(jobs) : [],
    })),
  };
}

function jobCounts(jobs: Job[]): { project: string; jobs: number }[] {
  const counts = new Map<string, number>();
  for (const { record } of jobs) {
    if (record?.project) {
      counts.set(record.project, (counts.get(record.project) ?? 0) + 1);
    }
  }
  return [...counts].map(([project, count]) => ({ project, jobs: count })).sort((a, b) => a.project.localeCompare(b.project));
}

/** Answers `git log --format=%h%x09%s <from>..<to>`, the only command the extension runs on a cluster. */
function gitLog(range: string): string {
  const [from, to] = range.split("..").map((hash) => DEMO_COMMITS.findIndex((commit) => commit.hash === hash));
  return DEMO_COMMITS.slice(from + 1, to + 1)
    .map(({ hash, subject }) => `${hash.slice(0, 7)}\t${subject}`)
    .join("\n");
}

/** Stores the new project, "" for none, so the next `jobs list` shows it; returns the edited records. */
function moveJobs(clusterFiles: ClusterFiles, cluster: DemoCluster, jobIds: string[], project: string): JobRecord[] {
  const edited: JobRecord[] = [];
  for (const { jobid, record } of cluster.jobs) {
    if (record && jobIds.includes(jobid)) {
      record.project = project || null;
      edited.push(record);
    }
  }
  clusterFiles.write(cluster);
  return edited;
}
