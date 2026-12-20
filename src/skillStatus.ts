import * as vscode from "vscode";
import type { CtunVersion } from "./ctunVersion";
import { findSkillFolders, isOutdated, readSkillCopy, releasedSkillVersion, SkillCopy, SkillFolder } from "./skill";

/** The installed copies of ctun's skill, and the version that belongs to the installed ctun. */
export class SkillStatus implements vscode.Disposable {
  /** Undefined until the first check finished. */
  copies: SkillCopy[] | undefined;
  /** Undefined while unknown: offline, or a ctun from before the skill had versions. */
  latest: string | undefined;

  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  private folders: Promise<SkillFolder[]> | undefined;
  /** The ctun version `latest` was looked up for. */
  private latestFor: string | undefined;

  constructor(private readonly ctunVersion: CtunVersion) {}

  /** Where the skill belongs: one folder per system Claude Code may run on. */
  skillFolders(): Promise<SkillFolder[]> {
    this.folders ??= findSkillFolders();
    return this.folders;
  }

  /** True when an installed copy is older than the installed ctun's skill. */
  get updateAvailable(): boolean {
    return this.copies?.some((copy) => isOutdated(copy, this.latest)) ?? false;
  }

  /** Reads the installed copies, then looks up the latest version once per ctun version. */
  async refresh(): Promise<void> {
    this.copies = await Promise.all((await this.skillFolders()).map(readSkillCopy));
    this.changed.fire();
    const ctunVersion = await this.ctunVersion.get();
    if (ctunVersion === undefined || ctunVersion === this.latestFor) {
      return;
    }
    try {
      this.latest = await releasedSkillVersion(ctunVersion);
      this.latestFor = ctunVersion;
    } catch {
      return; // Offline: the next check asks again.
    }
    this.changed.fire();
  }

  dispose(): void {
    this.changed.dispose();
  }
}
