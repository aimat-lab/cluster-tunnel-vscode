import * as assert from "assert";
import * as vscode from "vscode";

const EXTENSION_ID = "AiMatGroup.cluster-tunnel";
const WEBVIEW_TIMEOUT_MS = 20_000;

/** Entry point VS Code calls inside the Extension Development Host. */
export async function run(): Promise<void> {
  const extension = vscode.extensions.getExtension(EXTENSION_ID);
  assert.ok(extension, `${EXTENSION_ID} is not loaded`);
  await extension.activate();
  assert.ok(extension.isActive, "extension did not activate");

  const ctunPath = vscode.workspace.getConfiguration("ctun").get<string>("path");
  assert.strictEqual(ctunPath, "ctun");
  console.log("host suite: extension activated");

  await showsClusterUsage();
  console.log("host suite: Cluster usage opened and its script ran");
}

async function showsClusterUsage(): Promise<void> {
  const firstMessage = firstWebviewMessage();
  await vscode.commands.executeCommand("ctun.showUsage");
  assert.deepStrictEqual(await firstMessage, { type: "ready" });
  const tabLabels = vscode.window.tabGroups.all.flatMap((group) => group.tabs.map((tab) => tab.label));
  assert.ok(tabLabels.includes("Cluster usage"), `open tabs: ${tabLabels.join(", ")}`);
}

/** The first message of the next webview panel. Its script sends `ready` as its last step, so not if it failed to load or run. */
function firstWebviewMessage(): Promise<unknown> {
  const createWebviewPanel = vscode.window.createWebviewPanel;
  return new Promise((resolve, reject) => {
    setTimeout(() => reject(new Error("the webview sent no message")), WEBVIEW_TIMEOUT_MS);
    vscode.window.createWebviewPanel = (...panelArguments) => {
      vscode.window.createWebviewPanel = createWebviewPanel;
      const panel = createWebviewPanel(...panelArguments);
      panel.webview.onDidReceiveMessage(resolve);
      return panel;
    };
  });
}
