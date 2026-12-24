import type { ClusterJobsEntry, JobsReport } from "./ctun";

/**
 * The jobs of the finished-jobs window, plus every older one of a single project.
 *
 * The window reloads more often, so its entry wins for a job in both. A project
 * job that still ran when the project loaded is left out: the window lists every
 * job that runs now.
 */
export function withProjectJobs(window: JobsReport | undefined, project: JobsReport | undefined): JobsReport | undefined {
  if (window === undefined || project === undefined) {
    return window ?? project;
  }
  const projectEntries = new Map(project.clusters.map((entry) => [entry.cluster, entry]));
  return {
    ...window,
    clusters: window.clusters.map((entry) => {
      const projectEntry = projectEntries.get(entry.cluster);
      return entry.live && projectEntry ? mergedEntry(entry, projectEntry) : entry;
    }),
  };
}

function mergedEntry(window: ClusterJobsEntry, project: ClusterJobsEntry): ClusterJobsEntry {
  const windowIds = new Set(window.jobs.map((job) => job.jobid));
  const jobs = [...window.jobs, ...project.jobs.filter((job) => job.source === "done" && !windowIds.has(job.jobid))];
  const listedRecordIds = new Set(jobs.map((job) => job.record?.job_id));
  const unlisted = [...(window.records_without_job ?? []), ...(project.records_without_job ?? [])];
  return {
    ...window,
    error: window.error ?? project.error,
    jobs,
    records_without_job: [...new Map(unlisted.map((record) => [record.job_id, record])).values()].filter(
      (record) => !listedRecordIds.has(record.job_id),
    ),
  };
}
