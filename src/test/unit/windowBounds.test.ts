import * as assert from "assert";
import { test } from "node:test";
import { centredOn } from "../../windowBounds";

test("centres a window on a monitor left of the main one", () => {
  const monitor = { left: -1920, top: 155, width: 1920, height: 1080 };
  assert.deepStrictEqual(centredOn(monitor, { width: 460, height: 310 }), { x: -1190, y: 540, width: 460, height: 310 });
});
