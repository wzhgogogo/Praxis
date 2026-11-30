import type { PilotAcquisition } from "../infrastructure/postgres/postgres-pilot-store.js";

export const ATTRIBUTION_COOKIE = "keenway_attr";
const fields = ["utm_source","utm_medium","utm_campaign","utm_content","ref"] as const;

function label(value: string | null): string | undefined {
  const normalized = value?.trim().toLowerCase().slice(0,80).replace(/[^a-z0-9 ._-]/g,"").trim().replace(/ +/g,"-");
  return normalized || undefined;
}

function externalHost(referrer: string | undefined, origin: string): string | undefined {
  if (!referrer || referrer.length > 2048) return;
  try {
    const url = new URL(referrer);
    const hostname = url.hostname.toLowerCase().replace(/\.$/,"");
    const ownHost = new URL(origin).hostname.toLowerCase().replace(/\.$/,"");
    if (["https:","http:"].includes(url.protocol) && hostname !== ownHost && /^[a-z0-9][a-z0-9.-]{0,252}$/.test(hostname)) return hostname;
  } catch { /* Invalid referrers have no attribution. */ }
}

function channel(params: Record<string,string>): string {
  if (params.utm_source || params.utm_medium || params.utm_campaign || params.utm_content)
    return params.utm_source ?? "utm";
  if (params.ref) return params.ref;
  const host = params.referrer_host;
  if (!host) return "direct";
  if (/(^|\.)(google\.[a-z]{2,}(\.[a-z]{2})?|bing\.com|duckduckgo\.com|search\.yahoo\.com)$/.test(host)) return "organic_search";
  if (/(^|\.)(reddit\.com|redd\.it)$/.test(host)) return "reddit";
  if (/(^|\.)(x\.com|twitter\.com|t\.co)$/.test(host)) return "x";
  if (/(^|\.)(discord\.com|discord\.gg)$/.test(host)) return "discord";
  return "referral";
}

export function firstTouch(url: URL, referrer: string | undefined, origin: string): PilotAcquisition {
  const params: Record<string,string> = {};
  for (const field of fields) {
    const value = label(url.searchParams.get(field));
    if (value) params[field] = value;
  }
  const host = externalHost(referrer,origin);
  if (host) params.referrer_host = host;
  return { ...params, channel:channel(params) };
}

export function encodeFirstTouch(value: PilotAcquisition): string {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

export function readFirstTouch(value: string | undefined, origin: string): PilotAcquisition | undefined {
  if (!value || value.length > 1500 || !/^[A-Za-z0-9_-]+$/.test(value)) return;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(value,"base64url").toString());
    if (!parsed || typeof parsed !== "object") return;
    const record = parsed as Record<string,unknown>;
    const url = new URL(origin);
    for (const field of fields) if (typeof record[field] === "string") url.searchParams.set(field,record[field]);
    const host = typeof record.referrer_host === "string" && /^[a-z0-9][a-z0-9.-]{0,252}$/.test(record.referrer_host)
      ? "https://" + record.referrer_host : undefined;
    return firstTouch(url,host,origin);
  } catch { return undefined; }
}
