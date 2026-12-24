import type { PlotSettings } from "./plotSettings";

/** A leaf of the dashboard; without settings it is empty and offers to add a plot. */
export interface Pane {
  id: string;
  settings?: PlotSettings;
}

/** `row` sets its parts side by side, `column` one below the other. */
export type Direction = "row" | "column";

export interface Branch {
  direction: Direction;
  /** At least two; the sizes are shares of the branch and add up to 1. */
  parts: Part[];
}

interface Part {
  size: number;
  node: PaneTree;
}

/** The dashboard, split like tmux: panes as leaves, and branches that divide their space without gaps. */
export type PaneTree = Pane | Branch;

export type Side = "left" | "right" | "top" | "bottom";

/** In percent of the dashboard, from its left and top edge. */
export interface Rectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface PlacedPane {
  pane: Pane;
  box: Rectangle;
}

/** The line between the parts `index` and `index + 1` of `branch`. */
export interface PlacedLine {
  branch: Branch;
  index: number;
  /** In percent of the dashboard, like `lowest` and `highest`, the range the line can move in. */
  at: number;
  lowest: number;
  highest: number;
  /** The two parts together. */
  box: Rectangle;
}

/** The least width and height of a pane, in percent of the dashboard. */
export const MIN_PANE_PERCENT = 30;
const WHOLE_DASHBOARD: Rectangle = { left: 0, top: 0, width: 100, height: 100 };

const SIDES: Record<Side, { direction: Direction; isFirst: boolean }> = {
  left: { direction: "row", isFirst: true },
  right: { direction: "row", isFirst: false },
  top: { direction: "column", isFirst: true },
  bottom: { direction: "column", isFirst: false },
};

export function isPane(node: PaneTree): node is Pane {
  return !("direction" in node);
}

export function panesOf(tree: PaneTree): Pane[] {
  return isPane(tree) ? [tree] : tree.parts.flatMap(({ node }) => panesOf(node));
}

export function findPane(tree: PaneTree, id: string): Pane | undefined {
  return panesOf(tree).find((pane) => pane.id === id);
}

/** An ID that no pane of `tree` has. */
export function unusedPaneId(tree: PaneTree): string {
  return String(Math.max(0, ...panesOf(tree).map((pane) => Number(pane.id))) + 1);
}

/** Where each pane lies. */
export function placePanes(tree: PaneTree, box: Rectangle = WHOLE_DASHBOARD): PlacedPane[] {
  if (isPane(tree)) {
    return [{ pane: tree, box }];
  }
  const boxes = partBoxes(tree, box);
  return tree.parts.flatMap(({ node }, index) => placePanes(node, boxes[index]));
}

/** Where each line between two parts lies, and how far it can move. */
export function placeLines(tree: PaneTree, box: Rectangle = WHOLE_DASHBOARD): PlacedLine[] {
  if (isPane(tree)) {
    return [];
  }
  const boxes = partBoxes(tree, box);
  const ownLines = boxes.slice(1).map((after, index) => {
    const before = boxes[index];
    const [partBefore, partAfter] = tree.parts.slice(index, index + 2);
    return {
      branch: tree,
      index,
      at: startOf(after, tree.direction),
      lowest: startOf(before, tree.direction) + leastLengthAsDivided(partBefore.node, tree.direction),
      highest: endOf(after, tree.direction) - leastLengthAsDivided(partAfter.node, tree.direction),
      box: tree.direction === "row"
        ? { ...before, width: before.width + after.width }
        : { ...before, height: before.height + after.height },
    };
  });
  return [...ownLines, ...tree.parts.flatMap(({ node }, index) => placeLines(node, boxes[index]))];
}

/** `target` shares its space with `added` on its `side`; undefined when there is no room, even if other panes give some. */
export function splitPane(tree: PaneTree, targetId: string, added: Pane, side: Side): PaneTree | undefined {
  const target = findPane(tree, targetId);
  if (!target) {
    return undefined;
  }
  const { direction, isFirst } = SIDES[side];
  const nodes = isFirst ? [added, target] : [target, added];
  return fitted(replaceNode(tree, target, { direction, parts: nodes.map((node) => ({ size: 0.5, node })) }));
}

