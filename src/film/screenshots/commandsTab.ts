import type { Screenshot } from "../readmeImage";

/** The commands sent to one cluster, with the state of each job they submitted. */
export const commandsTab: Screenshot = {
  name: "commands-tab",
  size: { width: 1040, height: 860 },
  area: ".part.editor",

  async prepare(window) {
    await window.runCommand("ctun: Show Commands Sent");
    await window.pick("atlas");
    const transcript = await window.webviewWith(".bubble");
    await transcript.getByRole("button", { name: "Refresh", exact: true }).waitFor();
    await window.moveMouseAway();
  },
};
