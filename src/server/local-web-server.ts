import {recoverablePhotoFailure} from '../integrations/restaurant-photos/website-photos.js';
import { workspaceAsset } from "../web/workspace-assets.js";
import { GooglePlacesPhotos } from "../integrations/restaurant-photos/google-photos.js";
import { createHash } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import { isIP } from "node:net";
import { PilotAuthentication } from "../application/pilot-authentication.js";
import { PilotReadQuota } from "../application/pilot-read-quota.js";
import { WorkspaceRequestError } from "../application/workspace-request-error.js";
import { PostgresPilotStore, type SignupMode } from "../infrastructure/postgres/postgres-pilot-store.js";
import { googleVerifiedEmail, sendResendCode, TURNSTILE_ORIGIN, verifyTurnstile, type TurnstileVerificationResult } from "../infrastructure/auth/pilot-auth-transports.js";
import { defaultPreviewImage, sharedPreviewImage } from "./social-preview.js";
import { japanDiningGuidePage, pilotLoginPage, pilotPrivacyPage, sharedRestaurantPage } from "./pilot-login-page.js";
import { GUIDES_PATH, JAPAN_DINING_GUIDES, KEENWAY_SITE_ORIGIN } from "./japan-dining-guides.js";
import { ATTRIBUTION_COOKIE, encodeFirstTouch, firstTouch, readFirstTouch } from "./pilot-attribution.js";
import { parsePilotClientEvents } from "./pilot-client-events.js";
import { pilotObservability } from "./pilot-observability.js";
import { withBookingHandoffs } from "../application/restaurant-booking-handoff.js";
import { workspaceViewContext } from "../application/agent-workspace.js";
import { readFile } from "node:fs/promises";
import type { PreparedBookingHandoff } from "../domains/restaurant/booking-handoff.js";
import { DeliveryReservedModelGateway } from "../application/delivery-reserved-model-gateway.js";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { resolve } from "node:path";

import {
  PersistentRestaurantAgentApplication,
  PilotSessionService,
  StaleTaskVersionError,
  WorkspaceAuthenticationError,
  WorkspaceCaseNotFoundError,
  type PilotAccessEntry,
} from "../application/persistent-restaurant-agent.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET } from "../application/live-read-investigation-budget.js";
import { RunBoundedModelGateway } from "../application/run-bounded-model-gateway.js";
import type { RestaurantCaseView } from "../application/agent-workspace.js";
import { RestaurantSemanticInterpreter } from "../domains/restaurant/semantic-interpreter.js";
import { RestaurantAgentDecision } from "../domains/restaurant/agent-decision.js";
import { RestaurantPartySizeSupplementResolver } from "../domains/restaurant/party-size-supplement-resolver.js";
import { FixtureModelGateway } from "../infrastructure/fixture/fixture-model-gateway.js";
import { FixtureRestaurantSearch } from "../infrastructure/fixture/fixture-restaurant-search.js";
import { DeepSeekModelGateway } from "../infrastructure/deepseek/deepseek-model-gateway.js";
import { browserRuntimeFromEnvironment } from "../infrastructure/browser/browser-runtime-factory.js";
import { GooglePlacesClient } from "../integrations/google/google-places-client.js";
import { createLiveReadAssembly } from "../integrations/restaurant-search/live-read-assembly.js";
import { applyPostgresMigrations } from "../infrastructure/postgres/migrations.js";
import { NodePostgresDatabase } from "../infrastructure/postgres/node-postgres-database.js";
import { LOCAL_WORKSPACE_PAGE, PILOT_WORKSPACE_PAGE } from "../web/local-workspace-page.js";
import { persistWebReadArtifact } from "../eval/restaurant/agent-loop/web-read-artifact.js";

const MAX_BODY_BYTES = 16 * 1024;
const SESSION_COOKIE = "keenway_session";
const OAUTH_COOKIE = "keenway_oauth";
const EMAIL_COOKIE = "keenway_email";
const SESSION_MAX_AGE_SECONDS = 7 * 24 * 60 * 60;
const SHUTDOWN_TIMEOUT_MS = 20_000;
const photoMeter = new AsyncLocalStorage<{details: number; media: number}>();

export const DEFAULT_FIXTURE_PILOT_ACCESS: PilotAccessEntry[] = [
  { accessToken: "praxis-fixture-a", id: "pilot-a", displayName: "Pilot A" },
];

export type LocalRestaurantProviderMode = "FIXTURE" | "LIVE_READ";

/** The local workspace is persistent; reject a copied provider URL before migrations touch it. */
export function localPostgresConnectionString(environment: NodeJS.ProcessEnv = process.env): string {
  const value = environment.DATABASE_URL?.trim();
  if (!value) throw new Error("DATABASE_URL is required for the local persistent workspace");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("DATABASE_URL must be a PostgreSQL connection URL for the local persistent workspace");
  }
  if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
    throw new Error("DATABASE_URL must use postgresql:// (not an API or browser URL) for the local persistent workspace");
  }
  if (!url.hostname || !url.pathname || url.pathname === "/") {
    throw new Error("DATABASE_URL must name a PostgreSQL host and database for the local persistent workspace");
  }
  return value;
}

/** Explicit mode selection prevents a broken Live configuration from displaying fixture cards. */
export function localRestaurantProviderMode(environment: NodeJS.ProcessEnv = process.env): LocalRestaurantProviderMode {
  const configured = environment.KEENWAY_RESTAURANT_PROVIDER_MODE ?? "FIXTURE";
  if (configured === "FIXTURE" || configured === "LIVE_READ") return configured;
  throw new Error("KEENWAY_RESTAURANT_PROVIDER_MODE must be FIXTURE or LIVE_READ");
}

export function localTurnstileConfig(environment: NodeJS.ProcessEnv = process.env) {
  const siteKey = environment.TURNSTILE_SITE_KEY?.trim();
  const secretKey = environment.TURNSTILE_SECRET_KEY?.trim();
  if (!siteKey && !secretKey && environment.NODE_ENV !== "production") return undefined;
  if (!siteKey || !secretKey) {
    throw Object.assign(new Error("TURNSTILE_SITE_KEY and TURNSTILE_SECRET_KEY are required together"),
      {code:"TURNSTILE_CONFIG_REQUIRED"});
  }
  return { siteKey, secretKey };
}

/** Live mode must fail at startup rather than render Fixture data under a Live label. */
export function assertLocalLiveReadEnvironment(environment: NodeJS.ProcessEnv): void {
  const gates = ["KEENWAY_ALLOW_LIVE_RESTAURANT_READ", "KEENWAY_ALLOW_BROWSER_RUN"] as const;
  for (const gate of gates) {
    if (environment[gate] !== "1") throw new Error(`Set ${gate}=1 before starting the local Live read-only workspace`);
  }
  for (const key of ["DEEPSEEK_API_KEY", "DEEPSEEK_MODEL", "GOOGLE_MAPS_API_KEY"] as const) {
    if (!environment[key]?.trim()) throw new Error(`${key} is required for KEENWAY_RESTAURANT_PROVIDER_MODE=LIVE_READ`);
  }
  if (environment.KEENWAY_BROWSER_ENGINE !== "LOCAL_CHROMIUM") {
    for (const key of ["CLOUDFLARE_ACCOUNT_ID", "CLOUDFLARE_API_TOKEN"] as const) {
      if (!environment[key]?.trim()) throw new Error(`${key} is required unless KEENWAY_BROWSER_ENGINE=LOCAL_CHROMIUM`);
    }
  }
}

