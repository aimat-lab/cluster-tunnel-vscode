import type { Frame, Locator } from "playwright-core";
import { Cursor, Point, pointIn } from "./cursor";

/** What the drag keeps in the webview between two events. */
interface DragState {
  source: Element;
  over: Element | null;
  dataTransfer: DataTransfer;
  image: HTMLElement | undefined;
  /** Where in the image the cursor is. */
  imageOffset: Point;
}

declare global {
  interface Window {
    filmDrag?: DragState;
  }
}

const HOLD_MS = 700;
/** Far enough into the target's row that the dragged cards don't hide its name. */
const DROP_FROM_LEFT = 260;

/**
 * Drags `source` onto `target` inside a webview. Playwright's mouse can start a drag there
 * but its drop never arrives, so this sends the drag events itself; the page's own handlers
 * answer them. `target` may appear only once the drag has begun.
 */
export async function dragInWebview(cursor: Cursor, webview: Frame, source: Locator, target: Locator): Promise<void> {
  const page = webview.page();
  const webviewBox = await (await webview.frameElement()).boundingBox();
  if (webviewBox === null) {
    throw new Error("the webview is not on screen");
  }
  const inWebview = ({ x, y }: Point): Point => ({ x: x - webviewBox.x, y: y - webviewBox.y });

  const start = await pointIn(source);
  await cursor.moveTo(start);
  await source.evaluate(startDrag, inWebview(start));
  await page.waitForTimeout(HOLD_MS);
  await cursor.moveTo(await pointIn(target, DROP_FROM_LEFT), (point) => webview.evaluate(dragOver, inWebview(point)));
  await page.waitForTimeout(HOLD_MS);
  await webview.evaluate(drop);
}

// The functions below run in the webview, so they can use nothing from this file but types.

function startDrag(source: Element, { x, y }: Point): void {
  const dataTransfer = new DataTransfer();
  const drag: DragState = { source, over: null, dataTransfer, image: undefined, imageOffset: { x: 0, y: 0 } };
  // A browser draws the drag image itself, which a recording does not show: keep a copy that follows the cursor.
  dataTransfer.setDragImage = (image, offsetX, offsetY) => {
    drag.imageOffset = { x: offsetX, y: offsetY };
    drag.image = image.cloneNode(true) as HTMLElement;
    Object.assign(drag.image.style, { top: `${y - offsetY}px`, left: `${x - offsetX}px`, zIndex: "1000", opacity: "0.85", pointerEvents: "none" });
    document.body.append(drag.image);
  };
  window.filmDrag = drag;
  source.dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer }));
}

function dragOver({ x, y }: Point): void {
  const drag = window.filmDrag!;
  if (drag.image) Object.assign(drag.image.style, { top: `${y - drag.imageOffset.y}px`, left: `${x - drag.imageOffset.x}px` });
  const send = (type: string, node: Element | null) =>
    node?.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: drag.dataTransfer }));
  const over = document.elementFromPoint(x, y);
  if (over !== drag.over) send("dragleave", drag.over);
  send("dragover", over);
  drag.over = over;
}

function drop(): void {
  const { source, over, dataTransfer, image } = window.filmDrag!;
  image?.remove();
  over?.dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer }));
  source.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer }));
  delete window.filmDrag;
}
