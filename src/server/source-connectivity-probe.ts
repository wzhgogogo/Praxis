import { setTimeout as wait } from "node:timers/promises";

import { isSourceResponse } from "../infrastructure/browser/source-rate-limit.js";
import { CloudflareBrowserRun } from "../infrastructure/browser/cloudflare-browser-run.js";
import { discoveryPackNetworkPolicy, tabelogDiscoveryPack, tableCheckDiscoveryPack } from "../integrations/restaurant-search/source-packs.js";

async function main(): Promise<void> {
  if (process.env.PRAXIS_ALLOW_BROWSER_RUN !== "1" || process.env.PRAXIS_RUN_SOURCE_CONNECTIVITY_PROBE !== "1") {
    throw new Error("Set PRAXIS_ALLOW_BROWSER_RUN=1 and PRAXIS_RUN_SOURCE_CONNECTIVITY_PROBE=1 to run the paid read-only probe");
  }
  const samples = Number(process.argv[2] ?? 3);
  if (!Number.isSafeInteger(samples) || samples < 1 || samples > 5) throw new Error("Sample count must be 1 through 5");
  const runtime = CloudflareBrowserRun.fromEnvironment({
    ...process.env, PRAXIS_BROWSER_ENGINE: process.env.PRAXIS_BROWSER_ENGINE ?? "CHROMIUM",
  });
  for (const [source, pack] of [["TABELOG", tabelogDiscoveryPack], ["TABLECHECK", tableCheckDiscoveryPack]] as const) {
    const url = pack.browser!.startupUrl!;
    const networkPolicy = discoveryPackNetworkPolicy([pack]);
    const rows: { elapsedMs: number; documentStatus: number | null; seen403: boolean; seen429: boolean; success: boolean }[] = [];
    for (let index = 0; index < samples; index++) {
      if (index > 0) await wait(2_000);
      const start = performance.now();
      const signal = AbortSignal.timeout(25_000);
      let documentStatus: number | null = null;
      let seen403 = false;
      let seen429 = false;
      let loaded = false;
      const session = await runtime.openSession({ signal, networkPolicy, onResponseHeaders(response) {
        if (response.mainDocument) documentStatus = response.status;
        if (!isSourceResponse(source, response.url)) return;
        seen403 ||= response.status === 403;
        seen429 ||= response.status === 429;
      } }).catch(() => undefined);
      try {
        if (session) {
          await session.navigate(url, { timeoutMs: 15_000 });
          const page = await session.snapshot();
          loaded = !pack.browser!.hasChallenge(page) && !pack.browser!.isPageUnavailable(page);
        }
      } catch { /* Count connection or navigation failures in the denominator. */ }
      finally { await session?.close().catch(() => undefined); }
      const status = Number(documentStatus);
      rows.push({ elapsedMs: Math.round(performance.now() - start), documentStatus, seen403, seen429,
        success: loaded && status >= 200 && status < 300 && !seen403 && !seen429 });
      if (seen429) break;
    }
    const successes = rows.filter(row => row.success).length;
    console.log(JSON.stringify({
      source: pack.meta.id, planned: samples, attempted: rows.length, successes, successRate: successes / rows.length,
      seen403: rows.filter(row => row.seen403).length, seen429: rows.filter(row => row.seen429).length, samples: rows,
    }));
    if (successes !== samples) process.exitCode = 1;
  }
}

void main().catch(() => {
  console.error("Source connectivity probe configuration or execution failed");
  process.exitCode = 1;
});
