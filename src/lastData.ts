import * as fs from "fs";
import * as path from "path";
import type { ClusterStatus, JobsReport, ProjectsReport } from "./ctun";

/** ctun's last answers, which a new window shows until ctun answers again. */
export interface LastData {
  /** `Date.now()` of the refresh they come from. */
  updatedAt: number;
  statuses: ClusterStatus[];
  jobs?: JobsReport;
  projects?: ProjectsReport;
}

/** Raise the number when `LastData` changes shape, so no window reads an older file. */
const FILE_NAME = "last-data-1.json";

/** Keeps `LastData` in one file all windows share; the last one to write wins. */
export class LastDataFile {
  private readonly file: string;

  constructor(private readonly folder: string) {
    this.file = path.join(folder, FILE_NAME);
  }

  /** Reads synchronously, so the views have data before they first draw; undefined without a readable file. */
  read(): LastData | undefined {
    try {
      return JSON.parse(fs.readFileSync(this.file, "utf8")) as LastData;
    } catch {
      return undefined;
    }
  }

  /** Writes a second file and renames it, so another window never reads half of it. */
  async write(data: LastData): Promise<void> {
    const unfinished = `${this.file}.${process.pid}`;
    await fs.promises.mkdir(this.folder, { recursive: true });
    await fs.promises.writeFile(unfinished, JSON.stringify(data));
    await fs.promises.rename(unfinished, this.file);
  }
}
