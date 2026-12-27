// `npm run film` makes every image of the README, `npm run film -- drag-jobs` only the named ones.
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { dragJobs } from "./clips/dragJobs";
import { login } from "./clips/login";
import { overview } from "./clips/overview";
import { FilmWindow } from "./filmWindow";
import { writeGif } from "./gif";
import { Clip, isClip, Screenshot } from "./readmeImage";
import { Recording } from "./recording";
import { commandsTab } from "./screenshots/commandsTab";
import { jobsTable } from "./screenshots/jobsTable";
import { usageProjects, usageWait } from "./screenshots/usage";

/** In the order of the README. */
const IMAGES: readonly (Clip | Screenshot)[] = [overview, login, jobsTable, usageProjects, usageWait, dragJobs, commandsTab];
const IMAGE_FOLDER = path.resolve(__dirname, "../../docs/images");
/** Lets fading hover effects and progress bars end before a screenshot. */
const SETTLE_MS = 1500;

async function main(names: readonly string[]): Promise<void> {
  const unknown = names.filter((name) => !IMAGES.some((image) => image.name === name));
  if (unknown.length > 0) {
    throw new Error(`no image ${unknown.join(", ")}; there are: ${IMAGES.map((image) => image.name).join(", ")}`);
  }
  for (const image of IMAGES) {
    if (names.length === 0 || names.includes(image.name)) {
      const file = await make(image);
      console.log(`${file}: ${(fs.statSync(file).size / 1e6).toFixed(1)} MB`);
    }
  }
}

/** Makes `image` in a window of its own; a failure leaves its old file and a screenshot of where it stopped. */
async function make(image: Clip | Screenshot): Promise<string> {
  const window = await FilmWindow.open(image.size, isClip(image) ? 1 : 2, image.loggedOut ?? []);
  try {
    await window.waitUntilReady();
    await image.prepare(window);
    return isClip(image) ? await film(image, window) : await takeScreenshot(image, window);
  } catch (error) {
    const failure = path.join(os.tmpdir(), `ctun-film-${image.name}-failed.png`);
    await window.page.screenshot({ path: failure });
    console.error(`${image.name} failed; the window then: ${failure}`);
    throw error;
  } finally {
    await window.close();
  }
}

async function film(clip: Clip, window: FilmWindow): Promise<string> {
  const file = path.join(IMAGE_FOLDER, `${clip.name}.gif`);
  const recording = await Recording.start(window.page, path.join(window.folder, "recording"));
  const inset = await clip.play(window);
  writeGif(await recording.stop(), inset ?? undefined, file);
  return file;
}

async function takeScreenshot({ name, area }: Screenshot, window: FilmWindow): Promise<string> {
  const file = path.join(IMAGE_FOLDER, `${name}.png`);
  await window.page.waitForTimeout(SETTLE_MS);
  const clip = await window.page.locator(area).boundingBox();
  if (clip === null) {
    throw new Error(`not on screen: ${area}`);
  }
  await window.page.screenshot({ path: file, clip });
  return file;
}

main(process.argv.slice(2)).catch((error) => {
  console.error(error);
  process.exit(1);
});
