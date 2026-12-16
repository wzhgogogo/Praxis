import type { BrowserEngine, BrowserReadNetworkObservation } from "./browser-runtime.js";

export type BrowserActionabilityIssue =
  | "POINTER_OBSTRUCTED" | "NOT_VISIBLE" | "NOT_ENABLED" | "NOT_STABLE" | "DETACHED" | "OUTSIDE_VIEWPORT";

export type BrowserClickPhase = "BEFORE_DISPATCH" | "AFTER_DISPATCH" | "UNKNOWN";

const browserSubmitStages = [
  "PRE_FORM_EVENT", "FORM_EVIDENCE_WAIT", "FORM_EVIDENCE_TIMEOUT", "FORM_EVIDENCE_BLOCKED",
  "ROUTE_FETCH_HEADERS", "ROUTE_FETCH_BODY", "ROUTE_FULFILL", "REDIRECT_WAIT", "COMMIT_WAIT",
] as const;
export type BrowserSubmitStage = typeof browserSubmitStages[number];

export function isBrowserSubmitStage(value: unknown): value is BrowserSubmitStage {
  return typeof value === "string" && browserSubmitStages.some(stage => stage === value);
}

interface BrowserActionFailure {
  timeout: boolean;
  actionability?: BrowserActionabilityIssue;
  clickPhase: BrowserClickPhase;
  submitStage?: BrowserSubmitStage;
}

/** Bounded diagnostic projection: no stack, headers, body, or request query values. */
export interface BrowserTransportError {
  name: string;
  message: string;
  code?: string;
  cause?: BrowserTransportError;
  callLogStages?: BrowserCallLogStage[];
  timeout?: boolean;
  actionability?: BrowserActionabilityIssue;
  clickPhase?: BrowserClickPhase;
  submitStage?: BrowserSubmitStage;
}

const actionabilityPattern = /(?<obstructed>intercepts pointer events|would receive the pointer event|another element would receive)|(?<visible>not visible)|(?<enabled>not enabled)|(?<stable>not stable)|(?<detached>not attached)|(?<viewport>outside of the viewport)/gi;
const actionabilityReasons: Record<string, BrowserActionabilityIssue> = {
  obstructed: "POINTER_OBSTRUCTED",
  visible: "NOT_VISIBLE",
  enabled: "NOT_ENABLED",
  stable: "NOT_STABLE",
  detached: "DETACHED",
  viewport: "OUTSIDE_VIEWPORT",
};
const dispatchPattern = /performing click action|click action done|waiting for scheduled navigations/i;

// Project fixed Playwright stages without retaining calls, selectors or input values.
const callLogPatterns = {
  WAITING_FOR_EDITABLE: /waiting for element to be visible, enabled and editable/i,
  ATTEMPTING_FILL: /attempting fill action/i,
  RETRYING_FILL: /retrying fill action/i,
} as const;
type BrowserCallLogStage = keyof typeof callLogPatterns;
const callLogStageNames = Object.keys(callLogPatterns) as BrowserCallLogStage[];

type ErrorFields = { name?: unknown; message?: unknown; code?: unknown; cause?: unknown;
  callLogStages?: unknown; timeout?: unknown; actionability?: unknown; clickPhase?: unknown; submitStage?: unknown };

function errorFields(value: unknown): ErrorFields {
  return value && typeof value === "object" ? value as ErrorFields : {};
}

/** Inspect the cause chain without publishing any Playwright call log. A
 * dispatch receipt or log marker anywhere takes precedence over earlier hits. */
export function classifyBrowserActionError(value: unknown): BrowserActionFailure {
  let timeout = false;
  let afterDispatch = false;
  let submitStage: BrowserSubmitStage | undefined;
  let actionability: BrowserActionabilityIssue | undefined;
  const seen = new Set<unknown>();
  for (let current = value; current && typeof current === "object" && !seen.has(current);) {
    seen.add(current);
    const item = errorFields(current);
    current = item.cause;
    if (submitStage === undefined && isBrowserSubmitStage(item.submitStage)) submitStage = item.submitStage;
    timeout ||= item.timeout === true || item.name === "TimeoutError";
    afterDispatch ||= item.clickPhase === "AFTER_DISPATCH" || typeof item.message === "string" && dispatchPattern.test(item.message);
    if (afterDispatch) continue;
    const fixed = Object.values(actionabilityReasons).find(reason => item.actionability === reason);
    if (fixed && item.clickPhase === "BEFORE_DISPATCH") {
      actionability = fixed;
    } else if (typeof item.message === "string") {
      for (const match of item.message.matchAll(actionabilityPattern)) {
        const reason = Object.keys(actionabilityReasons).find(key => match.groups?.[key] !== undefined);
        if (reason) actionability = actionabilityReasons[reason];
      }
    }
  }
  const stage = submitStage === undefined ? {} : { submitStage };
  if (afterDispatch) return { timeout, clickPhase: "AFTER_DISPATCH", ...stage };
  return actionability ? { timeout, actionability, clickPhase: "BEFORE_DISPATCH", ...stage } : { timeout, clickPhase: "UNKNOWN", ...stage };
}

