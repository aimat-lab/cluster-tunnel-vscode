import type { Locator, Page } from "playwright-core";

export interface Point {
  x: number;
  y: number;
}

const STEP_MS = 25;
const PIXELS_PER_STEP = 22;
const MIN_STEPS = 12;
const ARROW_OUTLINE = "M1 1 L1 17 L5 13.4 L7.6 19.4 L10.2 18.3 L7.6 12.4 L13 12.4 Z";

/** Drives the mouse at a pace a viewer can follow, and draws an arrow where it is: a recording has no system cursor. */
export class Cursor {
  private constructor(
    private readonly page: Page,
    private position: Point,
  ) {}

  static async showAt(page: Page, start: Point): Promise<Cursor> {
    await page.evaluate(drawArrow, ARROW_OUTLINE);
    const cursor = new Cursor(page, start);
    await cursor.placeArrow(start);
    await page.mouse.move(start.x, start.y);
    return cursor;
  }

  async click(target: Locator, modifier?: "Control"): Promise<void> {
    await this.moveTo(await pointIn(target));
    if (modifier) await this.page.keyboard.down(modifier);
    await this.page.mouse.click(this.position.x, this.position.y);
    if (modifier) await this.page.keyboard.up(modifier);
  }

  /** Glides to `end`; `onStep` replaces the mouse moves, for a drag that sends its own events. */
  async moveTo(end: Point, onStep = (point: Point) => this.page.mouse.move(point.x, point.y)): Promise<void> {
    const start = this.position;
    const steps = Math.max(MIN_STEPS, Math.round(Math.hypot(end.x - start.x, end.y - start.y) / PIXELS_PER_STEP));
    for (let step = 1; step <= steps; step++) {
      const progress = easeInOut(step / steps);
      const point = { x: start.x + (end.x - start.x) * progress, y: start.y + (end.y - start.y) * progress };
      await this.placeArrow(point);
      await onStep(point);
      await this.page.waitForTimeout(STEP_MS);
    }
    this.position = end;
  }

  private placeArrow(point: Point): Promise<void> {
    return this.page.evaluate(({ x, y }) => {
      document.getElementById("film-cursor")!.style.transform = `translate(${x}px, ${y}px)`;
    }, point);
  }
}

/** The middle of `target`, or in a wide row the point `fromLeft` pixels in, near its text. */
export async function pointIn(target: Locator, fromLeft = 110): Promise<Point> {
  const box = await target.boundingBox();
  if (box === null) {
    throw new Error(`not on screen: ${target}`);
  }
  return { x: box.x + Math.min(box.width / 2, fromLeft), y: box.y + box.height / 2 };
}

function easeInOut(progress: number): number {
  return (1 - Math.cos(Math.PI * progress)) / 2;
}

/** Runs in the page. */
function drawArrow(outline: string): void {
  const svgNamespace = "http://www.w3.org/2000/svg";
  const arrow = document.createElementNS(svgNamespace, "svg");
  arrow.id = "film-cursor";
  arrow.setAttribute("width", "20");
  arrow.setAttribute("height", "24");
  Object.assign(arrow.style, { position: "fixed", top: "0", left: "0", zIndex: "1000000", pointerEvents: "none" });
  const path = document.createElementNS(svgNamespace, "path");
  path.setAttribute("d", outline);
  path.setAttribute("fill", "white");
  path.setAttribute("stroke", "black");
  arrow.append(path);
  document.body.append(arrow);
}
