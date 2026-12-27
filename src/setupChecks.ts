import { CtunErrorKind, MINIMUM_CTUN_VERSION } from "./ctun";
import type { LoginMethod } from "./login";
import { isOutdated, SkillCopy } from "./skill";
import { isOlder } from "./versions";

/** `off`: an optional feature nobody set up; `broken`: needs a fix or an update; `plain`: a preference or a link, with no state to check. */
export type SetupHealth = "ok" | "off" | "broken" | "checking" | "plain";

/** What a click on a setup row does. */
export type SetupFix = { kind: "setting"; id: string } | { kind: "command"; command: string };

export interface SetupCheck {
  label: string;
  health: SetupHealth;
  description: string;
  tooltip?: string;
  /** The codicon of a `plain` row; the other rows show their health. */
  icon?: string;
  fix?: SetupFix;
  children?: SetupCheck[];
}

export interface SetupInputs {
  ctunPath: string;
  /** What `ctun --version` printed; undefined while unknown. */
  ctunVersion: string | undefined;
  /** False until the first refresh finished. */
  refreshed: boolean;
  ctunError: { kind: CtunErrorKind; message: string } | undefined;
  clusterCount: number;
  loginMethod: LoginMethod;
  /** The installed copies of ctun's skill, undefined while unknown, and the version that belongs to this ctun. */
  skill: { copies: SkillCopy[] | undefined; latest: string | undefined };
  /** One row per registered add-on. */
  addOnChecks: SetupCheck[];
}

const LOGIN_METHOD_LABELS: Record<LoginMethod, string> = {
  vscode: "VS Code window",
  window: "ctun's login window",
};

/** The rows of the Setup view, top to bottom. */
export function setupChecks(inputs: SetupInputs): SetupCheck[] {
  return [ctunCheck(inputs), clustersCheck(inputs), loginMethodCheck(inputs), skillCheck(inputs.skill), ...inputs.addOnChecks];
}

function ctunCheck({ ctunPath, ctunVersion, refreshed, ctunError }: SetupInputs): SetupCheck {
  const fix: SetupFix = { kind: "setting", id: "ctun.path" };
  if (ctunError?.kind === "not_found") {
    return { label: "ctun", health: "broken", description: `not found at ${ctunPath}`, fix };
  }
  if (ctunVersion !== undefined && isOlder(ctunVersion, MINIMUM_CTUN_VERSION)) {
    return {
      label: "ctun",
      health: "broken",
      description: `${ctunVersion}, needs ${MINIMUM_CTUN_VERSION} or newer`,
      tooltip: `${ctunPath} is too old to list and edit jobs. Update it, e.g. with: uv tool upgrade cluster-tunnel`,
      fix,
    };
  }
  if (ctunError?.kind === "wsl_setup_needed") {
    return { label: "ctun", health: "broken", description: "needs setup in WSL", tooltip: ctunError.message, fix };
  }
  if (ctunError) {
    return { label: "ctun", health: "broken", description: "fails", tooltip: ctunError.message, fix };
  }
  if (!refreshed) {
    return { label: "ctun", health: "checking", description: "checking…", fix };
  }
  return { label: "ctun", health: "ok", description: ctunVersion ?? ctunPath, tooltip: ctunPath, fix };
}

function clustersCheck({ refreshed, ctunError, clusterCount }: SetupInputs): SetupCheck {
  const fix: SetupFix = { kind: "command", command: "ctun.openConfig" };
  if (!refreshed || ctunError) {
    return { label: "Clusters", health: "checking", description: "needs a working ctun", fix };
  }
  if (clusterCount === 0) {
    return { label: "Clusters", health: "broken", description: "none in the ctun config", fix };
  }
  return { label: "Clusters", health: "ok", description: `${clusterCount} configured`, fix };
}

function loginMethodCheck({ loginMethod }: SetupInputs): SetupCheck {
  return {
    label: "Login",
    health: "plain",
    icon: "key",
    description: LOGIN_METHOD_LABELS[loginMethod],
    fix: { kind: "setting", id: "ctun.login.method" },
  };
}

/** One row while every copy is in the same state, else one child per system. */
function skillCheck({ copies, latest }: SetupInputs["skill"]): SetupCheck {
  const label = "Claude skill";
  const fix: SetupFix = { kind: "command", command: "ctun.installSkill" };
  if (copies === undefined) {
    return { label, health: "checking", description: "checking…", fix };
  }
  const rows = copies.map((copy) => ({ label: copy.system, ...skillState(copy, latest), tooltip: copy.skillDir, fix }));
  const tooltip = copies.map((copy) => copy.skillDir).join("\n");
  if (rows.every((row) => row.description === rows[0].description)) {
    return { ...rows[0], label, tooltip };
  }
  const outdated = rows.some((row) => row.health === "broken");
  return {
    label,
    health: outdated ? "broken" : "ok",
    description: outdated ? `update to ${latest}` : `differs between ${copies.map((copy) => copy.system).join(" and ")}`,
    tooltip,
    fix,
    children: rows,
  };
}

/** The skill is optional: ctun works without Claude Code, so a missing one is grey, not amber. */
function skillState(copy: SkillCopy, latest: string | undefined): Pick<SetupCheck, "health" | "description"> {
  if (!copy.installed) {
    return { health: "off", description: "not installed" };
  }
  if (isOutdated(copy, latest)) {
    return { health: "broken", description: `${copy.version ?? "no version"}, update to ${latest}` };
  }
  const version = copy.version ?? "installed";
  return { health: "ok", description: latest === undefined ? version : `${version}, up to date` };
}
