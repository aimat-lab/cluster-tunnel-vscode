import { Cursor } from "../cursor";
import type { Clip } from "../readmeImage";
import { dragInWebview } from "../webviewDrag";

const SWEEP_JOBS = ["48231", "48230", "48229"];
const PROJECT = "solubility/learning-rate";

/** Three jobs without a project are selected and dropped on one. */
export const dragJobs: Clip = {
  name: "drag-jobs",
  // Wide enough for every column of the table beside the sidebar.
  size: { width: 1470, height: 740 },

  async prepare(window) {
    await window.runCommand("ctun: Show Cluster Jobs");
    await window.showSidebar();
    await window.page.getByRole("treeitem", { name: "solubility" }).locator(".monaco-tl-twistie").click();
    await window.webviewWith(".job");
  },

  async play(window) {
    const { page } = window;
    const table = await window.webviewWith(".job");
    const job = (id: string) => table.locator(`.job[data-row-key="atlas/${id}"]`);
    const cursor = await Cursor.showAt(page, { x: 760, y: 420 });
    await page.waitForTimeout(800);
    for (const id of SWEEP_JOBS) {
      await cursor.click(job(id), "Control");
      await page.waitForTimeout(250);
    }
    const dropTarget = table.locator(`.drop-targets [data-project="${PROJECT}"]`);
    await dragInWebview(cursor, table, job(SWEEP_JOBS[0]), dropTarget);
    await table.locator(".job-rows [data-project]", { hasText: "Unassigned" }).waitFor({ state: "detached" });
    await table.locator(".job.selected").first().waitFor({ state: "detached" });
    await page.waitForTimeout(2500);
  },
};
