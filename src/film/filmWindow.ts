import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { downloadAndUnzipVSCode } from "@vscode/test-electron";
import { _electron, ElectronApplication, Frame, Page } from "playwright-core";
import { CLUSTER_FOLDER_VARIABLE, ClusterFiles } from "./mockCtun/clusterFiles";
import { demoClusters } from "./mockCtun/demoClusters";
import { makeLauncher } from "./mockCtun/launcher";

/** Pinned, because clips find VS Code's own controls by their labels, which may change between versions. */
const VSCODE_VERSION = "1.147.0";
const EXTENSION_ROOT = path.resolve(__dirname, "../..");
/** Fails a clip soon when a control it looks for is gone. */
const CONTROL_TIMEOUT_MS = 15_000;
/** The first start of a fresh VS Code on a busy machine. */
const STARTUP_TIMEOUT_MS = 60_000;

/** Takes away what is not about the extension, or would differ between two filmings. */
const QUIET_SETTINGS = {
  "chat.disableAIFeatures": true,
  "extensions.ignoreRecommendations": true,
  "git.enabled": false,
  "security.workspace.trust.enabled": false,
  "telemetry.telemetryLevel": "off",
  "update.mode": "none",
  "window.commandCenter": false,
  "window.customTitleBarVisibility": "never",
  "window.menuBarVisibility": "hidden",
  "window.restoreWindows": "none",
  "window.titleBarStyle": "native",
  "workbench.colorTheme": "Default Dark Modern",
  "workbench.layoutControl.enabled": false,
  "workbench.startupEditor": "none",
  "workbench.tips.enabled": false,
};

export interface WindowSize {
  width: number;
  height: number;
}

/** A fresh VS Code that runs this extension on the mock ctun; call `waitUntilReady` first, and always `close`. */
export class FilmWindow {
  private constructor(
    private readonly app: ElectronApplication,
    readonly page: Page,
    /** For the files of this window and its recordings; `close` deletes it. */
    readonly folder: string,
    private readonly size: WindowSize,
  ) {}

  /** `pixelRatio` 2 makes every picture twice as sharp, and four times as large. */
  static async open(size: WindowSize, pixelRatio: 1 | 2, loggedOut: readonly string[]): Promise<FilmWindow> {
    const executablePath = await downloadAndUnzipVSCode(VSCODE_VERSION);
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ctun-film-"));
    const clusterFolder = path.join(folder, "clusters");
    const clusterFiles = new ClusterFiles(clusterFolder);
    for (const cluster of demoClusters(new Date())) {
      cluster.status.live = !loggedOut.includes(cluster.status.cluster);
      clusterFiles.write(cluster);
    }
    writeSettings(folder, { ...QUIET_SETTINGS, "ctun.path": makeLauncher(folder) });
    const app = await _electron.launch({
      executablePath,
      args: [
        `--extensionDevelopmentPath=${EXTENSION_ROOT}`,
        `--user-data-dir=${path.join(folder, "user-data")}`,
        `--extensions-dir=${path.join(folder, "extensions")}`,
        `--force-device-scale-factor=${pixelRatio}`,
        "--skip-welcome",
        "--skip-release-notes",
        "--disable-workspace-trust",
      ],
      env: filmEnvironment(folder, clusterFolder),
    });
    const page = await app.firstWindow();
    page.setDefaultTimeout(CONTROL_TIMEOUT_MS);
    return new FilmWindow(app, page, folder, size);
  }

  /** Gives the window its size and waits until the extension shows the mock's clusters. */
  async waitUntilReady(): Promise<void> {
    await this.app.evaluate(({ BrowserWindow }, size) => {
      const [window] = BrowserWindow.getAllWindows();
      window.unmaximize();
      window.setContentSize(size.width, size.height);
    }, this.size);
    const connected = this.page.locator(".statusbar-item", { hasText: /ctun · \d of \d connected/ });
    await connected.waitFor({ timeout: STARTUP_TIMEOUT_MS });
    // On a busy machine VS Code complains about its own slow start.
    await this.runCommand("Notifications: Clear All Notifications");
  }

  /** Runs a command from the Command Palette, by its full title. */
  async runCommand(title: string): Promise<void> {
    await this.page.keyboard.press("F1");
    await this.page.keyboard.type(title);
    await this.pick(title);
  }

  /** Clicks a row of the open quick pick. */
  async pick(text: string): Promise<void> {
    await this.page.locator(".quick-input-list .monaco-list-row").filter({ hasText: text }).first().click();
  }

  /** Shows the Clusters and Projects views; folds Setup, which is about this machine. */
  async showSidebar(): Promise<void> {
    await this.page.locator(".activitybar").getByRole("tab", { name: "Clusters" }).click();
    await this.page.getByRole("button", { name: "Setup Section" }).click();
  }

  /** The next window VS Code opens, such as the login's; call it before the click that opens it. */
  nextWindow(): Promise<Page> {
    return this.app.waitForEvent("window");
  }

  /** Ends the hover effect of the last click. */
  async moveMouseAway(): Promise<void> {
    await this.page.mouse.move(0, 0);
  }

  /** The frame of the webview that contains `selector`, once it has rendered. */
  async webviewWith(selector: string, page = this.page): Promise<Frame> {
    const deadline = Date.now() + CONTROL_TIMEOUT_MS;
    while (Date.now() < deadline) {
      for (const frame of page.frames()) {
        if (frame !== page.mainFrame() && (await frame.locator(selector).count().catch(() => 0)) > 0) {
          return frame;
        }
      }
      await page.waitForTimeout(100);
    }
    throw new Error(`no webview shows ${selector}`);
  }

  async close(): Promise<void> {
    await this.app.close();
    fs.rmSync(this.folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

function writeSettings(folder: string, settings: object): void {
  const userFolder = path.join(folder, "user-data", "User");
  fs.mkdirSync(userFolder, { recursive: true });
  fs.writeFileSync(path.join(userFolder, "settings.json"), JSON.stringify(settings, null, 2));
}

/**
 * This machine's environment without its own tools and Claude folder: an empty `PATH`
 * keeps the extension from finding WSL and showing the state of the skill there.
 */
function filmEnvironment(folder: string, clusterFolder: string): Record<string, string> {
  const inherited = Object.entries(process.env).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && !/^(PATH|ELECTRON_.*|VSCODE_.*|CTUN_.*)$/i.test(entry[0]),
  );
  return {
    ...Object.fromEntries(inherited),
    PATH: "",
    CLAUDE_CONFIG_DIR: path.join(folder, "claude"),
    [CLUSTER_FOLDER_VARIABLE]: clusterFolder,
  };
}
