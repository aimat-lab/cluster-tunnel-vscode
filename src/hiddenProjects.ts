import * as vscode from "vscode";
import { hiddenAfterShowing, hiddenToShowOnly, isInProject, renamedProject, selfAndAncestors, withRenamed } from "./projectTree";

/** Where hidden projects are kept: the extension's `globalState`, which Settings Sync carries. */
export const HIDDEN_PROJECTS_STATE_KEY = "ctun.hiddenProjects";
/** Where the project shown alone is kept, likewise. */
export const FOCUSED_PROJECT_STATE_KEY = "ctun.focusedProject";

/** The projects whose eye is closed in the Projects view; hiding one hides every project below it. */
export class HiddenProjects implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange = this.changed.event;

  constructor(private readonly memento: vscode.Memento) {}

  all(): ReadonlySet<string> {
    return new Set(this.memento.get<string[]>(HIDDEN_PROJECTS_STATE_KEY) ?? []);
  }

  /** The project shown alone since `showOnly`; undefined once any eye changed. */
  focused(): string | undefined {
    return this.memento.get<string>(FOCUSED_PROJECT_STATE_KEY);
  }

  hide(project: string): Promise<void> {
    return this.store(new Set([...this.all(), project]));
  }

  /** Shows `project`, also when a project above it is hidden; the others there stay hidden. */
  show(project: string, known: Iterable<string>): Promise<void> {
    return this.store(hiddenAfterShowing(project, this.all(), known));
  }

  /** Shows `project` even if a project above it was hidden or another one is shown alone. */
  async reveal(project: string): Promise<void> {
    const focused = this.focused();
    if (focused !== undefined && isInProject(project, focused)) {
      return;
    }
    const levels = new Set(selfAndAncestors(project));
    await this.store(new Set([...this.all()].filter((hidden) => !levels.has(hidden))));
  }

  /** Hides every project of `known` but `project` and those nested in it, which all show again. */
  showOnly(project: string, known: Iterable<string>): Promise<void> {
    return this.store(hiddenToShowOnly(project, known), project);
  }

  showAll(): Promise<void> {
    return this.store(new Set());
  }

  /** Keeps `project` and the projects nested in it hidden, or shown alone, under their new names. */
  rename(project: string, renamed: string): Promise<void> {
    const focused = this.focused();
    const renamedFocus = focused === undefined ? undefined : renamedProject(focused, project, renamed) ?? focused;
    return this.store(withRenamed(this.all(), project, renamed), renamedFocus);
  }

  dispose(): void {
    this.changed.dispose();
  }

  private async store(hidden: ReadonlySet<string>, focused?: string): Promise<void> {
    await this.memento.update(HIDDEN_PROJECTS_STATE_KEY, [...hidden].sort());
    await this.memento.update(FOCUSED_PROJECT_STATE_KEY, focused);
    this.changed.fire();
  }
}
