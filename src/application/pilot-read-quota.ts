import { AsyncLocalStorage } from "node:async_hooks";
import { checkedBrowserOpenFailure, type BrowserOpenFailureReason } from "../infrastructure/browser/browser-runtime-errors.js";
import type { BrowserEngine } from "../infrastructure/browser/browser-runtime.js";
import type { RestaurantFailureCode } from "../domains/restaurant/failure-codes.js";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import type { ModelInvocationRecord } from "../core/model/contracts.js";
import { isBrowserSubmitStage } from "../infrastructure/browser/browser-runtime-errors.js";
import type { BrowserExecutionDiagnostic, BrowserTimedOperation } from "../infrastructure/browser/browser-task-executor.js";
import type { BrowserRuntime, BrowserSession } from "../infrastructure/browser/browser-runtime.js";
import type { PostgresPilotStore, ReadDenial, ReadStage, PilotProperties } from "../infrastructure/postgres/postgres-pilot-store.js";
import { WorkspaceRequestError } from "./workspace-request-error.js";

const errors: Record<ReadDenial, [number, string]> = {
  DAILY_QUOTA: [429, "You have used today's 10 queries. Your quota resets at midnight in Tokyo."],
  GLOBAL_DAILY_QUOTA: [429, "Today's beta capacity is full. Quota resets at midnight in Tokyo."],
  CONCURRENT_QUOTA: [429, "You already have five reads in progress."],
  REQUEST_ALREADY_ACCEPTED: [409, "This read request has already been accepted."],
  ACCOUNT_DISABLED: [401, "Your session is unavailable."],
};

type ReadPhase = "UNDERSTANDING" | "FINDING" | "CHECKING" | "ABOUT";
type DurationStats = { count: number; totalMs: number; maxMs: number };
type BrowserOps = Partial<Record<BrowserTimedOperation, DurationStats & { failed: number }>> & {
  SESSION_OPEN_FAILURES?: Partial<Record<BrowserEngine, Partial<Record<BrowserOpenFailureReason, number>>>>;
  ASYNC_WAIT?: DurationStats & { unsettled: number };
  REJECTED?: Record<string, number>;
  POST_CLICK_STAGE?: Record<string, number>;
  METHOD_INCOMPLETE?: Record<string, number>;
  POST_ACTION_VERIFIED?: Record<string, number>;
};

// Diagnostic details can contain page text or model data. Only fixed labels
// reach analytics, with a single overflow bucket per event.
const detailLabels: Record<"REJECTED" | "METHOD_INCOMPLETE" | "POST_ACTION_VERIFIED", readonly string[]> = {
  REJECTED: [
    "ACTION_OBSTRUCTED", "ACTION_POST_CLICK_TIMEOUT", "ACTION_NOT_VISIBLE", "ACTION_NOT_ENABLED",
    "ACTION_NOT_STABLE", "ACTION_DETACHED", "ACTION_OUTSIDE_VIEWPORT", "ACTION_TIMEOUT",
    "AUTHORITATIVE_INPUT_PRESENT", "COMPLETION_RESULT_BUSY", "MODEL_WIRE_REJECTED", "STALE_OR_UNKNOWN_TARGET_REF",
  ],
  METHOD_INCOMPLETE: [
    "ACTION_OBSTRUCTION_RECOVERED", "ACTION_OBSTRUCTION_RECOVERY_FAILED", "ADVANCE_CONTROL_UNAVAILABLE",
    "ADVANCE_GROUP_DISAPPEARED", "ADVANCE_NAVIGATION_OR_SUBMISSION", "ADVANCE_NO_PROGRESS", "ADVANCE_OPERATION_BUDGET",
    "ADVANCE_STEP_LIMIT", "ADVANCE_TARGET_FOUND", "ASYNC_RESULT_NOT_READY", "CALENDAR_MONTH_UNCHANGED",
    "COMPLETE_PREDICATE_UNSATISFIED", "DATE_NOT_SELECTABLE", "NO_PROGRESS", "NO_PROGRESS_COMPLETE_REQUEST",
    "NO_PROGRESS_REJECTED_ACTION", "OPTION_VALUE_NOT_CONFIRMED", "PARTY_SIZE_NOT_CONFIRMED",
    "PARTY_SIZE_NOT_SELECTABLE", "PUBLIC_QUERY_RESULT_NOT_READY",
  ],
  POST_ACTION_VERIFIED: [
    "ASYNC_RESULT_NOT_READY_AFTER_MODEL_ACTION", "BOUND_RESULT_COMPLETE", "BOUND_RESULT_STABLE", "CALENDAR_MONTH_UNCHANGED",
    "NEW_OBSERVATION_AFTER_MODEL_ACTION", "OBSERVED_CHANGE_AFTER_MODEL_ACTION", "OPTION_VALUE_NOT_CONFIRMED",
    "PARTY_SIZE_CONFIRMED", "PARTY_SIZE_NOT_CONFIRMED",
  ],
};

