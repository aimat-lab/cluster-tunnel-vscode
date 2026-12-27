const MINUTE_SECONDS = 60;
const HOUR_SECONDS = 60 * MINUTE_SECONDS;
const DAY_SECONDS = 24 * HOUR_SECONDS;

/** E.g. `1,235`. */
export function countText(count: number): string {
  return Math.round(count).toLocaleString("en-US");
}

/** E.g. `1 job` or `1,235 jobs`. */
export function jobsText(count: number): string {
  return `${countText(count)} ${count === 1 ? "job" : "jobs"}`;
}

/** Hours without their unit, e.g. `3.4` or `1,235`. */
export function hoursText(hours: number): string {
  if (hours > 0 && hours < 0.05) {
    return "<0.1";
  }
  return hours > 0 && hours < 9.95 ? hours.toFixed(1) : countText(hours);
}

/** `part` of `whole`, e.g. `45%`. */
export function percentText(part: number, whole: number): string {
  const percent = (100 * part) / whole;
  return percent > 0 && percent < 1 ? "<1%" : `${Math.round(percent)}%`;
}

/** E.g. `12 min`, `3.4 h` or `1.2 d`. */
export function waitText(seconds: number): string {
  if (seconds > 0 && seconds < MINUTE_SECONDS) {
    return "<1 min";
  }
  const minutes = Math.round(seconds / MINUTE_SECONDS);
  if (minutes < 60) {
    return `${minutes} min`;
  }
  return seconds < DAY_SECONDS ? `${hoursText(seconds / HOUR_SECONDS)} h` : `${(seconds / DAY_SECONDS).toFixed(1)} d`;
}

/** E.g. `2 jobs without a time limit are left out.`; empty for no jobs. */
export function leftOutText(count: number, which: string): string {
  return count === 0 ? "" : `${jobsText(count)} ${which} ${count === 1 ? "is" : "are"} left out.`;
}

/** A caption of the sentences that are not empty. */
export function captionOf(...sentences: string[]): string {
  return sentences.filter((sentence) => sentence !== "").join(" ");
}
