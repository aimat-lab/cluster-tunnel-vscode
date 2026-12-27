import * as assert from "assert";
import { test } from "node:test";
import { LoginNeeds } from "../../ctun";
import { loginError, loginForm, toCredentials } from "../../loginForm";

const NEEDS: LoginNeeds = { requires_otp: true, requires_password: true, budget_unit: "jobh", session_limit: 100 };

test("the form starts with the configured budget, or the one the login asked for", () => {
  assert.strictEqual(loginForm("haicore", NEEDS).budgetLimit, 100);
  assert.strictEqual(loginForm("haicore", NEEDS, 20).budgetLimit, 20);
  assert.strictEqual(loginForm("haicore", NEEDS, null).budgetLimit, null);
  assert.strictEqual(loginForm("haicore", NEEDS, -1).budgetLimit, null);
});

test("an empty budget is no limit, not ctun's configured one", () => {
  assert.deepStrictEqual(toCredentials({ otp: "123456", password: "pw", budget: " " }), { otp: "123456", password: "pw", limit: -1 });
  assert.strictEqual(toCredentials({ otp: "", password: "", budget: "2.5" }).limit, 2.5);
});

test("an empty OTP is none", () => {
  assert.strictEqual(toCredentials({ otp: "", password: "pw", budget: "" }).otp, null);
});

test("splits the error in ctun's box from ssh's log above it", () => {
  const boxed = "│ Welcome to x │\ndebug1: Connecting to x\n┌─ Error ───┐\n│ Login to 'x' failed │\n│ or timed out.       │\n└───────────┘\n";
  assert.deepStrictEqual(loginError(boxed), {
    message: "Login to 'x' failed or timed out.",
    sshLog: "│ Welcome to x │\ndebug1: Connecting to x",
  });
});

test("without a box, all of the output is the error", () => {
  assert.deepStrictEqual(loginError("plain error\n"), { message: "plain error", sshLog: "" });
  assert.deepStrictEqual(loginError(""), { message: "", sshLog: "" });
});