export function browserTransportError(value: unknown, depth = 0, seen = new Set<unknown>()): BrowserTransportError {
  const item = errorFields(value);
  const classification = classifyBrowserActionError(value);
  const firstLine = typeof item.message === "string" ? item.message.split(/[\r\n]/, 1)[0]! : "Unknown transport failure";
  const message = firstLine
    .replace(/https?:\/\/[^\s"'<>]+/gi, "[URL]")
    .replace(/(?:\?|&)[^\s"'<>]*/g, "[QUERY]")
    .replace(/\b(?:authorization|proxy-authorization|cookie|set-cookie|headers?|body|postData|payload|password|secret|token|api[_-]?key)\b\s*[:=].*/gi, "[REDACTED]")
    .replace(/\bBearer\s+\S+|\bsk-[A-Za-z0-9_-]{8,}/gi, "[REDACTED]")
    .slice(0, 360);
  const carriedStages = Array.isArray(item.callLogStages) ? item.callLogStages : [];
  const callLog = typeof item.message === "string" ? item.message.split(/\r?\n\s*Call log:\s*/i, 2)[1] ?? "" : "";
  const callLogStages = callLogStageNames.filter(stage => carriedStages.includes(stage) || callLogPatterns[stage].test(callLog));
  seen.add(value);
  const cause = depth < 3 && item.cause !== undefined && !seen.has(item.cause) ? browserTransportError(item.cause, depth + 1, seen) : undefined;
  return { name: typeof item.name === "string" && /^[A-Za-z][A-Za-z0-9_.]{0,63}$/.test(item.name) ? item.name : "Error", message,
    ...(typeof item.code === "string" && /^(?:E[A-Z0-9_]{1,50}|ERR_[A-Z0-9_]{1,50})$/.test(item.code) ? { code: item.code } : {}),
    ...classification, ...(callLogStages.length ? { callLogStages } : {}), ...(cause ? { cause } : {}) };
}

export type BrowserRuntimeFailureCode =
  | "BROWSER_TIMEOUT"
  /** No navigation dispatched because its remaining browser window is too small. */
  | "BROWSER_BUDGET_EXHAUSTED"
  /** Operations reached their bounded count before an elapsed deadline. */
  | "BROWSER_OPERATION_BUDGET_EXCEEDED"
  | "BROWSER_RUNTIME_FAILED"
  | "BROWSER_STALE_TARGET"
  /** The runtime could not start; this is distinct from a provider-local page operation failure. */
  | "BROWSER_RUNTIME_UNAVAILABLE"
  | "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED"
  | "BROWSER_CANDIDATE_MODEL_BUDGET_EXCEEDED"
  | "RATE_LIMITED"
  | "BOT_CHALLENGE"
  | "UNEXPECTED_PAGE"
  | "EXTRACTION_FAILED"
  | "BROWSER_ABORTED";

/** The smallest deadline attribution that an artifact may rely on. */
export type BrowserDeadlineScope = "RUN" | "CANDIDATE" | "PROVIDER";

export class BrowserRuntimeError extends Error {
  constructor(
    readonly code: BrowserRuntimeFailureCode,
    message: string,
    readonly cause?: unknown,
    /** Present for executor-owned deadline exhaustion; never inferred from another provider's error. */
    readonly scope?: BrowserDeadlineScope,
    /** Installed Guard failures, diagnostics only; never admission authority. */
    readonly networkFailures?: BrowserReadNetworkObservation[],
  ) {
    super(message);
    this.name = "BrowserRuntimeError";
  }
}

const openFailureReasons = ["CF_429", "CF_401", "CF_403", "CF_HTTP_ERROR", "CONNECT_TIMEOUT", "UNKNOWN",
  "WORKER_INIT_TIMEOUT", "WORKER_INIT_FAILED", "WS_DISCONNECTED", "CONTEXT_INIT_FAILED", "CONTEXT_INIT_TIMEOUT", "PAGE_INIT_FAILED", "PAGE_INIT_TIMEOUT"] as const;
export type BrowserOpenFailureReason = typeof openFailureReasons[number];
export type BrowserOpenFailure = { engine: BrowserEngine; reason: BrowserOpenFailureReason };

export function checkedBrowserOpenFailure(value: unknown): BrowserOpenFailure | undefined {
  if (!value || typeof value !== "object" || !("engine" in value) || !("reason" in value)) return;
  const { engine, reason } = value;
  if ((engine !== "CHROMIUM" && engine !== "KITESURF") || !openFailureReasons.some(code => code === reason)) return;
  return { engine, reason: reason as BrowserOpenFailureReason };
}

export class BrowserSessionOpenError extends BrowserRuntimeError {
  constructor(readonly openFailure: BrowserOpenFailure, code: BrowserRuntimeFailureCode = "BROWSER_RUNTIME_FAILED") {
    super(code, "Remote browser initialization failed");
  }
}

export function classifyBrowserOpenFailure(error: unknown, phase: "CONNECT" | "CONTEXT_INIT" | "PAGE_INIT"): BrowserOpenFailureReason {
  const { message, name } = errorFields(error);
  const text = typeof message === "string" ? message.split(/\r?\n/, 1)[0] ?? "" : "";
  const status = text.match(/(?:unexpected server response|status code|HTTP(?:\/[\d.]+)?|WebSocket error: wss?:\/\/\S+)[\s:]+([45]\d\d)\b/i)?.[1];
  if (status === "401" || status === "403" || status === "429") return `CF_${status}`;
  if (status) return "CF_HTTP_ERROR";
  if (name === "TimeoutError" || /tim(?:e|ed)\s*out|timeout/i.test(text)) return `${phase}_TIMEOUT`;
  if (/socket hang up|websocket error|disconnected|ECONNRESET|closed/i.test(text)) return "WS_DISCONNECTED";
  return phase === "CONNECT" ? "UNKNOWN" : `${phase}_FAILED`;
}
