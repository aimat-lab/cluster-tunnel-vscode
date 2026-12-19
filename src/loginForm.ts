import type { ClusterInfo } from "./ctun";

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
export function loginForm(info: ClusterInfo, sessionLimit: number | null = info.budget.session_limit): LoginForm {
  return {
    cluster: info.cluster,
    requiresOtp: info.requires_otp,
    requiresPassword: info.requires_password,
    budgetUnit: info.budget.unit,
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

/** The message inside the box ctun draws around an error, or all of `stderr` when there is no box. */
export function errorText(stderr: string): string {
  const boxed = [...stderr.matchAll(/^│(.*)│\s*$/gm)].map((line) => line[1].trim());
  return boxed.length > 0 ? boxed.join(" ").trim() : stderr.trim();
}