class CaseEventHub {
  private readonly subscribers = new Map<string, Set<(view: RestaurantCaseView) => void>>();

  subscribe(caseId: string, subscriber: (view: RestaurantCaseView) => void): () => void {
    const group = this.subscribers.get(caseId) ?? new Set();
    group.add(subscriber);
    this.subscribers.set(caseId, group);
    return () => {
      group.delete(subscriber);
      if (group.size === 0) this.subscribers.delete(caseId);
    };
  }

  publish(view: RestaurantCaseView): void {
    this.subscribers.get(view.case.caseId)?.forEach((subscriber) => subscriber(view));
  }
}

function sendJson(response: ServerResponse, statusCode: number, payload: unknown, headers = {}): void {
  response.writeHead(statusCode, { "content-type": "application/json; charset=utf-8", "cache-control":"no-store", ...headers });
  response.end(JSON.stringify(payload));
}

async function readBody(request: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<string> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > maxBytes) throw new Error("Request body is too large");
    chunks.push(buffer);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readJson(request: IncomingMessage, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const value: unknown = JSON.parse(await readBody(request,maxBytes));
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Request body must be a JSON object");
  }
  return value as Record<string, unknown>;
}

function requireString(input: Record<string, unknown>, key: string): string {
  const value = input[key];
  if (typeof value !== "string" || value.trim().length === 0) {
    throw new Error(`${key} must be a non-empty string`);
  }
  return value.trim();
}

function requireVersion(input: Record<string, unknown>): number {
  const value = input.taskVersion;
  if (!Number.isInteger(value) || (value as number) < 0) {
    throw new Error("taskVersion must be a non-negative integer");
  }
  return value as number;
}

function requireFiniteNumber(input: Record<string, unknown>, key: string): number {
  const value = input[key];
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`${key} must be a finite number`);
  return value;
}

function requireBoolean(input: Record<string, unknown>, key: string): boolean {
  if (typeof input[key] !== "boolean") throw new Error(`${key} must be a boolean`);
  return input[key] as boolean;
}

function cookies(request: IncomingMessage): Map<string, string> {
  const result = new Map<string, string>();
  for (const part of (request.headers.cookie ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0) continue;
    try { result.set(part.slice(0, separator).trim(), decodeURIComponent(part.slice(separator + 1).trim())); } catch { /* Invalid cookie */ }
  }
  return result;
}

function sessionCookie(token: string, secure: boolean, maxAge = SESSION_MAX_AGE_SECONDS, name = SESSION_COOKIE): string {
  return `${name}=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${secure ? "; Secure" : ""}`;
}

function redirect(response: ServerResponse, location: string, cookies?: string[]): void {
  response.writeHead(303, { location, "cache-control":"no-store", "referrer-policy":"no-referrer",
    ...(cookies ? {"set-cookie":cookies} : {}) });
  response.end();
}

function isForm(request: IncomingMessage): boolean {
  return request.headers["content-type"]?.split(";")[0] === "application/x-www-form-urlencoded";
}

async function authBody(request: IncomingMessage): Promise<Record<string, unknown>> {
  return isForm(request) ? Object.fromEntries(new URLSearchParams(await readBody(request))) : readJson(request);
}

function optionalInvite(body: Record<string, unknown>): string | undefined {
  if (typeof body.invite !== "string" || !body.invite.trim()) return;
  if (body.invite.length > 128) throw new WorkspaceRequestError(400,"INVALID_INVITE","Enter a valid invitation code.");
  return body.invite.trim();
}

function optionalNote(body: Record<string,unknown>, key: string, max: number): string | null {
  const note = body[key];
  if (note === undefined) return null;
  if (typeof note !== "string" || note.length > max)
    throw new WorkspaceRequestError(400,"INVALID_FEEDBACK",`Text is limited to ${max} characters.`);
  return note.trim() || null;
}

function publicOrigin(raw: string, production: boolean): string {
  const url = new URL(raw);
  if (url.origin !== raw || (url.protocol !== "https:" && (production || url.protocol !== "http:" || !["127.0.0.1","localhost","[::1]"].includes(url.hostname))))
    throw new Error("KEENWAY_PUBLIC_ORIGIN must be an exact HTTPS origin or a local development origin");
  return url.origin;
}

function mustEnv(key: string): string {
  const value = process.env[key]?.trim();
  if (!value) throw new Error(`${key} is required`);
  return value;
}

function writeCaseEvent(response: ServerResponse, view: RestaurantCaseView): void {
  response.write(`id: ${view.case.taskVersion}\nevent: case\ndata: ${JSON.stringify(view)}\n\n`);
}

function publicError(error: unknown): { status: number; code: string; error: string } {
  if (error instanceof WorkspaceRequestError) return { status:error.status, code:error.code, error:error.message };
  if (error instanceof WorkspaceAuthenticationError) return {status:401,code:"SIGN_IN_REQUIRED",error:"Sign in to continue."};
  if (error instanceof WorkspaceCaseNotFoundError) return {status:404,code:"CASE_NOT_FOUND",error:"Case not found."};
  if (error instanceof StaleTaskVersionError) return {status:409,code:"STALE_VERSION",error:"This plan changed. Refresh and try again."};
  if (error && typeof error === "object" && "code" in error) return {status:500,code:"HTTP_INTERNAL_ERROR",error:"The request could not be completed."};
  return {status:400,code:"REQUEST_FAILED",error:"The request could not be completed."};
}

export interface LocalWebServerOptions {
  application: PersistentRestaurantAgentApplication;
  sessions: PilotSessionService;
  checkReady?: () => Promise<void>;
  secureCookies?: boolean;
  publicOrigin?: string;
  pilotAuth?: PilotAuthentication;
  pilotStore?: PostgresPilotStore;
  turnstile?: { siteKey: string; verify: (token: string, remoteIp: string) => Promise<TurnstileVerificationResult> };
  contactEmail?: string | undefined;
  trustCloudflareClientIp?: boolean;
  log?: ReturnType<typeof pilotObservability>;
  /** Optional diagnostic root. Omitting it keeps the server usable without filesystem output. */
  artifactDirectory?: string;
  /** The same production read assembly used by the persistent application. */
  readAssembly?: Pick<ReturnType<typeof createLiveReadAssembly>, "bookingHandoffs" | "photos">;
  /** Explicit cache-only reader for isolated composition controls. */
  bookingHandoffs?: {
    readPrepared(view: RestaurantCaseView): readonly PreparedBookingHandoff[];
    now(): string;
  };
}

