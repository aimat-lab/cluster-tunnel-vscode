// Renders the model the extension posts (src/jobsTable.ts). No logic, no network:
// every click goes back to the extension as a message.
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));
  /** What a drag of job rows carries: their row keys as a JSON list. */
  const JOBS_DRAG_MIME = "application/vnd.ctun.jobs";
  /** What a drag of a column header carries: the column's id. */
  const COLUMN_DRAG_MIME = "application/vnd.ctun.column";
  /** Pixels a nesting level indents a band's name and a job's ID. */
  const INDENT_STEP = 16;
  const MIN_COLUMN_WIDTH = 60;
  /** How long the project bands glide between the full table and the folded list. */
  const FOLD_MS = 260;
  /** Starts fast and settles gently, like VS Code's own list motion. */
  const FOLD_EASING = "cubic-bezier(0.2, 0, 0, 1)";
  /** A details row rolled up: no height, no padding, no border. No fade: it would repaint the row every frame. */
  const DETAILS_ROLLED_UP = { height: "0px", paddingTop: "0px", paddingBottom: "0px", borderBottomWidth: "0px" };
  /** After a fold or a click on a job, renders this soon animate: the answer, and details that load a moment later. */
  const ANIMATED_RENDER_WINDOW_MS = 1500;
  /** Until when a render animates what it changed; 0 for a refresh nobody asked for. */
  let animateUntil = 0;
  /** The width Note keeps however narrow the tab gets. */
  const FLEXIBLE_MIN_WIDTH = 160;
  /** The last model, for the drag image, a live column resize and the column menu. */
  let model;
  /** The rows of the last model, for the drag image. */
  let shownRows = [];
  /** While jobs are dragged: the page's scroll position before, and the newest model, rendered once the drag ends. */
  let drag;
  /** While a column divider is dragged: the column, where the drag began and which way widens it. */
  let resize;
  /** Where the column menu is open, in viewport px; undefined while it is closed. */
  let columnMenuAt;
  /** The last `workbench.reduceMotion` the extension sent. */
  let reduceMotion = "auto";
  /** Row keys whose commit list is open; kept here so a re-render does not close it. */
  const openCommitLists = new Set();
  /** The serial of the last reveal request the table scrolled to. */
  let revealedSerial = 0;

  /** Creates an element with a class and text; text never goes through innerHTML. */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /** The monitor this view is on, in screen coordinates. */
  function monitor() {
    const { availLeft: left, availTop: top, availWidth: width, availHeight: height } = window.screen;
    return { left, top, width, height };
  }

  /** The login window opens on the monitor of the click. */
  function atClick(message) {
    return message.type === "login" ? { ...message, monitor: monitor() } : message;
  }

  function button(className, text, message, pressed) {
    const node = el("button", className, text);
    node.type = "button";
    node.dataset.key = JSON.stringify(message);
    if (pressed !== undefined) node.setAttribute("aria-pressed", String(pressed));
    node.addEventListener("click", () => vscode.postMessage(atClick(message)));
    return node;
  }

  /** 16 px stroke icons, drawn in the text color. */
  const ICON_PATHS = {
    refresh: "M13 8a5 5 0 1 1-1.5-3.5M13 2.5V5h-2.5",
    chevron: "M6 4l4 4-4 4",
    completed: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM5.3 8.2l1.9 1.9 3.6-3.8",
    failed: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM5.8 5.8l4.4 4.4M10.2 5.8l-4.4 4.4",
    running: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM6.7 5.6v4.8L10.4 8z",
    queued: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 4.8V8l2.2 1.4",
    cancelled: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM3.8 12.2l8.4-8.4",
    other: "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2z",
  };

  function icon(name, className) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 16 16");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("class", className ? `icon ${className}` : "icon");
    const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
    path.setAttribute("d", ICON_PATHS[name]);
    svg.append(path);
    return svg;
  }

  /** A button showing only `name`'s icon; it posts `message` when given one. */
  function iconButton(name, label, message) {
    const node = message ? button("icon-button", undefined, message) : el("button", "icon-button");
    node.type = "button";
    node.setAttribute("aria-label", label);
    node.title = label;
    node.append(icon(name));
    return node;
  }

  /** One row: the button that opens the filters, what they show now, the time and Refresh; the open filters below it. */
  function toolbar(refreshing) {
    const bar = el("div", "toolbar");
    const row = el("div", "toolbar-row");
    const toggle = button("filter-toggle", undefined, { type: "toggleFilters" });
    toggle.setAttribute("aria-expanded", String(model.filtersOpen));
    toggle.append(icon("chevron", "chevron"), el("span", "", "Filter"));
    const summary = el("span", "filter-summary", model.filterSummary.join(" · "));
    summary.title = summary.textContent;
    row.append(toggle, summary);
    if (model.canShowAllProjects) row.append(button("link-button", "Show all projects", { type: "showAllProjects" }));

    const refresh = iconButton("refresh", refreshing ? "Refreshing…" : "Refresh", { type: "refresh" });
    refresh.disabled = refreshing;
    if (refreshing) refresh.classList.add("spinning");
    row.append(el("span", "spacer"), el("span", "muted updated", model.updatedText), refresh);
    bar.append(row);
    if (model.filtersOpen) bar.append(filterPanel());
    return bar;
  }

  function filterPanel() {
    const states = model.toggles.map((toggle) => {
      const node = chip("", { type: "toggle", group: toggle.id }, toggle.pressed);
      node.classList.add(`group-${toggle.id}`);
      node.append(el("span", "dot"), el("span", "", toggle.label), el("span", "count", String(toggle.count)));
      return node;
    });
    const windows = model.sinceChoices?.map((choice) => ({ ...choice, message: { type: "pickSince", since: choice.value } }));
    const clusters = model.chips.map((cluster) => ({ ...cluster, message: { type: "pickCluster", cluster: cluster.id } }));
    // The pinned column is always shown, so there is nothing to pick.
    const columns = model.columnMenu
      .filter((column) => !column.pinned)
      .map((column) => chip(column.label, { type: "toggleColumn", column: column.id }, column.shown));

    const panel = el("div", "filter-panel");
    panel.append(
      ...filterGroup("Status", states),
      ...filterGroup("Finished", [windows ? segments(windows) : el("span", "muted", "A project shows all its jobs, however old.")]),
      ...filterGroup("Cluster", [segments(clusters)]),
      ...filterGroup("Columns", [...columns, button("link-button", "Reset", { type: "resetColumns" })]),
    );
    return panel;
  }

  /** A line of the filter panel: its name and its controls. */
  function filterGroup(name, controls) {
    const group = el("div", "filter-controls");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", name);
    group.append(...controls);
    return [el("span", "filter-name", name), group];
  }

  /** A pill that switches one thing on or off. */
  function chip(text, message, pressed) {
    return button("chip", text, message, pressed);
  }

  /** Joined buttons of which one is picked. */
  function segments(choices) {
    const node = el("div", "segments");
    for (const choice of choices) node.append(button("segment", choice.label, choice.message, choice.pressed));
    return node;
  }

  /** The grid's column tracks: px for each column, the rest for Note, or for an empty last track when Note is hidden. */
  function columnTemplate(widthOverride) {
    const tracks = model.columns.map((column) => {
      if (column.width === undefined) return `minmax(${FLEXIBLE_MIN_WIDTH}px, 1fr)`;
      const width = widthOverride && widthOverride.id === column.id ? widthOverride.width : column.width;
      return `${width}px`;
    });
    if (!model.columns.some((column) => column.width === undefined)) tracks.push("minmax(0, 1fr)");
    return tracks.join(" ");
  }

  /** True when no column takes the rest, so an empty track fills the row. */
  function hasSpacer() {
    return !model.columns.some((column) => column.width === undefined);
  }

  const SORT_ARROWS = { ascending: "↑", descending: "↓" };

  /**
   * A column's header: a click sorts by it, its divider drags its width, and the header
   * itself drags to another place. Left of the column that takes the rest, a column's
   * right edge drags; right of it, its left edge, so a drag always pushes against Note.
   */
  function columnHeader(column, index) {
    const header = el("div", "th");
    header.setAttribute("role", "columnheader");
    header.dataset.column = column.id;
    if (column.sort) header.setAttribute("aria-sort", column.sort);
    const sortButton = button("sort-button", column.label, { type: "sort", column: column.id });
    sortButton.append(el("span", "sort-arrow", column.sort ? SORT_ARROWS[column.sort] : ""));
    header.append(sortButton);

    if (column.width !== undefined) {
      const flexibleIndex = model.columns.findIndex((other) => other.width === undefined);
      const isLeftOfFlexible = flexibleIndex === -1 || index < flexibleIndex;
      const handle = el("span", isLeftOfFlexible ? "resize-handle right" : "resize-handle left");
      handle.setAttribute("role", "separator");
      handle.setAttribute("aria-orientation", "vertical");
      handle.setAttribute("aria-label", `Resize the ${column.label} column`);
      handle.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        handle.setPointerCapture(event.pointerId);
        resize = { id: column.id, x: event.clientX, width: column.width, direction: isLeftOfFlexible ? 1 : -1, current: column.width };
        handle.classList.add("active");
      });
      handle.addEventListener("pointermove", (event) => {
        if (!resize) return;
        resize.current = Math.max(MIN_COLUMN_WIDTH, Math.round(resize.width + resize.direction * (event.clientX - resize.x)));
        app.querySelector(".grid")?.style.setProperty("--columns", columnTemplate({ id: resize.id, width: resize.current }));
      });
      const endResize = () => {
        if (!resize) return;
        const { id, width, current } = resize;
        resize = undefined;
        handle.classList.remove("active");
        if (current !== width) vscode.postMessage({ type: "setColumnWidth", column: id, width: current });
      };
      handle.addEventListener("pointerup", endResize);
      handle.addEventListener("lostpointercapture", endResize);
      // A click on the divider must not sort.
      handle.addEventListener("click", (event) => event.stopPropagation());
      header.append(handle);
    }

    if (!column.pinned) dragColumn(header, column);
    acceptColumnDrops(header, column);
    header.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      toggleColumnMenu({ x: event.clientX, y: event.clientY });
    });
    return header;
  }

  function dragColumn(header, column) {
    header.draggable = true;
    header.addEventListener("dragstart", (event) => {
      // A drag that began on a divider resizes; it must not also move the column.
      if (resize) {
        event.preventDefault();
        return;
      }
      event.dataTransfer.setData(COLUMN_DRAG_MIME, column.id);
      event.dataTransfer.effectAllowed = "move";
      header.classList.add("moving");
    });
    header.addEventListener("dragend", () => header.classList.remove("moving"));
  }

  /** A header takes a dragged column: it moves to where this one is. ID stays first. */
  function acceptColumnDrops(header, column) {
    const carriesColumn = (event) => !column.pinned && event.dataTransfer?.types.includes(COLUMN_DRAG_MIME);
    header.addEventListener("dragover", (event) => {
      if (!carriesColumn(event)) return;
      event.preventDefault();
      const box = header.getBoundingClientRect();
      const isRightHalf = event.clientX > box.left + box.width / 2;
      header.classList.toggle("drop-after", isRightHalf);
      header.classList.toggle("drop-before", !isRightHalf);
    });
    header.addEventListener("dragleave", () => header.classList.remove("drop-before", "drop-after"));
    header.addEventListener("drop", (event) => {
      if (!carriesColumn(event)) return;
      event.preventDefault();
      header.classList.remove("drop-before", "drop-after");
      const moved = event.dataTransfer.getData(COLUMN_DRAG_MIME);
      if (moved && moved !== column.id) vscode.postMessage({ type: "moveColumn", column: moved, target: column.id });
    });
  }

  /** Opens the menu that shows and hides columns at `at`, or closes it when it is open. */
  function toggleColumnMenu(at) {
    columnMenuAt = columnMenuAt ? undefined : at;
    renderColumnMenu();
  }

  function renderColumnMenu() {
    document.querySelector(".column-menu")?.remove();
    if (!columnMenuAt || !model) return;
    const menu = el("div", "column-menu");
    menu.setAttribute("role", "group");
    menu.setAttribute("aria-label", "Shown columns");
    menu.style.top = `${columnMenuAt.y}px`;
    menu.style.left = `${columnMenuAt.x}px`;
    menu.append(el("div", "menu-title", "Shown columns"));
    for (const column of model.columnMenu) {
      const item = el("label", column.pinned ? "menu-item pinned" : "menu-item");
      const box = el("input");
      box.type = "checkbox";
      box.checked = column.shown;
      box.disabled = column.pinned;
      box.addEventListener("change", () => vscode.postMessage({ type: "toggleColumn", column: column.id }));
      item.append(box, el("span", "", column.label));
      if (column.pinned) item.append(el("span", "muted", "always"));
      menu.append(item);
    }
    menu.append(el("div", "menu-separator"), button("menu-item menu-button", "Reset columns", { type: "resetColumns" }));
    menu.addEventListener("mousedown", (event) => event.stopPropagation());
    menu.addEventListener("keydown", (event) => {
      if (event.key === "Escape") toggleColumnMenu(undefined);
    });
    document.body.append(menu);
  }

  document.addEventListener("mousedown", () => {
    if (columnMenuAt) toggleColumnMenu(undefined);
  });

  /** A project's band: fold button, name, job count and, for Unassigned, why. Its name is indented by its depth. */
  function projectBand(band) {
    const row = el("div", band.depth === 0 ? "group-row top-level" : "group-row");
    row.setAttribute("role", "row");
    row.dataset.project = band.project;
    row.style.setProperty("--depth", String(band.depth));
    const fold = button("fold", undefined, { type: "toggleProject", project: band.project });
    fold.addEventListener("click", animateNextRenders);
    fold.append(icon("chevron", "chevron"));
    fold.setAttribute("aria-expanded", String(!band.collapsed));
    fold.setAttribute("aria-label", `${band.collapsed ? "Unfold" : "Fold"} ${band.label}`);
    row.append(fold, el("strong", "", band.label), el("span", "count", String(band.count)));
    if (band.note) row.append(el("span", "muted band-note", band.note));
    acceptJobDrops(row, band.project);
    return row;
  }

  /** A project band takes dragged jobs: they move to its project. */
  function acceptJobDrops(row, project) {
    const carriesJobs = (event) => event.dataTransfer?.types.includes(JOBS_DRAG_MIME);
    row.addEventListener("dragover", (event) => {
      if (!carriesJobs(event)) return;
      event.preventDefault();
      row.classList.add("drop-target");
    });
    row.addEventListener("dragleave", () => row.classList.remove("drop-target"));
    row.addEventListener("drop", (event) => {
      if (!carriesJobs(event)) return;
      event.preventDefault();
      row.classList.remove("drop-target");
      vscode.postMessage({ type: "dropOnProject", keys: JSON.parse(event.dataTransfer.getData(JOBS_DRAG_MIME)), project });
    });
  }

  // Over anything that takes no drop the cursor shows "no drop": releasing there does nothing.
  document.addEventListener("dragover", (event) => {
    const types = event.dataTransfer?.types ?? [];
    const isOwnDrag = types.includes(JOBS_DRAG_MIME) || types.includes(COLUMN_DRAG_MIME);
    if (!isOwnDrag || event.defaultPrevented) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
  });

  /**
   * A selected row drags the whole selection, any other row only itself; shown as a stack of cards under the cursor.
   * While it drags, the table folds into one band per project, so every target is in view.
   */
  function dragJobs(row, jobRowModel) {
    row.draggable = true;
    row.addEventListener("dragstart", (event) => {
      const selected = jobRowModel.selected ? shownRows.filter((shown) => shown.selected) : [jobRowModel];
      event.dataTransfer.setData(JOBS_DRAG_MIME, JSON.stringify(selected.map((shown) => shown.key)));
      event.dataTransfer.effectAllowed = "move";
      const image = dragImage(selected);
      document.body.append(image);
      event.dataTransfer.setDragImage(image, 16, 16);
      drag = { scrollY: window.scrollY, deferredMessage: undefined };
      // Changing the dragged row inside dragstart would cancel the drag, so fold just after it.
      setTimeout(() => {
        image.remove();
        const ghosts = fadingCopies(onScreen(".rows-fold .job, .rows-fold .details-row"));
        glide(".rows-fold .group-row", ".targets-fold .group-row", () => {
          app.classList.add("dragging-jobs");
          app.querySelector(".grid")?.scrollIntoView({ block: "start" });
        });
        fadeOut(ghosts);
      });
    });
    // A model that came during the drag renders once the bands have settled, so it does not cut the motion.
    row.addEventListener("dragend", () => {
      const { scrollY } = drag;
      const offsets = glide(".targets-fold .group-row", ".rows-fold .group-row", () => {
        app.classList.remove("dragging-jobs");
        window.scrollTo(0, scrollY);
      });
      fadeInBehindBands(offsets);
      setTimeout(() => {
        const { deferredMessage } = drag;
        drag = undefined;
        if (deferredMessage) render(deferredMessage);
      }, FOLD_MS);
    });
  }

  /**
   * Switches the table with `change` and lets each project band glide from where it was to
   * where it now is (FLIP): only the bands move, on the compositor, so a long table stays smooth.
   * A band that was not there fades in; one far off screen starts just past its edge. With
   * reduced motion every band only fades in: a fade is no movement. Returns how far each
   * band started from its new place, by project.
   */
  function glide(fromSelector, toSelector, change) {
    const before = new Map([...app.querySelectorAll(fromSelector)].map((band) => [band.dataset.project, band.getBoundingClientRect().top]));
    change();
    const reduced = prefersReducedMotion();
    const limit = window.innerHeight;
    const offsets = new Map();
    for (const band of app.querySelectorAll(toSelector)) {
      if (typeof band.animate !== "function") break;
      const top = band.getBoundingClientRect().top;
      const old = before.get(band.dataset.project);
      const timing = { duration: FOLD_MS, easing: FOLD_EASING };
      if (reduced || old === undefined) {
        band.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      } else {
        const offset = Math.max(-limit, Math.min(limit, old - top));
        offsets.set(band.dataset.project, offset);
        band.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], timing);
      }
    }
    return offsets;
  }

  /** The rows matching `selector` on screen now, with their boxes; only these animate, so a long table costs no more. */
  function onScreen(selector) {
    const bottom = window.innerHeight;
    return [...app.querySelectorAll(selector)]
      .map((node) => ({ node, box: node.getBoundingClientRect() }))
      .filter(({ box }) => box.bottom > 0 && box.top < bottom);
  }

  /**
   * Copies of rows in a fixed layer at the boxes they had, under the bands, so they can fade
   * while the table under them has already changed. The layer sits outside the app, so a
   * render does not take it away.
   */
  function fadingCopies(rows) {
    if (rows.length === 0 || prefersNoAnimation()) return undefined;
    document.querySelector(".fading-rows")?.remove();
    const layer = el("div", "fading-rows");
    layer.style.setProperty("--columns", app.querySelector(".grid")?.style.getPropertyValue("--columns") ?? "");
    layer.style.setProperty("--indent-step", `${INDENT_STEP}px`);
    for (const { node, box } of rows) {
      const copy = /** @type {HTMLElement} */ (node.cloneNode(true));
      copy.removeAttribute("tabindex");
      Object.assign(copy.style, { top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` });
      layer.append(copy);
    }
    document.body.append(layer);
    return layer;
  }

  /** The copies sink a little and fade, a bit faster than the bands glide. */
  function fadeOut(layer) {
    if (!layer) return;
    const moves = prefersReducedMotion() ? [{ opacity: 1 }, { opacity: 0 }] : [{ opacity: 1 }, { opacity: 0, transform: "translateY(-8px) scale(0.985)" }];
    const animation = layer.animate(moves, { duration: FOLD_MS * 0.8, easing: FOLD_EASING, fill: "forwards" });
    animation.onfinish = () => layer.remove();
  }

  /** After a drop the rows on screen come out of their band: from where it started, fading in. */
  function fadeInBehindBands(offsets) {
    if (prefersNoAnimation()) return;
    const reduced = prefersReducedMotion();
    let offset = 0;
    for (const node of app.querySelectorAll(".rows-fold .job-rows > *")) {
      if (node.classList.contains("group-row")) {
        offset = offsets.get(node.dataset.project) ?? 0;
        continue;
      }
      const box = node.getBoundingClientRect();
      if (box.bottom <= 0 || box.top >= window.innerHeight) continue;
      const from = reduced ? { opacity: 0 } : { opacity: 0, transform: `translateY(${offset}px)` };
      node.animate([from, { opacity: 1, transform: "none" }], { duration: FOLD_MS, easing: FOLD_EASING });
    }
  }

  function animateNextRenders() {
    animateUntil = Date.now() + ANIMATED_RENDER_WINDOW_MS;
  }

  /** Each band, job and details row on screen with its box, by a key that survives a render. */
  function rowPositions() {
    const positions = new Map();
    for (const row of onScreen(".rows-fold .job-rows > *")) {
      const key = rowKeyOf(row.node);
      if (key) positions.set(key, row);
    }
    return positions;
  }

  function rowKeyOf(node) {
    if (node.classList.contains("group-row")) return `band:${node.dataset.project}`;
    if (node.classList.contains("details-row")) return `details:${node.dataset.rowKey}`;
    if (node.classList.contains("job")) return `job:${node.dataset.rowKey}`;
    return undefined;
  }

  /**
   * After a render the user asked for, lets the table change gently instead of jumping: rows
   * that stayed glide from their old place, new rows fade in, and rows that went away fade
   * from where they were. Only rows on screen take part. Details rows roll on their own.
   */
  function animateChanges(before) {
    const reduced = prefersReducedMotion();
    const timing = { duration: FOLD_MS, easing: FOLD_EASING };
    const after = rowPositions();
    // Rows under a rolling details row already move with its height; a glide on top would make them wobble.
    const rolling = [...app.querySelectorAll(".details-row")].filter((node) => currentRoll(node));
    const rollingTop = Math.min(...rolling.map((node) => node.getBoundingClientRect().top));
    for (const [key, { node, box }] of after) {
      if (node.classList.contains("details-row")) continue;
      const old = before.get(key);
      if (old) {
        if (box.top > rollingTop) continue;
        const offset = old.box.top - box.top;
        if (!reduced && Math.abs(offset) > 0.5) node.animate([{ transform: `translateY(${offset}px)` }, { transform: "none" }], timing);
      } else if (reduced) {
        node.animate([{ opacity: 0 }, { opacity: 1 }], timing);
      } else {
        node.animate([{ opacity: 0, transform: "translateY(-8px)" }, { opacity: 1, transform: "none" }], timing);
      }
    }
    // A row only pushed off screen is still in the table: it leaves no copy behind.
    const inTable = new Set([...app.querySelectorAll(".rows-fold .job-rows > *")].map(rowKeyOf));
    const gone = [...before].filter(([key]) => !inTable.has(key));
    fadeOut(fadingCopies(gone.map(([, row]) => row)));
  }

  /**
   * Rolls a details row open (it grows to its full height) or shut (it shrinks away, then goes).
   * A row still rolling the other way turns back from where it is.
   */
  function rollDetails(node, open) {
    if (prefersNoAnimation()) return;
    let roll = currentRoll(node);
    if (!roll) {
      const [rolledUp, unrolled] = prefersReducedMotion() ? [{ opacity: 0 }, { opacity: 1 }] : [DETAILS_ROLLED_UP, { height: "auto" }];
      const keyframes = open ? [rolledUp, unrolled] : [unrolled, rolledUp];
      // It holds its end until `onfinish` runs: a row shut would otherwise show at full height for a frame.
      roll = node.animate(keyframes, { id: open ? "roll-open" : "roll-shut", duration: FOLD_MS, easing: FOLD_EASING, fill: "both" });
    } else if (rollsOpen(roll) !== open) {
      turnAround(roll);
    }
    roll.onfinish = open ? () => roll.cancel() : () => node.remove();
  }

  /** The roll still moving `node`, if any. */
  function currentRoll(node) {
    if (prefersNoAnimation()) return undefined;
    return node.getAnimations().find((animation) => animation.id.startsWith("roll-") && animation.playState !== "finished");
  }

  function rollsOpen(roll) {
    return (roll.id === "roll-open") === (roll.playbackRate > 0);
  }

  /** Plays a roll the other way from where it stands; `reverse()` alone would jump to the far end of one that has not moved yet. */
  function turnAround(roll) {
    const at = roll.currentTime;
    roll.reverse();
    roll.currentTime = at;
  }

  /**
   * Keeps the motion of details rows across renders: a new one rolls open, one the model dropped
   * stays under its job and rolls shut, and one rolling either way keeps rolling.
   */
  function rollChangedDetails(previousDetails, animate) {
    const jobRows = new Map([...app.querySelectorAll(".job")].map((node) => [node.dataset.rowKey, node]));
    for (const node of app.querySelectorAll(".details-row")) {
      const isNew = !previousDetails.has(node.dataset.rowKey);
      if (isNew ? animate : currentRoll(node)) rollDetails(node, true);
    }
    for (const [key, node] of previousDetails) {
      const jobRow = jobRows.get(key);
      if (node.isConnected || !jobRow || !(animate || currentRoll(node))) continue;
      jobRow.after(node);
      rollDetails(node, false);
    }
  }

  /**
   * Holds every running animation still until the next frame is on screen. A render that
   * changes many rows, such as a new sort, makes that frame slow (about 100 ms for a thousand
   * rows), and the animations would skip ahead by it.
   */
  function holdAnimationsThroughNextFrame() {
    if (prefersNoAnimation()) return;
    const running = document.getAnimations().filter((animation) => animation.playState === "running");
    for (const animation of running) animation.pause();
    // The first callback runs before the slow frame is drawn, the second once it is on screen.
    requestAnimationFrame(() => requestAnimationFrame(() => running.forEach(resume)));
  }

  /** Plays a held animation on from where it stands; `play()` alone would rewind one held at its end. */
  function resume(animation) {
    if (animation.playState !== "paused") return;
    const heldAt = animation.currentTime;
    animation.play();
    animation.currentTime = heldAt;
  }

  /** True where the page cannot animate at all, such as in tests. */
  function prefersNoAnimation() {
    return typeof app.animate !== "function";
  }

  /**
   * True only when VS Code's `workbench.reduceMotion` is "on". The system setting is not asked:
   * the drag's motion is short and tells where the jobs went, so it stays the same on every machine.
   */
  function prefersReducedMotion() {
    return reduceMotion === "on";
  }

  const DRAG_IMAGE_ROWS = 3;

  /** The first jobs as cards, and how many more follow. */
  function dragImage(rows) {
    const stack = el("div", "drag-image");
    for (const row of rows.slice(0, DRAG_IMAGE_ROWS)) {
      const card = el("div", "drag-card");
      card.append(el("span", "mono muted", `${row.cluster} ${row.id}`), " ", el("span", "", row.name));
      stack.append(card);
    }
    if (rows.length > DRAG_IMAGE_ROWS) stack.append(el("div", "drag-more", `+ ${rows.length - DRAG_IMAGE_ROWS} more`));
    return stack;
  }

  /** What a job's row shows in `column`. */
  function jobCell(row, column) {
    const cell = el("span", `cell cell-${column}`);
    cell.setAttribute("role", "cell");
    switch (column) {
      case "id":
        cell.append(el("span", "muted", row.cluster), " ", el("span", "mono", row.id));
        break;
      case "name":
        cell.textContent = row.name;
        cell.title = row.name;
        break;
      case "note":
        if (row.note) {
          cell.textContent = row.note.preview;
          cell.title = row.note.text;
        }
        break;
      case "state":
        cell.classList.add(`group-${row.group ?? "other"}`);
        cell.title = row.state;
        cell.append(icon(row.group ?? "other"), el("span", "", row.stateLabel));
        break;
      case "start":
        if (row.group === "queued") cell.classList.add("muted");
        cell.textContent = row.startText ?? "";
        break;
      case "elapsed":
        cell.append(el("span", "", row.elapsedText), el("span", "muted", ` / ${row.limitText}`));
        if (row.group === "running" && row.progress !== undefined) {
          const track = el("span", "track");
          const fill = el("span", "fill");
          fill.style.width = `${row.progress * 100}%`;
          track.append(fill);
          cell.append(track);
        }
        break;
      case "partition":
        cell.classList.add("muted");
        cell.textContent = row.partitionNodes;
        break;
    }
    return cell;
  }

  /**
   * A job's row. A click or Enter/Space opens or closes its details; Ctrl-click (Cmd on
   * macOS) and Shift-click select rows. A row drags itself, or the selection if it is in
   * it. A right-click opens VS Code's context menu for the row.
   */
  function jobRow(row, depth) {
    const node = el("div", ["job", row.expanded && "expanded", row.selected && "selected"].filter(Boolean).join(" "));
    node.setAttribute("role", "row");
    node.style.setProperty("--depth", String(depth));
    node.dataset.rowKey = row.key;
    node.dataset.vscodeContext = JSON.stringify({ webviewSection: "job", jobKey: row.key, preventDefaultContextMenuItems: true });
    node.tabIndex = 0;
    node.setAttribute("aria-expanded", String(row.expanded));
    node.setAttribute("aria-selected", String(row.selected));
    dragJobs(node, row);
    const toggle = () => {
      animateNextRenders();
      vscode.postMessage({ type: "expand", key: row.key });
    };
    // A Shift-click would otherwise select the text between the two clicks.
    node.addEventListener("mousedown", (event) => {
      if (event.shiftKey) event.preventDefault();
    });
    node.addEventListener("click", (event) => {
      if (event.ctrlKey || event.metaKey) vscode.postMessage({ type: "select", key: row.key, extend: "toggle" });
      else if (event.shiftKey) vscode.postMessage({ type: "select", key: row.key, extend: "range" });
      else if (!window.getSelection()?.toString()) toggle();
    });
    node.addEventListener("keydown", (event) => {
      if (event.key !== "Enter" && event.key !== " ") return;
      event.preventDefault();
      toggle();
    });
    for (const column of model.columns) node.append(jobCell(row, column.id));
    if (hasSpacer()) node.append(el("span", "cell"));
    return node;
  }

  /** A row across the whole table, for notices and the empty state. */
  function fullWidthRow(className, ...children) {
    const row = el("div", `full-row ${className}`);
    row.setAttribute("role", "row");
    row.append(...children);
    return row;
  }

  function detailItem(list, term, ...content) {
    const dd = el("dd");
    dd.append(...content);
    list.append(el("dt", "", term), dd);
  }

  function noteDetail(key, note) {
    const wrapper = el("div", "note-detail");
    wrapper.append(el("p", "note-text", note.text), button("link-button", "Edit", { type: "editNote", key }));
    return wrapper;
  }

  /** One add-on line: its text, a link to open and a command that helps. */
  function addOnDetail(line) {
    const node = el("span", line.muted ? "muted" : "");
    node.append(el("span", line.muted ? "" : "mono", line.text));
    if (line.link) node.append(" ", button("link-button", `${line.link.label} ↗`, { type: "openUrl", url: line.link.url }));
    if (line.help) node.append(" ", button("link-button", line.help.label, { type: "runCommand", command: line.help.command }));
    return node;
  }

  function addOnDetails(list, addOnLines) {
    if (addOnLines?.state === "loading") {
      for (const label of addOnLines.labels) detailItem(list, label, el("span", "muted", "Loading…"));
    } else if (addOnLines?.state === "loaded") {
      for (const line of addOnLines.lines) detailItem(list, line.label, addOnDetail(line));
    }
  }

  function codeDetail(code) {
    const line = el("span", "");
    line.append(el("span", "mono", code.commit), ` on ${code.branch} · `);
    if (code.pushed === false) line.append(el("span", "warning", "not on remote"));
    else line.append(code.pushed ? "pushed" : "push state unknown");
    if (code.uncommitted) line.append(" · ", el("span", "warning", `${code.uncommitted} uncommitted files`));
    line.append(el("span", "muted", ` · ${code.workdir}, at submit time`));
    return line;
  }

  function changesDetail(row, details) {
    const previous = details.previous;
    const wrapper = el("div", "");
    wrapper.append(el("div", "", `Previous run: job ${previous.id} on ${previous.cluster} (${previous.stateLabel}).`));
    if (previous.sameCommit) {
      wrapper.append(el("div", "muted", "Same commit as the previous run."));
      return wrapper;
    }
    const changes = details.changes;
    if (!changes && details.changesRequest) {
      wrapper.append(button("link-button", `Show commits since job ${previous.id}`, { type: "loadChanges", key: row.key }));
    } else if (changes?.state === "loading") {
      wrapper.append(el("div", "muted", "Running git log on the cluster…"));
    } else if (changes?.state === "error") {
      wrapper.append(el("div", "error", changes.text));
    } else if (changes?.state === "loaded") {
      const disclosure = el("details", "commits");
      disclosure.open = openCommitLists.has(row.key);
      disclosure.addEventListener("toggle", () => {
        if (disclosure.open) openCommitLists.add(row.key);
        else openCommitLists.delete(row.key);
      });
      disclosure.append(el("summary", "", `${changes.commits.length} commits since job ${previous.id}`));
      const list = el("ol", "commit-list");
      for (const commit of changes.commits) {
        const item = el("li", "");
        item.append(el("span", "mono", commit.hash), ` ${commit.message}`);
        list.append(item);
      }
      disclosure.append(list);
      wrapper.append(disclosure);
    }
    return wrapper;
  }

  /**
   * A job's details: an inset panel on the table's own grid, so each label sits under the
   * job's ID and each value starts where the second column does. Takes over `previous`, the
   * row's node from the last render, so a roll in progress goes on.
   */
  function detailsRow(row, depth, previous) {
    const details = row.details;
    const node = previous ?? el("div", "details-row");
    node.setAttribute("role", "row");
    node.dataset.rowKey = row.key;
    node.style.setProperty("--depth", String(depth));
    const list = el("dl", "details");
    if (!details.hasRecord) {
      detailItem(list, "Record", el("span", "muted", "No job record: submitted without ctun run, or before records existed."));
    } else if (!details.hasFacts) {
      detailItem(list, "Record", el("span", "muted", "Made by ctun jobs edit: no commit or submit time."));
    }
    if (row.note) detailItem(list, "Note", noteDetail(row.key, row.note));
    if (details.code) detailItem(list, "Code", codeDetail(details.code));
    if (details.from) detailItem(list, "From", details.from);
    if (details.previous) detailItem(list, "Changes", changesDetail(row, details));
    addOnDetails(list, details.addOnLines);
    if (details.edits.length) {
      const edits = el("ul", "edits");
      for (const edit of details.edits) edits.append(el("li", "", edit));
      detailItem(list, "Edits", edits);
    }
    node.replaceChildren(list);
    return node;
  }

  /** What to do with the Ctrl/Shift-selected rows; absent while none is selected. */
  function selectionBar() {
    const bar = el("div", "selection-bar");
    bar.setAttribute("role", "group");
    bar.setAttribute("aria-label", "Selected jobs");
    bar.append(
      el("span", "", `${model.selectedCount} selected`),
      button("primary", "Move to project…", { type: "moveToProject" }),
      button("link-button", "Clear", { type: "clearSelection" }),
    );
    return bar;
  }

  /**
   * Brings the shown table up to the model, or makes it. The table stays in the page and only
   * its changed rows are swapped, so the browser does not lay out every row again.
   * `previousDetails`: the details rows of the last render, by row key.
   */
  function updateTable(previousDetails) {
    const wrapper = app.querySelector(":scope > .table-wrapper") ?? emptyTable();
    wrapper.querySelector(".selection-bar")?.remove();
    if (model.selectedCount > 0) wrapper.prepend(selectionBar());
    const grid = /** @type {HTMLElement} */ (wrapper.querySelector(".grid"));
    grid.style.setProperty("--columns", columnTemplate());
    const head = /** @type {HTMLElement} */ (grid.querySelector(".header-row"));
    head.replaceChildren(...model.columns.map((column, index) => columnHeader(column, index)));
    if (hasSpacer()) head.append(el("span", "th"));
    patchChildren(/** @type {HTMLElement} */ (grid.querySelector(".job-rows")), bodyRows(previousDetails));
    grid.querySelector(".drop-targets")?.replaceWith(dropTargets());
    return wrapper;
  }

  /** The table's frame: the header, the job rows, and the bands a drag folds them into. */
  function emptyTable() {
    const wrapper = el("div", "table-wrapper");
    const grid = el("div", "grid");
    grid.setAttribute("role", "table");
    grid.setAttribute("aria-label", "Cluster jobs");
    const head = el("div", "header-row");
    head.setAttribute("role", "row");
    const body = el("div", "job-rows");
    body.setAttribute("role", "rowgroup");
    grid.append(head, foldArea("rows-fold", body), foldArea("targets-fold", el("div", "drop-targets")));
    wrapper.append(grid);
    return wrapper;
  }

  /** The band and job rows of the last render, by key, each with the model it was built from. */
  let builtRows = new Map();

  /**
   * The rows of the table's body, in order. A band or job row whose model is the same as in
   * the last render keeps its node.
   */
  function bodyRows(previousDetails) {
    const built = new Map();
    const reuse = (key, shown, build) => {
      const signature = JSON.stringify(shown);
      const last = builtRows.get(key);
      const node = last?.signature === signature ? last.node : build();
      built.set(key, { signature, node });
      return node;
    };
    const columnsShown = [model.columns.map((column) => column.id), hasSpacer()];
    const rows = [];
    for (const band of model.groups) {
      const { rows: bandRows, ...bandShown } = band;
      rows.push(reuse(`band:${band.project}`, bandShown, () => projectBand(band)));
      for (const row of bandRows) {
        const { details, ...rowShown } = row;
        rows.push(reuse(`job:${row.key}`, [rowShown, band.depth, columnsShown], () => jobRow(row, band.depth)));
        if (details) rows.push(detailsRow(row, band.depth, previousDetails.get(row.key)));
      }
    }
    builtRows = built;
    if (model.bodyNote) rows.push(fullWidthRow("empty", el("span", "", model.bodyNote)));
    for (const error of model.errors) {
      rows.push(fullWidthRow("notice error", el("span", "", `${error.cluster}: ${error.message}`)));
    }
    if (model.olderJobs) rows.push(olderJobsRow(model.olderJobs));
    for (const locked of model.lockedClusters) {
      const text = el("span", "");
      text.append(el("strong", "", locked.cluster), " has no tunnel. Its jobs are not shown.");
      const action = locked.loggingIn
        ? el("span", "muted", "Waiting for the login…")
        : button("primary", `Log in to ${locked.cluster}`, { type: "login", cluster: locked.cluster });
      rows.push(fullWidthRow("notice", text, action));
    }
    return rows;
  }

  /** Makes `nodes` the children of `parent`, in order, and moves only the ones out of place. */
  function patchChildren(parent, nodes) {
    const kept = new Set(nodes);
    for (const child of [...parent.children]) if (!kept.has(child)) child.remove();
    let cursor = parent.firstElementChild;
    for (const node of nodes) {
      if (node === cursor) cursor = cursor.nextElementSibling;
      else parent.insertBefore(node, cursor);
    }
  }

  /** Says from when on the list goes, with a button for each longer window. */
  function olderJobsRow(olderJobs) {
    const buttons = el("span", "");
    for (const longer of olderJobs.windows) buttons.append(button("link-button", longer.label, { type: "pickSince", since: longer.since }));
    return fullWidthRow("older", el("span", "", olderJobs.text), buttons);
  }

  /** A box the drag fades and swaps, around `content`. */
  function foldArea(className, content) {
    const area = el("div", className);
    area.append(content);
    return area;
  }

  /** One folded band per project, shown in place of the job rows while jobs are dragged. */
  function dropTargets() {
    const body = el("div", "drop-targets");
    body.setAttribute("role", "rowgroup");
    for (const target of model.dropTargets) {
      const row = el("div", target.depth === 0 ? "group-row top-level" : "group-row");
      row.setAttribute("role", "row");
      row.style.setProperty("--depth", String(target.depth));
      row.dataset.project = target.project;
      row.append(icon("chevron", "chevron"), el("strong", "", target.label));
      acceptJobDrops(row, target.project);
      body.append(row);
    }
    return body;
  }

  window.addEventListener("message", (event) => {
    const message = event.data;
    if (message.type !== "model") return;
    // A re-render would replace the dragged row, and its dragend would never come.
    if (drag) drag.deferredMessage = message;
    else render(message);
  });

  function render(message) {
    const before = Date.now() < animateUntil && !prefersNoAnimation() ? rowPositions() : undefined;
    model = message.model;
    reduceMotion = message.reduceMotion ?? "auto";
    shownRows = model.groups.flatMap((band) => band.rows);
    const focusedKey = /** @type {HTMLElement | null} */ (document.activeElement)?.dataset?.key;
    app.style.setProperty("--indent-step", `${INDENT_STEP}px`);
    const bar = toolbar(message.refreshing);
    const error = message.error && el("p", "notice error", `ctun failed: ${message.error}`);
    const previousDetails = new Map([...app.querySelectorAll(".details-row")].map((node) => [node.dataset.rowKey, node]));
    const table = updateTable(previousDetails);
    // Only what is around the table is replaced: taking the table out would lay out every row again.
    for (const node of [...app.children]) if (node !== table) node.remove();
    app.prepend(...[bar, error].filter(Boolean));
    if (!table.isConnected) app.append(table);
    followToolbarHeight(bar);
    app.setAttribute("aria-busy", String(message.refreshing));
    renderColumnMenu();
    rollChangedDetails(previousDetails, before !== undefined);
    if (before) animateChanges(before);
    holdAnimationsThroughNextFrame();
    restoreFocus(focusedKey);
    scrollToRevealed(message.reveal);
  }

  /** The header row sticks right below the toolbar, whose height changes when it wraps on a narrow tab. */
  let toolbarObserver;
  function followToolbarHeight(bar) {
    toolbarObserver?.disconnect();
    const setHeight = () => document.body.style.setProperty("--toolbar-height", `${bar.offsetHeight}px`);
    setHeight();
    if (typeof ResizeObserver === "function") {
      toolbarObserver = new ResizeObserver(setHeight);
      toolbarObserver.observe(bar);
    }
  }

  /** Scrolls to the row another tab asked for, once; waits for a later model while the row is not there yet. */
  function scrollToRevealed(reveal) {
    if (!reveal || reveal.serial === revealedSerial) return;
    const row = [...app.querySelectorAll(".job")].find((node) => node.dataset.rowKey === reveal.key);
    if (!row) return;
    revealedSerial = reveal.serial;
    row.scrollIntoView({ block: "center" });
  }

  /** Re-rendering replaces the controls; put the focus back on the one that had it. */
  function restoreFocus(key) {
    if (!key) return;
    const match = [...app.querySelectorAll("[data-key]")].find((node) => node.dataset.key === key);
    match?.focus({ preventScroll: true });
  }

  vscode.postMessage({ type: "ready" });
})();
