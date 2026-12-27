import * as vscode from "vscode";
import { layoutAfterRename, normalizeUsageLayout, UsageLayout } from "./usageLayout";

/** Where the layout is kept: `globalState`, not synced, since the panes suit one screen. */
const USAGE_LAYOUT_STATE_KEY = "ctun.usageLayout";

/** The remembered layout of the "Cluster usage" window. */
export class UsageLayoutStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;
  /** Read once: reading it again would give the panes new IDs. */
  private layout: UsageLayout;

  constructor(private readonly memento: vscode.Memento) {
    this.layout = normalizeUsageLayout(memento.get(USAGE_LAYOUT_STATE_KEY));
  }

  get(): UsageLayout {
    return this.layout;
  }

  async set(layout: UsageLayout): Promise<void> {
    this.layout = layout;
    this.changed.fire();
    await this.memento.update(USAGE_LAYOUT_STATE_KEY, layout);
  }

  /** Keeps the plots limited to `project`, or to one nested in it, on it under its new name. */
  renameProject(project: string, renamed: string): Promise<void> {
    return this.set(layoutAfterRename(this.layout, project, renamed));
  }

  dispose(): void {
    this.changed.dispose();
  }
}
