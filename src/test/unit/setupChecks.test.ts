import * as assert from "assert";
import { test } from "node:test";
import { SetupInputs, setupChecks } from "../../setupChecks";
import type { SkillCopy } from "../../skill";

function copyOn(system: string, version: string | undefined): SkillCopy {
  return { system, skillDir: `${system}/skills/cluster-tunnel`, installed: true, version };
}

const WORKING: SetupInputs = {
  ctunPath: "ctun",
  ctunVersion: "0.9.0",
  refreshed: true,
  ctunError: undefined,
  clusterCount: 2,
  loginMethod: "vscode",
  skill: { copies: [copyOn("Windows", "1.2.0"), copyOn("WSL", "1.2.0")], latest: "1.2.0" },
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
    "Login: plain VS Code window",
    "Claude skill: ok 1.2.0, up to date",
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

function skillRows(copies: SkillCopy[] | undefined, latest: string | undefined): string[] {
  return summary({ ...WORKING, addOnChecks: [], skill: { copies, latest } }).slice(3);
}

test("a missing Claude skill is off, not broken, and offers the install", () => {
  const copies = [{ ...copyOn("Windows", undefined), installed: false }];
  const skill = setupChecks({ ...WORKING, skill: { copies, latest: "1.2.0" } })[3];
  assert.deepStrictEqual([skill.health, skill.description, skill.fix], ["off", "not installed", { kind: "command", command: "ctun.installSkill" }]);
});

test("an outdated Claude skill names the update, also without a version of its own", () => {
  assert.deepStrictEqual(skillRows([copyOn("Linux", "1.1.0")], "1.2.0"), ["Claude skill: broken 1.1.0, update to 1.2.0"]);
  assert.deepStrictEqual(skillRows([copyOn("Linux", undefined)], "1.2.0"), ["Claude skill: broken no version, update to 1.2.0"]);
});

test("without a known latest version the Claude skill row claims nothing", () => {
  assert.deepStrictEqual(skillRows([copyOn("Linux", "1.1.0")], undefined), ["Claude skill: ok 1.1.0"]);
  assert.deepStrictEqual(skillRows([copyOn("Linux", undefined)], undefined), ["Claude skill: ok installed"]);
  assert.deepStrictEqual(skillRows(undefined, undefined), ["Claude skill: checking checking…"]);
});

test("Claude skill copies that differ get a row each", () => {
  assert.deepStrictEqual(skillRows([copyOn("Windows", "1.2.0"), copyOn("WSL", "1.1.0")], "1.2.0"), [
    "Claude skill: broken update to 1.2.0",
    "  Windows: ok 1.2.0, up to date",
    "  WSL: broken 1.1.0, update to 1.2.0",
  ]);
  assert.deepStrictEqual(skillRows([copyOn("Windows", "1.2.0"), { ...copyOn("WSL", undefined), installed: false }], "1.2.0"), [
    "Claude skill: ok differs between Windows and WSL",
    "  Windows: ok 1.2.0, up to date",
    "  WSL: off not installed",
  ]);
});
