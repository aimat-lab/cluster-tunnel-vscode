import type { FilmWindow, WindowSize } from "./filmWindow";
import type { Footage } from "./recording";

/** What a GIF and a screenshot of the README have in common. */
interface ReadmeImage {
  /** Its file in `docs/images`, without the extension. */
  name: string;
  size: WindowSize;
  /** The clusters without a tunnel at the start; none without it. */
  loggedOut?: readonly string[];
  /** Brings the window to the first frame of a clip, or to what a screenshot shows. */
  prepare(window: FilmWindow): Promise<void>;
}

/** A GIF, for what the viewer has to see move. */
export interface Clip extends ReadmeImage {
  /**
   * What the viewer sees; throws when the feature does not do what the clip is there to show.
   * Returns the footage of a second window, if any, to show over the first.
   */
  play(window: FilmWindow): Promise<Footage | void>;
}

/** A PNG in double resolution, for what the viewer has to read. */
export interface Screenshot extends ReadmeImage {
  /** Selects the part of the window it shows. */
  area: string;
}

export function isClip(image: Clip | Screenshot): image is Clip {
  return "play" in image;
}
