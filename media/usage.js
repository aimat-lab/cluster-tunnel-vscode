// Renders the model the extension posts (src/usage/usageModel.ts). No logic, no network:
// every click goes back to the extension as a message.
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));
  const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
  const ICONS = {
    splitRight: "M2 2.5H14V13.5H2ZM8 2.5V13.5",
    splitBelow: "M2 2.5H14V13.5H2ZM2 8H14",
    edit: "M10.8 2.7L13.3 5.2L5.6 12.9L2.5 13.5L3.1 10.4ZM9.2 4.3L11.7 6.8",
    showFullSize: "M2 5.5V2.5H5M11 2.5H14V5.5M14 10.5V13.5H11M5 13.5H2V10.5",
    leaveFullSize: "M5.5 2V5.5H2M10.5 2V5.5H14M14 10.5H10.5V14M2 10.5H5.5V14",
    close: "M3.5 3.5L12.5 12.5M12.5 3.5L3.5 12.5",
    grip: "M6 3h.01M10 3h.01M6 8h.01M10 8h.01M6 13h.01M10 13h.01",
    add: "M8 2V14M2 8H14",
  };
  /** The period choice that shows the two date fields. */
  const CUSTOM_PERIOD = "custom";
  /** Below this width the panes stand in one column; `usage.css` has the same limit. */
  const STACKED_QUERY = "(max-width: 700px)";
  /** How near to an edge, as a share of the pane, a dragged pane docks there. */
  const DOCK_ZONE = 0.25;
  /** A press on a pane's bar becomes a drag after this many pixels. */
  const DRAG_START_PX = 4;
  /** Percent of the dashboard an arrow key moves a line. */
  const LINE_KEY_STEP = 2;
  /** Rounding slack, in percent, when asking whether a box lies in another. */
  const BOX_SLACK = 0.001;
  const TOOLTIP_GAP_PX = 6;
  /** The least space between two tick labels. */
  const TICK_LABEL_GAP_PX = 4;

  let model;
  let lastMessage;
  /** While the pointer drags a line or a pane; `deferredMessage` is the newest model that came meanwhile. */
  let drag;
  /** True while a select in use still has its old choices. */
  let hasOldChoices = false;

  /** Creates an element with a class and text; text never goes through innerHTML. */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function icon(name) {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("class", `icon icon-${name}`);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NAMESPACE, "path");
    path.setAttribute("d", ICONS[name]);
    svg.append(path);
    return svg;
  }

  function button(className, text, message) {
    const node = el("button", className, text);
    node.type = "button";
    node.dataset.key = JSON.stringify(message);
    node.addEventListener("click", () => vscode.postMessage(message));
    return node;
  }

  function iconButton(iconName, label, message) {
    const node = button("icon-button", undefined, message);
    node.append(icon(iconName));
    node.title = label;
    node.setAttribute("aria-label", label);
    return node;
  }

  // --- Keeping nodes: a render replaces only what changed, so focus, open selects and hover live on ---

  /** The nodes of the last render by key, each with the part of the model it shows. */
  let shown = new Map();
  /** The nodes of the render that is running. */
  let kept = new Map();

  /** The node of the last render if it showed the same `part`, else a new one. */
  function keep(key, part, build) {
    const state = JSON.stringify(part);
    const last = shown.get(key);
    const entry = last?.state === state ? last : { state, node: build() };
    kept.set(key, entry);
    return entry.node;
  }

  /** A container that stays itself while its children change. */
  function keepGroup(key, tag, className, children) {
    const node = keep(key, className, () => el(tag, className));
    fill(node, children);
    return node;
  }

  /** Makes `nodes` the children of `parent` without taking out one that stays, which would drop its focus. */
  function fill(parent, nodes) {
    const children = nodes.filter(Boolean);
    for (const child of [...parent.children]) if (!children.includes(child)) child.remove();
    children.forEach((node, index) => {
      if (parent.children[index] !== node) parent.insertBefore(node, parent.children[index] ?? null);
    });
  }

  /**
   * A labelled select. New choices would close an open one, so one in use keeps its
   * old choices until it loses the focus.
   */
  function selectField(key, { label, value, choices }, onPick) {
    const last = shown.get(key);
    const isInUse = last?.node.contains(document.activeElement);
    if (isInUse) {
      kept.set(key, last);
      hasOldChoices ||= last.state !== JSON.stringify({ label, choices });
    }
    const field = isInUse ? last.node : keep(key, { label, choices }, () => newSelectField(key, label, choices, onPick));
    const select = field.querySelector("select");
    if (select.value !== value) select.value = value;
    return field;
  }

  function newSelectField(key, label, choices, onPick) {
    const field = el("label", "field");
    const select = el("select", "input");
    select.dataset.key = key;
    for (const choice of choices) {
      const option = el("option", "", choice.label);
      option.value = choice.value;
      select.append(option);
    }
    select.addEventListener("change", () => onPick(select.value));
    select.addEventListener("blur", () => {
      if (hasOldChoices && !drag) render(lastMessage);
    });
    field.append(el("span", "field-name", label), select);
    return field;
  }

  /** A labelled text that must match `pattern`. One being typed is left alone, and `onPick` gets it once it is valid. */
  function textField(key, { label, value, pattern, hint }, onPick) {
    const field = keep(key, { label, pattern, hint }, () => {
      const node = el("label", "field");
      const input = el("input", "input");
      input.required = true;
      input.pattern = pattern;
      input.title = hint;
      input.dataset.key = key;
      input.addEventListener("change", () => {
        if (input.validity.valid) onPick(input.value);
      });
      input.addEventListener("blur", () => {
        if (!input.validity.valid) input.value = input.defaultValue;
      });
      node.append(el("span", "field-name", label), input);
      return node;
    });
    const input = field.querySelector("input");
    input.defaultValue = value;
    if (input !== document.activeElement) input.value = value;
    return field;
  }

  /** The field of one plot setting; without `pane` it changes the plot tab on screen. */
  function plotControl(control, pane) {
    const { setting } = control;
    const newField = control.choices ? selectField : textField;
    return newField(`setting:${pane ?? "tab"}:${setting}`, control, (value) =>
      vscode.postMessage({ type: "changePlot", pane, setting, value }),
    );
  }

  // --- The page around the plots ---

  function tabs() {
    return keep("tabs", model.tabs, () => {
      const nav = el("nav", "tabs");
      nav.setAttribute("aria-label", "Plots");
      for (const { id, label, isSelected } of model.tabs) {
        const tab = button("tab", label, { type: "pickTab", tab: id });
        if (isSelected) tab.setAttribute("aria-current", "page");
        nav.append(tab);
      }
      return nav;
    });
  }

  function toolbar() {
    const { plotTab } = model;
    const controls = keepGroup("controls", "div", "controls", [
      ...periodFields(),
      ...(plotTab ? plotTab.controls.map((control) => plotControl(control, plotTab.fullSizePane)) : []),
      plotTab && dashboardButton(plotTab),
    ]);
    const refresh = keepGroup("refresh", "div", "refresh", [
      keep("updated", model.updatedText, () => el("span", "muted", model.updatedText)),
      keep("refreshButton", model.isLoading, refreshButton),
    ]);
    return keepGroup("toolbar", "div", "toolbar", [controls, refresh]);
  }

  /** Not `disabled` while it runs: that would drop the focus. */
  function refreshButton() {
    const node = el("button", "secondary", model.isLoading ? "Refreshing…" : "Refresh");
    node.type = "button";
    node.dataset.key = "refresh";
    node.setAttribute("aria-disabled", String(model.isLoading));
    node.addEventListener("click", () => {
      if (!model.isLoading) vscode.postMessage({ type: "refresh" });
    });
    return node;
  }

  function periodFields() {
    const { value, choices, firstDay, lastDay, earliestDay, today } = model.period;
    const select = selectField("period", { label: "Period", value, choices }, (picked) =>
      vscode.postMessage(
        picked === CUSTOM_PERIOD
          ? { type: "pickDates", firstDay: model.period.firstDay, lastDay: model.period.lastDay }
          : { type: "pickPeriod", days: Number(picked) },
      ),
    );
    if (value !== CUSTOM_PERIOD) return [select];
    return [
      select,
      dateField("firstDay", "From", { min: earliestDay, max: lastDay }),
      dateField("lastDay", "to", { min: firstDay, max: today }),
    ];
  }

  /** `end` is the end of the period it sets. A date that is being typed is left alone, and sent once it is in range. */
  function dateField(end, label, { min, max }) {
    const field = keep(`date:${end}`, label, () => {
      const node = el("label", "field");
      const input = el("input", "input");
      input.type = "date";
      input.required = true;
      input.dataset.key = end;
      input.addEventListener("change", () => {
        const { firstDay, lastDay } = model.period;
        if (input.validity.valid) vscode.postMessage({ type: "pickDates", firstDay, lastDay, [end]: input.value });
      });
      input.addEventListener("blur", () => {
        if (!input.validity.valid) input.value = model.period[end];
      });
      node.append(el("span", "field-name", label), input);
      return node;
    });
    const input = field.querySelector("input");
    input.min = min;
    input.max = max;
    if (input !== document.activeElement) input.value = model.period[end];
    return field;
  }

  function dashboardButton({ fullSizePane, dashboardAction }) {
    if (fullSizePane !== undefined) {
      return keep("leaveFullSize", "", () => iconButton("leaveFullSize", "Back to the dashboard", { type: "leaveFullSize" }));
    }
    return keep("dashboardAction", dashboardAction, () => {
      const label = { add: "Add to dashboard", remove: "Remove from dashboard", full: "Dashboard is full" }[dashboardAction];
      const node = button("secondary", label, { type: "toggleOnDashboard" });
      node.disabled = dashboardAction === "full";
      return node;
    });
  }

  function statusLine() {
    return keep("status", model.statusTexts, () => {
      const line = el("p", "status muted");
      line.setAttribute("role", "status");
      line.append(...model.statusTexts.map(({ text, isError }) => el("span", isError ? "error" : "", text)));
      return line;
    });
  }

  function placeholder() {
    return keep("placeholder", model.placeholder, () => {
      const node = el("div", "placeholder");
      node.setAttribute("role", "status");
      node.append(el("p", "placeholder-text", model.placeholder.text), el("p", "muted", model.placeholder.hint));
      return node;
    });
  }

  function plotPage() {
    const { plot } = model.plotTab;
    return keepGroup("plotPage", "section", "plot-page", [
      keep("title", plot.title, () => el("h1", "", plot.title)),
      keep("plot:tab", plot, () => plotFigure(plot, "tab")),
      plot.caption && keep("caption", plot.caption, () => el("p", "caption muted", plot.caption)),
    ]);
  }

  // --- The dashboard ---

  function dashboard() {
    const { panes, lines } = model.dashboard;
    return keepGroup("dashboard", "div", "dashboard", [...panes.map(paneSection), ...lines.map(separator)]);
  }

  /** Puts `node` where `box` says; `usage.css` ignores it while the panes are stacked. */
  function place(node, { left, top, width, height }) {
    styled(node, { left, top, width, height });
  }

  /** Hands positions to `usage.css` as `--left`, `--bottom` and so on, in percent. */
  function styled(node, percents) {
    for (const [name, percent] of Object.entries(percents)) node.style.setProperty(`--${name}`, `${percent}%`);
    return node;
  }

  function paneSection(pane) {
    const { id, box, plot, editControls } = pane;
    const content = plot
      ? [paneBar(pane), editControls && editPanel(id, editControls), keep(`plot:${id}`, plot, () => plotFigure(plot, id))]
      : [emptyPane(pane)];
    const node = keepGroup(`pane:${id}`, "section", "pane", content);
    node.dataset.pane = id;
    node.setAttribute("aria-label", plot?.title ?? "Empty pane");
    place(node, box);
    return node;
  }

  function paneBar({ id, plot: { title }, scopeText, canSplitRight, canSplitBelow, editControls }) {
    const isEditing = editControls !== undefined;
    return keep(`bar:${id}`, { title, scopeText, canSplitRight, canSplitBelow, isEditing }, () => {
      const bar = el("div", "pane-bar");
      const name = el("span", "pane-title", title);
      name.title = title;
      const scope = el("span", "pane-scope muted", scopeText);
      scope.title = scopeText;
      const edit = iconButton("edit", "Edit plot", { type: "togglePane", pane: id });
      edit.setAttribute("aria-expanded", String(isEditing));
      const actions = el("span", "pane-actions");
      actions.append(
        splitButton("splitRight", "Split: new pane on the right", { type: "splitPane", pane: id, side: "right" }, canSplitRight),
        splitButton("splitBelow", "Split: new pane below", { type: "splitPane", pane: id, side: "bottom" }, canSplitBelow),
        edit,
        iconButton("showFullSize", "Full size", { type: "showFullSize", pane: id }),
        closeButton(id),
      );
      bar.append(icon("grip"), name, scope, actions);
      bar.addEventListener("pointerdown", (event) => startPaneDrag(event, id));
      return bar;
    });
  }

  function splitButton(iconName, label, message, hasRoom) {
    const node = iconButton(iconName, hasRoom ? label : "No room to split here", message);
    node.classList.add("split");
    node.disabled = !hasRoom;
    return node;
  }

  function closeButton(id) {
    const node = iconButton("close", "Close: the neighbour takes the space", { type: "closePane", pane: id });
    // After the first click of a double-click, the neighbour's button is under the pointer.
    const stopSecondClick = (event) => {
      if (event.detail > 1) event.stopImmediatePropagation();
    };
    node.addEventListener("click", stopSecondClick, { capture: true });
    return node;
  }

  function editPanel(id, controls) {
    const panel = keepGroup(`edit:${id}`, "div", "edit-panel", controls.map((control) => plotControl(control, id)));
    panel.setAttribute("role", "group");
    panel.setAttribute("aria-label", "Edit plot");
    panel.onkeydown = (event) => {
      if (event.key === "Escape") vscode.postMessage({ type: "togglePane", pane: id });
    };
    return panel;
  }

  function emptyPane({ id, canClose, plotChoices }) {
    return keep(`empty:${id}`, { canClose, plotChoices }, () => {
      const frame = el("div", "empty-pane");
      frame.append(plotChoices ? plotPicker(id, plotChoices) : addButton(id));
      if (canClose) frame.append(closeButton(id));
      return frame;
    });
  }

  function addButton(id) {
    const node = button("add-plot", undefined, { type: "togglePane", pane: id });
    node.append(icon("add"), el("span", "", "Add plot"));
    return node;
  }

  function plotPicker(id, choices) {
    const picker = el("div", "plot-picker");
    const head = el("div", "plot-picker-head");
    head.append(el("span", "", "Add plot"), button("secondary", "Cancel", { type: "togglePane", pane: id }));
    picker.append(
      head,
      ...choices.map(({ value, label }) => button("plot-choice", label, { type: "changePlot", pane: id, setting: "plot", value })),
    );
    return picker;
  }

  // --- Lines between panes ---

  function separator(line, index) {
    const { direction, at, lowest, highest } = line;
    const node = keep(`line:${index}`, direction, () => {
      const isVertical = direction === "row";
      const newNode = el("div", `line ${isVertical ? "vertical" : "horizontal"}`);
      newNode.tabIndex = 0;
      newNode.dataset.key = `line:${index}`;
      newNode.title = "Drag to change the size, double-click to even out";
      newNode.setAttribute("role", "separator");
      newNode.setAttribute("aria-orientation", isVertical ? "vertical" : "horizontal");
      newNode.setAttribute("aria-label", isVertical ? "Line between left and right" : "Line between top and bottom");
      newNode.addEventListener("pointerdown", (event) => startLineDrag(event, index));
      newNode.addEventListener("dblclick", () => vscode.postMessage({ type: "evenOut", line: index }));
      newNode.addEventListener("keydown", (event) => moveLineByKey(event, index));
      return newNode;
    });
    node.setAttribute("aria-valuenow", String(Math.round(at)));
    node.setAttribute("aria-valuemin", String(Math.round(lowest)));
    node.setAttribute("aria-valuemax", String(Math.round(highest)));
    place(node, lineBox(line));
    return node;
  }

  /** A line as a box without thickness. */
  function lineBox({ direction, at, box }) {
    return direction === "row" ? { ...box, left: at, width: 0 } : { ...box, top: at, height: 0 };
  }

  function moveLineByKey(event, index) {
    const line = model.dashboard.lines[index];
    const [back, forward] = line.direction === "row" ? ["ArrowLeft", "ArrowRight"] : ["ArrowUp", "ArrowDown"];
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    const at = line.at + (event.key === forward ? LINE_KEY_STEP : -LINE_KEY_STEP);
    vscode.postMessage({ type: "moveLine", line: index, at: withinRange(line, at) });
  }

  function withinRange({ lowest, highest }, at) {
    return Math.min(highest, Math.max(lowest, at));
  }

  function startLineDrag(event, index) {
    const line = model.dashboard.lines[index];
    let at = line.at;
    followPointer(event, {
      onMove: ({ movedLeft, movedTop }) => {
        at = withinRange(line, line.at + (line.direction === "row" ? movedLeft : movedTop));
        showLineAt(line, at);
      },
      onDrop: () => {
        if (at === line.at) return false;
        vscode.postMessage({ type: "moveLine", line: index, at });
        return true;
      },
      onCancel: () => showLineAt(line, line.at),
    });
  }

  /** Draws `line` at `at`; the panes and lines beside it stretch along, as the extension will place them. */
  function showLineAt(line, at) {
    const [start, length] = line.direction === "row" ? ["left", "width"] : ["top", "height"];
    const first = line.box[start];
    const last = first + line.box[length];
    const stretched = (edge) =>
      edge <= line.at
        ? first + ((edge - first) * (at - first)) / (line.at - first)
        : last - ((last - edge) * (last - at)) / (last - line.at);
    const placed = [
      ...model.dashboard.panes.map(({ id, box }) => ({ node: shown.get(`pane:${id}`).node, box })),
      ...model.dashboard.lines.map((other, index) => ({ node: shown.get(`line:${index}`).node, box: lineBox(other) })),
    ];
    for (const { node, box } of placed.filter(({ box }) => isInside(box, line.box))) {
      const newStart = stretched(box[start]);
      place(node, { ...box, [start]: newStart, [length]: stretched(box[start] + box[length]) - newStart });
    }
  }

  function isInside(box, outer) {
    return (
      box.left >= outer.left - BOX_SLACK &&
      box.top >= outer.top - BOX_SLACK &&
      box.left + box.width <= outer.left + outer.width + BOX_SLACK &&
      box.top + box.height <= outer.top + outer.height + BOX_SLACK
    );
  }

  // --- Dragging ---

  /**
   * Follows the pressed pointer until it is released, or Escape cancels. Positions are in
   * percent of the dashboard. `onDrop` returns whether it sent the extension a change.
   */
  function followPointer(event, { onMove, onDrop, onCancel }) {
    if (event.button !== 0 || drag) return;
    const node = event.currentTarget;
    const area = shown.get("dashboard").node.getBoundingClientRect();
    const percentAt = ({ clientX, clientY }) => ({
      left: (100 * (clientX - area.left)) / area.width,
      top: (100 * (clientY - area.top)) / area.height,
    });
    const from = percentAt(event);
    drag = { deferredMessage: undefined };
    // Without the capture a pointer outside the window would go unnoticed.
    node.setPointerCapture(event.pointerId);
    const listeners = new AbortController();
    const finish = (isChanged) => {
      listeners.abort();
      const { deferredMessage } = drag;
      drag = undefined;
      // The answer to a change brings a newer model than the deferred one.
      if (deferredMessage && !isChanged) render(deferredMessage);
    };
    const cancel = () => {
      onCancel();
      finish(false);
    };
    const listen = (target, type, listener) => target.addEventListener(type, listener, { signal: listeners.signal });
    listen(node, "pointermove", (moved) => {
      const pointer = percentAt(moved);
      const movedPx = Math.hypot(moved.clientX - event.clientX, moved.clientY - event.clientY);
      onMove({ pointer, movedLeft: pointer.left - from.left, movedTop: pointer.top - from.top, movedPx });
    });
    listen(node, "pointerup", () => finish(onDrop()));
    listen(node, "pointercancel", cancel);
    listen(window, "keydown", ({ key }) => key === "Escape" && cancel());
  }

  function startPaneDrag(event, id) {
    const isOnButton = event.target.closest("button") !== null;
    if (isOnButton || window.matchMedia(STACKED_QUERY).matches) return;
    const paneNode = shown.get(`pane:${id}`).node;
    const dropZone = el("div", "drop-zone");
    let isDragging = false;
    let drop;
    const clear = () => {
      paneNode.classList.remove("dragged");
      document.body.classList.remove("dragging-pane");
      dropZone.remove();
    };
    followPointer(event, {
      onMove: ({ pointer, movedPx }) => {
        isDragging ||= movedPx > DRAG_START_PX;
        if (!isDragging) return;
        paneNode.classList.add("dragged");
        document.body.classList.add("dragging-pane");
        drop = dropAt(pointer, id);
        if (!drop) {
          dropZone.remove();
          return;
        }
        place(dropZone, dropBox(drop));
        if (!dropZone.isConnected) shown.get("dashboard").node.append(dropZone);
      },
      onDrop: () => {
        clear();
        if (!drop) return false;
        vscode.postMessage({ type: "movePane", pane: id, target: drop.target.id, place: drop.place });
        return true;
      },
      onCancel: clear,
    });
  }

  /** The pane under the pointer and where in it the pane `draggedId` would go; undefined over itself or outside. */
  function dropAt({ left, top }, draggedId) {
    const { panes } = model.dashboard;
    const target = panes.find(({ box }) => isInside({ left, top, width: 0, height: 0 }, box));
    if (!target || target.id === draggedId) return undefined;
    const { box } = target;
    const fromLeft = (left - box.left) / box.width;
    const fromTop = (top - box.top) / box.height;
    const distances = [
      { side: "left", distance: fromLeft },
      { side: "right", distance: 1 - fromLeft },
      { side: "top", distance: fromTop },
      { side: "bottom", distance: 1 - fromTop },
    ];
    const nearest = distances.reduce((best, other) => (other.distance < best.distance ? other : best));
    const { dockSides } = panes.find(({ id }) => id === draggedId);
    const canDock = nearest.distance < DOCK_ZONE && dockSides[target.id]?.includes(nearest.side);
    return { target, place: canDock ? nearest.side : "middle" };
  }

  /** The part of the target a drop would take. */
  function dropBox({ target: { box }, place: dropPlace }) {
    const halfWidth = box.width / 2;
    const halfHeight = box.height / 2;
    switch (dropPlace) {
      case "left":
        return { ...box, width: halfWidth };
      case "right":
        return { ...box, left: box.left + halfWidth, width: halfWidth };
      case "top":
        return { ...box, height: halfHeight };
      case "bottom":
        return { ...box, top: box.top + halfHeight, height: halfHeight };
      default:
        return box;
    }
  }

  // --- One plot ---

  /** `owner` tells the plots of a page apart: a pane's ID, or `tab`. */
  function plotFigure(plot, owner) {
    const figure = el("div", "plot");
    if (plot.emptyText) {
      figure.append(el("p", "empty-text muted", plot.emptyText));
      return figure;
    }
    const area = el("div", "plot-area");
    area.append(
      ...axisLines(plot.xAxis, "x"),
      ...axisLines(plot.yAxis, "y"),
      ...plot.marks.map(markNode),
      ...hoverAreaNodes(plot, owner, figure),
    );
    const frame = el("div", plot.yAxis.hasNames ? "plot-frame has-names" : "plot-frame");
    frame.append(
      el("div", "y-title", plot.yAxis.title),
      tickLabels(plot.yAxis, "y"),
      area,
      tickLabels(plot.xAxis, "x"),
      el("div", "x-title", plot.xAxis.title),
    );
    if (plot.legend.length) figure.append(legend(plot.legend));
    figure.append(frame);
    return figure;
  }

  function legend(entries) {
    const list = el("div", "legend");
    for (const { color, name, detail } of entries) {
      const entry = el("span", "legend-entry");
      entry.title = detail ? `${name}: ${detail}` : name;
      entry.append(swatch(typeof color === "string" ? `color-${color}` : heatClass(color.heatLevel)), el("span", "", name));
      if (detail) entry.append(el("span", "legend-detail muted", detail));
      list.append(entry);
    }
    return list;
  }

  function swatch(colorClass) {
    return el("span", `swatch ${colorClass}`);
  }

  function heatClass(level) {
    return level === undefined ? "heat-none" : `heat-${level}`;
  }

  /** Each tick's short mark on the axis and, if the axis has a grid, its line across the plot. */
  function axisLines({ ticks, hasGrid }, axis) {
    const classNames = hasGrid ? [`grid-line ${axis}`, `tick-mark ${axis}`] : [`tick-mark ${axis}`];
    return ticks.flatMap(({ at }) => classNames.map((className) => styled(el("span", className), { at })));
  }

  function tickLabels({ ticks, hasNames }, axis) {
    const labels = el("div", `${axis}-ticks muted${hasNames ? " names" : ""}`);
    for (const { at, label } of ticks) {
      const node = styled(el("span", "tick-label", label), { at });
      if (hasNames) node.title = label;
      labels.append(node);
    }
    return labels;
  }

  function markNode(mark) {
    switch (mark.type) {
      case "bar":
        return barMark(mark);
      case "line":
        return lineMark(mark);
      case "interval":
        return intervalMark(mark);
      case "box":
        return boxMark(mark);
      case "cell": {
        const { left, bottom, width, height, level, text } = mark;
        return styled(el("span", `mark cell ${heatClass(level)}`, text), { left, bottom, width, height });
      }
      case "label":
        return styled(el("span", "mark label", mark.text), { left: mark.x, bottom: mark.y });
    }
  }

  function barMark({ left, bottom, width, height, color, growsTo, isEnd, maxThicknessPx }) {
    const node = styled(el("span", `mark bar to-${growsTo} color-${color}`), { left, bottom, width, height });
    node.classList.toggle("end", isEnd);
    if (maxThicknessPx !== undefined) {
      node.classList.add("slim");
      node.style.setProperty("--max-thickness", `${maxThicknessPx}px`);
    }
    return node;
  }

  function lineMark({ points, color }) {
    const svg = document.createElementNS(SVG_NAMESPACE, "svg");
    svg.setAttribute("viewBox", "0 0 100 100");
    svg.setAttribute("preserveAspectRatio", "none");
    svg.setAttribute("class", `mark curve color-${color}`);
    svg.setAttribute("aria-hidden", "true");
    const path = document.createElementNS(SVG_NAMESPACE, "path");
    path.setAttribute("d", `M${points.map(({ x, y }) => `${x} ${100 - y}`).join("L")}`);
    svg.append(path);
    return svg;
  }

  function intervalMark({ x, low, center, high, hasLowCap, color }) {
    const node = styled(el("span", `mark interval color-${color}`), { left: x, low, center, high });
    node.append(el("span", "stem"), el("span", "cap high"));
    if (hasLowCap) node.append(el("span", "cap low"));
    node.append(el("span", "dot"));
    return node;
  }

  function boxMark({ x, width, whiskerLow, boxLow, median, boxHigh, whiskerHigh, color }) {
    const node = styled(el("span", `mark box color-${color}`), {
      left: x,
      width,
      "whisker-low": whiskerLow,
      "box-low": boxLow,
      median,
      "box-high": boxHigh,
      "whisker-high": whiskerHigh,
    });
    node.append(el("span", "whisker"), el("span", "quartiles"), el("span", "median"));
    return node;
  }

  // --- Tooltips ---

  /** The areas that show a tooltip: one stop for the Tab key, and the arrow keys go from area to area. */
  function hoverAreaNodes(plot, owner, figure) {
    const nodes = plot.hoverAreas.map((hoverArea, index) => {
      const { left, bottom, width, height, title, lines } = hoverArea;
      const node = styled(el("div", "hover-area"), { left, bottom, width, height });
      node.dataset.key = `hover:${owner}:${index}`;
      node.tabIndex = index === 0 ? 0 : -1;
      node.setAttribute("role", "img");
      node.setAttribute("aria-label", [title, ...lines.map(({ name, value }) => `${name} ${value}`)].join(", "));
      node.addEventListener("mouseenter", () => showTooltip(figure, node, hoverArea));
      node.addEventListener("focus", () => {
        for (const other of nodes) other.tabIndex = other === node ? 0 : -1;
        showTooltip(figure, node, hoverArea);
      });
      node.addEventListener("mouseleave", hideTooltip);
      node.addEventListener("blur", hideTooltip);
      node.addEventListener("keydown", (event) => {
        const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
        const next = step && nodes[index + step];
        if (!next) return;
        event.preventDefault();
        next.focus();
      });
      return node;
    });
    return nodes;
  }

  /** Beside the hover area where there is room, and always inside the pane. */
  function showTooltip(figure, hoverNode, { title, lines }) {
    hideTooltip();
    if (drag) return;
    const tooltip = el("div", "tooltip");
    // The hover area's label says the same.
    tooltip.setAttribute("aria-hidden", "true");
    tooltip.append(el("div", "tooltip-title", title), ...lines.map(tooltipLine));
    figure.append(tooltip);
    const limits = (figure.closest(".pane") ?? figure).getBoundingClientRect();
    const origin = figure.getBoundingClientRect();
    const anchor = hoverNode.getBoundingClientRect();
    const size = tooltip.getBoundingClientRect();
    const rightOfAnchor = anchor.right + TOOLTIP_GAP_PX;
    const leftOfAnchor = anchor.left - TOOLTIP_GAP_PX - size.width;
    const left = rightOfAnchor + size.width <= limits.right ? rightOfAnchor : leftOfAnchor;
    const between = (lowest, value, highest) => Math.max(lowest, Math.min(value, highest));
    tooltip.style.left = `${between(limits.left, left, limits.right - size.width) - origin.left}px`;
    tooltip.style.top = `${between(limits.top, anchor.top, limits.bottom - size.height) - origin.top}px`;
  }

  function tooltipLine({ color, name, value }) {
    const node = el("div", "tooltip-line");
    if (color) node.append(swatch(`color-${color}`));
    node.append(el("span", "tooltip-name", name), el("span", "tooltip-value", value));
    return node;
  }

  function hideTooltip() {
    for (const tooltip of app.querySelectorAll(".tooltip")) tooltip.remove();
  }

  // --- Tick labels: where they would touch, only every 2nd, 3rd, … shows ---

  const frameObserver = typeof ResizeObserver === "function" ? new ResizeObserver(thinTicksOfFrames) : undefined;

  function observeFrames() {
    frameObserver?.disconnect();
    for (const frame of app.querySelectorAll(".plot-frame")) frameObserver?.observe(frame);
  }

  function thinTicksOfFrames(entries) {
    for (const { target } of entries) {
      for (const labels of target.querySelectorAll(".x-ticks, .y-ticks")) thinTicks([...labels.children]);
    }
  }

  function thinTicks(labels) {
    const boxes = labels.map((label) => label.getBoundingClientRect());
    let step = 1;
    while (step < labels.length && hasTouchingNeighbours(boxes.filter((_, index) => index % step === 0))) step += 1;
    labels.forEach((label, index) => label.classList.toggle("thinned", index % step !== 0));
  }

  function hasTouchingNeighbours(boxes) {
    return boxes.slice(1).some((box, index) => {
      const before = boxes[index];
      return (
        box.left < before.right + TICK_LABEL_GAP_PX &&
        before.left < box.right + TICK_LABEL_GAP_PX &&
        box.top < before.bottom &&
        before.top < box.bottom
      );
    });
  }

  // --- Rendering ---

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type !== "model") return;
    // A render would move what the pointer holds.
    if (drag) drag.deferredMessage = message;
    else render(message);
  });

  function render(message) {
    lastMessage = message;
    model = message.model;
    hasOldChoices = false;
    kept = new Map();
    const focused = /** @type {HTMLElement | null} */ (document.activeElement);
    const focusedKey = focused?.dataset.key;
    const focusedPane = focused?.closest("[data-pane]")?.dataset.pane;
    fill(app, [tabs(), toolbar(), model.statusTexts.length > 0 && statusLine(), content()]);
    shown = kept;
    app.setAttribute("aria-busy", String(model.isLoading));
    observeFrames();
    if (focusedKey && !app.contains(document.activeElement)) restoreFocus(focusedKey, focusedPane);
  }

  function content() {
    if (model.placeholder) return placeholder();
    return model.plotTab ? plotPage() : dashboard();
  }

  /** Puts the focus on the node that replaced the focused one, or else on its pane's edit button. */
  function restoreFocus(key, paneId) {
    const match = [...app.querySelectorAll("[data-key]:not(:disabled)")].find((node) => node.dataset.key === key);
    const paneNode = [...app.querySelectorAll("[data-pane]")].find((node) => node.dataset.pane === paneId);
    const paneButton = paneNode?.querySelector("[aria-expanded]") ?? paneNode?.querySelector("button");
    (match ?? paneButton)?.focus({ preventScroll: true });
  }

  vscode.postMessage({ type: "ready" });
})();
