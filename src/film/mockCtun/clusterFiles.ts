import * as fs from "fs";
import * as path from "path";
import type { DemoCluster } from "./demoClusters";

/** Tells the mock ctun which folder holds its clusters. */
export const CLUSTER_FOLDER_VARIABLE = "MOCK_CTUN_CLUSTERS";

/** The mock's clusters, one JSON file each; on disk, because every ctun call is a new process and must see earlier edits. */
export class ClusterFiles {
  constructor(private readonly folder: string) {}

  write(cluster: DemoCluster): void {
    const file = this.fileOf(cluster.status.cluster);
    const unfinished = `${file}.${process.pid}`;
    fs.mkdirSync(this.folder, { recursive: true });
    fs.writeFileSync(unfinished, JSON.stringify(cluster));
    fs.renameSync(unfinished, file);
  }

  read(name: string): DemoCluster {
    return JSON.parse(fs.readFileSync(this.fileOf(name), "utf8")) as DemoCluster;
  }

  /** Every cluster, by name. */
  readAll(): DemoCluster[] {
    const names = fs.readdirSync(this.folder).filter((file) => path.extname(file) === ".json");
    return names.sort().map((file) => this.read(path.basename(file, ".json")));
  }

  private fileOf(name: string): string {
    return path.join(this.folder, `${name}.json`);
  }
}
