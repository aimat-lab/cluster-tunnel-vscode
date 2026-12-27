import type { LoginNeeds } from "./ctun";

/** What the login form shows; a field the cluster doesn't need is left out. */
export interface LoginForm {
  cluster: string;
  requiresOtp: boolean;
  requiresPassword: boolean;
  budgetUnit: string;
  /** Prefills the budget; null is no limit. */
  budgetLimit: number | null;
}

/** The form's fields as typed; a field that was left out is empty. */
export interface LoginEntries {
  otp: string;
  password: string;
  budget: string;
}

/** The JSON `ctun login --credentials-stdin` reads. */
export interface Credentials {
  password: string;
  otp: string | null;
  limit: number;
}

/** ctun's limit for a session without one; with `null` it would use the limit in its config. */
const NO_LIMIT = -1;

/** `sessionLimit` replaces the configured limit; like in ctun, a negative one is no limit. */
export function loginForm(cluster: string, needs: LoginNeeds, sessionLimit: number | null = needs.session_limit): LoginForm {
  return {
    cluster,
    requiresOtp: needs.requires_otp,
    requiresPassword: needs.requires_password,
    budgetUnit: needs.budget_unit,
    budgetLimit: sessionLimit !== null && sessionLimit < 0 ? null : sessionLimit,
  };
}

export function toCredentials(entries: LoginEntries): Credentials {
  const budget = entries.budget.trim();
  return {
    password: entries.password,
    otp: entries.otp === "" ? null : entries.otp,
    limit: budget === "" ? NO_LIMIT : Number(budget),
  };
}

/** The top line of the box ctun draws around an error. */
const ERROR_BOX_TOP = /^[╭┌]─+ Error ─+[╮┐]\s*$/gm;

/** What a failed `ctun login -v` printed: the error in ctun's box, and above it ssh's log. */
export interface LoginError {
  message: string;
  sshLog: string;
}

/** Without a box, all of `stderr` is the message. */
export function loginError(stderr: string): LoginError {
  const boxTop = [...stderr.matchAll(ERROR_BOX_TOP)].at(-1);
  if (boxTop === undefined) {
    return { message: stderr.trim(), sshLog: "" };
  }
  const boxed = [...stderr.slice(boxTop.index).matchAll(/^│(.*)│\s*$/gm)].map((line) => line[1].trim());
  return { message: boxed.join(" ").trim(), sshLog: stderr.slice(0, boxTop.index).trim() };
}