type Reading = {
  uid: string; rootTaskId: string; stage: ReadStage; ready: boolean; retained: boolean;
  editReadRunId?: string; returnedFailure?: string;
  started: number; firstCardMs?: number; batchPresentedMs?: number;
  phaseStarted: number; phase: ReadPhase; phaseMs: Partial<Record<ReadPhase,number>>;
  browserSessionMs: number; openSessions: Set<number>; sourceHealth: Map<string,PilotProperties>;
  browserOps: BrowserOps | undefined;
  finish: (failure?: string, summary?: PilotProperties) => Promise<void>; stopped: () => void;
};
export type ReadLog = { event: "READ_STARTED" | "READ_FINISHED" | "READ_QUOTA_DENIED" | "READ_ACCOUNTING_FAILED" | "READ_EXECUTION_FAILED"; stage: ReadStage; durationMs?: number; code?: string; reasonCode?: RestaurantFailureCode };

export class PilotReadQuota {
  private readonly context = new AsyncLocalStorage<Reading>();

  constructor(private readonly store: PostgresPilotStore, private readonly now: () => Date,
    private readonly log: (event: ReadLog) => void = () => {}) {}

  async run<T>(uid: string, rootTaskId: string, requestId: string, stage: ReadStage, work: () => Promise<T>, summarize?: (value: T) => PilotProperties | undefined): Promise<T> {
    const key = createHash("sha256").update(JSON.stringify([rootTaskId, requestId])).digest("hex");
    const startedAt = this.now();
    const denial = await this.store.admitRead(uid,key,stage,startedAt);
    if (denial) {
      this.log({ event:"READ_QUOTA_DENIED",stage,code:denial });
      const [status,message] = errors[denial];
      throw new WorkspaceRequestError(status,denial,message);
    }
    this.log({ event:"READ_STARTED",stage });
    const started = performance.now();
    const read: Reading = {
      uid, rootTaskId, stage, ready:stage !== "SEARCH", retained:false, started, phaseStarted:started,
      phase:stage === "QUESTION" ? "ABOUT" : stage === "REFRESH" ? "CHECKING" : "UNDERSTANDING", phaseMs:{}, browserSessionMs:0,
      openSessions:new Set(),sourceHealth:new Map(),browserOps:{},
      finish: async (failure, summary) => {
        const end = performance.now();
        const durationMs = Math.round(end-started);
        const now = this.now();
        const phaseMs = {...read.phaseMs};
        phaseMs[read.phase] = (phaseMs[read.phase] ?? 0) + Math.round(end-read.phaseStarted);
        const browserSessionMs = read.browserSessionMs + [...read.openSessions].reduce((sum,time)=>sum+end-time,0);
        const browserOps = read.browserOps;
        read.browserOps = undefined;
        const firstCardMs = read.firstCardMs;
        try {
          const props: PilotProperties = {
            goal:stage,phaseMs,browserSessionMs:Math.round(browserSessionMs),
            ...(firstCardMs !== undefined ? {firstCardMs} : {}),
            ...(read.batchPresentedMs !== undefined ? {batchPresentedMs:read.batchPresentedMs} : {}),...summary,
            ...(browserOps && Object.keys(browserOps).length > 0 ? {browserOps} : {}),
          };
          if (stage === "QUESTION") props.goal = stage;
          await this.store.finishRead(uid,key,stage,now,durationMs,failure ?? null,async () =>
            read.ready ? {caseId:rootTaskId,props} : {props});
          this.log({ event:"READ_FINISHED",stage,durationMs,...(failure ? {code:failure} : {}) });
        } catch {
          this.log({ event:"READ_ACCOUNTING_FAILED",stage,code:"READ_ACCOUNTING_FAILED" });
        }
        if (read.ready) for (const props of read.sourceHealth.values()) {
          this.store.report(() => this.store.recordEvent({uid,caseId:rootTaskId,type:"SOURCE_READ_HEALTH",now,props}));
        }
      },
      stopped: () => {
        if (!read.ready) return;
        this.store.report(() => this.store.recordEvent({uid,caseId:rootTaskId,type:"READ_STOPPED_BY_USER",now:this.now(),
          props:{waited_ms:Math.round(performance.now()-started),stage:read.phase}}));
      },
    };
    let failure: string | undefined;
    let summary: PilotProperties | undefined;
    try {
      const result = await this.context.run(read,work);
      if (!read.retained && read.ready) {
        try { summary = summarize?.(result); } catch { /* Accounting does not change the result. */ }
      }
      return result;
    } catch (error) {
      failure = "READ_REQUEST_FAILED";
      throw error;
    } finally {
      if (!read.retained) await read.finish(failure ?? read.returnedFailure,summary);
    }
  }

