import * as fs from "fs";
import * as path from "path";
import type { CDPSession, Page } from "playwright-core";

export interface RecordedFrame {
  file: string;
  /** Seconds the frame stays on screen. */
  duration: number;
}

export interface Footage {
  /** Holds the files of the frames. */
  folder: string;
  frames: RecordedFrame[];
  /** Of the first frame, in epoch seconds. */
  startedAt: number;
}

const REPAINT_EVERY_MS = 100;

/**
 * Records what the page shows: one PNG each time the picture changes. Chromium skips changes
 * while it is busy, and a page that then goes still never sends them, so one pixel keeps repainting.
 */
export class Recording {
  private readonly shots: { file: string; time: number }[] = [];

  /** When the page closed by itself, in epoch seconds. */
  private closedAt: number | undefined;

  private constructor(
    private readonly session: CDPSession,
    private readonly folder: string,
  ) {}

  static async start(page: Page, folder: string): Promise<Recording> {
    fs.mkdirSync(folder, { recursive: true });
    const session = await page.context().newCDPSession(page);
    const recording = new Recording(session, folder);
    page.once("close", () => (recording.closedAt = Date.now() / 1000));
    session.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
      const file = path.join(folder, `${String(recording.shots.length).padStart(5, "0")}.png`);
      fs.writeFileSync(file, Buffer.from(data, "base64"));
      recording.shots.push({ file, time: metadata.timestamp ?? Date.now() / 1000 });
      session.send("Page.screencastFrameAck", { sessionId }).catch(() => undefined); // The recording has stopped.
    });
    await page.evaluate(keepRepainting, REPAINT_EVERY_MS);
    await session.send("Page.startScreencast", { format: "png" });
    return recording;
  }

  /** Ends the recording, unless the page closed and ended it already. */
  async stop(): Promise<Footage> {
    const end = this.closedAt ?? Date.now() / 1000;
    if (this.closedAt === undefined) {
      await this.session.send("Page.stopScreencast");
    }
    const frames = this.shots.map(({ file, time }, index) => ({
      file,
      duration: Math.max(0, (this.shots[index + 1]?.time ?? end) - time),
    }));
    return { folder: this.folder, frames, startedAt: this.shots[0].time };
  }
}

/** Runs in the page: a pixel in the corner that switches between two shades nobody can tell apart. */
function keepRepainting(everyMs: number): void {
  // VS Code forbids `createElement` in its extra windows, such as the login's.
  const pixel = document.createElementNS("http://www.w3.org/1999/xhtml", "div") as HTMLElement;
  Object.assign(pixel.style, { position: "fixed", right: "0", bottom: "0", width: "1px", height: "1px", zIndex: "1000000" });
  document.body.append(pixel);
  let isLighter = false;
  setInterval(() => {
    isLighter = !isLighter;
    pixel.style.background = isLighter ? "#191919" : "#181818";
  }, everyMs);
}