/** The neighbour takes the space of a closed pane; closing the last one leaves an empty pane. */
export function closePane(tree: PaneTree, id: string): PaneTree {
  if (isPane(tree)) {
    return tree.id === id ? { id } : tree;
  }
  return tidy(withoutPane(tree, id));
}

/** Two panes trade places; an empty target is filled instead, and the place `id` had closes. */
export function swapPanes(tree: PaneTree, id: string, targetId: string): PaneTree | undefined {
  const moved = findPane(tree, id);
  const target = findPane(tree, targetId);
  if (!moved || !target || moved === target) {
    return undefined;
  }
  if (!target.settings) {
    return replaceNode(closePane(tree, id), target, moved);
  }
  // A copy, so that the second step finds only the target's old place.
  return replaceNode(replaceNode(tree, moved, { ...target }), target, moved);
}

/** Moves a pane to one side of another; undefined when there is no room. */
export function dockPane(tree: PaneTree, id: string, targetId: string, side: Side): PaneTree | undefined {
  const moved = findPane(tree, id);
  return moved && id !== targetId ? splitPane(closePane(tree, id), targetId, moved, side) : undefined;
}

/** Moves `line` to `at`, as far as its range allows. */
export function moveLine(tree: PaneTree, line: PlacedLine, at: number): PaneTree {
  const { branch, index, box, lowest, highest } = line;
  const reached = Math.min(highest, Math.max(lowest, at));
  const shareBefore = (reached - startOf(box, branch.direction)) / lengthOf(box, branch.direction);
  const sizeOfBoth = branch.parts[index].size + branch.parts[index + 1].size;
  const parts = [...branch.parts];
  parts[index] = { ...parts[index], size: sizeOfBoth * shareBefore };
  parts[index + 1] = { ...parts[index + 1], size: sizeOfBoth * (1 - shareBefore) };
  return replaceNode(tree, branch, { ...branch, parts });
}

/** Gives the parts beside `line`, and the others of its branch, the same size as far as there is room. */
export function evenOut(tree: PaneTree, { branch }: PlacedLine): PaneTree {
  const parts = branch.parts.map(({ node }) => ({ size: 1 / branch.parts.length, node }));
  return fitted(replaceNode(tree, branch, { ...branch, parts })) ?? tree;
}

/** Fills the first empty pane, else splits the largest pane that has room; undefined when the dashboard is full. */
export function addPlot(tree: PaneTree, settings: PlotSettings): PaneTree | undefined {
  const empty = panesOf(tree).find((pane) => !pane.settings);
  if (empty) {
    return withSettings(tree, empty.id, settings);
  }
  const added = { id: unusedPaneId(tree), settings };
  const largestFirst = placePanes(tree).sort((a, b) => b.box.width * b.box.height - a.box.width * a.box.height);
  for (const { pane, box } of largestFirst) {
    const split = splitPane(tree, pane.id, added, box.width >= box.height ? "right" : "bottom");
    if (split) {
      return split;
    }
  }
  return undefined;
}

export function withSettings(tree: PaneTree, id: string, settings: PlotSettings): PaneTree {
  const pane = findPane(tree, id);
  return pane ? replaceNode(tree, pane, { id, settings }) : tree;
}

/** `tree` without needless branches, and with every pane at its least size or above; undefined when they do not all fit. */
export function fitted(tree: PaneTree): PaneTree | undefined {
  const tidied = tidy(tree);
  const fits = leastLength(tidied, "row") <= WHOLE_DASHBOARD.width && leastLength(tidied, "column") <= WHOLE_DASHBOARD.height;
  return fits ? withRoomForAll(tidied, WHOLE_DASHBOARD) : undefined;
}

