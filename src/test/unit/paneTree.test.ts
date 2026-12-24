import * as assert from "assert";
import { test } from "node:test";
import {
  addPlot,
  closePane,
  dockPane,
  evenOut,
  fitted,
  MIN_PANE_PERCENT,
  moveLine,
  Pane,
  PaneTree,
  panesOf,
  placeLines,
  placePanes,
  Side,
  splitPane,
  swapPanes,
  unusedPaneId,
} from "../../usage/paneTree";
import { DEFAULT_PLOT_SETTINGS, PlotSettings } from "../../usage/plotSettings";

const HOURS: PlotSettings = DEFAULT_PLOT_SETTINGS;
const TOLERANCE = 1e-6;

function pane(id: string): Pane {
  return { id, settings: HOURS };
}

function row(...parts: [number, PaneTree][]): PaneTree {
  return { direction: "row", parts: parts.map(([size, node]) => ({ size, node })) };
}

function column(...parts: [number, PaneTree][]): PaneTree {
  return { direction: "column", parts: parts.map(([size, node]) => ({ size, node })) };
}

/** Each pane as `id: left top width height`, rounded. */
function places(tree: PaneTree | undefined): string[] {
  assert.ok(tree, "expected a tree");
  return placePanes(tree).map(({ pane: { id }, box }) =>
    `${id}: ${[box.left, box.top, box.width, box.height].map((percent) => Math.round(percent)).join(" ")}`,
  );
}

/** Left: 1 above 2. Right: 3. */
const THREE_PANES = row([0.6, column([0.5, pane("1")], [0.5, pane("2")])], [0.4, pane("3")]);

test("panes and lines lie where the shares put them", () => {
  assert.deepStrictEqual(places(THREE_PANES), ["1: 0 0 60 50", "2: 0 50 60 50", "3: 60 0 40 100"]);
  const [vertical, horizontal] = placeLines(THREE_PANES);
  assert.strictEqual(vertical.at, 60);
  assert.deepStrictEqual([vertical.lowest, vertical.highest], [30, 70]);
  assert.strictEqual(horizontal.at, 50);
  assert.deepStrictEqual(horizontal.box, { left: 0, top: 0, width: 60, height: 100 });
});

test("a split halves the pane, and the others make room when the halves would be too small", () => {
  assert.deepStrictEqual(places(splitPane(THREE_PANES, "3", { id: "4" }, "bottom")), [
    "1: 0 0 60 50",
    "2: 0 50 60 50",
    "3: 60 0 40 50",
    "4: 60 50 40 50",
  ]);
  assert.deepStrictEqual(places(splitPane(THREE_PANES, "3", { id: "4" }, "right")), [
    "1: 0 0 40 50",
    "2: 0 50 40 50",
    "3: 40 0 30 100",
    "4: 70 0 30 100",
  ]);
});

test("a fourth pane beside three has no room", () => {
  const threeColumns = row([0.4, pane("1")], [0.3, pane("2")], [0.3, pane("3")]);
  assert.strictEqual(splitPane(threeColumns, "1", { id: "4" }, "right"), undefined);
  assert.strictEqual(splitPane(threeColumns, "gone", { id: "4" }, "bottom"), undefined);
});

test("the neighbour takes the space of a closed pane; the last pane becomes empty", () => {
  assert.deepStrictEqual(places(closePane(THREE_PANES, "1")), ["2: 0 0 60 100", "3: 60 0 40 100"]);
  assert.deepStrictEqual(places(closePane(THREE_PANES, "3")), ["1: 0 0 100 50", "2: 0 50 100 50"]);
  assert.deepStrictEqual(closePane(pane("1"), "1"), { id: "1" });
  assert.deepStrictEqual(closePane(pane("2"), "1"), pane("2"), "closing a pane again emptied its neighbour");
});

test("a line stops where a pane beside it reaches its least size", () => {
  const [line] = placeLines(THREE_PANES);
  assert.strictEqual(places(moveLine(THREE_PANES, line, 45))[2], "3: 45 0 55 100");
  assert.strictEqual(places(moveLine(THREE_PANES, line, 5))[2], "3: 30 0 70 100");
  assert.strictEqual(places(moveLine(THREE_PANES, line, 95))[2], "3: 70 0 30 100");
});

test("a line leaves room for the panes nested beside it, which keep their shares", () => {
  const nested = row([0.7, column([0.5, row([0.5, pane("1")], [0.5, pane("2")])], [0.5, pane("3")])], [0.3, pane("4")]);
  const [line] = placeLines(nested);
  assert.deepStrictEqual([Math.round(line.lowest), Math.round(line.highest)], [60, 70]);
});

test("evening out gives the parts one size, or as near to it as there is room", () => {
  const [line] = placeLines(THREE_PANES);
  assert.strictEqual(places(evenOut(THREE_PANES, line))[2], "3: 50 0 50 100");
  const nested = row([0.7, column([0.5, row([0.5, pane("1")], [0.5, pane("2")])], [0.5, pane("3")])], [0.3, pane("4")]);
  assert.strictEqual(places(evenOut(nested, placeLines(nested)[0])).at(-1), "4: 60 0 40 100");
});