  rootPersisted(): void {
    const read = this.context.getStore();
    if (read) read.ready = true;
  }

  phase(rootTaskId: string, phase: ReadPhase | undefined): void {
    const read = this.context.getStore();
    if (!read || read.rootTaskId !== rootTaskId || !phase || phase === read.phase || read.phase === "ABOUT") return;
    const now = performance.now();
    read.phaseMs[read.phase] = (read.phaseMs[read.phase] ?? 0) + Math.round(now-read.phaseStarted);
    read.phase = phase;
    read.phaseStarted = now;
  }

  bindEditInvestigation(rootTaskId: string, readRunId: string): void {
    const read = this.context.getStore();
    if (read?.rootTaskId === rootTaskId && read.stage === "EDIT") read.editReadRunId = readRunId;
  }

  noteReturnedFailure(rootTaskId: string, code: string | undefined): void {
    const read = this.context.getStore();
    if (read?.rootTaskId === rootTaskId && code !== undefined) read.returnedFailure = code;
  }

  private presentationRead(rootTaskId: string, readRunId?: string): Reading | undefined {
    const read = this.context.getStore();
    if (!read || read.rootTaskId !== rootTaskId || read.phase === "ABOUT") return undefined;
    if (read.stage === "EDIT" && (!read.editReadRunId || read.editReadRunId !== readRunId)) return undefined;
    return read;
  }

  markFirstCard(rootTaskId: string, readRunId?: string): void {
    const read = this.presentationRead(rootTaskId, readRunId);
    if (read && read.firstCardMs === undefined) read.firstCardMs = Math.round(performance.now() - read.started);
  }

  markBatchPresented(rootTaskId: string, readRunId?: string): void {
    const read = this.presentationRead(rootTaskId, readRunId);
    if (read && read.batchPresentedMs === undefined) read.batchPresentedMs = Math.round(performance.now() - read.started);
  }

  stopObserver(): (() => void) | undefined {
    return this.context.getStore()?.stopped;
  }

  observeModel(record: ModelInvocationRecord): void {
    const read = this.context.getStore();
    if (!read?.ready) return;
    const now = this.now();
    this.store.report(() => this.store.recordInvocation(read.uid,read.rootTaskId,record,now));
  }

  observeUnexpectedFailure(reasonCode: RestaurantFailureCode): void {
    const read = this.context.getStore();
    if (read) this.log({ event: "READ_EXECUTION_FAILED", stage: read.stage, reasonCode });
  }

  observeSource(event: BrowserExecutionDiagnostic): void {
    const read = this.context.getStore();
    if (read?.browserOps) observeBrowserOps(read.browserOps, event);
    if (!read?.ready) return;
    const openFailure = event.event === "SESSION_OPEN_FAILED" ? checkedBrowserOpenFailure(event.openFailure) : undefined;
    const failure = event.lifecycle.failureCode;
    if (!failure && event.event !== "PROVIDER_FINISHED") return;
    const source = sourceLabel(event.source);
    const stage = event.event === "SOURCE_QUEUE_FAILED" ? "SOURCE_QUEUE"
      : event.event === "SESSION_OPEN_CANCELLED" ? "SESSION_OPEN_CANCELLED"
      : event.event === "SESSION_OPEN_FAILED" ? "SESSION_OPEN" : undefined;
    const key = [source,event.stage,event.lifecycle.outcome,failure ?? "",stage,openFailure?.engine,openFailure?.reason].join(":");
    const prior = read.sourceHealth.get(key);
    read.sourceHealth.set(key,{
      source,stage:event.stage,outcome:event.lifecycle.outcome,failure_code:failure ?? null,
      ...(stage ? { browser_operation: stage } : {}),
      ...(openFailure ? { browser_engine: openFailure.engine, session_open_reason: openFailure.reason } : {}),
      is_429:failure === "RATE_LIMITED" || openFailure?.reason === "CF_429",
      is_403_or_challenge:failure === "BOT_CHALLENGE" || openFailure?.reason === "CF_403",
      elapsed_ms:Math.round(event.operationTiming?.durationMs ?? event.lifecycle.providerElapsedMs),count:Number(prior?.count ?? 0)+1,
    });
  }

