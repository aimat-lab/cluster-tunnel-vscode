// Renders the login form the extension posts (src/loginWindow.ts).
// @ts-check
(function () {
  // eslint-disable-next-line no-undef
  const vscode = acquireVsCodeApi();
  const app = /** @type {HTMLElement} */ (document.getElementById("app"));

  /** Creates an element with a class and text; text never goes through innerHTML. */
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function field(id, label, type, value) {
    const control = el("input");
    control.id = id;
    control.type = type;
    control.value = value;
    control.autocomplete = "off";
    const caption = el("label", "", label);
    caption.htmlFor = id;
    return [caption, control];
  }

  function button(className, type, text) {
    const node = el("button", className, text);
    node.type = type;
    return node;
  }

  function render(form) {
    const node = /** @type {HTMLFormElement} */ (el("form"));
    node.append(el("h1", "", `Log in to ${form.cluster}`));
    if (form.requiresOtp) node.append(...field("otp", "OTP code", "text", ""));
    if (form.requiresPassword) node.append(...field("password", "Password", "password", ""));
    node.append(...field("budget", `Budget (${form.budgetUnit})`, "number", form.budgetLimit ?? ""));
    const budget = input("budget", node);
    budget.placeholder = "no limit";
    budget.min = "0.01";
    budget.step = "any";
    const failure = el("div", "failure");
    failure.setAttribute("role", "alert");
    const cancel = button("secondary", "button", "Cancel");
    cancel.addEventListener("click", () => vscode.postMessage({ type: "cancel" }));
    const buttons = el("div", "buttons");
    buttons.append(cancel, button("primary", "submit", "Log in"));
    node.append(failure, buttons);
    node.addEventListener("submit", (event) => {
      event.preventDefault();
      submit(node);
    });
    app.replaceChildren(node);
    setBusy(false);
    focusFirstField();
  }

  /** The form's field `id`; undefined when the cluster doesn't need it. */
  function input(id, form) {
    return /** @type {HTMLInputElement} */ (form.querySelector(`#${id}`)) ?? undefined;
  }

  /** Sends what was typed and forgets the secrets; the budget stays for another try. */
  function submit(form) {
    const [otp, password] = [input("otp", form), input("password", form)];
    const entries = { otp: otp?.value ?? "", password: password?.value ?? "", budget: input("budget", form).value };
    if (otp) otp.value = "";
    if (password) password.value = "";
    app.querySelector(".failure").replaceChildren();
    setBusy(true);
    vscode.postMessage({ type: "submit", entries });
  }

  function setBusy(busy) {
    app.setAttribute("aria-busy", String(busy));
    for (const node of app.querySelectorAll("input, .primary")) node.toggleAttribute("disabled", busy);
    app.querySelector(".primary").textContent = busy ? "Logging in…" : "Log in";
  }

  /** Shows why the login failed, with ssh's log folded away below it. */
  function showFailure({ message, sshLog }) {
    const failure = app.querySelector(".failure");
    failure.replaceChildren(el("p", "error", message));
    if (sshLog) {
      const details = el("details");
      details.append(el("summary", "", "Details"), el("pre", "", sshLog));
      failure.append(details);
    }
  }

  function focusFirstField() {
    app.querySelector("input")?.focus();
  }

  window.addEventListener("message", (event) => {
    if (event.data.type === "form") render(event.data.form);
    if (event.data.type === "failed") {
      setBusy(false);
      showFailure(event.data);
      focusFirstField();
    }
  });
  // The new window may get the focus only after the form is drawn.
  window.addEventListener("focus", () => {
    if (document.activeElement === document.body) focusFirstField();
  });
  window.addEventListener("keydown", (event) => {
    if (event.key === "Escape") vscode.postMessage({ type: "cancel" });
  });
  vscode.postMessage({ type: "ready" });
})();
