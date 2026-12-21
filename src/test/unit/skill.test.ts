import * as assert from "assert";
import { execFileSync } from "child_process";
import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { test } from "node:test";
import { ensureNoteWritingFile, FetchLike, globalSkillDir, installSkill, isSkillInstalled, readSkillCopy, releasedSkillVersion, SkillFolder } from "../../skill";
import { wslClaudeDir } from "../../wsl";

const CONTENTS = "https://api.github.com/repos/aimat-lab/cluster-tunnel/contents/skill";

/** GitHub's contents API with the skill at the refs in `refs`; records the URLs asked for. */
function fakeGithub(refs: string[]) {
  const urls: string[] = [];
  const fetchFn: FetchLike = async (url) => {
    urls.push(url);
    const listing = /\?ref=(.+)$/.exec(url);
    if (listing) {
      const found = refs.includes(decodeURIComponent(listing[1]));
      const entries = [
        { type: "file", name: "SKILL.md", download_url: `https://raw/${listing[1]}/SKILL.md` },
        { type: "dir", name: "assets", download_url: "" },
      ];
      return { ok: found, status: found ? 200 : 404, json: async () => entries, text: async () => "" };
    }
    return { ok: true, status: 200, json: async () => ({}), text: async () => `# skill from ${url}` };
  };
  return { fetchFn, urls };
}

async function tempDir(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "ctun-skill-"));
}

function folder(skillDir: string): SkillFolder {
  return { system: "Linux", skillDir };
}

test("the global skill folder is under CLAUDE_CONFIG_DIR, else ~/.claude", () => {
  assert.strictEqual(globalSkillDir({}, "home"), path.join("home", ".claude", "skills", "cluster-tunnel"));
  assert.strictEqual(globalSkillDir({ CLAUDE_CONFIG_DIR: "cfg" }, "home"), path.join("cfg", "skills", "cluster-tunnel"));
});

test("installs the skill files at the tag of the ctun version", async () => {
  const skillDir = path.join(await tempDir(), "cluster-tunnel");
  const otherDir = path.join(await tempDir(), "cluster-tunnel");
  assert.strictEqual(await isSkillInstalled(skillDir), false);
  const { fetchFn, urls } = fakeGithub(["v0.5.0", "main"]);

  assert.strictEqual(await installSkill([folder(skillDir), folder(otherDir)], "0.5.0", fetchFn), "v0.5.0");
  assert.strictEqual(urls[0], `${CONTENTS}?ref=v0.5.0`);
  assert.strictEqual(await fs.readFile(path.join(skillDir, "SKILL.md"), "utf8"), "# skill from https://raw/v0.5.0/SKILL.md");
  assert.deepStrictEqual(await fs.readdir(skillDir), ["SKILL.md"]);
  assert.strictEqual(await isSkillInstalled(skillDir), true);
  assert.strictEqual(await isSkillInstalled(otherDir), true);
});

const VERSIONED_SKILL = '---\nname: cluster-tunnel\nmetadata:\n  author: x\n  version: "1.2.0"\n---\n\n  version: 9.9.9\n';

test("reads the version of an installed skill from its front matter", async () => {
  const skillDir = await tempDir();
  const read = () => readSkillCopy({ system: "Linux", skillDir });
  assert.deepStrictEqual(await read(), { system: "Linux", skillDir, installed: false });
  for (const [entry, version] of [
    [VERSIONED_SKILL, "1.2.0"],
    [VERSIONED_SKILL.replaceAll("\n", "\r\n"), "1.2.0"],
    ["---\nname: cluster-tunnel\n---\nmetadata:\n  version: 9.9.9\n", undefined],
  ] as const) {
    await fs.writeFile(path.join(skillDir, "SKILL.md"), entry, "utf8");
    assert.deepStrictEqual(await read(), { system: "Linux", skillDir, installed: true, version });
  }
});

test("the latest skill is the one at the tag of the ctun version, else on main", async () => {
  const fetchAt = (skills: Record<string, string>): FetchLike => async (url) => {
    const skill = skills[/cluster-tunnel\/(.+)\/skill\/SKILL\.md$/.exec(url)![1]];
    return { ok: skill !== undefined, status: skill === undefined ? 404 : 200, json: async () => ({}), text: async () => skill };
  };
  const main = VERSIONED_SKILL.replace("1.2.0", "1.3.0");
  assert.strictEqual(await releasedSkillVersion("0.11.0", fetchAt({ "v0.11.0": VERSIONED_SKILL, main })), "1.2.0");
  assert.strictEqual(await releasedSkillVersion("0.12.0.dev1", fetchAt({ main })), "1.3.0");
  assert.strictEqual(await releasedSkillVersion("0.10.0", fetchAt({ "v0.10.0": "---\nname: x\n---\n", main })), undefined);
});

test("installs and reads the skill in WSL without a Windows path to it", async (t) => {
  if (process.platform !== "win32" || (await wslClaudeDir()) === undefined) {
    t.skip("needs Windows with Claude Code in WSL");
    return;
  }
  const parentDir = `/tmp/ctun-skill-test-${process.pid}`;
  const inWsl: SkillFolder = { system: "WSL", skillDir: `${parentDir}/it's new/cluster-tunnel`, inWsl: true };
  assert.strictEqual((await readSkillCopy(inWsl)).installed, false);
  try {
    await installSkill([inWsl], "0.5.0", fakeGithub(["v0.5.0"]).fetchFn);
    assert.strictEqual((await readSkillCopy(inWsl)).installed, true);
  } finally {
    execFileSync("wsl.exe", ["-e", "rm", "-r", parentDir]);
  }
});

test("falls back to main when the version has no tag", async () => {
  const skillDir = path.join(await tempDir(), "cluster-tunnel");
  const { fetchFn } = fakeGithub(["main"]);
  assert.strictEqual(await installSkill([folder(skillDir)], "0.6.0.dev1", fetchFn), "main");
  await assert.rejects(installSkill([folder(skillDir)], "0.6.0", fakeGithub([]).fetchFn), /no skill files at v0\.6\.0 or main/);
});

test("makes the note directions from a template once and keeps the user's text after", async () => {
  const skillDir = await tempDir();
  const file = await ensureNoteWritingFile(skillDir);
  assert.strictEqual(path.basename(file), "writing-notes.local.md");
  assert.match(await fs.readFile(file, "utf8"), /^# My directions for job notes/);

  await fs.writeFile(file, "Always name the learning rate.", "utf8");
  await ensureNoteWritingFile(skillDir);
  assert.strictEqual(await fs.readFile(file, "utf8"), "Always name the learning rate.");
});