  measureBrowser(runtime: BrowserRuntime): BrowserRuntime {
    return {
      ...(runtime.readNetworkBoundaryCapability ? {readNetworkBoundaryCapability:runtime.readNetworkBoundaryCapability} : {}),
      openSession:async input => {
        const read = this.context.getStore();
        if (!read) return runtime.openSession(input);
        const session = await runtime.openSession({...input,onResponseHeaders: response => {
          input.onResponseHeaders?.(response);
          if (response.status !== 403 && response.status !== 429) return;
          const source = sourceLabel(URL.parse(response.url)?.hostname ?? "");
          if (source === "OTHER") return;
          const key = source+":"+read.phase+":"+response.status;
          const prior = read.sourceHealth.get(key);
          read.sourceHealth.set(key,{source,stage:read.phase,outcome:"FAILED",
            failure_code:response.status === 429 ? "RATE_LIMITED" : "HTTP_403",
            is_429:response.status === 429,is_403_or_challenge:response.status === 403,
            elapsed_ms:Math.round(performance.now()-read.phaseStarted),count:Number(prior?.count ?? 0)+1});
        }});
        const opened = performance.now();
        read.openSessions.add(opened);
        const close = async () => {
          if (read.openSessions.delete(opened)) read.browserSessionMs += performance.now()-opened;
          return session.close();
        };
        return new Proxy<BrowserSession>(session,{get(target,property) {
          if (property === "close") return close;
          const value = Reflect.get(target,property);
          return typeof value === "function" ? value.bind(target) : value;
        }});
      },
    };
  }

  /** Transfer the lease to the existing background read, including its settlement. */
  retain(): Reading["finish"] | undefined {
    const read = this.context.getStore();
    if (!read) return;
    read.retained = true;
    return read.finish;
  }
}

function observeBrowserOps(ops: BrowserOps, event: BrowserExecutionDiagnostic): void {
  const openFailure = event.event === "SESSION_OPEN_FAILED" ? checkedBrowserOpenFailure(event.openFailure) : undefined;
  if (openFailure) {
    const engines = ops.SESSION_OPEN_FAILURES ??= {};
    const counts = engines[openFailure.engine] ??= {};
    counts[openFailure.reason] = (counts[openFailure.reason] ?? 0) + 1;
  }
  const timing = event.operationTiming;
  if (timing) {
    const stats = ops[timing.name] ??= { count: 0, totalMs: 0, maxMs: 0, failed: 0 };
    addDuration(stats, timing.durationMs);
    if (event.event === "OPERATION_FAILED" || event.event === "SESSION_OPEN_FAILED" || event.event === "SOURCE_QUEUE_FAILED") stats.failed++;
    if (timing.name === "SUBMIT_PUBLIC_QUERY" && event.submitStage !== undefined
      && (event.event === "OPERATION_FINISHED" || event.event === "OPERATION_FAILED")) {
      const label = isBrowserSubmitStage(event.submitStage) ? event.submitStage : "OTHER";
      const counts = ops.POST_CLICK_STAGE ??= {};
      counts[label] = (counts[label] ?? 0) + 1;
    }
  } else if (event.event === "ASYNC_WAIT") {
    const ms = event.waitMs;
    if (ms === undefined || !Number.isFinite(ms) || ms < 0) return;
    const stats = ops.ASYNC_WAIT ??= { count: 0, totalMs: 0, maxMs: 0, unsettled: 0 };
    addDuration(stats, Math.round(ms));
    if (event.detail === "PAGE_STILL_LOADING_WITHIN_BOUND") stats.unsettled++;
  } else if (event.event === "REJECTED" || event.event === "METHOD_INCOMPLETE" || event.event === "POST_ACTION_VERIFIED") {
    const known = event.detail?.split(":", 1)[0];
    const label = known && detailLabels[event.event].includes(known) ? known : "OTHER";
    const counts = ops[event.event] ??= {};
    counts[label] = (counts[label] ?? 0) + 1;
  }
}

function addDuration(stats: DurationStats, ms: number): void {
  stats.count++;
  stats.totalMs += ms;
  stats.maxMs = Math.max(stats.maxMs, ms);
}

function sourceLabel(value: string): string {
  if (value === "DIRECTORY") return "TABELOG";
  if (value === "VENUE_SEARCH") return "TABLECHECK";
  if (value === "WEBSITE") return "WEBSITE";
  if (/(^|\.)(tabelog)(\.com)?$/i.test(value)) return "TABELOG";
  if (/(^|\.)(tablecheck)(\.(?:com|net))?$/i.test(value)) return "TABLECHECK";
  if (/^google(?:[_-][a-z]+)*$/i.test(value) || /(^|\.)google(?:apis)?\.com$/i.test(value)) return "GOOGLE";
  return "OTHER";
}
