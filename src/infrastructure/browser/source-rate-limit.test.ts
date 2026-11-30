import assert from "node:assert/strict";
import { test } from "node:test";

import { acquireSourceRead, recordSourceRateLimit, sourceCooldownRemaining } from "./source-rate-limit.js";

test("source concurrency is shared, separately configurable, and abort releases queued work", async (t) => {
  const key = "KEENWAY_TABELOG_MAX_CONCURRENT_READS";
  const previous = process.env[key];
  process.env[key] = "1";
  t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous; });

  const controller = new AbortController();
  const signal = controller.signal;
  const release = await acquireSourceRead("TABELOG", signal);
  const abort = new AbortController();
  const cancelled = acquireSourceRead("TABELOG", abort.signal);
  let started = false;
  const queued = acquireSourceRead("TABELOG", signal).then(releaseQueued => {
    started = true;
    return releaseQueued;
  });
  const releaseOther = await acquireSourceRead("TABLECHECK", signal);
  assert.equal(started, false);
  releaseOther();
  abort.abort();
  await assert.rejects(cancelled, { name: "AbortError" });
  release();
  const releaseQueued = await queued;
  assert.equal(started, true);
  releaseQueued();
});

test("Retry-After parses seconds and HTTP dates, and cooling rejects new and queued reads", async (t) => {
  const start = Date.UTC(2026, 10, 18);
  let now = start;
  t.mock.method(Date, "now", () => now);
  const signal = new AbortController().signal;
  const slots = await Promise.all([acquireSourceRead("TABLECHECK", signal), acquireSourceRead("TABLECHECK", signal)]);
  const queued = acquireSourceRead("TABLECHECK", signal);
  recordSourceRateLimit("TABLECHECK", "30");
  await assert.rejects(queued, { code: "RATE_LIMITED" });
  assert.equal(sourceCooldownRemaining("TABLECHECK"), 30_000);
  await assert.rejects(acquireSourceRead("TABLECHECK", signal), { code: "RATE_LIMITED" });
  recordSourceRateLimit("TABLECHECK", new Date(start + 45_000).toUTCString());
  assert.equal(sourceCooldownRemaining("TABLECHECK"), 45_000);
  recordSourceRateLimit("TABLECHECK", "bad-header");
  assert.equal(sourceCooldownRemaining("TABLECHECK"), 45_000);
  for (const release of slots) release();
  now += 45_000;
  const release = await acquireSourceRead("TABLECHECK", signal);
  release();
});
