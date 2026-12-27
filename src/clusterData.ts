import * as vscode from "vscode";
import { ClusterStatus, Ctun, CtunError, JobsReport, ProjectsReport } from "./ctun";
import type { ClusterJobs } from "./clusterSummary";
import { CLUSTERS_VIEW_ID } from "./clustersView";
import { ALL_TIME_SINCE, DEFAULT_FILTERS } from "./jobsFilters";
import type { LastDataFile } from "./lastData";
import { withProjectJobs } from "./projectJobs";

/** Data this young is shown as it is when a view comes back into sight; Refresh still reloads it. */
const FRESH_FOR_MS = 15_000;

/**
 * The latest cluster statuses and jobs from ctun, shared by every view.
 *
 * One refresh runs `ctun status -j`, a targeted `status` per live guarded
 * cluster (for its budget use) and one `ctun jobs list --json` over all clusters.
 * `ctun projects list --json` reads every record, and projects rarely change, so
 * it runs only on the first refresh and on `refreshWithProjects`. The jobs of an
 * all-time window are as costly, so they reload only then and on `setSince`. The
 * jobs of the project shown alone, however old, reload only then and on `showProject`.
 *
 * A new window starts with the data of the last refresh, which `lastData` keeps.
 */
export class ClusterData implements vscode.Disposable {
  statuses: ClusterStatus[] = [];
  /** The jobs of the `since` window. */
  windowJobs: JobsReport | undefined;
  /** Every project of all time, for the Projects view. */
  projects: ProjectsReport | undefined;
  /** The error of the last refresh, if it failed as a whole. */
  error: CtunError | undefined;
  updatedAt: Date | undefined;
  /** True while the data is from before this window opened. */
  isFromLastWindow = false;
  /** The finished-jobs window passed to `ctun jobs list --since`. */
  since: string = DEFAULT_FILTERS.since;
  /** Clusters a `ctun login` runs for, or just finished for while their new status is on its way. */
  readonly loggingIn = new Set<string>();

  /** The project shown alone, and its jobs of all time once they are loaded. */
  private project: string | undefined;
  private projectJobs: JobsReport | undefined;

  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private pendingRefresh: Promise<void> | undefined;
  /** Set by `refreshWithProjects`: the next refresh also reloads the projects. */
  private projectsWanted = false;
  /** Set by `refreshWithProjects` and `setSince`: the next refresh also reloads all-time jobs. */
  private jobsWanted = false;

  constructor(
    private readonly ctun: () => Ctun,
    private readonly lastData: LastDataFile,
  ) {}

  /** The jobs of the window and every older one of the project shown alone. */
  get jobs(): JobsReport | undefined {
    return withProjectJobs(this.windowJobs, this.projectJobs);
  }

  /** True until the older jobs of the project shown alone are there, or failed to load. */
  get isLoadingProject(): boolean {
    return this.project !== undefined && this.projectJobs === undefined && this.error === undefined;
  }

  /** Shows the data of the last refresh, if there is any, and refreshes everything behind it, with every job of `project`. */
  async start(project: string | undefined): Promise<void> {
    this.project = project;
    const last = this.lastData.read();
    if (last !== undefined) {
      this.statuses = last.statuses;
      this.windowJobs = last.jobs;
      this.projects = last.projects;
      this.updatedAt = new Date(last.updatedAt);
      this.isFromLastWindow = true;
      this.changed.fire();
    }
    await this.refreshWithProjects();
  }

  /** Refreshes from ctun under a progress bar on the Clusters view; a call during a running refresh joins it. */
  refresh(): Promise<void> {
    this.pendingRefresh ??= this.loadWithProgress().finally(() => {
      this.pendingRefresh = undefined;
    });
    return this.pendingRefresh;
  }

  /** Refreshes the projects and all-time jobs too, e.g. after an edit or on the Refresh button; waits for a running refresh first. */
  async refreshWithProjects(): Promise<void> {
    await this.pendingRefresh;
    this.projectsWanted = true;
    this.jobsWanted = true;
    await this.refresh();
  }

  /** Refreshes everything; `cluster` stops showing as logging in as soon as its new status is there. */
  async refreshAfterLogin(cluster: string): Promise<void> {
    try {
      await this.refreshWithProjects();
    } finally {
      this.loggingIn.delete(cluster);
      this.changed.fire();
    }
  }

  /** Switches to the window `since` and loads its jobs; waits for a running refresh first. */
  async setSince(since: string): Promise<void> {
    await this.pendingRefresh;
    this.since = since;
    this.jobsWanted = true;
    await this.refresh();
  }

