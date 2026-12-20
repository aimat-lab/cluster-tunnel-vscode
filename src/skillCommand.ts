import * as vscode from "vscode";
import type { Ctun } from "./ctun";
import { ensureNoteWritingFile, globalSkillDir, installSkill, isSkillInstalled, SKILL_DOCS_URL } from "./skill";
import type { SkillStatus } from "./skillStatus";

const ANNOUNCED_VERSION_STATE_KEY = "ctun.announcedSkillVersion";

/** Asks whether to install or update ctun's skill, or to open its documentation. */
export async function offerSkillInstall(ctun: Ctun, skills: SkillStatus): Promise<void> {
  const folders = (await skills.skillFolders()).map(({ skillDir }) => skillDir);
  const install = {
    label: `$(cloud-download) ${installLabel(skills)}`,
    detail: `Downloads ctun's skill from GitHub, at the tag of your ctun version, into ${folders.join(" and ")}. Keeps your note directions.`,
  };
  const docs = { label: "$(link-external) Open ctun's skill documentation", detail: "What the skill does and how to install it yourself." };
  const picked = await vscode.window.showQuickPick([install, docs], { title: "cluster-tunnel skill for Claude Code" });
  if (picked === docs) {
    await vscode.env.openExternal(vscode.Uri.parse(SKILL_DOCS_URL));
    return;
  }
  if (picked === install) {
    await installWithProgress(ctun, skills);
  }
}

function installLabel(skills: SkillStatus): string {
  if (skills.updateAvailable) {
    return `Update the skill to ${skills.latest}`;
  }
  return skills.copies?.some((copy) => copy.installed) ? "Reinstall the skill" : "Install the skill";
}

/** Says once per version that an installed skill is outdated, and offers the update. */
export async function announceSkillUpdate(ctun: () => Ctun, skills: SkillStatus, state: vscode.Memento): Promise<void> {
  const { latest, updateAvailable } = skills;
  if (!updateAvailable || state.get(ANNOUNCED_VERSION_STATE_KEY) === latest) {
    return;
  }
  await state.update(ANNOUNCED_VERSION_STATE_KEY, latest);
  const update = "Update";
  const picked = await vscode.window.showInformationMessage(
    `Your cluster-tunnel skill for Claude Code is older than your ctun. Update it to ${latest}?`,
    update,
  );
  if (picked === update) {
    await installWithProgress(ctun(), skills);
  }
}

/**
 * Opens the user's directions for job notes in an editor, made from a template the first time.
 * Agents find them through ctun's skill, so a missing skill is offered for install first.
 */
export async function customizeNoteWriting(ctun: Ctun, skills: SkillStatus): Promise<void> {
  const skillDir = globalSkillDir();
  if (!(await isSkillInstalled(skillDir))) {
    const install = "Install the Skill";
    const picked = await vscode.window.showInformationMessage(
      "Agents read your note directions through ctun's Claude Code skill, which is not installed.",
      install,
    );
    if (picked !== install || !(await installWithProgress(ctun, skills))) {
      return;
    }
  }
  try {
    await vscode.window.showTextDocument(vscode.Uri.file(await ensureNoteWritingFile(skillDir)));
  } catch (error) {
    void vscode.window.showErrorMessage(`Could not open the note directions: ${error instanceof Error ? error.message : String(error)}`);
  }
}

/** Installs the skill into every skill folder under a progress notification; false when it failed. */
async function installWithProgress(ctun: Ctun, skills: SkillStatus): Promise<boolean> {
  try {
    const folders = await skills.skillFolders();
    const ref = await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: "Installing the cluster-tunnel skill…" },
      async () => installSkill(folders.map(({ skillDir }) => skillDir), await ctun.version()),
    );
    const systems = folders.map(({ system }) => system).join(" and ");
    void vscode.window.showInformationMessage(`Installed the cluster-tunnel skill (${ref}) on ${systems}. New Claude Code sessions load it.`);
    return true;
  } catch (error) {
    void vscode.window.showErrorMessage(`Could not install the skill: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  } finally {
    await skills.refresh();
  }
}
