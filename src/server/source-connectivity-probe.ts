import { setTimeout as wait } from "node:timers/promises";
import { resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { BrowserRuntimeError } from "../infrastructure/browser/browser-runtime-errors.js";
import type { BrowserRuntime, BrowserSession } from "../infrastructure/browser/browser-runtime.js";
import { isSourceResponse, type RateLimitedSource } from "../infrastructure/browser/source-rate-limit.js";
import { CloudflareBrowserRun } from "../infrastructure/browser/cloudflare-browser-run.js";
import { discoveryPackNetworkPolicy, tabelogDiscoveryPack, tableCheckDiscoveryPack } from "../integrations/restaurant-search/source-packs.js";

const packs = { TABELOG: tabelogDiscoveryPack, TABLECHECK: tableCheckDiscoveryPack };
type ProbeStep = "open" | "navigate" | "snapshot" | "observeControls";
type ProbeTimings = Partial<Record<`${ProbeStep}Ms`, number>>;

function formatProbeError(stage: ProbeStep, error: unknown): string {
  const code = error instanceof BrowserRuntimeError ? error.code : undefined;
  const reason = code === "BROWSER_TIMEOUT" || code === "BROWSER_ABORTED" || code === "BROWSER_RUNTIME_UNAVAILABLE"
    ? code : "BROWSER_RUNTIME_FAILED";
  return `${stage}:${reason}`;
}

export async function sampleSourceConnectivity(runtime: BrowserRuntime, source: RateLimitedSource) {
  const pack = packs[source];
  const browser = pack.browser!;
  const url = browser.startupUrl!;
  const networkPolicy = discoveryPackNetworkPolicy([pack]);
  const started = performance.now();
  const signal = AbortSignal.timeout(25_000);
  const timings: ProbeTimings = {};
  let step: ProbeStep = "open";
  let documentStatus: number | null = null;
  let seen403 = false;
  let seen429 = false;
  let loaded = false;
  let controlCount: number | undefined;
  let error: string | undefined;
  let session: BrowserSession | undefined;
  const time = async <T>(current: ProbeStep, work: () => Promise<T>): Promise<T> => {
    step = current;
    const stepStarted = performance.now();
    try { return await work(); }
    finally { timings[`${current}Ms`] = Math.round(performance.now() - stepStarted); }
  };
  try {
    const opened = await time("open", () => runtime.openSession({ signal, networkPolicy, onResponseHeaders(response) {
      if (response.mainDocument) documentStatus = response.status;
      if (!isSourceResponse(source, response.url)) return;
      seen403 ||= response.status === 403;
      seen429 ||= response.status === 429;
    } }));
    session = opened;
    await time("navigate", async () => {
      await opened.prepareNavigation?.(url, { timeoutMs: 15_000 });
      await opened.navigate(url, { timeoutMs: 15_000 });
    });
    const page = await time("snapshot", () => opened.snapshot());
    loaded = !browser.hasChallenge(page) && !browser.isPageUnavailable(page);
    controlCount = await time("observeControls", async () => {
      if (!opened.observeControls) throw new BrowserRuntimeError("BROWSER_RUNTIME_UNAVAILABLE", "Control observation is unavailable");
      return (await opened.observeControls()).length;
    });
  } catch (cause) {
    error = formatProbeError(step, cause);
  } finally { await session?.close().catch(() => undefined); }
  const status = Number(documentStatus);
  return {
    elapsedMs: Math.round(performance.now() - started), ...timings, documentStatus, seen403, seen429,
    success: controlCount !== undefined && loaded && status >= 200 && status < 300 && !seen403 && !seen429,
    ...(controlCount !== undefined ? { controlCount } : {}),
    ...(error ? { error } : {}),
  };
}

async function main(): Promise<void> {
  if (process.env.KEENWAY_ALLOW_BROWSER_RUN !== "1" || process.env.KEENWAY_RUN_SOURCE_CONNECTIVITY_PROBE !== "1") {
    throw new Error("Set KEENWAY_ALLOW_BROWSER_RUN=1 and KEENWAY_RUN_SOURCE_CONNECTIVITY_PROBE=1 to run the paid read-only probe");
  }
  const samples = Number(process.argv[2] ?? 3);
  if (!Number.isSafeInteger(samples) || samples < 1 || samples > 5) throw new Error("Sample count must be 1 through 5");
  const delayMs = Number(process.argv[3] ?? 2_000);
  if (!Number.isSafeInteger(delayMs) || delayMs < 0 || delayMs > 60_000) throw new Error("Delay ms must be 0 through 60000");
  const runtime = CloudflareBrowserRun.fromEnvironment({
    ...process.env, KEENWAY_BROWSER_ENGINE: process.env.KEENWAY_BROWSER_ENGINE ?? "CHROMIUM",
  });
  let attemptedTotal = 0;
  for (const source of ["TABELOG", "TABLECHECK"] as const) {
    const rows: Awaited<ReturnType<typeof sampleSourceConnectivity>>[] = [];
    for (let index = 0; index < samples; index++) {
      if (attemptedTotal++ > 0 && delayMs > 0) await wait(delayMs);
      const row = await sampleSourceConnectivity(runtime, source);
      rows.push(row);
      if (row.seen429) break;
    }
    const successes = rows.filter(row => row.success).length;
    console.log(JSON.stringify({
      source: packs[source].meta.id, planned: samples, attempted: rows.length, successes, successRate: successes / rows.length,
      seen403: rows.filter(row => row.seen403).length, seen429: rows.filter(row => row.seen429).length, samples: rows,
    }));
    if (successes !== samples) process.exitCode = 1;
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  void main().catch(() => {
    console.error("Source connectivity probe configuration or execution failed");
    process.exitCode = 1;
  });
}
