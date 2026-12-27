import * as fs from "fs/promises";
import * as os from "os";
import * as path from "path";
import { isOlder } from "./versions";
import { readFileInWsl, writeFileInWsl, wslClaudeDir } from "./wsl";

/** ctun's agent skill on GitHub; its README has the install steps. */
export const SKILL_DOCS_URL = "https://github.com/aimat-lab/cluster-tunnel/tree/main/skill";
const SKILL_CONTENTS_URL = "https://api.github.com/repos/aimat-lab/cluster-tunnel/contents/skill";
const SKILL_RAW_URL = "https://raw.githubusercontent.com/aimat-lab/cluster-tunnel";
const SKILL_NAME = "cluster-tunnel";
const SKILL_ENTRY = "SKILL.md";
const HTTP_NOT_FOUND = 404;

export type FetchLike = (url: string, init?: { headers: Record<string, string> }) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
  text(): Promise<string>;
}>;

/** Where Claude Code looks for the skill: `<CLAUDE_CONFIG_DIR or ~/.claude>/skills/cluster-tunnel`. */
export function globalSkillDir(env: NodeJS.ProcessEnv = process.env, homeDir = os.homedir()): string {
  const configDir = env.CLAUDE_CONFIG_DIR || path.join(homeDir, ".claude");
  return path.join(configDir, "skills", SKILL_NAME);
}

/** A place for the skill: each system Claude Code runs on reads its own. */
export interface SkillFolder {
  /** Windows, WSL, Linux or macOS. */
  system: string;
  skillDir: string;
  /** True when `skillDir` is a path in WSL, which Windows programs can't open as it is. */
  inWsl?: boolean;
}

/** What is in a `SkillFolder`. */
export interface SkillCopy extends SkillFolder {
  installed: boolean;
  /** Undefined in a copy from before the skill had versions. */
  version?: string;
}

const SYSTEM_NAMES: Partial<Record<NodeJS.Platform, string>> = { win32: "Windows", darwin: "macOS" };

/** This system's skill folder and, on Windows, the one in WSL if Claude Code is used there. */
export async function findSkillFolders(): Promise<SkillFolder[]> {
  const folders: SkillFolder[] = [{ system: SYSTEM_NAMES[process.platform] ?? "Linux", skillDir: globalSkillDir() }];
  const inWsl = process.platform === "win32" ? await wslClaudeDir() : undefined;
  if (inWsl !== undefined) {
    folders.push({ system: "WSL", skillDir: path.posix.join(inWsl, "skills", SKILL_NAME), inWsl: true });
  }
  return folders;
}

export async function readSkillCopy(folder: SkillFolder): Promise<SkillCopy> {
  try {
    const entry = await readSkillFile(folder, SKILL_ENTRY);
    return { ...folder, installed: true, version: skillVersion(entry) };
  } catch {
    return { ...folder, installed: false };
  }
}

async function readSkillFile({ skillDir, inWsl }: SkillFolder, name: string): Promise<string> {
  return inWsl ? readFileInWsl(path.posix.join(skillDir, name)) : fs.readFile(path.join(skillDir, name), "utf8");
}

async function writeSkillFile({ skillDir, inWsl }: SkillFolder, name: string, text: string): Promise<void> {
  if (inWsl) {
    await writeFileInWsl(path.posix.join(skillDir, name), text);
    return;
  }
  await fs.mkdir(skillDir, { recursive: true });
  await fs.writeFile(path.join(skillDir, name), text, "utf8");
}

