import * as vscode from "vscode";
import type { ClusterData } from "../clusterData";
import type { ClusterJobsEntry, Ctun } from "../ctun";
import { UNASSIGNED } from "../jobsTable";
import { isInProject, normalizeProject, renamedProject } from "../projectTree";
import {
  ClusterHistory,
  LONGEST_FETCH_MINUTES,
  mergeHistories,
  MINUTE_MS,
  minutesToFetch,
  withClusterName,
} from "./clusterHistory";
import { JobHistoryFiles } from "./jobHistoryFile";
import { toUsageJob, UsageJob } from "./usageJob";

export type { ClusterHistory } from "./clusterHistory";

export interface ClusterHistoryState {
  cluster: string;
  isLive: boolean;
  isLoading: boolean;
  /** Why the last fetch failed. */
  error?: string;
  /** True when ctun is too old to say when jobs were submitted. */
  needsNewerCtun: boolean;
  history?: ClusterHistory;
}

type FetchState = Pick<ClusterHistoryState, "isLoading" | "error" | "needsNewerCtun">;
type ProjectEdit = (job: UsageJob) => UsageJob;

const NOT_FETCHED: FetchState = { isLoading: false, needsNewerCtun: false };

/**
 * Every cluster's jobs of the last months, for the Cluster usage window. They are
 * kept on this PC, so they show while a tunnel is down and after the cluster
 * deleted them, and an update asks only for the new ones.
 */
