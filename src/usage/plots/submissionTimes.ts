import { WEEKDAYS, weekdayOf } from "../calendar";
import type { QueueWait } from "./queueWaits";

const HOURS_PER_SLOT = 3;
/** The parts of a day that waits are grouped by. */
export const DAY_SLOTS = Array.from({ length: 24 / HOURS_PER_SLOT }, (_, index) => {
  const [start, end] = [index * HOURS_PER_SLOT, (index + 1) * HOURS_PER_SLOT];
  return { start, end, label: `${start}–${end}`, title: `${start}:00 to ${end}:00` };
});

/** The index in `DAY_SLOTS`. */
export function daySlotOf({ eligibleAt }: QueueWait): number {
  return Math.floor(new Date(eligibleAt).getUTCHours() / HOURS_PER_SLOT);
}

/** The index of the weekday, then the time of day, in one list of `WEEKDAYS.length * DAY_SLOTS.length` cells. */
export function weekCellOf(wait: QueueWait): number {
  return weekdayOf(wait.eligibleAt) * DAY_SLOTS.length + daySlotOf(wait);
}

export const WEEK_CELL_COUNT = WEEKDAYS.length * DAY_SLOTS.length;
