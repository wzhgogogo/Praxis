import { BrowserRuntimeError } from "./browser-runtime-errors.js";

export type RateLimitedSource = "TABELOG" | "TABLECHECK";
// Response attribution only. The read-network Guard remains the admission boundary.
const origins: Record<RateLimitedSource, readonly string[]> = {
  TABELOG: ["https://tabelog.com"],
  TABLECHECK: [
    "https://www.tablecheck.com",
    "https://production.tablecheck.com",
    "https://search-v4.production.ap-northeast-1.aws.tablecheck.net",
    "https://search-api.ai.ingress.production.tablecheck.com",
  ],
};
export const MAX_RATE_LIMIT_RETRY_MS = 5_000;

export function isRateLimitedSource(source: string): source is RateLimitedSource {
  return source === "TABELOG" || source === "TABLECHECK";
}

export function isSourceResponse(source: RateLimitedSource, url: string): boolean {
  const parsed = URL.parse(url);
  return !!parsed && origins[source].includes(parsed.origin);
}

function cooldown(): { until: number; active: number; waiting: Set<() => void> } {
  return { until: 0, active: 0, waiting: new Set() };
}

const limits = { TABELOG: cooldown(), TABLECHECK: cooldown() };

export function sourceCooldownRemaining(source: RateLimitedSource): number {
  return Math.max(0, limits[source].until - Date.now());
}

/** Keep the full upstream cooldown even when it exceeds our in-read retry budget. */
export function recordSourceRateLimit(source: RateLimitedSource, retryAfter?: string): void {
  const now = Date.now();
  const value = retryAfter?.trim();
  const delay = value && /^\d+$/.test(value)
    ? Number(value) * 1_000
    : value ? Date.parse(value) - now : 0;
  limits[source].until = Math.max(limits[source].until, now + (Number.isNaN(delay) ? 1_000 : Math.max(1_000, delay)));
  for (const wake of limits[source].waiting) wake();
}

export function assertSourceNotCooling(source: RateLimitedSource): void {
  if (sourceCooldownRemaining(source) > 0) {
    throw new BrowserRuntimeError("RATE_LIMITED", `${source} public reads are cooling down after HTTP 429`);
  }
}

export async function acquireSourceRead(source: RateLimitedSource, signal: AbortSignal): Promise<() => void> {
  const configured = Number(process.env[`KEENWAY_${source}_MAX_CONCURRENT_READS`] ?? 2);
  if (!Number.isSafeInteger(configured) || configured < 1) throw new Error(`Invalid KEENWAY_${source}_MAX_CONCURRENT_READS`);
  const state = limits[source];
  for (;;) {
    signal.throwIfAborted();
    assertSourceNotCooling(source);
    if (state.active < configured) {
      state.active += 1;
      return () => {
        state.active -= 1;
        for (const wake of state.waiting) wake();
      };
    }
    await new Promise<void>((resolve) => {
      const wake = () => {
        state.waiting.delete(wake);
        signal.removeEventListener("abort", wake);
        resolve();
      };
      state.waiting.add(wake);
      signal.addEventListener("abort", wake, { once: true });
    });
  }
}
