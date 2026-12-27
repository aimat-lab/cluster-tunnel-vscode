// Renders the model the extension posts (src/clustersModel.ts). No logic, no network:
// every click and every drop goes back to the extension as a message.
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));
  const SVG_NAMESPACE = "http://www.w3.org/2000/svg";
  const BAR_CHART_PATH = "M2 9h3v5H2zM6.5 2h3v12h-3zM11 6h3v8h-3z";
  const TERMINAL_PATH = "M2 3.5 6.5 8 2 12.5l.9.9L8.3 8 2.9 2.6zM8 12h6v1.3H8z";
  /** A door with an arrow out of it. */
  const LOG_OUT_PATH = "M7 2.5H3v11h4M6.5 8H14M11 5l3 3-3 3";
  /** The state icons of the jobs table (media/jobsTable.js). */
  const RUNNING_PATH = "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM6.7 5.6v4.8L10.4 8z";
  const QUEUED_PATH = "M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 4.8V8l2.2 1.4";
  const STATE_TEXT = { live: "connected", loggingIn: "logging in", loggedOut: "logged out" };
  /** The cluster being dragged; dataTransfer can't be read during dragover. */
  let dragged = "";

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

  function svg(className, tag, attributes) {
    const node = document.createElementNS(SVG_NAMESPACE, "svg");
    node.setAttribute("class", className);
    node.setAttribute("viewBox", "0 0 16 16");
    node.setAttribute("aria-hidden", "true");
    node.append(...attributes.map((values) => {
      const shape = document.createElementNS(SVG_NAMESPACE, tag);
      for (const [name, value] of Object.entries(values)) shape.setAttribute(name, value);
      return shape;
    }));
    return node;
  }

  function button(className, text, message) {
    const node = el("button", className, text);
    node.type = "button";
    node.addEventListener("click", () => vscode.postMessage(atClick(message)));
    return node;
  }

  function usageButton() {
    const node = button("usage-button", undefined, { type: "showUsage" });
    node.append(svg("icon", "path", [{ d: BAR_CHART_PATH }]), "Cluster usage");
    node.title = "Where your job hours went and how long your jobs waited";
    return node;
  }

  function cards() {
    return /** @type {HTMLElement[]} */ ([...app.querySelectorAll(".cluster")]);
  }

  function move(cluster, before) {
    vscode.postMessage({ type: "move", cluster, before });
  }

  /** A button that shows `content`; `label` is its tooltip. */
  function iconButton(label, message, ...content) {
    const node = button("icon-button", undefined, message);
    node.title = label;
    node.setAttribute("aria-label", label);
    node.append(...content);
    return node;
  }

  function commandsButton(card) {
    const message = { type: "showCommands", cluster: card.name };
    return iconButton(card.live.commands, message, svg("icon", "path", [{ d: TERMINAL_PATH }]));
  }

  /** The counts that are not 0, or a "?" while the jobs are not known; nothing without jobs. */
  function jobsButton({ jobs, jobCounts }) {
    const count = (path, value) => [svg("line-icon", "path", [{ d: path }]), el("span", "count", String(value))];
    const { running, queued } = jobCounts ?? { running: "?", queued: 0 };
    const counts = [...(running ? count(RUNNING_PATH, running) : []), ...(queued ? count(QUEUED_PATH, queued) : [])];
    return counts.length > 0 ? [iconButton(jobs, { type: "showJobs" }, ...counts)] : [];
  }

  /** A ring that fills clockwise from the top with the used share of the budget; empty without a share. */
  function budgetRing(fraction = 0) {
    const percent = Math.round(Math.min(1, Math.max(0, fraction)) * 100);
    const circle = { cx: "8", cy: "8", r: "6", pathLength: "100" };
    return svg("ring", "circle", [
      { ...circle, class: "track" },
      { ...circle, class: "used", "stroke-dasharray": `${percent} 100` },
    ]);
  }

  /** The ring; the stylesheet shows the hours beside it on hover, and on focus, which a click gives. */
  function budgetButton({ budget, budgetFraction }) {
    const node = el("button", "icon-button budget");
    node.type = "button";
    node.title = ""; // keeps the card's own tooltip away
    node.setAttribute("aria-label", `Budget: ${budget}`);
    const hours = el("span", "budget-hours", `Budget: ${budget}`);
    node.append(budgetRing(budgetFraction), hours);
    return node;
  }

  function loginButton(card) {
    const node = button("primary login", card.state === "loggingIn" ? "Logging in…" : "Log in", { type: "login", cluster: card.name });
    node.disabled = card.state === "loggingIn";
    return node;
  }

  function head(card) {
    const node = el("div", "head");
    node.title = card.tooltip;
    const title = el("div", "title");
    title.append(el("span", "grip", "⠿"), el("span", "dot"), el("span", "name", card.name));
    node.append(title);
    if (card.state === "live") {
      const actions = el("div", "actions");
      const logout = iconButton("Log out", { type: "logout", cluster: card.name }, svg("line-icon", "path", [{ d: LOG_OUT_PATH }]));
      actions.append(...jobsButton(card.live), budgetButton(card.live), commandsButton(card), logout);
      node.append(actions);
    } else {
      node.append(loginButton(card));
    }
    return node;
  }

  function clearDropMarks() {
    for (const node of cards()) node.classList.remove("drop-before", "drop-after");
  }

  /** True when the pointer is in the lower half of `node`, so a drop goes after it. */
  function isLowerHalf(node, event) {
    const box = node.getBoundingClientRect();
    return event.clientY > box.top + box.height / 2;
  }

  /** Lets the card be dragged, and Alt+Up / Alt+Down move it from the keyboard. */
  function makeMovable(node, name) {
    node.draggable = true;
    node.addEventListener("dragstart", (event) => {
      dragged = name;
      if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
      event.dataTransfer?.setData("text/plain", name);
      node.classList.add("dragging");
    });
    node.addEventListener("dragend", () => {
      dragged = "";
      node.classList.remove("dragging");
      clearDropMarks();
    });
    node.addEventListener("dragover", (event) => {
      if (!dragged || dragged === name) return;
      event.preventDefault();
      clearDropMarks();
      node.classList.add(isLowerHalf(node, event) ? "drop-after" : "drop-before");
    });
    node.addEventListener("drop", (event) => {
      if (!dragged || dragged === name) return;
      event.preventDefault();
      clearDropMarks();
      const names = cards().map((card) => card.dataset.cluster);
      const before = isLowerHalf(node, event) ? names[names.indexOf(name) + 1] ?? null : name;
      if (before !== dragged) move(dragged, before);
    });
    node.addEventListener("keydown", (event) => {
      if (!event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown") || event.target !== node) return;
      event.preventDefault();
      const names = cards().map((card) => card.dataset.cluster);
      const index = names.indexOf(name);
      const before = event.key === "ArrowUp" ? names[index - 1] : names[index + 2];
      if (event.key === "ArrowUp" && before === undefined) return;
      move(name, before ?? null);
    });
  }

  function clusterCard(card) {
    const node = el("section", `cluster state-${card.state}`);
    node.dataset.cluster = card.name;
    node.tabIndex = 0;
    node.setAttribute("aria-label", `${card.name}, ${STATE_TEXT[card.state]}. Alt+Up or Alt+Down moves it.`);
    node.append(head(card));
    makeMovable(node, card.name);
    return node;
  }

  function render(model) {
    const focused = /** @type {HTMLElement | null} */ (document.activeElement)?.closest?.(".cluster")?.getAttribute("data-cluster");
    const nodes = [];
    if (model.error) nodes.push(el("div", "error", model.error));
    if (model.clusters.length === 0) {
      nodes.push(el("p", "muted", model.loaded ? "No clusters in your ctun config." : "Loading clusters…"));
    }
    if (model.clusters.length > 0) nodes.push(usageButton());
    nodes.push(...model.clusters.map(clusterCard));
    app.replaceChildren(...nodes);
    app.removeAttribute("aria-busy");
    if (focused) cards().find((card) => card.dataset.cluster === focused)?.focus();
  }

  // Over anything but another card the cursor shows "no drop": releasing there keeps the order.
  document.addEventListener("dragover", (event) => {
    if (!dragged || event.defaultPrevented || !event.dataTransfer) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "none";
    clearDropMarks();
  });

  window.addEventListener("message", (event) => {
    if (event.data?.type === "model") render(event.data.model);
  });
  vscode.postMessage({ type: "ready" });
})();
