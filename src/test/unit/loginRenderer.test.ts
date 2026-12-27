import * as assert from "assert";
import * as fs from "fs";
import * as path from "path";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import type { LoginForm } from "../../loginForm";

const RENDERER = fs.readFileSync(path.resolve(__dirname, "../../../media/login.js"), "utf8");
const FORM: LoginForm = { cluster: "haicore", requiresOtp: true, requiresPassword: true, budgetUnit: "jobh", budgetLimit: 100 };

/** Loads the webview script into a DOM, posts `form`, and records what the script sends back. */
function render(form: LoginForm) {
  const dom = new JSDOM(`<main id="app"></main>`, { runScripts: "outside-only", pretendToBeVisual: true });
  const sent: unknown[] = [];
  // A JSON round trip moves each message out of the jsdom realm, so deepStrictEqual compares plain objects.
  const postMessage = (message: unknown) => sent.push(JSON.parse(JSON.stringify(message)));
  Object.assign(dom.window, { acquireVsCodeApi: () => ({ postMessage }) });
  dom.window.eval(RENDERER);
  const post = (data: unknown) => dom.window.dispatchEvent(new dom.window.MessageEvent("message", { data }));
  post({ type: "form", form });
  sent.length = 0;
  const document = dom.window.document;
  const input = (id: string) => document.getElementById(id) as HTMLInputElement;
  const logInButton = () => document.querySelector(".primary") as HTMLButtonElement;
  const pressEscape = () => dom.window.dispatchEvent(new dom.window.KeyboardEvent("keydown", { key: "Escape" }));
  return { document, sent, post, input, logInButton, pressEscape };
}

test("asks for OTP, password and budget, starting in the first field", () => {
  const { document } = render(FORM);
  assert.deepStrictEqual([...document.querySelectorAll("label")].map((label) => label.textContent), ["OTP code", "Password", "Budget (jobh)"]);
  assert.strictEqual(document.activeElement?.id, "otp");
});

test("leaves out what the cluster doesn't need", () => {
  const { document } = render({ ...FORM, requiresOtp: false, requiresPassword: false, budgetLimit: null });
  assert.deepStrictEqual([...document.querySelectorAll("input")].map((input) => [input.id, input.value]), [["budget", ""]]);
});

test("sends the entries once, forgets the secrets and waits", () => {
  const { sent, input, logInButton } = render(FORM);
  input("otp").value = "123456";
  input("password").value = "pw";
  logInButton().click();
  logInButton().click();
  assert.deepStrictEqual(sent, [{ type: "submit", entries: { otp: "123456", password: "pw", budget: "100" } }]);
  assert.deepStrictEqual([input("otp").value, input("password").value, input("budget").value], ["", "", "100"]);
  assert.strictEqual(logInButton().disabled, true);
});

test("a failed login shows why and lets the user try again", () => {
  const { document, post, logInButton } = render(FORM);
  logInButton().click();
  post({ type: "failed", message: "wrong OTP" });
  assert.strictEqual(document.querySelector(".error")?.textContent, "wrong OTP");
  assert.strictEqual(logInButton().disabled, false);
  assert.strictEqual(document.activeElement?.id, "otp");
});

test("a failed login folds ssh's log away, and another try clears it", () => {
  const { document, post, logInButton } = render(FORM);
  post({ type: "failed", message: "wrong OTP", sshLog: "debug1: Connecting" });
  const details = document.querySelector("details") as HTMLDetailsElement;
  assert.strictEqual(details.open, false);
  assert.strictEqual(details.querySelector("pre")?.textContent, "debug1: Connecting");
  logInButton().click();
  assert.strictEqual(document.querySelector(".failure")?.textContent, "");
});

test("Escape cancels", () => {
  const { sent, pressEscape } = render(FORM);
  pressEscape();
  assert.deepStrictEqual(sent, [{ type: "cancel" }]);
});

test("a budget of zero is not sent", () => {
  const { sent, input, logInButton } = render(FORM);
  input("budget").value = "0";
  logInButton().click();
  assert.deepStrictEqual(sent, []);
});