  /** Loads every job of `project`, however old, beside those of the window; undefined goes back to the window alone. */
  async showProject(project: string | undefined): Promise<void> {
    if (project === this.project) {
      return;
    }
    this.project = project;
    this.projectJobs = undefined;
    this.error = undefined;
    this.changed.fire();
    try {
      await this.loadProjectJobs(this.ctun());
    } catch (error) {
      this.keepError(error);
      this.changed.fire();
    }
  }

  /** Refreshes unless the last refresh is younger than `FRESH_FOR_MS`, e.g. when a tab comes back into view. */
  refreshIfStale(): Promise<void> {
    const isFresh = this.updatedAt !== undefined && Date.now() - this.updatedAt.getTime() < FRESH_FOR_MS;
    return isFresh ? Promise.resolve() : this.refresh();
  }

  private async loadWithProgress(): Promise<void> {
    await vscode.window.withProgress({ location: { viewId: CLUSTERS_VIEW_ID } }, () => this.load());
  }

  jobsOf(cluster: string): ClusterJobs | undefined {
    return this.jobs?.clusters.find((entry) => entry.cluster === cluster);
  }

  /** Tells the views that something outside a refresh changed, e.g. `loggingIn`. */
  notify(): void {
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }

  private async load(): Promise<void> {
    const ctun = this.ctun();
    const loadsProjects = this.projects === undefined || this.projectsWanted;
    const loadsJobs = this.windowJobs === undefined || this.jobsWanted || this.since !== ALL_TIME_SINCE;
    const loadsProjectJobs = this.projectJobs === undefined || this.projectsWanted;
    this.projectsWanted = false;
    this.jobsWanted = false;
    try {
      await Promise.all([
        this.loadStatuses(ctun),
        ...(loadsJobs ? [this.loadJobs(ctun)] : []),
        ...(loadsProjects ? [this.loadProjects(ctun)] : []),
        ...(loadsProjectJobs ? [this.loadProjectJobs(ctun)] : []),
      ]);
      this.error = undefined;
      this.updatedAt = new Date();
      this.isFromLastWindow = false;
      void this.save(this.updatedAt);
    } catch (error) {
      this.keepError(error);
    }
    this.changed.fire();
  }

  /** Keeps a failure of ctun for the views; any other error is a bug and goes on. */
  private keepError(error: unknown): void {
    if (!(error instanceof CtunError)) {
      throw error;
    }
    this.error = error;
  }

  private async save(updatedAt: Date): Promise<void> {
    // A new window starts with the default window of finished jobs.
    const jobs = this.since === DEFAULT_FILTERS.since ? this.windowJobs : undefined;
    try {
      await this.lastData.write({ updatedAt: updatedAt.getTime(), statuses: this.statuses, jobs, projects: this.projects });
    } catch {
      // The next window starts with older data or none.
    }
  }

  /** Shows the overview as soon as it arrives, then each budget use as its probe answers. */
  private async loadStatuses(ctun: Ctun): Promise<void> {
    const overview = await ctun.status();
    this.statuses = overview.map((status) => this.withLastMeasurement(status));
    for (const { cluster, live } of overview) {
      if (live) {
        this.loggingIn.delete(cluster);
      }
    }
    this.changed.fire();
    const isGuardedAndLive = (status: ClusterStatus) => status.live && status.limit !== null;
    this.statuses = await Promise.all(
      overview.map(async (status) => {
        if (!isGuardedAndLive(status)) {
          return status;
        }
        const [measured] = await ctun.status(status.cluster);
        return measured ?? status;
      }),
    );
  }

  private async loadProjects(ctun: Ctun): Promise<void> {
    this.projects = await ctun.projects();
    this.changed.fire();
  }

  private async loadJobs(ctun: Ctun): Promise<void> {
    this.windowJobs = await ctun.jobs(this.since);
    this.changed.fire();
  }

  private async loadProjectJobs(ctun: Ctun): Promise<void> {
    const { project } = this;
    if (project === undefined) {
      return;
    }
    const jobs = await ctun.projectJobs(project);
    // Another project may have been picked meanwhile.
    if (project === this.project) {
      this.projectJobs = jobs;
      this.changed.fire();
    }
  }

  /** The overview has no budget use; keep the last one of the same session until the new probe answers. */
  private withLastMeasurement(status: ClusterStatus): ClusterStatus {
    const last = this.statuses.find((candidate) => candidate.cluster === status.cluster);
    const sameSession = last?.session && last.session.session_id === status.session?.session_id;
    return sameSession ? { ...status, used: last.used, used_error: last.used_error } : status;
  }
}
