import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, test } from "node:test";
import type { ClusterHistory } from "../../usage/clusterHistory";
import { JobHistoryFiles } from "../../usage/jobHistoryFile";

let storage: string;

beforeEach(() => {
  storage = fs.mkdtempSync(path.join(os.tmpdir(), "ctun-job-history-"));
});
afterEach(() => fs.rmSync(storage, { recursive: true }));

function historyOf(cluster: string): ClusterHistory {
  const times = { submittedAt: 1_791_878_400_000, eligibleAt: 1_791_878_400_000, startedAt: 1_791_883_800_000 };
  const size = { ranSeconds: 36_000, limitSeconds: 86_400, cpus: 32, gpus: 4 };
  const job = { cluster, id: "4817985", name: "train_htfm", project: "htfm", state: "COMPLETED", isActive: false, ...times, ...size };
  return { cluster, slurmCluster: "haic", coveredSince: 1_782_227_270_000, fetchedAt: 1_797_779_270_000, jobs: [job] };
}

function storedFiles(): string[] {
  const [folder] = fs.readdirSync(storage);
  return fs.readdirSync(path.join(storage, folder)).map((name) => path.join(storage, folder, name));
}

test("reads back each cluster's history, whatever its name", () => {
  const files = new JobHistoryFiles(storage);
  const histories = ["haicore", "../bw uni:3*", "kcist"].map(historyOf);
  histories.forEach((history) => files.write(history));
  histories.forEach((history) => assert.deepStrictEqual(files.read(history.cluster), history));
  assert.strictEqual(storedFiles().length, 3);
  assert.strictEqual(files.readAll().length, 3);
});

test("stores a job in about 200 bytes, without its cluster", () => {
  new JobHistoryFiles(storage).write(historyOf("haicore"));
  const [job] = JSON.parse(fs.readFileSync(storedFiles()[0], "utf8")).jobs;
  assert.strictEqual(job.cluster, undefined);
  assert.ok(JSON.stringify(job).length < 250, `${JSON.stringify(job).length} bytes`);
});

test("a missing or broken file is no history", () => {
  const files = new JobHistoryFiles(storage);
  assert.strictEqual(files.read("haicore"), undefined);
  assert.deepStrictEqual(files.readAll(), []);
  files.write(historyOf("haicore"));
  fs.writeFileSync(storedFiles()[0], '{"cluster": "hai');
  assert.strictEqual(files.read("haicore"), undefined);
  assert.deepStrictEqual(files.readAll(), []);
});

test("deletes one cluster's history", () => {
  const files = new JobHistoryFiles(storage);
  files.write(historyOf("haicore"));
  files.write(historyOf("kcist"));
  files.delete("haicore");
  files.delete("never stored");
  assert.deepStrictEqual(files.readAll().map(({ cluster }) => cluster), ["kcist"]);
});
