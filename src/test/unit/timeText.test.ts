import * as assert from "assert";
import { test } from "node:test";
import { agoText, clockText } from "../../timeText";

const NOW = new Date(2026, 11, 20, 16, 0, 0);

test("names the age in its largest whole unit", () => {
  const ages = [new Date(2026, 11, 20, 15, 59, 30), new Date(2026, 11, 20, 15, 1), new Date(2026, 11, 20, 13, 30), new Date(2026, 11, 17, 12)];
  assert.deepStrictEqual(ages.map((date) => agoText(date, NOW)), ["just now", "59 min ago", "2 h ago", "3 d ago"]);
});

test("a time names its day unless that is today", () => {
  const [today, yesterday] = [new Date(2026, 11, 20, 9, 5), new Date(2026, 11, 19, 9, 5)];
  assert.strictEqual(clockText(today, NOW), today.toLocaleTimeString());
  assert.strictEqual(clockText(yesterday, NOW), yesterday.toLocaleString());
});
