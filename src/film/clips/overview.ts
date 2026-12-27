import type { Frame } from "playwright-core";
import { Cursor } from "../cursor";
import type { Clip } from "../readmeImage";

const JOB = "atlas/48236";
/** Its ID in the default dashboard. */
const WAIT_DISTRIBUTION_PANE = "3";

/** The tour at the top of the README: clusters, jobs, one job's details, then the usage dashboard. */
export const overview: Clip = {
  name: "overview",
  size: { width: 1470, height: 860 },

  async prepare(window) {
    await window.runCommand("ctun: Show Cluster Jobs");
    await window.showSidebar();
    const clusters = await window.webviewWith(".usage-button");
    await clusters.locator(".usage-button").click();
    await showTotalHours(await window.webviewWith(".mark"));
    await window.page.getByRole("tab", { name: "Cluster jobs" }).click();
    await window.webviewWith(".job");
  },

  async play(window) {
    const { page } = window;
    const table = await window.webviewWith(".job");
    const clusters = await window.webviewWith(".usage-button");
    const job = table.locator(`.job[data-row-key="${JOB}"]`);
    const cursor = await Cursor.showAt(page, { x: 900, y: 620 });
    await page.waitForTimeout(1800);
    await cursor.click(job);
    await table.locator(".details-row").waitFor();
    await page.waitForTimeout(2800);
    await cursor.click(clusters.locator(".usage-button"));
    await page.waitForTimeout(4500);
  },
};

/** Puts the hours per project beside the waits, in place of the wait distribution. */
async function showTotalHours(dashboard: Frame): Promise<void> {
  const pane = dashboard.locator(`.pane[data-pane="${WAIT_DISTRIBUTION_PANE}"]`);
  await pane.getByRole("button", { name: "Edit plot" }).click();
  await pane.locator('select[data-key$=":plot"]').selectOption({ label: "Total hours" });
  await pane.getByRole("button", { name: "Edit plot" }).click();
}
