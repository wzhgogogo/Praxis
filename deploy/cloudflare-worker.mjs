import { DurableObject } from "cloudflare:workers";

const PORT = 3000;
const coordinator = "keenway-workspace";
const forwardedKeys = [
  "DATABASE_URL", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "GOOGLE_MAPS_API_KEY",
  "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN",
  "KEENWAY_AUTH_MODE", "KEENWAY_PUBLIC_ORIGIN", "KEENWAY_AUTH_SECRET", "KEENWAY_TRUST_CLOUDFLARE_CLIENT_IP",
  "KEENWAY_SIGNUP_MODE", "KEENWAY_GLOBAL_DAILY_READ_LIMIT", "KEENWAY_GLOBAL_DAILY_EMAIL_LIMIT", "KEENWAY_CONTACT_EMAIL", "KEENWAY_APP_SHA",
  "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "RESEND_API_KEY", "RESEND_FROM", "KEENWAY_ALERT_WEBHOOK_URL",
  "TURNSTILE_SITE_KEY", "TURNSTILE_SECRET_KEY",
  "KEENWAY_RESTAURANT_PROVIDER_MODE", "KEENWAY_ALLOW_LIVE_RESTAURANT_READ",
  "KEENWAY_ALLOW_BROWSER_RUN", "KEENWAY_BROWSER_ENGINE",
  "KEENWAY_TABELOG_MAX_CONCURRENT_READS", "KEENWAY_TABLECHECK_MAX_CONCURRENT_READS",
];

export class KeenwayContainer extends DurableObject {
  async fetch(request) {
    const container = this.ctx.container;
    const port = container.getTcpPort(PORT);
    try {
      this.boot ??= this.start(container, port);
      await this.boot;
    } catch {
      this.boot = undefined;
      return Response.json({ status: "starting" }, { status: 503, headers: { "retry-after": "2", "cache-control": "no-store" } });
    }

    const url = new URL(request.url);
    const upstream = new Request("http://container" + url.pathname + url.search, request);
    // Stream upstream headers and body through unchanged, including SSE.
    return port.fetch(upstream);
  }

  async start(container, port) {
    if (!container.running) {
      const env = Object.fromEntries(forwardedKeys.filter(key => typeof this.env[key] === "string")
        .map(key => [key, this.env[key]]));
      container.start({ enableInternet: true, env });
    }

    this.ctx.waitUntil(container.monitor().catch(() => {}).finally(() => { this.boot = undefined; }));
    // Existing read budgets are minutes. Keep idle eviction outside a bounded read.
    await container.setInactivityTimeout(12 * 60_000);
    const deadline = Date.now() + 25_000;
    while (Date.now() < deadline && container.running) {
      try {
        const health = await port.fetch("http://container/healthz", { signal: AbortSignal.timeout(2_000) });
        await health.body?.cancel();
        if (health.ok) return;
      } catch { /* The HTTP listener is still starting. */ }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    throw new Error("Container HTTP listener did not become healthy");
  }
}

export default {
  fetch(request, env) {
    const id = env.KEENWAY_CONTAINER.idFromName(coordinator);
    const headers = new Headers(request.headers);
    headers.delete("x-keenway-client-ip");
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-keenway-client-ip", ip);
    return env.KEENWAY_CONTAINER.get(id, { locationHint: "apac-ne" }).fetch(new Request(request,{headers}));
  },
};