test("a pane dropped in the middle of another trades places with it", () => {
  assert.deepStrictEqual(places(swapPanes(THREE_PANES, "1", "3")), ["3: 0 0 60 50", "2: 0 50 60 50", "1: 60 0 40 100"]);
  assert.strictEqual(swapPanes(THREE_PANES, "1", "1"), undefined);
});

test("a pane dropped on an empty one fills it, and its old place closes", () => {
  const withEmpty = row([0.6, column([0.5, pane("1")], [0.5, pane("2")])], [0.4, { id: "3" }]);
  assert.deepStrictEqual(places(swapPanes(withEmpty, "1", "3")), ["2: 0 0 60 100", "1: 60 0 40 100"]);
});

test("a pane docks on a side of another", () => {
  assert.deepStrictEqual(places(dockPane(THREE_PANES, "1", "3", "top")), ["2: 0 0 60 100", "1: 60 0 40 50", "3: 60 50 40 50"]);
  assert.strictEqual(dockPane(THREE_PANES, "3", "3", "top"), undefined);
});

test("an added plot fills an empty pane, else half of the largest one, until the dashboard is full", () => {
  const withEmpty = row([0.6, pane("1")], [0.4, { id: "2" }]);
  assert.deepStrictEqual(addPlot(withEmpty, HOURS), row([0.6, pane("1")], [0.4, pane("2")]));
  let tree: PaneTree = pane("1");
  for (let added = addPlot(tree, HOURS); added; added = addPlot(tree, HOURS)) {
    tree = added;
  }
  assert.ok(panesOf(tree).length >= 6);
  assert.ok(panesOf(tree).length <= 9);
});

test("a tree with more panes than fit is not used", () => {
  assert.strictEqual(fitted(row([0.25, pane("1")], [0.25, pane("2")], [0.25, pane("3")], [0.25, pane("4")])), undefined);
  assert.deepStrictEqual(places(fitted(row([0.9, pane("1")], [0.1, row([1, pane("2")])]))), ["1: 0 0 70 100", "2: 70 0 30 100"]);
});

test("after 500 random steps, the panes still tile the dashboard and none is too small", () => {
  const random = seededRandom(20261224);
  const pick = <Item>(items: readonly Item[]): Item => items[Math.floor(random() * items.length)];
  const sides: readonly Side[] = ["left", "right", "top", "bottom"];
  const anyPane = (tree: PaneTree) => pick(panesOf(tree)).id;
  const onAnyLine = (tree: PaneTree, change: (line: ReturnType<typeof placeLines>[number]) => PaneTree) => {
    const lines = placeLines(tree);
    return lines.length === 0 ? undefined : change(pick(lines));
  };
  const steps: ((tree: PaneTree) => PaneTree | undefined)[] = [
    (tree) => splitPane(tree, anyPane(tree), { id: unusedPaneId(tree) }, pick(sides)),
    (tree) => addPlot(tree, HOURS),
    (tree) => closePane(tree, anyPane(tree)),
    (tree) => swapPanes(tree, anyPane(tree), anyPane(tree)),
    (tree) => dockPane(tree, anyPane(tree), anyPane(tree), pick(sides)),
    (tree) => onAnyLine(tree, (line) => moveLine(tree, line, random() * 100)),
    (tree) => onAnyLine(tree, (line) => evenOut(tree, line)),
  ];

  let tree: PaneTree = THREE_PANES;
  const paneCounts = new Set<number>();
  for (let step = 0; step < 500; step++) {
    tree = pick(steps)(tree) ?? tree;
    paneCounts.add(panesOf(tree).length);
    assertTiles(tree);
  }
  assert.ok(Math.max(...paneCounts) >= 7, "the run should reach a crowded dashboard");
});

/** No overlap and the full area together mean there is no gap either. */
function assertTiles(tree: PaneTree): void {
  const boxes = placePanes(tree).map(({ box }) => box);
  const ids = panesOf(tree).map(({ id }) => id);
  assert.strictEqual(new Set(ids).size, ids.length, "a pane ID is used twice");
  let area = 0;
  boxes.forEach((box, index) => {
    area += box.width * box.height;
    assert.ok(Math.min(box.width, box.height) >= MIN_PANE_PERCENT - TOLERANCE, `pane ${ids[index]} is too small`);
    assert.ok(box.left >= -TOLERANCE && box.left + box.width <= 100 + TOLERANCE, "a pane sticks out sideways");
    assert.ok(box.top >= -TOLERANCE && box.top + box.height <= 100 + TOLERANCE, "a pane sticks out above or below");
    for (const other of boxes.slice(index + 1)) {
      const overlapWidth = Math.min(box.left + box.width, other.left + other.width) - Math.max(box.left, other.left);
      const overlapHeight = Math.min(box.top + box.height, other.top + other.height) - Math.max(box.top, other.top);
      assert.ok(overlapWidth < TOLERANCE || overlapHeight < TOLERANCE, "two panes overlap");
    }
  });
  assert.ok(Math.abs(area - 100 * 100) < 0.01, `the panes cover ${area} of 10000`);
}

/** Park and Miller's generator: the same numbers in every run. */
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 48271) % 2147483647;
    return state / 2147483647;
  };
}
