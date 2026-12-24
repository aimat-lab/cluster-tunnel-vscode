import * as assert from "assert";
import { test } from "node:test";
import { limitGroups, normalizeLimitBounds } from "../../usage/limitGroups";

test("bounds are sorted, unique and above 0", () => {
  assert.strictEqual(normalizeLimitBounds("12 2;1.50,2, 0,", "4"), "1.5, 2, 12");
});

test("a text without usable bounds gives the fallback", () => {
  for (const value of [undefined, 3, "", "0", "1, x", "1e9", "12345", "1 2 3 4 5 6 7 8 9 10"]) {
    assert.strictEqual(normalizeLimitBounds(value, "4"), "4", String(value));
  }
});

test("n bounds give n + 1 groups", () => {
  assert.deepStrictEqual(limitGroups("0.5, 4"), [
    { label: "up to 0.5 h", mostHours: 0.5 },
    { label: "0.5–4 h", mostHours: 4 },
    { label: "over 4 h", mostHours: Infinity },
  ]);
  assert.deepStrictEqual(limitGroups("4").map(({ label }) => label), ["up to 4 h", "over 4 h"]);
});
