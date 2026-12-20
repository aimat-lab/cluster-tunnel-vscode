import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, beforeEach, test } from "node:test";
import { LastData, LastDataFile } from "../../lastData";

const DATA: LastData = { updatedAt: 1_797_779_270_000, statuses: [], projects: { clusters: [] } };
let folder: string;

beforeEach(() => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), "ctun-last-data-"));
});
afterEach(() => fs.rmSync(folder, { recursive: true }));

test("reads back what it wrote, in a folder that did not exist, and leaves no other file", async () => {
  const storage = path.join(folder, "new");
  await new LastDataFile(storage).write(DATA);
  assert.deepStrictEqual(new LastDataFile(storage).read(), DATA);
  assert.strictEqual(fs.readdirSync(storage).length, 1);
});

test("a missing or broken file is no data", async () => {
  const file = new LastDataFile(folder);
  assert.strictEqual(file.read(), undefined);
  await file.write(DATA);
  fs.writeFileSync(path.join(folder, fs.readdirSync(folder)[0]), '{"updatedAt": 17');
  assert.strictEqual(file.read(), undefined);
});
