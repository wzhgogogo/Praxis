import assert from "node:assert/strict";
import { test } from "node:test";
import { BrowserRuntimeError, browserTransportError } from "./browser-runtime-errors.js";

const obstruction = '  - <div data-secret="fixture-private" data-url="https://fixture.invalid/?secret=hidden"> overlay@example.invalid </div> intercepts pointer events';
const timeout = (lines: string[]) => Object.assign(new Error(["ElementHandle.click: Timeout 20000ms exceeded.", "Call log:", ...lines].join("\n")), { name: "TimeoutError" });

test("transport classifies the full call log before truncating its text", () => {
  const failure = browserTransportError(new BrowserRuntimeError("BROWSER_RUNTIME_FAILED", "Browser Run operation failed", timeout([obstruction])));
  assert.equal(failure.timeout, true);
  assert.equal(failure.actionability, "POINTER_OBSTRUCTED");
  assert.equal(failure.clickPhase, "BEFORE_DISPATCH");
  assert.equal(failure.cause?.message, "ElementHandle.click: Timeout 20000ms exceeded.");
  assert.doesNotMatch(JSON.stringify(failure), /<div|fixture-private|fixture\.invalid|overlay@example|Call log/);
  assert.deepEqual(browserTransportError(structuredClone(failure)), failure);
});

test("transport uses the final actionability reason and never treats dispatched clicks as blocked", () => {
  for (const [message, actionability] of [
    ["element is not visible", "NOT_VISIBLE"],
    ["element is not enabled", "NOT_ENABLED"],
    ["element is not stable", "NOT_STABLE"],
    ["element is not attached to the DOM", "DETACHED"],
    ["element is outside of the viewport", "OUTSIDE_VIEWPORT"],
  ] as const) {
    const detail = browserTransportError(timeout([obstruction, message]));
    assert.equal(detail.actionability, actionability);
    assert.equal(detail.clickPhase, "BEFORE_DISPATCH");
    const blocked = browserTransportError(timeout([message, obstruction]));
    assert.equal(blocked.actionability, "POINTER_OBSTRUCTED");
  }
  for (const marker of ["performing click action", "click action done", "waiting for scheduled navigations to finish"]) {
    const detail = browserTransportError(timeout([obstruction, marker, obstruction]));
    assert.equal(detail.timeout, true);
    assert.equal(detail.clickPhase, "AFTER_DISPATCH");
    assert.equal(detail.actionability, undefined);
  }
  assert.equal(browserTransportError(timeout(["waiting for unrelated promise"])).clickPhase, "UNKNOWN");
  const receipt = { name: "Error", message: "no raw log", timeout: true, clickPhase: "AFTER_DISPATCH", cause: timeout([obstruction]) };
  assert.equal(browserTransportError(receipt).actionability, undefined);
  assert.equal(browserTransportError(receipt).clickPhase, "AFTER_DISPATCH");
});

test("transport only propagates a fixed submit stage through nested causes", () => {
  const detail = browserTransportError({
    submitStage: "https://private.example/?secret=fixture-projection",
    cause: { name: "TimeoutError", submitStage: "REDIRECT_WAIT", clickPhase: "AFTER_DISPATCH" },
  });
  assert.equal(detail.submitStage, "REDIRECT_WAIT");
  assert.equal(detail.clickPhase, "AFTER_DISPATCH");
  assert.equal(detail.timeout, true);
  assert.doesNotMatch(JSON.stringify(detail), /fixture-projection|private.example/);
});
