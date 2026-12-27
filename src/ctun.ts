import { execFile, ExecFileException } from "child_process";
import { ALL_TIME_SINCE } from "./jobsFilters";

/** One row of `ctun status -j`. */
export interface ClusterStatus {
  cluster: string;
  target: string;
  live: boolean;
  session: { session_id: string; start_epoch: number; limit: number | null; unit: string } | null;
  limit: number | null;
  unit: string | null;
  commands: { count: number; last_epoch: number | null };
  /** Absent from older ctun. */
  login?: LoginNeeds;
  used: number | null;
  used_error: string | null;
}

/** What a login to a cluster asks for. */
export interface LoginNeeds {
  requires_otp: boolean;
  requires_password: boolean;
  budget_unit: string;
  /** The configured budget of a session; null is no limit. */
  session_limit: number | null;
}

/** The record ctun keeps on the cluster for a job; `ctun jobs edit` changes its project and note, never its facts. */
export interface JobRecord {
  schema_version: number;
  slurm_cluster: string | null;
  job_id: string;
  job_name: string | null;
  project: string | null;
  note: string | null;
  /** True once a human confirmed the current note; absent from older ctun. */
  note_confirmed?: boolean;
  /** ISO 8601, UTC; null in a record `ctun jobs edit` created, which has no facts. */
  submitted_at: string | null;
  submitted_from: string | null;
  /** Each fact is null when ctun could not read it; empty in a record without facts. */
  code: {
    workdir?: string | null;
    commit?: string | null;
    branch?: string | null;
    pushed?: boolean | null;
    uncommitted?: string[] | null;
  };
  command: string[];
  /** One entry per `ctun jobs edit`, oldest first; absent from older ctun. */
  changes?: RecordChange[];
}

/** One `ctun jobs edit` of a record: when, from which machine, and each changed field as `[old, new]`. */
export interface RecordChange {
  at: string;
  from: string;
  project?: [string | null, string | null];
  note?: [string | null, string | null];
  note_confirmed?: [boolean | null, boolean];
}

/** What `ctun jobs edit` changes; an empty string clears the project or note. */
export interface JobEdit {
  project?: string;
  note?: string;
  confirmNote?: boolean;
}

/** The oldest ctun with `jobs list`, `jobs edit` and `projects`: the fork's next release, after upstream's 0.8.0. */
export const MINIMUM_CTUN_VERSION = "0.9.0";

/** One job of `ctun jobs list --json`; every Slurm field is a string as Slurm prints it. */
export interface Job {
  source: "active" | "done";
  jobid: string;
  state: string;
  elapsed: string;
  timelimit: string;
  partition: string;
  nodes: string;
  /** Start time; for a pending job Slurm's estimate, or `N/A` while it has none. Absent from older ctun. */
  start?: string;
  /** These five are "" when unknown and absent from ctun older than 0.12; times are as `start`. */
  submit?: string;
  /** When the job could have started: after its dependencies and its `--begin` time. */
  eligible?: string;
  /** "" for an active job. */
  end?: string;
  cpus?: string;
  gpus?: string;
  name: string;
  /** Present when ctun keeps job records for the cluster; null when this job has none. */
  record?: JobRecord | null;
}

/** One cluster's entry in `ctun jobs list --json`. */
export interface ClusterJobsEntry {
  cluster: string;
  /** Slurm's ClusterName, which jobs see as `SLURM_CLUSTER_NAME`; absent from older ctun, null when unknown. */
  slurm_cluster?: string | null;
  live: boolean;
  error: string | null;
  jobs: Job[];
  /** Records of the window whose job squeue/sacct no longer list. */
  records_without_job?: JobRecord[];
  records_error?: string | null;
  /** Why finished jobs are missing; absent from ctun older than 0.12. */
  accounting_error?: string | null;
}

/** The whole output of `ctun jobs list --json`. */
export interface JobsReport {
  /** Null for the jobs of one project, which have no window. */
  since_minutes: number | null;
  clusters: ClusterJobsEntry[];
}

/** The output of `ctun projects list --json`: every project in each live cluster's job records. */
export interface ProjectsReport {
  clusters: {
    cluster: string;
    live: boolean;
    /** False for a cluster configured without records; ctun skips it. */
    job_records: boolean;
    error: string | null;
    /** Sorted by name; jobs without a project are not counted. */
    projects: { project: string; jobs: number }[];
  }[];
}