/** Parts that are too small take what they lack from the parts with space to spare. */
function withRoomForAll(node: PaneTree, box: Rectangle): PaneTree {
  if (isPane(node)) {
    return node;
  }
  const length = lengthOf(box, node.direction);
  const least = node.parts.map((part) => leastLength(part.node, node.direction));
  const spare = node.parts.map((part, index) => Math.max(0, part.size * length - least[index]));
  const keptShareOfSpare = sum(spare) === 0 ? 0 : (length - sum(least)) / sum(spare);
  const resized: Branch = {
    ...node,
    parts: node.parts.map((part, index) => ({ ...part, size: (least[index] + spare[index] * keptShareOfSpare) / length })),
  };
  const boxes = partBoxes(resized, box);
  return { ...resized, parts: resized.parts.map((part, index) => ({ ...part, node: withRoomForAll(part.node, boxes[index]) })) };
}

/** The least length `node` can be pressed into when its inner lines may move. */
function leastLength(node: PaneTree, direction: Direction): number {
  if (isPane(node)) {
    return MIN_PANE_PERCENT;
  }
  const lengths = node.parts.map((part) => leastLength(part.node, direction));
  return node.direction === direction ? sum(lengths) : Math.max(...lengths);
}

/** The least length of `node` when its inner lines keep their shares, as they do while a line outside moves. */
function leastLengthAsDivided(node: PaneTree, direction: Direction): number {
  if (isPane(node)) {
    return MIN_PANE_PERCENT;
  }
  return Math.max(
    ...node.parts.map((part) => leastLengthAsDivided(part.node, direction) / (node.direction === direction ? part.size : 1)),
  );
}

/** A branch with one part becomes that part; a row in a row, or a column in a column, joins it. */
function tidy(node: PaneTree): PaneTree {
  if (isPane(node)) {
    return node;
  }
  const parts = node.parts.flatMap((part) => {
    const inner = tidy(part.node);
    return !isPane(inner) && inner.direction === node.direction
      ? inner.parts.map((innerPart) => ({ ...innerPart, size: part.size * innerPart.size }))
      : [{ size: part.size, node: inner }];
  });
  return parts.length === 1 ? parts[0].node : { ...node, parts };
}

function withoutPane(branch: Branch, id: string): Branch {
  const closed = branch.parts.findIndex(({ node }) => isPane(node) && node.id === id);
  if (closed === -1) {
    return { ...branch, parts: branch.parts.map((part) => (isPane(part.node) ? part : { ...part, node: withoutPane(part.node, id) })) };
  }
  const neighbour = closed === 0 ? 1 : closed - 1;
  const parts = [...branch.parts];
  parts[neighbour] = { ...parts[neighbour], size: parts[neighbour].size + parts[closed].size };
  parts.splice(closed, 1);
  return { ...branch, parts };
}

/** Replaces the very object `from`, not one that equals it. */
function replaceNode(tree: PaneTree, from: PaneTree, to: PaneTree): PaneTree {
  if (tree === from) {
    return to;
  }
  return isPane(tree) ? tree : { ...tree, parts: tree.parts.map((part) => ({ ...part, node: replaceNode(part.node, from, to) })) };
}

function partBoxes(branch: Branch, box: Rectangle): Rectangle[] {
  let sizeBefore = 0;
  return branch.parts.map(({ size }) => {
    const partBox =
      branch.direction === "row"
        ? { ...box, left: box.left + sizeBefore * box.width, width: size * box.width }
        : { ...box, top: box.top + sizeBefore * box.height, height: size * box.height };
    sizeBefore += size;
    return partBox;
  });
}

function lengthOf(box: Rectangle, direction: Direction): number {
  return direction === "row" ? box.width : box.height;
}

function startOf(box: Rectangle, direction: Direction): number {
  return direction === "row" ? box.left : box.top;
}

function endOf(box: Rectangle, direction: Direction): number {
  return startOf(box, direction) + lengthOf(box, direction);
}

function sum(numbers: readonly number[]): number {
  return numbers.reduce((total, number) => total + number, 0);
}
