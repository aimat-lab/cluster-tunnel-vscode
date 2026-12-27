import * as assert from "assert";
import { test } from "node:test";
import { buildClustersModel } from "../../clustersModel";
import { GUARDED_STATUS, JOBS, LOGGED_OUT_STATUS } from "../fixtures/ctunOutput";

const jobsOf = () => ({ jobs: JOBS, error: null });

test("a live cluster has its jobs, budget and commands, and its session in the tooltip; a logged-out one has only its name", () => {
  const model = buildClustersModel({ statuses: [GUARDED_STATUS, LOGGED_OUT_STATUS], loggingIn: new Set(), jobsOf, loaded: true });
  const [live, loggedOut] = model.clusters;
  assert.strictEqual(live.state, "live");
  assert.strictEqual(live.live!.jobs, "2 running · 1 queued");
  assert.deepStrictEqual(live.live!.jobCounts, { running: 2, queued: 1 });
  assert.strictEqual(live.live!.budget, "18.5 / 50 job-h");
  assert.match(live.tooltip, /^haicore\n.*\nconnected since /);
  assert.strictEqual(live.live!.commands, "Commands sent this session: 24");
  assert.ok(Math.abs(live.live!.budgetFraction! - 0.3692) < 0.001);
  assert.deepStrictEqual([loggedOut.state, loggedOut.live], ["loggedOut", undefined]);
});

test("a cluster whose login is running shows as logging in, even while live", () => {
  const model = buildClustersModel({ statuses: [GUARDED_STATUS], loggingIn: new Set(["haicore"]), jobsOf, loaded: true });
  assert.strictEqual(model.clusters[0].state, "loggingIn");
});
