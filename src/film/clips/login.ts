import * as path from "path";
import type { Page } from "playwright-core";
import { Cursor } from "../cursor";
import type { Clip } from "../readmeImage";
import { Recording } from "../recording";

const CLUSTER = "nimbus";
const TYPING_DELAY_MS = 90;

/** A click on "Log in", the form in its own window, and the cluster that comes to life. */
export const login: Clip = {
  name: "login",
  size: { width: 1100, height: 620 },
  loggedOut: [CLUSTER],

  async prepare(window) {
    await window.runCommand("ctun: Show Cluster Jobs");
    await window.showSidebar();
    await window.webviewWith(".job");
  },

  async play(window) {
    const { page } = window;
    const clusters = await window.webviewWith(".cluster");
    const cluster = clusters.locator(`[data-cluster="${CLUSTER}"]`);
    const cursor = await Cursor.showAt(page, { x: 520, y: 330 });
    await page.waitForTimeout(700);

    const loginWindow = window.nextWindow();
    await cursor.click(cluster.getByRole("button", { name: "Log in" }));
    const loginPage = await loginWindow;
    const form = await window.webviewWith("#otp", loginPage);
    const recording = await Recording.start(loginPage, path.join(window.folder, "login-recording"));
    await loginPage.waitForTimeout(600);
    await form.locator("#otp").focus();
    await typeCredentials(loginPage);
    const closed = loginPage.waitForEvent("close");
    await loginPage.keyboard.press("Enter");
    await closed;

    await cluster.getByRole("button", { name: "Log out" }).waitFor();
    await page.waitForTimeout(3000);
    return recording.stop();
  },
};

/** Like a person with the keyboard; the budget is prefilled. */
async function typeCredentials(page: Page): Promise<void> {
  await page.keyboard.type("492816", { delay: TYPING_DELAY_MS });
  await page.keyboard.press("Tab");
  await page.keyboard.type("not-a-password", { delay: TYPING_DELAY_MS / 2 });
  await page.waitForTimeout(500);
}
