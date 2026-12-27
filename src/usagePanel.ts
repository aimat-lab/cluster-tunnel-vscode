import * as vscode from "vscode";
import type { ClusterData } from "./clusterData";
import type { JobHistory } from "./usage/jobHistory";
import type { UsageLayoutStore } from "./usage/usageLayoutStore";
import { buildUsageModel } from "./usage/usageModel";
import { applyMessage, UsageMessage, UsageState } from "./usage/usageState";
import { webviewHtml } from "./webviewHtml";

/** Each update runs `sacct` on every connected cluster's login node, and usage changes slowly. */
const AUTO_UPDATE_MS = 5 * 60_000;

/** What the panel needs from the rest of the extension. */
export interface UsagePanelServices {
  data: ClusterData;
  jobHistory: JobHistory;
  layout: UsageLayoutStore;
}

/** Messages the webview sends; it never gets data any other way than `postMessage`. */
type WebviewMessage = { type: "ready" } | { type: "refresh" } | UsageMessage;

/** The "Cluster usage" editor tab: where job hours went and how long jobs waited. */
export class UsagePanel {
  private static current: UsagePanel | undefined;

  /** Kept while the tab is open. */
  private opened: Pick<UsageState, "openPane" | "fullSizePane"> = {};
  private liveClusters: readonly string[];
  private updateTimer: NodeJS.Timeout | undefined;
  private readonly disposables: vscode.Disposable[] = [];

  static show(extensionUri: vscode.Uri, services: UsagePanelServices): UsagePanel {
    if (UsagePanel.current) {
      UsagePanel.current.panel.reveal();
      return UsagePanel.current;
    }
    const mediaRoot = vscode.Uri.joinPath(extensionUri, "media");
    const panel = vscode.window.createWebviewPanel("ctun.usage", "Cluster usage", vscode.ViewColumn.Active, {
      enableScripts: true,
      localResourceRoots: [mediaRoot],
    });
    UsagePanel.current = new UsagePanel(panel, mediaRoot, services);
    return UsagePanel.current;
  }

  private constructor(
    private readonly panel: vscode.WebviewPanel,
    mediaRoot: vscode.Uri,
    private readonly services: UsagePanelServices,
  ) {
    this.liveClusters = this.liveClusterNames();
    panel.iconPath = vscode.Uri.joinPath(mediaRoot, "clusters.svg");
    panel.webview.html = webviewHtml(panel.webview, mediaRoot, "usage", "Cluster usage");
    this.disposables.push(
      panel.webview.onDidReceiveMessage((message: WebviewMessage) => void this.handle(message)),
      panel.onDidChangeViewState(() => this.followVisibility()),
      panel.onDidDispose(() => this.dispose()),
      services.layout.onDidChange(() => this.post()),
      services.jobHistory.onDidChange(() => this.post()),
      services.data.onDidChange(() => this.followLogins()),
    );
    this.followVisibility();
  }

  private async handle(message: WebviewMessage): Promise<void> {
    switch (message.type) {
      case "ready":
        this.post();
        return;
      case "refresh":
        await this.services.jobHistory.reload();
        return;
      default:
        await this.change(message);
    }
  }

  private async change(message: UsageMessage): Promise<void> {
    const { layout, ...opened } = applyMessage(this.state(), message);
    this.opened = opened;
    await this.services.layout.set(layout);
  }

  private state(): UsageState {
    return { ...this.opened, layout: this.services.layout.get() };
  }

  /** Updates when the tab shows, and every few minutes while it stays visible. */
  private followVisibility(): void {
    const isUpdating = this.updateTimer !== undefined;
    // The view state also changes when a visible tab only gains or loses the focus.
    if (this.panel.visible === isUpdating) {
      return;
    }
    clearInterval(this.updateTimer);
    this.updateTimer = undefined;
    if (this.panel.visible) {
      void this.services.jobHistory.update();
      this.updateTimer = setInterval(() => void this.services.jobHistory.update(), AUTO_UPDATE_MS);
    }
  }

  /** The cluster data refreshes every minute; only a cluster that connected or dropped matters here. */
  private followLogins(): void {
    const before = this.liveClusters;
    this.liveClusters = this.liveClusterNames();
    const connected = this.liveClusters.filter((cluster) => !before.includes(cluster));
    if (connected.length === 0 && this.liveClusters.length === before.length) {
      return;
    }
    this.post();
    if (connected.length > 0 && this.panel.visible) {
      void this.services.jobHistory.update();
    }
  }

  private liveClusterNames(): string[] {
    return this.services.data.statuses.filter((status) => status.live).map((status) => status.cluster);
  }

  private post(): void {
    void this.panel.webview.postMessage({
      type: "model",
      model: buildUsageModel({ state: this.state(), clusters: this.services.jobHistory.clusters, now: new Date() }),
    });
  }

  private dispose(): void {
    clearInterval(this.updateTimer);
    this.disposables.forEach((disposable) => disposable.dispose());
    UsagePanel.current = undefined;
  }
}
