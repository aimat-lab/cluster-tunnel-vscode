import * as fs from "fs";
import * as path from "path";
import type { ClusterHistory } from "./clusterHistory";
import type { UsageJob } from "./usageJob";

/** Raise the number when `StoredHistory` changes shape, so no window reads an older file. */
const FOLDER_NAME = "job-history-1";
const FILE_EXTENSION = ".json";

/** A `ClusterHistory` that names the cluster once, not in each job. */
interface StoredHistory extends Omit<ClusterHistory, "jobs"> {
  jobs: Omit<UsageJob, "cluster">[];
}

/**
 * Keeps each cluster's history in its own file, which all windows share. Reads and
 * writes are synchronous, so a read, a change and a write in one go lose nothing
 * another part of this window writes.
 */
export class JobHistoryFiles {
  private readonly folder: string;

  constructor(storageFolder: string) {
    this.folder = path.join(storageFolder, FOLDER_NAME);
  }

  readAll(): ClusterHistory[] {
    return this.fileNames()
      .map((name) => readHistory(path.join(this.folder, name)))
      .filter((history) => history !== undefined);
  }

  /** Undefined without a readable file. */
  read(cluster: string): ClusterHistory | undefined {
    return readHistory(this.fileOf(cluster));
  }

  /** Writes a second file and renames it, so another window never reads half of it. */
  write(history: ClusterHistory): void {
    const stored: StoredHistory = { ...history, jobs: history.jobs.map(({ cluster: _, ...job }) => job) };
    const file = this.fileOf(history.cluster);
    const unfinished = `${file}.${process.pid}`;
    fs.mkdirSync(this.folder, { recursive: true });
    fs.writeFileSync(unfinished, JSON.stringify(stored));
    fs.renameSync(unfinished, file);
  }

  delete(cluster: string): void {
    fs.rmSync(this.fileOf(cluster), { force: true });
  }

  private fileNames(): string[] {
    try {
      return fs.readdirSync(this.folder).filter((name) => name.endsWith(FILE_EXTENSION));
    } catch {
      return []; // Nothing was stored yet.
    }
  }

  private fileOf(cluster: string): string {
    // `*` is the one character encodeURIComponent keeps that Windows does not allow.
    return path.join(this.folder, encodeURIComponent(cluster).replaceAll("*", "%2A") + FILE_EXTENSION);
  }
}

function readHistory(file: string): ClusterHistory | undefined {
  try {
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as StoredHistory;
    return { ...stored, jobs: stored.jobs.map((job) => ({ cluster: stored.cluster, ...job })) };
  } catch {
    return undefined;
  }
}