/** The output of `ctun projects rename --json`: the jobs whose project each live cluster renamed. */
export interface ProjectRenameReport {
  clusters: {
    cluster: string;
    live: boolean;
    /** False for a cluster configured without records; ctun skips it. */
    job_records: boolean;
    error: string | null;
    renamed: string[];
  }[];
}

/** One command of `ctun -t X logs --json`. */
export interface LoggedCommand {
  epoch: number;
  command: string[];
  /** The jobs the command submitted; absent when it submitted none, and from older ctun. */
  job_ids?: string[];
}

/** The output of `ctun -t X logs --json`: the commands sent this session, oldest first. */
export interface CommandLog {
  cluster: string;
  commands: LoggedCommand[];
}

/** The parts of `ctun -t X info --json` the extension uses. */
interface ClusterInfo {
  requires_otp: boolean;
  requires_password: boolean;
  budget: { unit: string; session_limit: number | null };
}

export type CtunErrorKind =
  | "login_required"
  | "budget_exhausted"
  | "budget_guard_error"
  | "note_reference_invalid"
  | "wsl_setup_needed"
  | "timeout"
  | "not_found"
  | "malformed_json"
  | "failed";

/** ctun's own exit codes (`cluster_tunnel.constants.ExitCode`). */
const EXIT_CODE_KINDS: Record<number, CtunErrorKind> = {
  10: "login_required",
  11: "budget_exhausted",
  12: "budget_guard_error",
  13: "note_reference_invalid",
  15: "wsl_setup_needed",
};

export class CtunError extends Error {
  constructor(
    readonly kind: CtunErrorKind,
    message: string,
    readonly stderr = "",
  ) {
    super(message);
    this.name = "CtunError";
  }
}

export const DEFAULT_TIMEOUT_MS = 60_000;
/** `jobs edit` and `projects rename` read, check and write each job's record over SSH: a few round trips per job. */
const EDIT_TIMEOUT_PER_JOB_MS = 10_000;
/** ctun stops reading a cluster's job list after 120 s, and then its job records after another 120 s. */
const LONG_JOB_LIST_TIMEOUT_MS = 2 * 120_000;

/** Node stops a program whose output passes its limit, by default 1 MiB: about 900 jobs. */
const MAX_OUTPUT_BYTES = 64 * 1024 * 1024;

export interface RunOptions {
  timeoutMs?: number;
  /** Written to ctun's stdin: the only way a secret may reach ctun. */
  input?: string;
}

/**
 * Runs the ctun CLI and parses its JSON output.
 *
 * `launcher` is the command line that starts ctun, e.g. `["ctun"]`. Arguments go
 * to ctun as argv without a shell; secrets go only through `RunOptions.input`.
 */
export class Ctun {
  constructor(
    private readonly launcher: readonly string[],
    private readonly timeoutMs = DEFAULT_TIMEOUT_MS,
  ) {}

  /**
   * Every cluster's status. ctun measures budget `used` only for one targeted
   * cluster, so pass `cluster` to get it (one remote probe).
   */
  status(cluster?: string): Promise<ClusterStatus[]> {
    return this.json<ClusterStatus[]>([...target(cluster), "status", "--json"]);
  }

  /** `since` is a ctun duration such as `24h`; `0` skips finished jobs. */
  jobs(since: string): Promise<JobsReport> {
    return this.json<JobsReport>(["jobs", "list", "--json", "--since", since]);
  }

  /** The jobs of `cluster` alone, with those finished in the last `sinceMinutes`, which may be months. */
  clusterJobs(cluster: string, sinceMinutes: number): Promise<JobsReport> {
    const timeoutMs = this.timeoutMs + LONG_JOB_LIST_TIMEOUT_MS;
    return this.json<JobsReport>([...target(cluster), "jobs", "list", "--json", "--since", `${sinceMinutes}m`], { timeoutMs });
  }

