import * as vscode from "vscode";
import type { LoginOutcome } from "./loginBridge";
import { Credentials, LoginEntries, LoginForm, toCredentials } from "./loginForm";
import { webviewHtml } from "./webviewHtml";
import { centredOn, Monitor, Size } from "./windowBounds";

type WebviewMessage = { type: "ready" } | { type: "submit"; entries: LoginEntries } | { type: "cancel" };

/** Logs in with what was typed; a failure keeps the window open for another try. */
export type LoginAttempt = (credentials: Credentials) => Promise<LoginOutcome>;

/** One open window, from the first question to the outcome. */
interface OpenLogin {
  form: LoginForm;
  attempt: LoginAttempt;
  outcome: Promise<LoginOutcome>;
  /** Settles `outcome`. */
  finish: (outcome: LoginOutcome) => void;
  panel?: vscode.WebviewPanel;
  attempting: boolean;
  /** Nobody waits for another try any more. */
  expired: boolean;
}

/** The custom editor in package.json; only an editor can open in a window of a chosen size. */
const LOGIN_EDITOR = "ctun.login";
const LOGIN_SCHEME = "ctun-login";

/** VS Code makes no window with a title bar smaller than 400 × 270. */
const WINDOW_WIDTH = 400;
/** Title bar, heading, buttons and room for an error; a field adds `FIELD_HEIGHT`. */
const HEIGHT_WITHOUT_FIELDS = 199;
const FIELD_HEIGHT = 37;

/**
 * The command behind the public `vscode.openWith`. Only this internal one can open a new
 * window, and take its size. Seen in VS Code 1.142, 1.143 and 1.151.
 */
const INTERNAL_OPEN_WITH = "_workbench.openWith";
const NEW_WINDOW_GROUP = -3;

/** The login form in a small window of its own, at most one per cluster. */
export class LoginWindow implements vscode.CustomReadonlyEditorProvider {
  /** By the URI of the window's editor. */
  private readonly logins = new Map<string, OpenLogin>();

  static register(extensionUri: vscode.Uri): { loginWindow: LoginWindow; registration: vscode.Disposable } {
    const loginWindow = new LoginWindow(vscode.Uri.joinPath(extensionUri, "media"));
    return { loginWindow, registration: vscode.window.registerCustomEditorProvider(LOGIN_EDITOR, loginWindow) };
  }

  private constructor(private readonly mediaRoot: vscode.Uri) {}

  /**
   * Asks until `attempt` succeeds or the window closes, and returns the last outcome.
   * `deadline` (a `Date.now()` time) closes the window; `monitor` is where it opens. While
   * the cluster's window is open, another call waits for the same outcome.
   */
  async logIn(form: LoginForm, attempt: LoginAttempt, { deadline, monitor }: { deadline?: number; monitor?: Monitor } = {}): Promise<LoginOutcome> {
    // The window's title is the last part of the path.
    const uri = vscode.Uri.from({ scheme: LOGIN_SCHEME, path: `/Log in to ${form.cluster}` });
    const key = uri.toString();
    const open = this.logins.get(key);
    if (open) {
      return open.outcome;
    }
    let finish!: OpenLogin["finish"];
    const outcome = new Promise<LoginOutcome>((resolve) => (finish = resolve));
    const login: OpenLogin = { form, attempt, outcome, finish, attempting: false, expired: false };
    this.logins.set(key, login);
    const expiry = deadline === undefined ? undefined : setTimeout(() => expire(login), deadline - Date.now());
    try {
      await openInNewWindow(uri, windowSize(form), monitor);
      return await outcome;
    } finally {
      clearTimeout(expiry);
      this.logins.delete(key);
    }
  }

  openCustomDocument(uri: vscode.Uri): vscode.CustomDocument {
    return { uri, dispose: () => {} };
  }

  resolveCustomEditor(document: vscode.CustomDocument, panel: vscode.WebviewPanel): void {
    const login = this.logins.get(document.uri.toString());
    if (login === undefined) {
      // VS Code restored the window after a restart; nobody waits for this login any more.
      panel.dispose();
      return;
    }
    login.panel = panel;
    let lastOutcome: LoginOutcome = { status: "cancelled" };
    let closed = false;

    const submit = async (entries: LoginEntries) => {
      login.attempting = true;
      lastOutcome = await login.attempt(toCredentials(entries));
      login.attempting = false;
      if (lastOutcome.status === "failed") {
        if (!closed && !login.expired) {
          void panel.webview.postMessage({ type: "failed", message: lastOutcome.message });
          return;
        }
        void vscode.window.showErrorMessage(`Login to ${login.form.cluster} failed: ${lastOutcome.message}`);
      }
      login.finish(lastOutcome);
      if (!closed) {
        panel.dispose();
      }
    };

    panel.onDidDispose(() => {
      closed = true;
      // A running attempt still decides the outcome.
      if (!login.attempting) {
        login.finish(lastOutcome);
      }
    });
    panel.webview.options = { enableScripts: true, localResourceRoots: [this.mediaRoot] };
    panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
      switch (message.type) {
        case "ready":
          void panel.webview.postMessage({ type: "form", form: login.form });
          return;
        case "submit":
          if (!login.attempting) {
            void submit(message.entries);
          }
          return;
        case "cancel":
          panel.dispose();
          return;
      }
    });
    panel.webview.html = webviewHtml(panel.webview, this.mediaRoot, "login", "Log in");
  }
}

/** Closes the window, or lets a running attempt be the last one. */
function expire(login: OpenLogin): void {
  login.expired = true;
  if (!login.attempting) {
    login.panel?.dispose();
    login.finish({ status: "cancelled" });
  }
}

function windowSize({ requiresOtp, requiresPassword }: LoginForm): Size {
  const budgetField = 1;
  const fieldCount = Number(requiresOtp) + Number(requiresPassword) + budgetField;
  return { width: WINDOW_WIDTH, height: HEIGHT_WITHOUT_FIELDS + fieldCount * FIELD_HEIGHT };
}

/** Opens `uri` in a window of `size`, or of VS Code's default size where the internal command fails. */
async function openInNewWindow(uri: vscode.Uri, size: Size, monitor: Monitor | undefined): Promise<void> {
  const window = { bounds: monitor ? centredOn(monitor, size) : size, compact: true, alwaysOnTop: true };
  try {
    await vscode.commands.executeCommand(INTERNAL_OPEN_WITH, uri, LOGIN_EDITOR, [NEW_WINDOW_GROUP, { auxiliary: window }]);
  } catch {
    await vscode.commands.executeCommand("workbench.action.newEmptyEditorWindow");
    await vscode.commands.executeCommand("vscode.openWith", uri, LOGIN_EDITOR, vscode.ViewColumn.Active);
  }
}