export function createLocalWebServer(options: LocalWebServerOptions): Server & { beginShutdown(): void } {
  let draining = false;
  const streams = new Set<ServerResponse>();
  const fixtureLoginLimits = new Map<string,{window:number;attempts:number}>();
  const secureCookies = options.secureCookies === true || options.publicOrigin?.startsWith("https:") === true;
  const publicOrigin = options.publicOrigin ?? KEENWAY_SITE_ORIGIN;
  const sessionForRequest = (request: IncomingMessage) => cookies(request).get(SESSION_COOKIE);
  const allowedOrigin = (request: IncomingMessage) => options.publicOrigin ?? `http://${request.headers.host ?? ""}`;
  const clientIp = (request: IncomingMessage) => {
    const edge = request.headers["x-keenway-client-ip"];
    return options.trustCloudflareClientIp && typeof edge === "string" && isIP(edge) ? edge : request.socket.remoteAddress ?? "unknown";
  };
  const publicPage = (response: ServerResponse, html: string, status = 200, cookie?: string, turnstile = false) => {
    const scriptSource = turnstile ? ` ${TURNSTILE_ORIGIN}` : "";
    const frameSource = turnstile ? ` frame-src ${TURNSTILE_ORIGIN};` : "";
    response.writeHead(status, {
      "content-type":"text/html; charset=utf-8", "cache-control":"no-store", "referrer-policy":"strict-origin-when-cross-origin",
      "x-content-type-options":"nosniff", "content-security-policy":`default-src 'none'; script-src 'self'${scriptSource};${frameSource} font-src 'self'; style-src 'unsafe-inline'; form-action 'self' https://accounts.google.com; frame-ancestors 'none'; base-uri 'none'`,
      ...(cookie ? {"set-cookie":cookie} : {}),
    });
    response.end(html);
  };
  const loginPage = (request: IncomingMessage, response: ServerResponse, url: URL, failure?: string, status = 200, authenticated = false) => {
    const code = url.searchParams.get("step") === "code" || url.pathname === "/api/auth/email/verify";
    const turnstileSiteKey = code ? undefined : options.turnstile?.siteKey;
    const first = status === 200 && !authenticated && !cookies(request).has(ATTRIBUTION_COOKIE)
      ? sessionCookie(encodeFirstTouch(firstTouch(url,request.headers.referer,allowedOrigin(request))),true,
          SESSION_MAX_AGE_SECONDS,ATTRIBUTION_COOKIE) : undefined;
    publicPage(response,pilotLoginPage({
      mode:options.pilotAuth!.signupMode, code, origin:publicOrigin,
      invite:url.searchParams.get("invite"), ...(failure ? {failure} : {}),
      ...(turnstileSiteKey ? {turnstileSiteKey} : {}),
      webView:/Line\/|MicroMessenger|FBAN|FBAV|Instagram/i.test(request.headers["user-agent"] ?? ""),
    }),status,first,Boolean(turnstileSiteKey));
  };
  const acquisition = (request: IncomingMessage) => readFirstTouch(cookies(request).get(ATTRIBUTION_COOKIE),allowedOrigin(request));
  const clearAttribution = sessionCookie("",true,0,ATTRIBUTION_COOKIE);
  const photos = options.readAssembly?.photos;
  async function measurePhotoRead<T>(uid:string, caseId:string, read:()=>Promise<T>): Promise<T> {
    const store = options.pilotStore;
    if (!store) return read();
    const counts = {details:0,media:0};
    try { return await photoMeter.run(counts,read); }
    finally {
      if (counts.details || counts.media) store.report(()=>store.recordEvent({
        uid,caseId,now:new Date(),type:"PHOTO_READ_USAGE",props:counts,
      }));
    }
  }
  // Local failed-img classification; HEAD never downloads from a photo source.
  const photoStatuses = new Map<string, number>();
  const rememberPhotoStatus = (key:string,status:number) => {photoStatuses.set(key,status);while(photoStatuses.size>128)photoStatuses.delete(photoStatuses.keys().next().value!);};
  const bookingHandoffs = options.bookingHandoffs ?? options.readAssembly?.bookingHandoffs;
  const project = (view: RestaurantCaseView): RestaurantCaseView => bookingHandoffs
    ? withBookingHandoffs(view, bookingHandoffs.readPrepared(view), bookingHandoffs.now()) : view;
  const json = (response: ServerResponse, status: number, payload: Record<string, unknown>, headers = {}): void => {
    sendJson(response, status, payload.view ? {...payload, view: project(payload.view as RestaurantCaseView)} : payload, headers);
  };
  const emitCase = (response: ServerResponse, view: RestaurantCaseView): void => writeCaseEvent(response, project(view));
  const hub = new CaseEventHub();
  const unsubscribeUpdates = options.application.subscribeCaseUpdates((view) => hub.publish(view));
  const writtenArtifacts = new Set<string>();
  const unsubscribeReadFinished = options.application.subscribeReadFinished(async (caseId) => {
    if (!options.artifactDirectory) return;
    const artifact = await options.application.exportReadArtifact(caseId);
    const version = (artifact.finalSnapshot as { version?: number }).version ?? "unknown";
    const key = `${caseId}:${version}`;
    if (writtenArtifacts.has(key)) return;
    await persistWebReadArtifact(options.artifactDirectory, artifact);
    writtenArtifacts.add(key);
  });
  const server = createServer(async (request, response) => {
    const start = performance.now();
    let stage = "HTTP";
    try {
      const method = request.method ?? "GET";
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      if (draining) {
        json(response, 503, { status: "draining" });
        return;
      }
      if (method === "GET" && url.pathname === "/healthz") {
        json(response, 200, { status: "ok" }, { "cache-control": "no-store" });
        return;
      }
      if (method === "GET" && url.pathname === "/readyz") {
        let ready = false;
        try {
          if (options.checkReady) {
            await options.checkReady();
            ready = !draining;
          }
        } catch { /* Health responses never contain connection details. */ }
        json(response, ready ? 200 : 503, { status: ready ? "ready" : "unavailable" }, { "cache-control": "no-store" });
        return;
      }
      if (!["GET","HEAD","OPTIONS"].includes(method)) {
        const origin = request.headers.origin;
        const loopbackFixture = !options.pilotAuth && !options.publicOrigin
          && ["127.0.0.1","::1","::ffff:127.0.0.1"].includes(request.socket.remoteAddress ?? "");
        if (origin === undefined ? !loopbackFixture : origin !== allowedOrigin(request))
          throw new WorkspaceRequestError(403,"ORIGIN_REJECTED","This request origin is not allowed.");
      }
      const auth = options.pilotAuth;
      if ((method === "GET" || method === "HEAD") && (url.pathname === "/assets/og-default.png" || url.pathname === "/s" || url.pathname.startsWith("/s/"))) {
        const brand = url.pathname === "/assets/og-default.png";
        const match = /^\/s\/([A-Za-z0-9_-]{22})(\/og\.png)?$/.exec(url.pathname);
        const snapshot = match ? await options.application.publicRestaurantResults(match[1]!) : undefined;
        const shareHeaders = {
          "cache-control":"private, no-store", "x-robots-tag":"noindex, nofollow", "referrer-policy":"no-referrer",
          "content-security-policy":"default-src 'none'; font-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
          "x-content-type-options":"nosniff",
        };
        if (brand || (snapshot && match?.[2])) {
          const png = brand ? await defaultPreviewImage() : await sharedPreviewImage(match![1]!,snapshot!);
          response.writeHead(200, {
            ...(brand ? {"cache-control":"public, max-age=86400","x-content-type-options":"nosniff"} : shareHeaders),
            "content-type":"image/png", "content-length":String(png.byteLength),
          });
          response.end(method === "HEAD" ? undefined : png);
        } else {
          const html = snapshot
            ? sharedRestaurantPage(match![1]!,snapshot,publicOrigin)
            : '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><title>Share unavailable | Keenway</title><h1>Share unavailable</h1><a href="/">Go to Keenway</a></html>';
          response.writeHead(snapshot ? 200 : 404, {...shareHeaders,"content-type":"text/html; charset=utf-8","content-length":String(Buffer.byteLength(html))});
          response.end(method === "HEAD" ? undefined : html);
        }
        return;
      }
      if (method === "GET" && url.pathname === "/privacy") {
        publicPage(response,pilotPrivacyPage(options.contactEmail,publicOrigin));
        return;
      }
      const guide = method === "GET" ? japanDiningGuidePage(url.pathname,publicOrigin) : undefined;
      if (guide !== undefined) {
        publicPage(response,guide);
        return;
      }
      if (method === "GET" && url.pathname === "/sitemap.xml") {
        const paths = ["/", "/privacy", GUIDES_PATH, ...JAPAN_DINING_GUIDES.map(article => article.path)];
        response.writeHead(200,{"content-type":"application/xml; charset=utf-8"});
        response.end(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${paths.map(path => `  <url><loc>${KEENWAY_SITE_ORIGIN}${path}</loc></url>`).join("\n")}
</urlset>
`);
        return;
      }
      if (method === "GET" && url.pathname === "/robots.txt") {
        response.writeHead(200,{"content-type":"text/plain; charset=utf-8"});
        response.end(`User-agent: *\nAllow: /$\nAllow: /privacy\nAllow: /guides$\nAllow: /guides/\nDisallow: /api/\n\nSitemap: ${KEENWAY_SITE_ORIGIN}/sitemap.xml\n`);
        return;
      }
      if (auth && method === "GET" && url.pathname === "/login") {
        const authenticated = !!await options.sessions.authenticate(sessionForRequest(request));
        loginPage(request,response,url,undefined,200,authenticated);
        return;
      }
      if (auth && url.pathname.startsWith("/api/auth/")) {
        stage = "AUTH";
        const ip = clientIp(request);
        await auth.limit("auth-ip",ip,25);
        if (method === "POST" && url.pathname === "/api/auth/email/start") {
          const body = await authBody(request);
          if (options.turnstile) {
            const token = body["cf-turnstile-response"];
            const verification: TurnstileVerificationResult | { ok: false; reason: "MISSING_TOKEN" } =
              typeof token === "string" && token.trim()
                ? await options.turnstile.verify(token, ip)
                : { ok: false, reason: "MISSING_TOKEN" };
            if (!verification.ok) {
              options.log?.({
                event: "TURNSTILE_VERIFY_FAILED", stage: "AUTH", code: "TURNSTILE_FAILED", reason: verification.reason,
                ...("status" in verification && verification.status !== undefined ? { status: verification.status } : {}),
                ...("errorCodes" in verification && verification.errorCodes?.length ? { errorCodes: verification.errorCodes } : {}),
              });
              throw new WorkspaceRequestError(400,"TURNSTILE_FAILED","Complete the security check and try again.");
            }
          }
          const id = await auth.startEmail(requireString(body,"email"),optionalInvite(body));
          const headers = [sessionCookie(id,secureCookies,600,EMAIL_COOKIE)];
          if (isForm(request)) redirect(response,"/login?step=code",headers);
          else json(response,202,{status:"pending"},{"set-cookie":headers,"cache-control":"no-store"});
          return;
        }
        if (method === "POST" && url.pathname === "/api/auth/email/verify") {
          const body = await authBody(request);
          const login = await auth.finishEmail(cookies(request).get(EMAIL_COOKIE),requireString(body,"code").replace(/\s+/g,""),acquisition(request));
          const headers = [sessionCookie(login.sessionToken,secureCookies),sessionCookie("",secureCookies,0,EMAIL_COOKIE),clearAttribution];
          if (isForm(request)) redirect(response,"/",headers);
          else json(response,201,{user:login.user},{"set-cookie":headers,"cache-control":"no-store"});
          return;
        }
        if (method === "POST" && url.pathname === "/api/auth/google/start") {
          const body = await authBody(request);
          const pending = await auth.startGoogle(optionalInvite(body));
          redirect(response,pending.url,[sessionCookie(pending.state,secureCookies,600,OAUTH_COOKIE)]);
          return;
        }
        if (method === "GET" && url.pathname === "/api/auth/google/callback") {
          const login = await auth.finishGoogle(cookies(request).get(OAUTH_COOKIE),url.searchParams.get("state"),url.searchParams.get("code"),acquisition(request));
          redirect(response,"/",[sessionCookie(login.sessionToken,secureCookies),sessionCookie("",secureCookies,0,OAUTH_COOKIE),clearAttribution]);
          return;
        }
        json(response,404,{error:"Not found",code:"NOT_FOUND"});
        return;
      }
      const script = workspaceAsset(url.pathname);
      if(method === "GET" && script !== undefined){
        response.writeHead(200,{"content-type":"text/javascript; charset=utf-8","x-content-type-options":"nosniff","cache-control":"no-store"});
        response.end(script);return;
      }
      const fontFiles: Record<string,string> = {
        "/assets/dm-sans.woff2":"dm-sans/files/dm-sans-latin-wght-normal.woff2",
      };
      if (method === "GET" && fontFiles[url.pathname]) {
        const font = await readFile(new URL("../../node_modules/@fontsource-variable/" + fontFiles[url.pathname], import.meta.url));
        response.writeHead(200, {"content-type":"font/woff2", "cache-control":"public, max-age=3600"}); response.end(font); return;
      }
      if (method === "GET" && url.pathname === "/") {
        if (auth && !await options.sessions.authenticate(sessionForRequest(request))) {
          loginPage(request,response,url);
          return;
        }
        response.writeHead(200, {
          "content-type": "text/html; charset=utf-8",
          "cache-control": "no-store",
          "content-security-policy": "default-src 'self'; script-src 'self'; style-src 'unsafe-inline'; connect-src 'self'",
          "x-content-type-options": "nosniff",
        });
        response.end(auth ? PILOT_WORKSPACE_PAGE : LOCAL_WORKSPACE_PAGE);
        return;
      }
      if (method === "POST" && url.pathname === "/api/session") {
        stage = "AUTH";
        if (auth) throw new WorkspaceRequestError(404,"NOT_FOUND","Use the pilot sign-in page.");
        const ip = clientIp(request);
        const window = Math.floor(Date.now()/900_000);
        const key = createHash("sha256").update(ip).digest("hex");
        const attempt = fixtureLoginLimits.get(key);
        if (attempt?.window !== window) fixtureLoginLimits.set(key,{window,attempts:1});
        else if (++attempt.attempts > 25) throw new WorkspaceRequestError(429,"AUTH_THROTTLED","Too many sign-in attempts.");
        const body = await readJson(request);
        const login = await options.sessions.login(requireString(body, "accessToken"));
        json(response, 201, { user: login.user }, { "set-cookie": sessionCookie(login.sessionToken, secureCookies) });
        return;
      }
      if (method === "DELETE" && url.pathname === "/api/session") {
        await options.sessions.logout(sessionForRequest(request));
        json(response, 200, { ok: true }, { "set-cookie": sessionCookie("", secureCookies, 0), "cache-control":"no-store" });
        return;
      }

      const user = await options.sessions.authenticate(sessionForRequest(request));
      if (!user) throw new WorkspaceAuthenticationError();

      if (method === "GET" && url.pathname === "/api/session") {
        const store = options.pilotStore;
        const preferredChannel = store ? await store.preferences(user.id) : undefined;
        store?.report(() => store.markActive(user.id,new Date()));
        json(response, 200, { user, preferredChannel });
        return;
      }
      if (method === "GET" && url.pathname === "/api/cases") {
        json(response, 200, { cases: await options.application.listCases(user.id) });
        return;
      }
      if (method === "POST" && url.pathname === "/api/pilot-events" && auth && options.pilotStore) {
        stage = "PILOT_EVENTS";
        const {clientSessionId,events} = parsePilotClientEvents(await readJson(request,8192));
        if (!await options.pilotStore.recordClientEvents(user.id,clientSessionId,events,new Date()))
          throw new WorkspaceRequestError(403,"EVENT_CASE_NOT_OWNED","This plan is unavailable.");
        json(response,200,{ok:true});
        return;
      }
      if (method === "POST" && url.pathname === "/api/pilot-preferences" && auth && options.pilotStore) {
        stage = "FEEDBACK";
        const body = await readJson(request);
        const channel = requireString(body,"channel");
        if (!["WEB","LINE","WHATSAPP","OTHER"].includes(channel))
          throw new WorkspaceRequestError(400,"INVALID_PREFERENCE","Select a channel.");
        await options.pilotStore.savePreferences(user.id,channel,optionalNote(body,"note",200));
        json(response,200,{ok:true});
        return;
      }
      if (method === "POST" && url.pathname === "/api/pilot-feedback" && options.pilotStore) {
        stage = "FEEDBACK";
        const body = await readJson(request);
        const comment = optionalNote(body,"comment",500);
        const saved = await options.pilotStore.recordUsefulness(user.id,requireString(body,"caseId"),requireBoolean(body,"useful"),comment,new Date());
        if (!saved) throw new WorkspaceCaseNotFoundError();
        json(response,200,{ok:true});
        return;
      }
      if (method === "POST" && url.pathname === "/api/cases") {
        const body = await readJson(request);
        const context = workspaceViewContext(body.viewContext);
        if (context.view !== "HOME" || context.candidateId || context.comparedCandidateIds.length) throw new Error("New plans require home view context");
        const view = await options.application.createCase(
          user.id,
          requireString(body, "message"),
          requireString(body, "requestId"),
        );
        hub.publish(view);
        json(response, 201, { view });
        return;
      }
      const caseMatch = /^\/api\/cases\/([^/]+)$/.exec(url.pathname);
      const photosMatch = /^\/api\/cases\/([^/]+)\/candidates\/([^/]+)\/photos(?:\/([a-f0-9]{32})\/content)?$/.exec(url.pathname);
      if ((method === "GET" || method === "HEAD" && !!photosMatch?.[3]) && photosMatch) {
        const view = await options.application.getCase(user.id, decodeURIComponent(photosMatch[1]!));
        const candidateId = decodeURIComponent(photosMatch[2]!);
        if (!view.restaurant.candidates.some(item => item.restaurant.id === candidateId)) { json(response,404,{error:"Not found"}); return; }
        const allowedKeys = photosMatch[3] ? [] : ["scope"];
        if ([...url.searchParams.keys()].some(key => !allowedKeys.includes(key)) || url.searchParams.getAll("scope").length > 1) { json(response,400,{error:"Invalid photo request"}); return; }
        const scope = url.searchParams.get("scope") ?? "cover";
        if (!photosMatch[3] && scope !== "cover" && scope !== "gallery") { json(response,400,{error:"Invalid photo scope"}); return; }
        const controller = new AbortController();
        response.on("close", () => { if (!response.writableEnded) controller.abort(); });
        if (photosMatch[3]) {
          const statusKey=JSON.stringify([user.id,url.pathname]);
          if(method==='HEAD'){response.writeHead(photoStatuses.get(statusKey)??503,{'cache-control':'private, no-store'});response.end();return;}
          try {
            const image = photos && await measurePhotoRead(user.id,view.case.caseId,()=>photos.content(view,candidateId,photosMatch[3]!,controller.signal));
            if (!image) {rememberPhotoStatus(statusKey,410);json(response,410,{error:"Photo unavailable"}); return; }
            rememberPhotoStatus(statusKey,200);
            response.writeHead(200,{"content-type":image.contentType,"cache-control":"private, no-store","x-content-type-options":"nosniff","content-security-policy":"default-src 'none'","content-length":String(image.body.byteLength)});
            response.end(image.body);
          } catch(error) {const status=recoverablePhotoFailure(error)?503:410;rememberPhotoStatus(statusKey,status);if (!response.destroyed) json(response,status,{error:status===503?"Photo temporarily unavailable":"Photo unavailable"}); }
        } else {
          try {const result = photos ? await measurePhotoRead(user.id,view.case.caseId,()=>photos.read(view,candidateId,scope as "cover"|"gallery",controller.signal,typeof request.headers["x-keenway-failed-photo"]==="string"&&/^[a-f0-9]{32}$/.test(request.headers["x-keenway-failed-photo"])?request.headers["x-keenway-failed-photo"]:undefined))
            : {candidateId,status:"EMPTY",photos:[],expiresAt:new Date(Date.now()+600_000).toISOString()};
          json(response,200,{...result},{"cache-control":"private, no-store"});
          }catch(error){if(!recoverablePhotoFailure(error))throw error;json(response,503,{error:'Photo list temporarily unavailable'},{'cache-control':'private, no-store'});}
        }
        return;
      }
      if (method === "GET" && caseMatch) {
        json(response, 200, {
          view: await options.application.getCase(user.id, decodeURIComponent(caseMatch[1]!)),
        });
        return;
      }
      const shareMatch = /^\/api\/cases\/([^/]+)\/share$/.exec(url.pathname);
      if (method === "POST" && shareMatch) {
        const body = await readJson(request);
        if (Object.keys(body).some(key=>key!=="taskVersion")) throw new Error("Share request has unexpected fields");
        const caseId = decodeURIComponent(shareMatch[1]!);
        const {token, snapshot, created} = await options.application.shareRestaurantResults(user.id,caseId,requireVersion(body));
        const store = options.pilotStore;
        if (created && store) store.report(() => store.recordEvent({uid:user.id,caseId,type:"RESULT_LINK_CREATED",
          now:new Date(snapshot.sharedAt),props:{restaurantCount:snapshot.restaurants.length}}));
        json(response,200,{token,url:new URL("/s/"+token,publicOrigin).href,shareText:snapshot.title},{"cache-control":"no-store"});
        return;
      }
      const departureMatch = /^\/api\/cases\/([^/]+)\/booking-departures$/.exec(url.pathname);
      if (method === "POST" && departureMatch) {
        const body=await readJson(request);
        if(Object.keys(body).some(key=>!["candidateId","offerId","requestId","taskVersion"].includes(key)))throw new Error("Departure request has unexpected fields");
        const caseId=decodeURIComponent(departureMatch[1]!);
        const view=project(await options.application.getCase(user.id,caseId));
        if(view.case.taskVersion!==requireVersion(body))throw new StaleTaskVersionError(requireVersion(body),view.case.taskVersion);
        const candidateId=requireString(body,"candidateId"),offerId=requireString(body,"offerId");
        const handoff=view.restaurant.bookingHandoffs?.find(item=>item.candidateId===candidateId&&item.offerId===offerId);
        if(!handoff)throw new WorkspaceRequestError(400,"HANDOFF_UNAVAILABLE","No current verified source handoff");
        const departure=await options.application.recordBookingDeparture({userId:user.id,caseId,expectedVersion:view.case.taskVersion,requestId:requireString(body,"requestId"),handoff});
        json(response,201,{departure,url:handoff.url});return;
      }
      const feedbackMatch = /^\/api\/cases\/([^/]+)\/booking-feedback(?:\/(claim))?$/.exec(url.pathname);
      if(method==="POST"&&feedbackMatch){
        const body=await readJson(request),caseId=decodeURIComponent(feedbackMatch[1]!);
        if(feedbackMatch[2]){
          if(Object.keys(body).length)throw new Error("Prompt claim accepts no extra data");
          const prompt=await options.application.claimBookingFeedback(user.id,caseId);
          json(response,200,{prompt:prompt??null});return;
        }
        if(Object.keys(body).some(key=>!["departureId","answer",...(auth ? ["note"] : [])].includes(key)))throw new Error("Feedback accepts only departure ID and Yes/No/Skip");
        const answer=requireString(body,"answer");
        if(answer!=="YES"&&answer!=="NO"&&answer!=="SKIP")throw new Error("Feedback must be Yes, No or Skip");
        const departure=await options.application.answerBookingFeedback({userId:user.id,caseId,departureId:requireString(body,"departureId"),answer,...(auth && answer !== "SKIP" ? {note:optionalNote(body,"note",500)} : {})});
        json(response,200,{departure});return;
      }
      const refreshMatch = /^\/api\/cases\/([^/]+)\/refresh$/.exec(url.pathname);
      if (method === "POST" && refreshMatch) {
        const body = await readJson(request);
        if (Object.keys(body).some(key=>!["candidateId","requestId","taskVersion"].includes(key))) throw new Error("Refresh request has unexpected fields");
        const view = await options.application.refreshAvailability({
          ...(Object.hasOwn(body,"candidateId") ? {candidateId:requireString(body,"candidateId")} : {}),
          userId: user.id,
          caseId: decodeURIComponent(refreshMatch[1]!),
          requestId: requireString(body, "requestId"),
          expectedVersion: requireVersion(body),
        });
        hub.publish(view);
        json(response, 200, { view });
        return;
      }
      const questionMatch = /^\/api\/cases\/([^/]+)\/questions$/.exec(url.pathname);
      if (method === "POST" && questionMatch) {
        const body = await readJson(request);
        if (Object.keys(body).some(key => !["candidateId","question","requestId","taskVersion"].includes(key))) throw new Error("Question request has unexpected fields");
        const view = await options.application.askRestaurantQuestion({userId:user.id,caseId:decodeURIComponent(questionMatch[1]!),
          candidateId:requireString(body,"candidateId"),question:requireString(body,"question"),requestId:requireString(body,"requestId"),expectedVersion:requireVersion(body)});
        hub.publish(view);json(response,200,{view});return;
      }
      const browseNextMatch = /^\/api\/cases\/([^/]+)\/browse-next$/.exec(url.pathname);
      if (method === "POST" && browseNextMatch) {
        const body = await readJson(request);
        const view = await options.application.browseNextResult({
          userId: user.id,
          caseId: decodeURIComponent(browseNextMatch[1]!),
          requestId: requireString(body, "requestId"),
          expectedVersion: requireVersion(body),
        });
        hub.publish(view); json(response, 200, { view }); return;
      }
      const anotherBatchMatch = /^\/api\/cases\/([^/]+)\/another-batch$/.exec(url.pathname);
      if (method === "POST" && anotherBatchMatch) {
        const body = await readJson(request);
        const view = await options.application.requestAnotherBatch({
          userId: user.id,
          ...(Object.hasOwn(body, "chooseAlternativeArea") && requireBoolean(body, "chooseAlternativeArea") ? { chooseAlternativeArea: true } : {}),
          caseId: decodeURIComponent(anotherBatchMatch[1]!),
          requestId: requireString(body, "requestId"),
          expectedVersion: requireVersion(body),
        });
        hub.publish(view); json(response, 200, { view }); return;
      }
      const shortlistMatch = /^\/api\/cases\/([^/]+)\/shortlist$/.exec(url.pathname);
      if (method === "POST" && shortlistMatch) {
        const body = await readJson(request);
        const view = await options.application.setShortlist({
          userId: user.id,
          caseId: decodeURIComponent(shortlistMatch[1]!),
          candidateId: requireString(body, "candidateId"),
          shortlisted: requireBoolean(body, "shortlisted"),
          requestId: requireString(body, "requestId"),
          expectedVersion: requireVersion(body),
        });
        hub.publish(view); json(response, 200, { view }); return;
      }
      const cancelMatch = /^\/api\/cases\/([^/]+)\/run$/.exec(url.pathname);
      if (method === "DELETE" && cancelMatch) {
        const body = await readJson(request);
        if (Object.keys(body).some(key => !["readRunId", "taskVersion", "handleId"].includes(key))) throw new Error("Stop request has unexpected fields");
        const view = await options.application.cancelCase(user.id, decodeURIComponent(cancelMatch[1]!), {
          readRunId: requireString(body, "readRunId"), expectedVersion: requireVersion(body),
          ...(body.handleId!==undefined?{handleId:requireString(body,"handleId")} : {}),
        });
        hub.publish(view);
        json(response, 200, { view });
        return;
      }
      const locationMatch = /^\/api\/cases\/([^/]+)\/location$/.exec(url.pathname);
      if (method === "POST" && locationMatch) {
        const body = await readJson(request);
        const view = await options.application.recordLocation({ userId: user.id, caseId: decodeURIComponent(locationMatch[1]!), requestId: requireString(body, "requestId"), expectedVersion: requireVersion(body), latitude: requireFiniteNumber(body, "latitude"), longitude: requireFiniteNumber(body, "longitude"), ...(typeof body.accuracyMeters === "number" ? { accuracyMeters: body.accuracyMeters } : {}) });
        hub.publish(view); json(response, 200, { view }); return;
      }
      const messageMatch = /^\/api\/conversations\/([^/]+)\/messages$/.exec(url.pathname);
      if (method === "POST" && messageMatch) {
        const body = await readJson(request);
        const removal = body.removeCondition;
        let removeCondition: NonNullable<Parameters<typeof options.application.submitMessage>[0]["removeCondition"]> | undefined;
        if (removal === "BUDGET_PER_PERSON") removeCondition = removal;
        else if (removal !== undefined) {
          if (!removal || typeof removal !== "object" || !("text" in removal) || typeof removal.text !== "string"
            || !("polarity" in removal) || (removal.polarity !== "POSITIVE" && removal.polarity !== "NEGATIVE")) {
            throw new WorkspaceRequestError(400, "INVALID_CONDITION", "Supply the condition text and polarity");
          }
          removeCondition = { text: removal.text, polarity: removal.polarity };
        }
        const view = await options.application.submitMessage({
          userId: user.id,
          conversationId: decodeURIComponent(messageMatch[1]!),
          message: requireString(body, "message"),
          requestId: requireString(body, "requestId"),
          expectedVersion: requireVersion(body),
          viewContext: workspaceViewContext(body.viewContext),
          ...(removeCondition ? { removeCondition } : {}),
        });
        hub.publish(view);
        json(response, 200, { view });
        return;
      }
      const eventMatch = /^\/api\/cases\/([^/]+)\/events$/.exec(url.pathname);
      if (method === "GET" && eventMatch) {
        const caseId = decodeURIComponent(eventMatch[1]!);
        const view = await options.application.getCase(user.id, caseId);
        if (draining) {
          json(response, 503, { status: "draining" });
          return;
        }
        streams.add(response);
        response.writeHead(200, {
          "x-accel-buffering": "no",
          "content-type": "text/event-stream; charset=utf-8",
          "cache-control": "no-cache, no-transform",
          connection: "keep-alive",
        });
        emitCase(response, view);
        const unsubscribe = hub.subscribe(caseId, (updated) => emitCase(response, updated));
        const heartbeat = setInterval(() => response.write(": keep-alive\n\n"), 15_000);
        response.once("close", () => {
          streams.delete(response);
          clearInterval(heartbeat);
          unsubscribe();
        });
        return;
      }
      json(response, 404, { error: "Not found" });
    } catch (error) {
      const mapped = publicError(error);
      options.log?.({ event:"HTTP_FAILURE",stage,code:mapped.code,status:mapped.status,durationMs:Math.round(performance.now()-start) });
      if (!response.headersSent) {
        if (stage === "AUTH" && options.pilotAuth && (isForm(request) || request.method === "GET")) {
          loginPage(request,response,new URL(request.url ?? "/", "http://127.0.0.1"),mapped.error,mapped.status);
        } else {
          json(response,mapped.status,{error:mapped.error,code:mapped.code, ...(error instanceof StaleTaskVersionError ? {actualVersion:error.actualVersion} : {})},{"cache-control":"no-store"});
        }
      } else response.end();
    }
  });
  server.once("close", () => {
    unsubscribeUpdates();
    unsubscribeReadFinished();
  });
  return Object.assign(server, {
    beginShutdown() {
      draining = true;
      for (const stream of streams) stream.end();
    },
  });
}

function pilotEntriesFromEnvironment(): PilotAccessEntry[] {
  const encoded = process.env.KEENWAY_PILOT_ACCESS_JSON;
  if (!encoded) return DEFAULT_FIXTURE_PILOT_ACCESS;
  const value: unknown = JSON.parse(encoded);
  if (!Array.isArray(value)) throw new Error("KEENWAY_PILOT_ACCESS_JSON must be an array");
  return value.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new Error(`Pilot access entry ${index} must be an object`);
    }
    const record = entry as Record<string, unknown>;
    return {
      accessToken: requireString(record, "accessToken"),
      id: requireString(record, "id"),
      displayName: requireString(record, "displayName"),
    };
  });
}

type StartupStage = "ENV" | "DB_MIGRATE" | "PROVIDER_INIT" | "AUTH_INIT" | "RECOVER" | "LISTEN";
let startupStage: StartupStage = "ENV";

async function start(): Promise<void> {
  startupStage = "ENV";
  const connectionString = localPostgresConnectionString();
  const production = process.env.NODE_ENV === "production";
  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) throw new Error("PORT must be a valid TCP port");
  const providerMode = localRestaurantProviderMode();
  const fixtureMode = providerMode === "FIXTURE";
  const fixtureSearch = fixtureMode ? new FixtureRestaurantSearch() : undefined;
  if (!fixtureMode) assertLocalLiveReadEnvironment(process.env);
  if (production && (fixtureMode || process.env.KEENWAY_BROWSER_ENGINE === "LOCAL_CHROMIUM")) {
    throw new Error("Production requires LIVE_READ with Cloudflare Browser Run");
  }
  const authMode = process.env.KEENWAY_AUTH_MODE ?? (production ? "PILOT" : "FIXTURE");
  if (!["FIXTURE","PILOT"].includes(authMode) || production && authMode !== "PILOT") throw new Error("Invalid KEENWAY_AUTH_MODE for this environment");
  const pilotMode = authMode === "PILOT";
  const origin = pilotMode ? publicOrigin(mustEnv("KEENWAY_PUBLIC_ORIGIN"),production) : undefined;
  const turnstile = localTurnstileConfig();
  const log = pilotObservability(pilotMode ? process.env.KEENWAY_ALERT_WEBHOOK_URL : undefined);
  const pilotEntries = pilotMode ? [] : pilotEntriesFromEnvironment();
  const signupMode = process.env.KEENWAY_SIGNUP_MODE ?? "OPEN";
  if (signupMode !== "OPEN" && signupMode !== "INVITE_ONLY") throw new Error("Invalid KEENWAY_SIGNUP_MODE");
  const cap = (key: string, fallback: number) => {
    const value = process.env[key];
    if (value === undefined) return fallback;
    if (!/^\d+$/.test(value) || Number(value)>2_147_483_647) throw new Error(`Invalid ${key}`);
    return Number(value);
  };
  const readLimit = cap("KEENWAY_GLOBAL_DAILY_READ_LIMIT",100);
  const emailLimit = cap("KEENWAY_GLOBAL_DAILY_EMAIL_LIMIT",80);
  const database = new NodePostgresDatabase({ connectionString, connectionTimeoutMillis: 5_000, keepAlive: true });
  database.pool.on("error", () => console.error("Idle PostgreSQL connection lost"));
  try {
    startupStage = "DB_MIGRATE";
    await applyPostgresMigrations(database);
    const pilotStore = pilotMode ? new PostgresPilotStore(database,{
      dailyReadLimit:readLimit,dailyEmailLimit:emailLimit,...(process.env.KEENWAY_APP_SHA ? {appSha:process.env.KEENWAY_APP_SHA} : {}),
      onTelemetryFailure:()=>log({event:"PILOT_TELEMETRY_FAILED",code:"PILOT_TELEMETRY_FAILED"}),
    }) : undefined;
    const readQuota = pilotStore && new PilotReadQuota(pilotStore,()=>new Date(),log);
    startupStage = "PROVIDER_INIT";
    const providerModel = fixtureMode ? new FixtureModelGateway() : DeepSeekModelGateway.fromEnvironment(process.env,{
      ...(readQuota ? {observer:{observe:record=>readQuota.observeModel(record)}} : {}),
    });
    // The wrapper scope begins in PersistentRestaurantAgentApplication before
    // semantic interpretation and propagates through its async read lifecycle.
    const countedModel = fixtureMode ? providerModel : new RunBoundedModelGateway(providerModel, LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxModelCalls, LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxAutomaticBrowserMs);
    const modelRunBudget = fixtureMode ? undefined : countedModel as RunBoundedModelGateway;
    const model = new DeliveryReservedModelGateway(countedModel);
    const readAssembly = fixtureMode ? undefined : createLiveReadAssembly(LIVE_READ_DEBUG_INVESTIGATION_BUDGET, {
      model, clock: { now: () => new Date() },
      googlePhotos: new GooglePlacesPhotos({
        apiKey:process.env.GOOGLE_MAPS_API_KEY??"",proxyServer:process.env.KEENWAY_GOOGLE_API_PROXY_SERVER,
        onBillableRequest:kind=>{const meter = photoMeter.getStore(); if (meter) meter[kind]++;},
      }),
      google: new GooglePlacesClient({
        apiKey: process.env.GOOGLE_MAPS_API_KEY ?? "",
        proxyServer: process.env.KEENWAY_GOOGLE_API_PROXY_SERVER,
        timeoutMs: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxStructuredReadMs,
      }),
      browser: readQuota ? readQuota.measureBrowser(browserRuntimeFromEnvironment()) : browserRuntimeFromEnvironment(),
      ...(readQuota || production ? { onBrowserDiagnostic: event => {
        readQuota?.observeSource(event);
        if (event.lifecycle.failureCode === "RATE_LIMITED") {
          log({ event:"SOURCE_RATE_LIMITED",source:event.source,stage:event.stage,code:"RATE_LIMITED",durationMs:event.elapsedMs });
        }
      } } : {}),
      ...(modelRunBudget?.remainingCalls ? { remainingModelCalls: (taskId: string) => modelRunBudget.remainingCalls(taskId) } : {}),
      ...(modelRunBudget ? { currentTaskId: () => modelRunBudget.currentTaskId() } : {}),
    });
    const restaurantSearch = fixtureSearch ?? readAssembly!.search;
    const restaurantAvailability = fixtureSearch ?? readAssembly!.availability;
    startupStage = "AUTH_INIT";
    const pilotAuth = pilotStore && origin ? (() => {
      const clientId = mustEnv("GOOGLE_OAUTH_CLIENT_ID");
      const clientSecret = mustEnv("GOOGLE_OAUTH_CLIENT_SECRET");
      const redirectUri = origin + "/api/auth/google/callback";
      const proofSecret = mustEnv("KEENWAY_AUTH_SECRET");
      if (proofSecret.length < 32) throw new Error("KEENWAY_AUTH_SECRET must contain at least 32 characters");
      const resend = { apiKey:mustEnv("RESEND_API_KEY"),from:mustEnv("RESEND_FROM") };
      return new PilotAuthentication(pilotStore,{
        clientId,redirectUri,proofSecret,signupMode:signupMode as SignupMode,
        exchange:(code,verifier) => googleVerifiedEmail({clientId,clientSecret,redirectUri},code,verifier),
        send: input => sendResendCode(resend,input),
        onFailure: code => log({event:"AUTH_PROVIDER_FAILURE",stage:"AUTH",code}),
      });
    })() : undefined;
    const application = new PersistentRestaurantAgentApplication({
      database,
      ...(readQuota ? {readQuota,redactProviderErrors:true} : {}),
      ...(readAssembly && readQuota ? {pilotPresentationStats: (view:RestaurantCaseView) => {
        const ids = view.restaurant.presentedCandidateIds ?? [];
        const projected = withBookingHandoffs(view,readAssembly.bookingHandoffs.readPrepared(view),readAssembly.bookingHandoffs.now());
        return {
          handoffReadyCount:new Set(projected.restaurant.bookingHandoffs?.map(item=>item.candidateId)).size,
          photoCount:readAssembly.photos.observedCount(view,ids),
        };
      }} : {}),
      semanticInterpreter: new RestaurantSemanticInterpreter(model),
      partySizeSupplementResolver: new RestaurantPartySizeSupplementResolver(model),
      agentDecision: new RestaurantAgentDecision(model),
      restaurantSearch,
      restaurantAvailability,
      restaurantFacts: fixtureSearch ?? readAssembly!.facts,
      ...(readAssembly ? {restaurantQuestions:readAssembly.questions} : {}),
      executionRouterOptions: readAssembly?.router ?? { structuredReadTimeoutMs: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxStructuredReadMs, browserReadTimeoutMs: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxAutomaticBrowserMs },
      agentLoopOptions: readAssembly?.loop ?? { maxSteps: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxAgentSteps, maxRejectedActions: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxRejectedActions, timeoutMs: LIVE_READ_DEBUG_INVESTIGATION_BUDGET.maxAutomaticBrowserMs },
      workspaceMode: providerMode,
      ...(fixtureMode ? {} : {
        liveReadLimits: readAssembly!.runCeilings,
        ...(modelRunBudget ? { modelRunBudget } : {}),
      }),
    });
    const sessions = new PilotSessionService(application.store, pilotEntries, {
      now: () => new Date(),
    }, SESSION_MAX_AGE_SECONDS*1000,pilotMode);
    startupStage = "RECOVER";
    await application.recoverInterruptedReads();
    await pilotStore?.finishInterruptedReads(new Date());
    await pilotStore?.cleanup(new Date());
    const artifactsEnabled = (process.env.KEENWAY_WRITE_READ_ARTIFACTS ?? (production ? "0" : "1")) === "1";
    const resendFrom = process.env.RESEND_FROM?.trim();
    const contactEmail = process.env.KEENWAY_CONTACT_EMAIL?.trim() || resendFrom?.match(/<([^<>]+)>$/)?.[1] || resendFrom;
    const turnstileHost = origin ? new URL(origin).hostname : undefined;
    const server = createLocalWebServer({
      application,
      sessions,
      checkReady: async () => {
        await database.pool.query({ text: "SELECT 1", query_timeout: 3_000 } as import("pg").QueryConfig);
      },
      secureCookies: production,
      ...(origin && pilotAuth && pilotStore ? {publicOrigin:origin,pilotAuth,pilotStore,log,contactEmail,
        trustCloudflareClientIp:process.env.KEENWAY_TRUST_CLOUDFLARE_CLIENT_IP==="1"} : {}),
      ...(turnstile && turnstileHost ? {turnstile:{
        siteKey:turnstile.siteKey,
        verify:(token,ip) => verifyTurnstile({secretKey:turnstile.secretKey,hostname:turnstileHost},token,ip),
      }} : {}),
      ...(artifactsEnabled ? { artifactDirectory: resolve(".eval-artifacts", "restaurant-web-read") } : {}),
      ...(readAssembly ? { readAssembly } : {}),
    });
    startupStage = "LISTEN";
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, host, resolve);
    });
    console.log(`Praxis ${fixtureMode ? "fixture" : "Live read-only"} workspace listening on ${host}:${port}`);
    let shuttingDown = false;
    const shutdown = () => {
      if (shuttingDown) return;
      shuttingDown = true;
      server.beginShutdown();
      const deadline = setTimeout(() => {
        console.error("Workspace shutdown deadline exceeded");
        server.closeAllConnections();
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      deadline.unref();
      const drained = new Promise<void>(resolve => server.close(() => resolve()));
      void (async () => {
        try {
          await Promise.all([drained, application.stopActiveReads()]);
          // An HTTP handler already in progress can finish preparing a read during drain.
          await application.stopActiveReads();
          await database.close();
        } catch {
          console.error("Workspace shutdown failed");
          process.exitCode = 1;
        } finally {
          clearTimeout(deadline);
        }
      })();
    };
    process.once("SIGINT", shutdown);
    process.once("SIGTERM", shutdown);
  } catch (error) {
    await database.close();
    throw error;
  }
}

function startupErrorCode(error: unknown): string | undefined {
  if (typeof (error as { code?: unknown })?.code === "string") return (error as { code: string }).code;
  if (error instanceof AggregateError) {
    return error.errors.find((item): item is { code: string } => typeof (item as { code?: unknown })?.code === "string")?.code;
  }
  return undefined;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  void start().catch((error: unknown) => {
    const errorName = error instanceof Error ? error.name : undefined;
    const errorCode = startupErrorCode(error);
    console.error(JSON.stringify({
      event: "WORKSPACE_START_FAILED",
      code: "WORKSPACE_START_FAILED",
      stage: startupStage,
      ...(errorName ? { errorName } : {}),
      ...(errorCode ? { errorCode } : {}),
    }));
    process.exitCode = 1;
  });
}
