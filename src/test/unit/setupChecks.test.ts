import * as assert from "assert";
import { test } from "node:test";
import { SetupInputs, setupChecks } from "../../setupChecks";

const WORKING: SetupInputs = {
  ctunPath: "ctun",
  ctunVersion: "0.9.0",
  refreshed: true,
  ctunError: undefined,
  clusterCount: 2,
  loginMethod: "vscode",
  skill: { installed: true, skillDir: "home/.claude/skills/cluster-tunnel" },
  addOnChecks: [{ label: "W&B", health: "off", description: "add-on off" }],
};

/** Each row as `label: health description`, children indented. */
function summary(inputs: SetupInputs): string[] {
  return setupChecks(inputs).flatMap((check) => [
    `${check.label}: ${check.health} ${check.description}`,
    ...(check.children ?? []).map((child) => `  ${child.label}: ${child.health} ${child.description}`),
  ]);
}

test("a working setup is all ok", () => {
  assert.deepStrictEqual(summary(WORKING), [
    "ctun: ok 0.9.0",
    "Clusters: ok 2 configured",
    "Login: plain VS Code input boxes",
    "Claude skill: ok installed",
    "W&B: off add-on off",
  ]);
});

test("a missing ctun is broken and its clusters wait for it", () => {
  const rows = summary({ ...WORKING, ctunError: { kind: "not_found", message: "ctun not found; set ctun.path" } });
  assert.deepStrictEqual(rows.slice(0, 2), ["ctun: broken not found at ctun", "Clusters: checking needs a working ctun"]);
});

test("a ctun that is not set up in WSL says so and shows ctun's instructions", () => {
  const message = "Move it once with: ctun wsl-setup";
  const ctun = setupChecks({ ...WORKING, ctunError: { kind: "wsl_setup_needed", message } })[0];
  assert.deepStrictEqual([ctun.health, ctun.description, ctun.tooltip], ["broken", "needs setup in WSL", message]);
});

test("a ctun older than the minimum is broken, even while it fails", () => {
  const failing = { kind: "failed" as const, message: "No such command 'list'." };
  assert.strictEqual(summary({ ...WORKING, ctunVersion: "0.6.0", ctunError: failing })[0], "ctun: broken 0.6.0, needs 0.9.0 or newer");
  assert.strictEqual(summary({ ...WORKING, ctunVersion: "0.10.0" })[0], "ctun: ok 0.10.0");
  assert.strictEqual(summary({ ...WORKING, ctunVersion: "0.9.0.dev1" })[0], "ctun: ok 0.9.0.dev1");
  assert.strictEqual(summary({ ...WORKING, ctunVersion: undefined })[0], "ctun: ok ctun");
});

test("an empty ctun config is broken", () => {
  assert.strictEqual(summary({ ...WORKING, clusterCount: 0 })[1], "Clusters: broken none in the ctun config");
});

test("a missing Claude skill is off, not broken, and offers the install", () => {
  const skill = setupChecks({ ...WORKING, skill: { installed: false, skillDir: "d" } })[3];
  assert.deepStrictEqual([skill.health, skill.description, skill.fix], ["off", "not installed", { kind: "command", command: "ctun.installSkill" }]);
});
