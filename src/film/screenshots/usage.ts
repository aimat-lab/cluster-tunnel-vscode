import type { Frame } from "playwright-core";
import type { FilmWindow } from "../filmWindow";
import type { Screenshot } from "../readmeImage";

const LONG_LIMIT = "limit 8.0 h";

/** What each project costs. */
export const usageProjects: Screenshot = {
  name: "usage-projects",
  size: { width: 1240, height: 540 },
  area: ".part.editor",

  async prepare(window) {
    const usage = await openPlot(window, "Total hours");
    await usage.getByLabel("Unit").selectOption({ label: "GPU hours" });
    await window.moveMouseAway();
  },
};

/** What a longer time limit costs in waiting time, on each cluster. */
export const usageWait: Screenshot = {
  name: "usage-wait",
  // Narrow, so the tooltip has no room right of 8 h and does not cover the longer limits.
  size: { width: 900, height: 720 },
  area: ".part.editor",

  async prepare(window) {
    const usage = await openPlot(window, "Wait by time limit");
    for (const area of await usage.locator(".hover-area").all()) {
      await area.hover();
      if (await usage.locator(".tooltip-title", { hasText: LONG_LIMIT }).isVisible()) {
        return;
      }
    }
    throw new Error(`no tooltip for ${LONG_LIMIT}`);
  },
};

/** Opens "Cluster usage" on the tab of one plot, once it is drawn. */
async function openPlot(window: FilmWindow, plot: string): Promise<Frame> {
  await window.runCommand("ctun: Show Cluster Usage");
  const usage = await window.webviewWith(".mark");
  await usage.getByRole("button", { name: plot, exact: true }).click();
  await usage.locator("h1").waitFor();
  return usage;
}
