import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { test, TestContext } from "node:test";
import { Ctun } from "../../ctun";
import { CLUSTER_FOLDER_VARIABLE, ClusterFiles } from "../../film/mockCtun/clusterFiles";
import { demoClusters } from "../../film/mockCtun/demoClusters";
import { makeLauncher } from "../../film/mockCtun/launcher";

/** The mock with its clusters in a temporary folder, through the launcher the extension starts. */
function mockCtun(context: TestContext, loggedOut?: string): Ctun {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "mock ctun-"));
  const clusterFolder = path.join(folder, "clusters");
  process.env[CLUSTER_FOLDER_VARIABLE] = clusterFolder;
  context.after(() => {
    delete process.env[CLUSTER_FOLDER_VARIABLE];
    fs.rmSync(folder, { recursive: true, force: true });
  });
  const clusterFiles = new ClusterFiles(clusterFolder);
  for (const cluster of demoClusters(new Date())) {
    cluster.status.live = cluster.status.cluster !== loggedOut;
    clusterFiles.write(cluster);
  }
  return new Ctun([makeLauncher(folder)]);
}

test("the mock ctun keeps a moved job in its new project", async (context) => {
  const ctun = mockCtun(context);

  const [edited] = await ctun.editJobs("atlas", ["48231"], { project: "new project" });
  assert.strictEqual(edited.project, "new project");

  const { clusters } = await ctun.projectJobs("new project");
  assert.deepStrictEqual(clusters.flatMap((entry) => entry.jobs.map((job) => job.jobid)), ["48231"]);
});

test("the mock ctun shows a cluster's jobs only after its login", async (context) => {
  const ctun = mockCtun(context, "nimbus");
  const jobCount = async () => (await ctun.jobs("7d")).clusters.find(({ cluster }) => cluster === "nimbus")?.jobs.length;

  assert.strictEqual(await jobCount(), 0);
  await ctun.run(["-t", "nimbus", "login", "--credentials-stdin", "--verbose"], { input: "{}" });
  assert.strictEqual(await jobCount(), 3);
});
