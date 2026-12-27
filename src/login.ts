import * as vscode from "vscode";
import type { ClusterData } from "./clusterData";
import { Ctun, CtunError, LoginNeeds, RunOptions } from "./ctun";
import type { LoginOutcome } from "./loginBridge";
import { loginError, LoginForm, loginForm } from "./loginForm";
import type { LoginAttempt, LoginWindow } from "./loginWindow";
import type { Monitor } from "./windowBounds";

/** ctun's own window waits for a human inside the call, so allow far more than a normal call. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;

type LoginFailure = Extract<LoginOutcome, { status: "failed" }>;

/** `ctun.login.method`: ctun's own login window, or the extension's. */
export type LoginMethod = "window" | "vscode";

export interface LoginServices {
  ctun: Ctun;
  data: ClusterData;
  loginWindow: LoginWindow;
}

export interface LoginOptions {
  /** What the form asks for, if known; otherwise ctun is asked first, which delays the window. */
  needs?: LoginNeeds;
  /** Replaces the configured limit as the form's budget. */
  sessionLimit?: number | null;
  /** A `Date.now()` time that ends the login and closes its window. */
  deadline?: number;
  /** Where the login window opens; without it, VS Code picks the place. */
  monitor?: Monitor;
}

/** Logs in to `cluster`; the views refresh behind the returned outcome. */
export async function logIn(
  services: LoginServices,
  cluster: string,
  method: LoginMethod,
  options: LoginOptions = {},
): Promise<LoginOutcome> {
  const outcome =
    method === "vscode"
      ? await logInWithForm(services, cluster, options)
      : await logInWithCtunWindow(services, cluster);
  if (outcome.status === "live") {
    void vscode.window.showInformationMessage(`ctun: ${cluster} connected.`);
  }
  if (outcome.status !== "cancelled") {
    void services.data.refreshAfterLogin(cluster);
  }
  return outcome;
}

async function logInWithForm(
  { ctun, data, loginWindow }: LoginServices,
  cluster: string,
  { needs, sessionLimit, deadline, monitor }: LoginOptions,
): Promise<LoginOutcome> {
  let form: LoginForm;
  try {
    form = loginForm(cluster, needs ?? (await ctun.loginNeeds(cluster)), sessionLimit);
  } catch (error) {
    return showFailure(cluster, failureOf(error));
  }
  const logInWith: LoginAttempt = (credentials) =>
    attempt(data, ctun, cluster, ["--credentials-stdin", "--verbose"], {
      // The secrets go to ctun on stdin only, never in argv or the environment.
      input: JSON.stringify(credentials),
      timeoutMs: deadline === undefined ? LOGIN_TIMEOUT_MS : Math.max(1, deadline - Date.now()),
    });
  return loginWindow.logIn(form, logInWith, { deadline, monitor });
}

async function logInWithCtunWindow({ ctun, data }: LoginServices, cluster: string): Promise<LoginOutcome> {
  const outcome = await attempt(data, ctun, cluster, ["--interactive"], { timeoutMs: LOGIN_TIMEOUT_MS });
  return outcome.status === "failed" ? showFailure(cluster, outcome) : outcome;
}

/** Runs one `ctun login`, which succeeds only with a live tunnel. After a success the cluster still shows as logging in. */
async function attempt(
  data: ClusterData,
  ctun: Ctun,
  cluster: string,
  loginArgs: readonly string[],
  options: RunOptions,
): Promise<LoginOutcome> {
  data.loggingIn.add(cluster);
  data.notify();
  try {
    await ctun.run(["-t", cluster, "login", ...loginArgs], options);
    return { status: "live" };
  } catch (error) {
    data.loggingIn.delete(cluster);
    data.notify();
    return failureOf(error);
  }
}

export async function logOut(ctun: Ctun, data: ClusterData, cluster: string): Promise<void> {
  try {
    await ctun.run(["-t", cluster, "logout"]);
  } catch (error) {
    showCtunError(`Logout from ${cluster} failed`, error);
  }
  await data.refreshWithProjects();
}

/** The outcome of a login that threw a `CtunError`; rethrows anything else, as that is a bug. */
function failureOf(error: unknown): LoginFailure {
  if (!(error instanceof CtunError)) {
    throw error;
  }
  // A timeout says nothing on stderr; the error's own message names it.
  const { message, sshLog } = loginError(error.stderr);
  return { status: "failed", message: message || error.message, sshLog };
}

function showFailure(cluster: string, failure: LoginFailure): LoginFailure {
  void vscode.window.showErrorMessage(`Login to ${cluster} failed: ${failure.message}`);
  return failure;
}

/** Shows a `CtunError`; rethrows anything else, as that is a bug. */
function showCtunError(headline: string, error: unknown): asserts error is CtunError {
  if (!(error instanceof CtunError)) {
    throw error;
  }
  void vscode.window.showErrorMessage(`${headline}: ${error.message}`);
}
