import { DurableObject } from "cloudflare:workers";

const PORT = 3000;
const coordinator = "praxis-workspace";
const forwardedKeys = [
  "DATABASE_URL", "DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "GOOGLE_MAPS_API_KEY",
  "CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN",
  "PRAXIS_AUTH_MODE", "PRAXIS_PUBLIC_ORIGIN", "PRAXIS_AUTH_SECRET", "PRAXIS_TRUST_CLOUDFLARE_CLIENT_IP",
  "PRAXIS_SIGNUP_MODE", "PRAXIS_GLOBAL_DAILY_READ_LIMIT", "PRAXIS_GLOBAL_DAILY_EMAIL_LIMIT", "PRAXIS_CONTACT_EMAIL", "PRAXIS_APP_SHA",
  "GOOGLE_OAUTH_CLIENT_ID", "GOOGLE_OAUTH_CLIENT_SECRET", "RESEND_API_KEY", "RESEND_FROM", "PRAXIS_ALERT_WEBHOOK_URL",
  "PRAXIS_RESTAURANT_PROVIDER_MODE", "PRAXIS_ALLOW_LIVE_RESTAURANT_READ",
  "PRAXIS_ALLOW_BROWSER_RUN", "PRAXIS_BROWSER_ENGINE",
  "PRAXIS_TABELOG_MAX_CONCURRENT_READS", "PRAXIS_TABLECHECK_MAX_CONCURRENT_READS",
];

export class PraxisContainer extends DurableObject {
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
    const id = env.PRAXIS_CONTAINER.idFromName(coordinator);
    const headers = new Headers(request.headers);
    headers.delete("x-praxis-client-ip");
    const ip = request.headers.get("cf-connecting-ip");
    if (ip) headers.set("x-praxis-client-ip", ip);
    return env.PRAXIS_CONTAINER.get(id, { locationHint: "apac-ne" }).fetch(new Request(request,{headers}));
  },
};
