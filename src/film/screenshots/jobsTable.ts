import type { Screenshot } from "../readmeImage";

const OPEN_JOB = "atlas/48236";

/** Every cluster's jobs by project, one of them open with its note, commit and changes. */
export const jobsTable: Screenshot = {
  name: "jobs-table",
  size: { width: 1300, height: 950 },
  area: ".part.editor",

  async prepare(window) {
    await window.runCommand("ctun: Show Cluster Jobs");
    const table = await window.webviewWith(".job");
    await table.locator(`.job[data-row-key="${OPEN_JOB}"]`).click();
    await table.getByRole("button", { name: "Show commits since job" }).click();
    await table.locator(".commits summary").click();
    await table.locator(".commit-list li").first().waitFor();
    await window.moveMouseAway();
  },
};
