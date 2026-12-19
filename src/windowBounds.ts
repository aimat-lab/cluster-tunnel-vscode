/** The part of a monitor windows may use, in screen coordinates; left of or above the main monitor they are negative. */
export interface Monitor {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** The place of a window of `size` in the middle of `monitor`. */
export function centredOn(monitor: Monitor, size: Size): Size & { x: number; y: number } {
  return {
    x: Math.round(monitor.left + (monitor.width - size.width) / 2),
    y: Math.round(monitor.top + (monitor.height - size.height) / 2),
    ...size,
  };
}
