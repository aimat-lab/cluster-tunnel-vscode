import * as vscode from "vscode";
import type { ClusterData } from "./clusterData";
import { Ctun, CtunError, RunOptions } from "./ctun";
import type { LoginOutcome } from "./loginBridge";
import { errorText, LoginForm, loginForm } from "./loginForm";
import type { LoginAttempt, LoginWindow } from "./loginWindow";
import type { Monitor } from "./windowBounds";

/** ctun's own window waits for a human inside the call, so allow far more than a normal call. */
const LOGIN_TIMEOUT_MS = 10 * 60_000;
const LIVE_POLL_INTERVAL_MS = 2_000;
const LIVE_POLL_ATTEMPTS = 15;

type LoginFailure = Extract<LoginOutcome, { status: "failed" }>;

/** `ctun.login.method`: ctun's own login window, or the extension's. */
export type LoginMethod = "window" | "vscode";

export interface LoginServices {
  ctun: Ctun;
  data: ClusterData;
  loginWindow: LoginWindow;
}

export interface LoginOptions {
  /** Replaces the configured limit as the form's budget. */
  sessionLimit?: number | null;
  /** A `Date.now()` time that ends the login and closes its window. */
  deadline?: number;
  /** Where the login window opens; without it, VS Code picks the place. */
  monitor?: Monitor;
}

/** Logs in to `cluster` and waits until its tunnel is live. */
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
    await services.data.refreshWithProjects();
  }
  return outcome;
}

async function logInWithForm(
  { ctun, data, loginWindow }: LoginServices,
  cluster: string,
  { sessionLimit, deadline, monitor }: LoginOptions,
): Promise<LoginOutcome> {
  let form: LoginForm;
  try {
    form = loginForm(await ctun.info(cluster), sessionLimit);
  } catch (error) {
    return showFailure(cluster, failureOf(error));
  }
  const logInWith: LoginAttempt = (credentials) =>
    attempt(data, ctun, cluster, ["--credentials-stdin"], {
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

/** Runs one `ctun login`; the cluster shows as logging in meanwhile. */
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
    const live = await waitUntilLive(ctun, cluster);
    return live ? { status: "live" } : { status: "failed", message: `The login finished, but ${cluster} is not live.` };
  } catch (error) {
    return failureOf(error);
  } finally {
    data.loggingIn.delete(cluster);
    data.notify();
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

async function waitUntilLive(ctun: Ctun, cluster: string): Promise<boolean> {
  for (let attempt = 0; attempt < LIVE_POLL_ATTEMPTS; attempt++) {
    const [status] = await ctun.status(cluster);
    if (status?.live) {
      return true;
    }
    await new Promise((resolve) => setTimeout(resolve, LIVE_POLL_INTERVAL_MS));
  }
  return false;
}

/** The outcome of a login that threw a `CtunError`; rethrows anything else, as that is a bug. */
function failureOf(error: unknown): LoginFailure {
  if (!(error instanceof CtunError)) {
    throw error;
  }
  // A timeout says nothing on stderr; the error's own message names it.
  return { status: "failed", message: errorText(error.stderr) || error.message };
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