  /** Every job of `project` and of those nested in it, however old; from a ctun older than 0.12 every job of all time. */
  async projectJobs(project: string): Promise<JobsReport> {
    try {
      return await this.json<JobsReport>(["jobs", "list", "--json", `--project=${project}`]);
    } catch (error) {
      if (error instanceof CtunError && error.stderr.includes("No such option")) {
        return this.jobs(ALL_TIME_SINCE);
      }
      throw error;
    }
  }

  /** Every project in the job records of each live cluster, however old; reads every record. */
  projects(): Promise<ProjectsReport> {
    return this.json<ProjectsReport>(["projects", "list", "--json"]);
  }

  /** Gives the jobs `jobIds` of `cluster` the same edit in their records on the cluster; returns the records after it. */
  editJobs(cluster: string, jobIds: readonly string[], edit: JobEdit): Promise<JobRecord[]> {
    const options = [
      ...(edit.project === undefined ? [] : [`--project=${edit.project}`]),
      ...(edit.note === undefined ? [] : [`--note=${edit.note}`]),
      ...(edit.confirmNote ? ["--confirm-note"] : []),
    ];
    const timeoutMs = this.timeoutMs + jobIds.length * EDIT_TIMEOUT_PER_JOB_MS;
    return this.json<JobRecord[]>([...target(cluster), "jobs", "edit", ...jobIds, ...options], { timeoutMs });
  }

  /** Renames `project`, with the projects nested in it, in the records of its `jobCount` jobs on every live cluster. */
  renameProject(project: string, renamed: string, jobCount: number): Promise<ProjectRenameReport> {
    const timeoutMs = this.timeoutMs + jobCount * EDIT_TIMEOUT_PER_JOB_MS;
    return this.json<ProjectRenameReport>(["projects", "rename", "--json", "--", project, renamed], { timeoutMs });
  }

  /** The commands sent to `cluster` this session; a local file read, no SSH. */
  logs(cluster: string): Promise<CommandLog> {
    return this.json<CommandLog>([...target(cluster), "logs", "--json"]);
  }

  /** ctun's version, e.g. `0.5.0`. */
  async version(): Promise<string> {
    return (await this.run(["--version"])).trim();
  }

  async loginNeeds(cluster: string): Promise<LoginNeeds> {
    const { requires_otp, requires_password, budget } = await this.json<ClusterInfo>([...target(cluster), "info", "--json"]);
    return { requires_otp, requires_password, budget_unit: budget.unit, session_limit: budget.session_limit };
  }

  /** Runs ctun with `args` and returns its stdout; throws a `CtunError` on failure. */
  run(args: readonly string[], options: RunOptions = {}): Promise<string> {
    const [file, ...launcherArgs] = this.launcher;
    const timeoutMs = options.timeoutMs ?? this.timeoutMs;
    return new Promise((resolve, reject) => {
      const child = execFile(
        file,
        [...launcherArgs, ...args],
        { encoding: "utf8", timeout: timeoutMs, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true },
        (error, stdout, stderr) => {
          if (!error) {
            resolve(stdout);
            return;
          }
          reject(toCtunError(error, args, timeoutMs, stderr));
        },
      );
      child.stdin?.end(options.input ?? "");
    });
  }

  private async json<T>(args: readonly string[], options: RunOptions = {}): Promise<T> {
    const stdout = await this.run(args, options);
    try {
      return JSON.parse(stdout) as T;
    } catch {
      throw new CtunError("malformed_json", `ctun ${args.join(" ")} printed no valid JSON`, stdout);
    }
  }
}

function target(cluster: string | undefined): string[] {
  return cluster === undefined ? [] : ["-t", cluster];
}

function toCtunError(
  error: ExecFileException,
  args: readonly string[],
  timeoutMs: number,
  stderr: string,
): CtunError {
  const command = `ctun ${args.join(" ")}`;
  if (error.code === "ENOENT") {
    return new CtunError("not_found", "ctun not found; set ctun.path", stderr);
  }
  if (error.killed) {
    return new CtunError("timeout", `${command} timed out after ${timeoutMs / 1000} s`, stderr);
  }
  const kind = (typeof error.code === "number" && EXIT_CODE_KINDS[error.code]) || "failed";
  return new CtunError(kind, `${command} failed (exit ${error.code ?? "?"}): ${stderr.trim()}`, stderr);
}