export class JobHistory implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private readonly files: JobHistoryFiles;
  /** Read when first needed, so windows that never show the usage don't pay for it. */
  private loadedHistories: Map<string, ClusterHistory> | undefined;
  private readonly fetches = new Map<string, FetchState>();
  /** Per cluster, the edits made since its last fetch began: the answer may still lack them. */
  private readonly editsSinceFetch = new Map<string, ProjectEdit[]>();
  private readonly runningFetches = new Map<string, Promise<void>>();

  constructor(
    private readonly ctun: () => Ctun,
    private readonly data: ClusterData,
    folder: string,
  ) {
    this.files = new JobHistoryFiles(folder);
  }

  /** Every configured cluster, then those that only have a history. */
  get clusters(): readonly ClusterHistoryState[] {
    const names = new Set([...this.data.statuses.map((status) => status.cluster), ...this.histories.keys()]);
    const live = this.liveClusters();
    return [...names].map((cluster) => ({
      cluster,
      isLive: live.includes(cluster),
      ...this.fetchState(cluster),
      history: this.histories.get(cluster),
    }));
  }

  /**
   * Fetches the new jobs of every live cluster, and joins the fetches that run already.
   * After an answer of a too old ctun only `reload` asks again: with nothing stored, each try costs the longest window.
   */
  async update(): Promise<void> {
    const clusters = this.liveClusters().filter((cluster) => !this.fetchState(cluster).needsNewerCtun);
    await Promise.all(
      clusters.map((cluster) => this.fetchOrJoin(cluster, minutesToFetch(this.files.read(cluster), Date.now()))),
    );
  }

  /** Fetches the longest window again, e.g. for projects changed on another machine; each cluster's running fetch ends first. */
  async reload(): Promise<void> {
    const reloadCluster = async (cluster: string) => {
      await this.runningFetches.get(cluster);
      await this.fetchOrJoin(cluster, LONGEST_FETCH_MINUTES);
    };
    await Promise.all(this.liveClusters().map(reloadCluster));
  }

  /** Follows an edit of the jobs' records; `project` is "" or `UNASSIGNED` for none. */
  async setProject(cluster: string, jobIds: readonly string[], project: string): Promise<void> {
    const edited = new Set(jobIds);
    const newProject = normalizeProject(project) || UNASSIGNED;
    this.editProjects(cluster, (job) => (edited.has(job.id) ? { ...job, project: newProject } : job));
  }

  /** Follows a rename in the cluster's records, which moves the projects nested in `project` along. */
  async renameProject(cluster: string, project: string, renamed: string): Promise<void> {
    // Like ctun: after `htfm` to `htfm/old`, a job in `htfm/old` was renamed already.
    const wasRenamed = (job: UsageJob) => isInProject(renamed, project) && isInProject(job.project, renamed);
    this.editProjects(cluster, (job) =>
      wasRenamed(job) ? job : { ...job, project: renamedProject(job.project, project, renamed) ?? job.project },
    );
  }

  dispose(): void {
    this.changed.dispose();
  }

  private get histories(): Map<string, ClusterHistory> {
    this.loadedHistories ??= new Map(this.files.readAll().map((history) => [history.cluster, history]));
    return this.loadedHistories;
  }

  private liveClusters(): string[] {
    return this.data.statuses.filter((status) => status.live).map((status) => status.cluster);
  }

  private fetchState(cluster: string): FetchState {
    return this.fetches.get(cluster) ?? NOT_FETCHED;
  }

  private setFetchState(cluster: string, state: FetchState): void {
    this.fetches.set(cluster, state);
    this.changed.fire();
  }

  /** Fetches a cluster; while one of its fetches runs, waits for that one instead. */
  private fetchOrJoin(cluster: string, sinceMinutes: number): Promise<void> {
    const fetch =
      this.runningFetches.get(cluster) ??
      this.fetchCluster(cluster, sinceMinutes).finally(() => this.runningFetches.delete(cluster));
    this.runningFetches.set(cluster, fetch);
    return fetch;
  }

  /** Never rejects: a failure goes into the cluster's state. */
  private async fetchCluster(cluster: string, sinceMinutes: number): Promise<void> {
    // The time before ctun lists the jobs: one that ends meanwhile belongs to the next fetch.
    const fetchedAt = Date.now();
    const coveredSince = fetchedAt - sinceMinutes * MINUTE_MS;
    const edits: ProjectEdit[] = [];
    this.editsSinceFetch.set(cluster, edits);
    this.setFetchState(cluster, { ...this.fetchState(cluster), isLoading: true });
    try {
      const { live, jobs: listed, slurm_cluster: slurmCluster = null } = await this.listJobs(cluster, sinceMinutes);
      const needsNewerCtun = listed.some((job) => job.submit === undefined);
      if (live && !needsNewerCtun) {
        const jobs = listed.map((job) => edits.reduce((edited, edit) => edit(edited), toUsageJob(cluster, job)));
        this.add({ cluster, slurmCluster, coveredSince, fetchedAt, jobs });
      }
      this.setFetchState(cluster, { isLoading: false, needsNewerCtun });
    } catch (error) {
      this.setFetchState(cluster, { isLoading: false, needsNewerCtun: false, error: (error as Error).message });
    }
  }

  /** Throws also if finished jobs are missing, or the records, without which all jobs would look unassigned. */
  private async listJobs(cluster: string, sinceMinutes: number): Promise<ClusterJobsEntry> {
    const report = await this.ctun().clusterJobs(cluster, sinceMinutes);
    const [entry] = report.clusters;
    const problem = entry.error ?? entry.accounting_error ?? entry.records_error;
    if (problem) {
      throw new Error(problem);
    }
    return entry;
  }

  private add(fetched: ClusterHistory): void {
    // Read again: another window or an edit may have written it during the fetch.
    const stored = this.files.read(fetched.cluster) ?? this.historyBeforeRename(fetched);
    if (stored === undefined) {
      this.store(fetched);
      return;
    }
    this.histories.delete(stored.cluster);
    this.store(mergeHistories(withClusterName(stored, fetched.cluster), fetched, Date.now()));
    if (stored.cluster !== fetched.cluster) {
      this.files.delete(stored.cluster);
    }
  }

  /** The history of the same Slurm cluster under a name that ctun's config no longer has. */
  private historyBeforeRename({ slurmCluster }: ClusterHistory): ClusterHistory | undefined {
    if (slurmCluster === null) {
      return undefined;
    }
    const configured = this.data.statuses.map((status) => status.cluster);
    return this.files
      .readAll()
      .find((stored) => stored.slurmCluster === slurmCluster && !configured.includes(stored.cluster));
  }

  private editProjects(cluster: string, edit: ProjectEdit): void {
    this.editsSinceFetch.get(cluster)?.push(edit);
    const stored = this.files.read(cluster);
    if (stored === undefined) {
      return;
    }
    try {
      this.store({ ...stored, jobs: stored.jobs.map(edit) });
      this.changed.fire();
    } catch (error) {
      // The cluster has the edit already, so the caller must not fail.
      this.setFetchState(cluster, { ...this.fetchState(cluster), error: (error as Error).message });
    }
  }

  /** Shows `history` even if its file can't be written. */
  private store(history: ClusterHistory): void {
    this.histories.set(history.cluster, history);
    this.files.write(history);
  }
}
