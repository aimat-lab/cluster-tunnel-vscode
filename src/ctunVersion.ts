import type { Ctun } from "./ctun";

/** `ctun --version`, asked once per launcher path. */
export class CtunVersion {
  private last: { ctunPath: string; version: Promise<string | undefined> } | undefined;

  constructor(
    private readonly ctun: () => Ctun,
    private readonly ctunPath: () => string,
  ) {}

  /** Undefined when ctun fails. */
  get(): Promise<string | undefined> {
    const ctunPath = this.ctunPath();
    if (this.last?.ctunPath !== ctunPath) {
      this.last = { ctunPath, version: this.ctun().version().catch(() => undefined) };
    }
    return this.last.version;
  }
}
