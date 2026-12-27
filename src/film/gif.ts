import { execFileSync } from "child_process";
import * as fs from "fs";
import * as path from "path";
import ffmpegPath = require("ffmpeg-static");
import type { Footage } from "./recording";

const FRAMES_PER_SECOND = 15;

/** One palette for the whole clip and no dithering: the UI has few colours, and still areas then cost no bytes. */
const TO_GIF = [
  "split[forPalette][forGif]",
  "[forPalette]palettegen[palette]",
  "[forGif][palette]paletteuse=dither=none:diff_mode=rectangle",
].join(";");

/** Writes `footage` as a looping GIF to `gifFile`, with `inset` centred over it while that window was open. */
export function writeGif(footage: Footage, inset: Footage | undefined, gifFile: string): void {
  const inputs = [footage, ...(inset ? [inset] : [])].flatMap((source) => ["-f", "concat", "-i", writeFrameList(source)]);
  const filter = inset ? `${insetOver(inset.startedAt - footage.startedAt)},${TO_GIF}` : `fps=${FRAMES_PER_SECOND},${TO_GIF}`;
  execFileSync(String(ffmpegPath), ["-v", "error", "-y", ...inputs, "-filter_complex", filter, "-loop", "0", gifFile]);
}

/** Lays the second input, with a thin frame, over the first one, `delay` seconds after its start. */
function insetOver(delay: number): string {
  return [
    `[0]fps=${FRAMES_PER_SECOND}[window]`,
    `[1]fps=${FRAMES_PER_SECOND},pad=iw+2:ih+2:1:1:color=0x5a5a5a,setpts=PTS+${delay}/TB[inset]`,
    "[window][inset]overlay=(W-w)/2:(H-h)/2:eof_action=pass",
  ].join(";");
}

function writeFrameList({ folder, frames }: Footage): string {
  const frameList = path.join(folder, "frames.txt");
  const entries = frames.map(({ file, duration }) => `file '${path.basename(file)}'\nduration ${duration}\n`);
  // ffmpeg ignores the duration of the last entry, so the last frame is listed twice.
  fs.writeFileSync(frameList, [...entries, entries[entries.length - 1]].join(""));
  return frameList;
}
