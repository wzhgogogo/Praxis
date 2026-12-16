import { randomUUID, createHash } from "node:crypto";
import { authorizePilotSend } from "../application/pilot-authentication.js";

import type { TurnstileVerificationResult } from "../infrastructure/auth/pilot-auth-transports.js";

type LogEvent = { event: string; stage?: string; code?: string; durationMs?: number; source?: string; status?: number; reasonCode?: string;
  reason?: Extract<TurnstileVerificationResult, { ok: false }>["reason"] | "MISSING_TOKEN"; errorCodes?: string[] };
const alertCodes = new Set(["RATE_LIMITED","READ_ACCOUNTING_FAILED","READ_EXECUTION_FAILED","EMAIL_DELIVERY_UNKNOWN","OAUTH_UPSTREAM_FAILED","HTTP_INTERNAL_ERROR"]);

export function pilotObservability(webhook: string | undefined, transport = fetch) {
  const target = webhook ? new URL(webhook) : undefined;
  if (target && (target.protocol !== "https:" || target.username || target.password)) throw new Error("KEENWAY_ALERT_WEBHOOK_URL must use HTTPS");
  const targetHash = target && createHash("sha256").update(target.href).digest("hex");
  const sent = new Map<string,number>();
  return ({event,stage,code,durationMs,source,status,reason,errorCodes,reasonCode}: LogEvent) => {
    const record = {event,stage,code,durationMs,source,status,reason,errorCodes,reasonCode};
    console.log(JSON.stringify(record));
    if (!target || !targetHash || !code || !alertCodes.has(code)) return;
    const now = new Date();
    if (now.valueOf()-(sent.get(code) ?? 0)<5*60_000) return;
    const id = randomUUID();
    if (!authorizePilotSend(id,targetHash,now,new Date(now.valueOf()+30_000))) return;
    sent.set(code, now.valueOf());
    void transport(target,{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(3_000),
      headers:{"content-type":"application/json"},body:JSON.stringify(record),
    }).then(async response => {
      await response.body?.cancel();
      if (!response.ok) throw new Error("Delivery failed");
    }).catch(() => console.warn(JSON.stringify({event:"ALERT_DELIVERY_FAILED",code:"ALERT_DELIVERY_FAILED"})));
  };
}