/** `metadata.version` in the front matter of `SKILL.md`. */
function skillVersion(entry: string): string | undefined {
  const frontMatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(entry)?.[1] ?? "";
  return /^metadata:\r?\n(?:[ \t]+.*\r?\n)*?[ \t]+version:[ \t]*["']?([^\s"']+)/m.exec(frontMatter)?.[1];
}

/** True for an installed copy older than `latest`; one without a version is older than any. */
export function isOutdated({ installed, version }: SkillCopy, latest: string | undefined): boolean {
  return installed && latest !== undefined && (version === undefined || isOlder(version, latest));
}

/**
 * The skill's version in the release of `ctunVersion`, or on `main` when that tag does not
 * exist, as in `installSkill`; undefined when the skill had no version yet.
 */
export async function releasedSkillVersion(ctunVersion: string, fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<string | undefined> {
  for (const ref of [`v${ctunVersion}`, "main"]) {
    const response = await fetchFn(`${SKILL_RAW_URL}/${ref}/skill/${SKILL_ENTRY}`, { headers: {} });
    if (response.ok) {
      return skillVersion(await response.text());
    }
    if (response.status !== HTTP_NOT_FOUND) {
      throw new Error(`GitHub answered HTTP ${response.status}`);
    }
  }
  return undefined;
}

/** The user's own directions for job notes, beside the skill's `writing-notes.md`; ctun never ships it, so installs keep it. */
export const NOTE_WRITING_FILE = "writing-notes.local.md";

const NOTE_WRITING_TEMPLATE = `# My directions for job notes

Agents read this file before they write a job note (\`ctun run --note\`).
What you write here takes precedence over writing-notes.md beside it.
Updating the skill keeps this file.

<!-- For example; delete what you don't want:
- Write notes in English.
- Always name the learning rate and the batch size.
- Keep each note under 80 characters.
-->
`;

/** Creates the note directions in `skillDir` from a template unless they are there; returns their path. */
export async function ensureNoteWritingFile(skillDir: string): Promise<string> {
  const file = path.join(skillDir, NOTE_WRITING_FILE);
  try {
    await fs.writeFile(file, NOTE_WRITING_TEMPLATE, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
      throw error;
    }
  }
  return file;
}

/** True when the skill's entry file is there; a folder without it does not count. */
export async function isSkillInstalled(skillDir: string): Promise<boolean> {
  try {
    await fs.access(path.join(skillDir, SKILL_ENTRY));
    return true;
  } catch {
    return false;
  }
}

/**
 * Downloads ctun's `skill/` at the tag of `ctunVersion` into each of `folders`, or from `main`
 * when that tag does not exist (a development install). Returns the ref it used.
 */
export async function installSkill(folders: readonly SkillFolder[], ctunVersion: string, fetchFn: FetchLike = fetch as unknown as FetchLike): Promise<string> {
  const tag = `v${ctunVersion}`;
  let ref = tag;
  let files = await listSkillFiles(ref, fetchFn);
  if (files === undefined) {
    ref = "main";
    files = await listSkillFiles(ref, fetchFn);
  }
  if (files === undefined || files.length === 0) {
    throw new Error(`no skill files at ${tag} or main`);
  }
  const contents = await Promise.all(files.map((file) => download(file, fetchFn)));
  for (const folder of folders) {
    for (const { name, text } of contents) {
      await writeSkillFile(folder, name, text);
    }
  }
  return ref;
}

async function download({ name, download_url }: GithubEntry, fetchFn: FetchLike): Promise<{ name: string; text: string }> {
  const response = await fetchFn(download_url, { headers: {} });
  if (!response.ok) {
    throw new Error(`downloading ${name} failed: HTTP ${response.status}`);
  }
  return { name, text: await response.text() };
}

interface GithubEntry {
  type: string;
  name: string;
  download_url: string;
}

/** The files of `skill/` at `ref`; undefined when the ref does not exist. */
async function listSkillFiles(ref: string, fetchFn: FetchLike): Promise<GithubEntry[] | undefined> {
  const response = await fetchFn(`${SKILL_CONTENTS_URL}?ref=${encodeURIComponent(ref)}`, {
    headers: { Accept: "application/vnd.github+json" },
  });
  if (response.status === HTTP_NOT_FOUND) {
    return undefined;
  }
  if (!response.ok) {
    throw new Error(`GitHub answered HTTP ${response.status}`);
  }
  const entries = (await response.json()) as GithubEntry[];
  return entries.filter((entry) => entry.type === "file");
}
