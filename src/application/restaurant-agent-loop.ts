import { isDeviceNearbyArea } from "../core/location/nearby.js";
import { restaurantDiscoveryMissingFields } from "../domains/restaurant/intent-state.js";
import { restaurantIntentPatchHasChanges } from "../domains/restaurant/semantic-compiler.js";
import { StaleTaskVersionError } from "../core/task-runtime/errors.js";
import type { RestaurantPageAnswer } from "../domains/restaurant/page-question.js";
import type { RestaurantAgentAction } from "../domains/restaurant/agent-action.js";
import { RESTAURANT_READ_CONCLUSION_RESERVE_MS, RESTAURANT_READ_FINALIZE_ALLOWANCE_MS } from "../domains/restaurant/read-time-reserve.js";
import { orderAvailabilityCandidates } from "../domains/restaurant/candidate-read-priority.js";
import { restaurantFailureCode } from "../domains/restaurant/failure-codes.js";
import { restaurantReadBudgetExhausted } from "../domains/restaurant/action-validator.js";
import { createHash, randomUUID } from "node:crypto";

import type {
  DispatchResult,
  EventEnvelope,
  IdFactory,
  RuntimeClock,
  TaskSnapshot,
} from "../core/task-runtime/contracts.js";
import type { RestaurantAgentDecisionInput, RestaurantAgentDecisionResult, RestaurantAgentDecisionPort } from "../domains/restaurant/agent-decision.js";
import {
  projectRestaurantAgentContext,
  type RestaurantAgentContext,
} from "../domains/restaurant/agent-context.js";
import { defaultBatchDeliveryCandidateIds, defaultBatchHasOnlyNameResolutionRemaining, exhaustedDefaultBatchCandidateIds, validateRestaurantAction } from "../domains/restaurant/action-validator.js";
import { assessRestaurantRead, canSettlePageQuestion, nextAuthorizedRestaurantArea, restaurantInvestigationReadRunId, restaurantPresentableCandidateIds } from "../domains/restaurant/read-assessment.js";
import { restaurantReadStopIsSystem } from "../domains/restaurant/read-loop-termination.js";
import type {
  RestaurantAgentLoopTermination,
  RestaurantCommand,
  RestaurantEvent,
  RestaurantOutcome,
  RestaurantTaskState,
} from "../domains/restaurant/contracts.js";
import { RESTAURANT_AGENT_CAPABILITIES } from "../domains/restaurant/restaurant-capabilities.js";
import type {
  RestaurantAgentTrajectoryCausalRefs,
  RestaurantAgentTrajectoryStep,
  RestaurantAgentTrajectoryStore,
} from "../infrastructure/postgres/restaurant-agent-trajectory-store.js";
import { RestaurantExecutionRouter } from "./restaurant-execution-router.js";
import { userBookingCandidate, type UserBookingSelectionRequest } from "./restaurant-user-booking-selection.js";

function firstVisitRecheckCandidateIds(state: RestaurantTaskState, now: string): string[] {
  if (!state.reusingVisitCandidates || state.intentDraft?.target?.goal !== "AVAILABILITY" || Object.keys(state.availabilityChecks).length) return [];
  const checkable = assessRestaurantRead(state, now).checkableCandidateIds;
  const priority = state.reusingVisitPriorityCandidateIds?.filter(id=>checkable.includes(id)) ?? [];
  return (priority.length ? priority : orderAvailabilityCandidates(state, checkable, now)).slice(0, 2);
}

function determinedReadConclusion(state: RestaurantTaskState, context: RestaurantAgentContext): RestaurantAgentAction | undefined {
  const draft = state.intentDraft;
  const missing = restaurantDiscoveryMissingFields(draft);
  const area = draft?.area;
  const deviceNearby = isDeviceNearbyArea(area?.query);
  if (deviceNearby && !area?.coordinates) {
    return { type: "ASK_USER", relatedFields: ["area"], question: "Use your current location, or type a station, address, or district." };
  }
  if (area?.unresolvedLandmark && !deviceNearby) {
    return { type: "ASK_USER", relatedFields: ["area"], question: "What's the name or address of that place, or its nearest station?" };
  }
  if (draft?.target?.goal === "AVAILABILITY" && !draft.target.independentFactRequest && (draft.target.selectionScope === "OPEN_ENDED" || draft.target.requireCompleteVisit) && missing.some(field => field !== "area")) {
    return { type: "ASK_USER", relatedFields: missing, question: missing.length === 1 && missing[0] === "partySize"
      ? "How many guests?" : "What " + missing.map(field => ({ area: "area", date: "date", timeWindow: "time", partySize: "party size" })[field]).join(", ") + " should I use?" };
  }
  const legal = context.legalActions;
  const canContinue = legal.answerPageQuestion || legal.search || legal.investigateCandidateFacts.length || legal.checkAvailability.length;
  if (!canContinue && !legal.presentResults.length && legal.endRead) return { type: "END_READ" };
  const count = context.resultBatchTarget?.candidateCount;
  if (!count || !legal.presentResults.length || legal.presentResults.length > count) return undefined;
  // A qualified short batch is an option while a recommendation can still be enriched.
  if (draft?.target?.goal === "RECOMMENDATION" && legal.investigateCandidateFacts.length) return undefined;
  const readyShortBatch = exhaustedDefaultBatchCandidateIds(state, context.now);
  if (!readyShortBatch.length && (legal.checkAvailability.length || legal.investigateCandidateFacts.length || legal.answerPageQuestion)) return undefined;
  const action = { type: "PRESENT_RESULTS" as const, candidateIds: legal.presentResults };
  if (validateRestaurantAction(state, action, context.now).status === "ALLOWED") return action;
  return undefined;
}

export interface RestaurantAgentLoopRuntime {
  listEvents(taskId: string): Promise<readonly EventEnvelope<RestaurantEvent>[]>;
  snapshot(taskId: string): Promise<TaskSnapshot<RestaurantTaskState, RestaurantOutcome>>;
  dispatch(
    envelope: EventEnvelope<RestaurantEvent>,
    expectedVersion?: number,
  ): Promise<DispatchResult<RestaurantTaskState, RestaurantCommand, RestaurantOutcome>>;
}

export interface RestaurantAgentLoopOptions {
  maxSteps: number;
  maxRejectedActions: number;
  timeoutMs: number;
  /** Trusted caller's active whole-run budget; shared by all model purposes. */
  remainingModelCalls?: (taskId: string) => number | undefined;
  /** Observes persisted transitions for a user-visible owner; it cannot change Agent state. */
  onStateUpdated?: (taskId: string) => Promise<void> | void;
  onReadStage?: (taskId: string, stage: "FINDING" | "CHECKING") => Promise<void> | void;
}

export type RestaurantAgentLoopResult =
  | { status: "WAITING_USER"; steps: number }
  | { status: "TERMINAL"; steps: number }
  | { status: "TIMEOUT"; steps: number }
  | { status: "STEP_LIMIT"; steps: number }
  | { status: "REJECTION_LIMIT"; steps: number }
  | { status: "NO_PROGRESS"; steps: number }
  | { status: "MODEL_FAILURE"; steps: number }
  | { status: "EXECUTION_FAILURE"; steps: number }
  | { status: "CANCELLED"; steps: number };

type TrajectoryBase = Pick<
  RestaurantAgentTrajectoryStep,
  "id" | "taskId" | "stepNumber" | "occurredAt" | "stateVersionBefore" | "stateHashBefore" | "causalRefs" | "capabilities" | "contextSchemaVersion" | "decisionContext"
>;

function stateHash(state: RestaurantTaskState): string {
  return createHash("sha256").update(JSON.stringify(state)).digest("hex");
}

function waitingForUser(state: RestaurantTaskState): boolean {
  return state.phase === "AWAITING_AUTHORIZATION" ||
    (state.phase === "NEEDS_INPUT" && (state.pendingUserQuestion !== undefined || state.semanticConflict !== undefined));
}

function terminal(state: RestaurantTaskState): boolean {
  return state.phase === "BOOKED_VERIFIED" || state.phase === "PRESENT_RESULTS" || state.phase === "NO_VERIFIED_RESULT" || state.phase === "OUTCOME_UNKNOWN" || state.phase === "FAILED";
}

function cancellationReason(signal: AbortSignal): string {
  return signal.reason instanceof Error && signal.reason.message
    ? signal.reason.message
    : "The user cancelled this read-only investigation.";
}

function isRunDeadline(signal: AbortSignal): boolean {
  return !!signal.reason && typeof signal.reason === "object" && "code" in signal.reason
    && signal.reason.code === "RUN_DEADLINE_EXCEEDED";
}

/**
 * A failed location lookup, failed network read or spent provider budget
 * cannot establish nearby candidates by repeating the unchanged search.
 * Stop before asking the model to improvise repeated searches.
 */
function noExecutableDiscoveryPath(state: RestaurantTaskState, now: string): boolean {
  if (state.failure?.code === "GOOGLE_LOCATION_OUTSIDE_JAPAN" && state.candidates.length === 0) return true;
  if (state.failure?.code === "GOOGLE_LOCATION_UNRESOLVED" && state.candidates.length === 0) return true;
  if (state.failure?.code === "GOOGLE_NETWORK_FAILED" && state.candidates.length === 0) return true;
  if (state.sourceReadState?.googlePlacesSearchBudget !== "EXHAUSTED") return false;
  if (state.candidates.length === 0) return true;
  // Google exhaustion does not decide whether the task can progress.  A
  // candidate may already be displayable, or it may still have a lawful fact
  // or availability observation. Ask the same invariant guard used by
  // routed actions rather than inferring exhaustion from historical checks.
  if (state.factRefreshRequestedCandidateIds?.length) return false;
  const assessment = assessRestaurantRead(state, now);
  if (assessment.presentation.some((item) => item.eligible) || /^(MODEL_CALL_RESERVE|READ_TIME_RESERVE|IMMEDIATE_SOURCES_CLOSED)/.test(assessment.endReadReason ?? "")) return false;
  return state.candidates.every((candidate) => {
    const candidateIds = [candidate.restaurant.id];
    return validateRestaurantAction(state, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds }, now).status !== "ALLOWED"
      && validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds }, now).status !== "ALLOWED";
  });
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function causalRefsForState(state: RestaurantTaskState): RestaurantAgentTrajectoryCausalRefs {
  return {
    eventIds: [],
    commandIds: [],
    attemptIds: state.activeAttemptId ? [state.activeAttemptId] : [],
    evidenceIds: state.evidence ? [state.evidence.evidenceId] : [],
  };
}

function mergeCausalRefs(
  left: RestaurantAgentTrajectoryCausalRefs,
  right: RestaurantAgentTrajectoryCausalRefs,
): RestaurantAgentTrajectoryCausalRefs {
  return {
    eventIds: unique([...left.eventIds, ...right.eventIds]),
    commandIds: unique([...left.commandIds, ...right.commandIds]),
    attemptIds: unique([...left.attemptIds, ...right.attemptIds]),
    evidenceIds: unique([...left.evidenceIds, ...right.evidenceIds]),
  };
}

/** Bounded coordinator: only this layer turns an Agent proposal into a validated routed action. */
export class RestaurantAgentLoopCoordinator {
  private readonly maxSteps: number;
  private readonly maxRejectedActions: number;
  private readonly timeoutMs: number;
  private readonly createId: IdFactory;
  private readonly onStateUpdated: ((taskId: string) => Promise<void> | void) | undefined;
  private readonly remainingModelCalls: RestaurantAgentLoopOptions["remainingModelCalls"];
  private readonly onReadStage: RestaurantAgentLoopOptions["onReadStage"];

  constructor(
    private readonly runtime: RestaurantAgentLoopRuntime,
    private readonly decision: RestaurantAgentDecisionPort,
    private readonly router: RestaurantExecutionRouter,
    private readonly trajectories: RestaurantAgentTrajectoryStore,
    private readonly clock: RuntimeClock,
    options: RestaurantAgentLoopOptions,
    createId: IdFactory = (prefix) => `${prefix}:${randomUUID()}`,
  ) {
    this.maxSteps = options.maxSteps;
    this.maxRejectedActions = options.maxRejectedActions;
    this.timeoutMs = options.timeoutMs;
    this.createId = createId;
    this.onStateUpdated = options.onStateUpdated;
    this.onReadStage = options.onReadStage;
    this.remainingModelCalls = options.remainingModelCalls;
  }

  async run(taskId: string, signal?: AbortSignal, readDeadlineAt?: Date, userSelection?: UserBookingSelectionRequest): Promise<RestaurantAgentLoopResult> {
    const initial = await this.runtime.snapshot(taskId);
    if (initial.domainState.pageQuestion && !initial.domainState.pageQuestion.result) return this.runPageQuestion(initial, signal, readDeadlineAt);
    return this.withReadRun(() => this.runWithinReadBudget(initial, signal, readDeadlineAt, userSelection), taskId, signal);
  }

  withReadRun<T>(read: () => Promise<T>, taskId?: string, signal?: AbortSignal): Promise<T> { return this.router.withReadRun(read, taskId, signal); }

  /** One ordinary validated action for a code-bound displayed-outlet question. */
  private async runPageQuestion(initial: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>, parentSignal?: AbortSignal, readDeadlineAt?: Date): Promise<RestaurantAgentLoopResult> {
    const q = initial.domainState.pageQuestion!;
    const deadline = new Date(Math.min(Date.parse(q.deadlineAt), readDeadlineAt?.valueOf() ?? Infinity));
    const controller = new AbortController();
    const abort = () => controller.abort(parentSignal?.reason);
    if (parentSignal?.aborted) abort(); else parentSignal?.addEventListener("abort", abort, {once:true});
    const timer = setTimeout(() => controller.abort(Object.assign(new Error("Question deadline reached"), {code:"RUN_DEADLINE_EXCEEDED"})), Math.max(0, deadline.valueOf() - this.clock.now().valueOf()));
    const previous = await (this.trajectories.listRecentSummaries?.(initial.id, 1) ?? this.trajectories.list(initial.id));
    const context = projectRestaurantAgentContext(initial.domainState, this.clock.now().toISOString());
    const legal = context.legalActions;
    const soleQuestionAction = legal.answerPageQuestion && !legal.search && !legal.endRead
      && !legal.investigateCandidateFacts.length && !legal.checkAvailability.length && !legal.presentResults.length;
    const base = this.base(initial.id, previous.reduce((max,step)=>Math.max(max,step.stepNumber),0) + 1, initial, context);
    const action: RestaurantAgentAction = {type:"ANSWER_PAGE_QUESTION"};
    let validation: ReturnType<typeof validateRestaurantAction> | undefined;
    let result: RestaurantPageAnswer = {status:"UNVERIFIED",candidateId:q.candidateId,reason:"ACTION_REJECTED",checkedPages:[]};
    try {
      if (controller.signal.aborted || deadline.valueOf() <= this.clock.now().valueOf()) throw controller.signal.reason ?? Object.assign(new Error("Question deadline expired"), {code:"RUN_DEADLINE_EXCEEDED"});
      const current = await this.runtime.snapshot(initial.id);
      const readRunId = restaurantInvestigationReadRunId(current.domainState, current.runId);
      if (!canSettlePageQuestion(current.domainState, q, readRunId)) return {status:"CANCELLED",steps:1};
      if (soleQuestionAction) {
        validation = validateRestaurantAction(current.domainState,action,this.clock.now().toISOString(),{},readRunId);
        if (validation.status === "REJECTED" && (validation.code === "READ_BUDGET_EXHAUSTED" || validation.code === "READ_TIME_RESERVED")) result = {...result,reason:"BUDGET_EXHAUSTED"};
        if (validation.status === "ALLOWED") {
          const execution = await this.router.execute(action,current.domainState,this.clock.now().toISOString(),readRunId,controller.signal);
          if (execution.event?.type === "PAGE_QUESTION_COMPLETED") result = execution.event.result;
        }
      }
      if (this.clock.now().valueOf() >= deadline.valueOf()) controller.abort(Object.assign(new Error("Question deadline expired"), {code:"RUN_DEADLINE_EXCEEDED"}));
    } catch (error) {
      const code = error && typeof error === "object" && "code" in error ? error.code : undefined;
      result = {status:"UNVERIFIED",candidateId:q.candidateId,checkedPages:[],reason:controller.signal.aborted
        ? (isRunDeadline(controller.signal) ? "BUDGET_EXHAUSTED" : "CANCELLED")
        : code === "RUN_DEADLINE_EXCEEDED" || code === "MODEL_CALL_BUDGET_EXHAUSTED" ? "BUDGET_EXHAUSTED" : "SOURCE_READ_FAILED"};
    } finally {
      clearTimeout(timer); parentSignal?.removeEventListener("abort",abort);
    }
    if (controller.signal.aborted) result = {status:"UNVERIFIED",candidateId:q.candidateId,checkedPages:[],reason:isRunDeadline(controller.signal)?"BUDGET_EXHAUSTED":"CANCELLED"};
    const current = await this.runtime.snapshot(initial.id);
    if (!canSettlePageQuestion(current.domainState, q, restaurantInvestigationReadRunId(current.domainState, current.runId))) return {status:"CANCELLED",steps:1};
    const after = await this.dispatch(current,{type:"PAGE_QUESTION_COMPLETED",requestId:q.requestId,readRunId:q.readRunId,result},"SYSTEM");
    await this.trajectories.append({...base,agentAction:action,decisionSummary:"Explicit card question: sole legal action selected by code; no Agent model call.",
      ...(validation ? {actionValidation:validation} : {}),stateVersionAfter:after.snapshot.version,stateHashAfter:stateHash(after.snapshot.domainState),
      causalRefs:mergeCausalRefs(base.causalRefs,after.causalRefs),stepOutcome:"EXECUTED",observation:{type:"PAGE_QUESTION",detail:result.status,candidateIds:[q.candidateId]}});
    return {status:controller.signal.aborted?"CANCELLED":"TERMINAL",steps:1};
  }

  private async runWithinReadBudget(initial: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>, signal?: AbortSignal, readDeadlineAt?: Date, userSelection?: UserBookingSelectionRequest): Promise<RestaurantAgentLoopResult> {
    const taskId = initial.id;
    const priorSteps = await (this.trajectories.listRecentSummaries?.(taskId) ?? this.trajectories.list(taskId));
    let stepNumber = priorSteps.reduce((max,step)=>Math.max(max,step.stepNumber),0);
    let rejectedActions = 0;
    let lastRejection: { code: string; reason: string } | undefined;
    let lastRejectedAction: string | undefined;
    const startedAt = this.clock.now().valueOf();
    let deadlineAt = new Date(Math.min(startedAt + this.timeoutMs, readDeadlineAt?.valueOf() ?? Number.POSITIVE_INFINITY));
    const openDeliveryWindow = async (current: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>) => {
      const now = this.clock.now();
      const remainingMs = deadlineAt.valueOf() - now.valueOf();
      const remainingCalls = this.remainingModelCalls?.(taskId);
      const callReserve = remainingCalls !== undefined && Number.isSafeInteger(remainingCalls)
        && remainingCalls >= 0 && remainingCalls <= 4;
      const oldWindow = current.domainState.defaultBatchDeliveryWindow;
      if (current.domainState.phase === "SEARCHING" && remainingMs >= 0 && !current.domainState.readEndWindow) {
        const raw = projectRestaurantAgentContext(current.domainState, now.toISOString());
        const bounded = projectRestaurantAgentContext(current.domainState, now.toISOString(), { remainingAutomaticMs: remainingMs });
        const anyRead = bounded.legalActions.search || bounded.legalActions.investigateCandidateFacts.length > 0
          || bounded.legalActions.checkAvailability.length > 0;
        const blocked = raw.legalActions.search && !bounded.legalActions.search
          || raw.legalActions.investigateCandidateFacts.length > 0 && bounded.legalActions.investigateCandidateFacts.length === 0
          || raw.legalActions.checkAvailability.length > 0 && bounded.legalActions.checkAvailability.length === 0;
        if (remainingMs <= RESTAURANT_READ_CONCLUSION_RESERVE_MS || blocked && !anyRead) {
          return (await this.dispatch(current, {
            type: "READ_END_WINDOW_OPENED", reason: "DELIVERY_TIME", deadlineAt: deadlineAt.toISOString(),
          }, "SYSTEM", undefined, now.toISOString())).snapshot;
        }
      }
      const readEnd = current.domainState.readEndWindow;
      const deliveryDeadlineMs = Math.min(deadlineAt.valueOf(), now.valueOf() + 45_000, readEnd ? Date.parse(readEnd.deadlineAt) : Infinity);
      if ((callReserve || this.timeoutMs >= 90_000 && remainingMs <= 45_000
        || defaultBatchHasOnlyNameResolutionRemaining(current.domainState, now.toISOString()))
        && (!oldWindow || Date.parse(oldWindow.deadlineAt) < now.valueOf()) && deliveryDeadlineMs >= now.valueOf()
        && defaultBatchDeliveryCandidateIds(current.domainState, now.toISOString()).length > 0) {
        return (await this.dispatch(current, {
          type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt: new Date(deliveryDeadlineMs).toISOString(),
        }, "SYSTEM", undefined, now.toISOString())).snapshot;
      }
      if (callReserve && remainingMs >= 0 && current.domainState.phase === "SEARCHING"
        && restaurantPresentableCandidateIds(current.domainState, now.toISOString()).length === 0
        && (!current.domainState.readEndWindow || Date.parse(current.domainState.readEndWindow.deadlineAt) < now.valueOf())) {
        return (await this.dispatch(current, { type: "READ_END_WINDOW_OPENED", reason: "MODEL_CALL", deadlineAt: new Date(Math.min(deadlineAt.valueOf(), now.valueOf() + 45_000)).toISOString() }, "SYSTEM", undefined, now.toISOString())).snapshot;
      }
      return current;
    };
    // Event-list position is the committed state version (versions start at 1).
    // Keep global step ordering but supply the model only this investigation.
    const events = priorSteps.length ? await this.runtime.listEvents(taskId) : [];
    const investigationStart = events.slice(0, initial.version).findLastIndex(({ event }) =>
      event.type === "FAILED_READ_RETRY_REQUESTED"
      || event.type === "SEMANTIC_PROPOSAL_COMPILED" && restaurantIntentPatchHasChanges(event.patch)) + 1;
    const recentExecutionHistory: Array<{ type: string; detail: string }> = priorSteps
      .filter(step => step.stateVersionBefore >= investigationStart).slice(-12).map((step) => ({
      type: step.stepOutcome,
      detail: step.stepOutcome === "EXECUTION_FAILURE"
        ? step.observation?.type ?? "Provider read failed"
        : step.observation?.detail ?? step.actionValidation?.status ?? "No observation",
    }));

    for (let step = 0; step < this.maxSteps; step += 1) {
      let snapshot = step === 0 ? initial : await this.runtime.snapshot(taskId);
      if (signal?.aborted) return this.cancel(snapshot, taskId, stepNumber, signal, deadlineAt);
      if (terminal(snapshot.domainState)) return { status: "TERMINAL", steps: step };
      if (waitingForUser(snapshot.domainState)) return { status: "WAITING_USER", steps: step };
      snapshot = await openDeliveryWindow(snapshot);
      const readBudget = { ...this.router.readBudgetStatus(), remainingModelCalls: this.remainingModelCalls?.(taskId) };
      if (restaurantReadBudgetExhausted(snapshot.domainState, readBudget) || noExecutableDiscoveryPath(snapshot.domainState, this.clock.now().toISOString())) {
        stepNumber += 1;
        const completed = await this.terminate(
          snapshot,
          deadlineAt,
          this.base(taskId, stepNumber, snapshot),
          "NO_PROGRESS",
          restaurantReadBudgetExhausted(snapshot.domainState, readBudget)
            ? `${snapshot.domainState.failure?.code ?? (readBudget.browserModelBudgetExhausted ? "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED" : "MODEL_CALL_BUDGET_EXHAUSTED")}: no executable model-backed read path remains`
            : snapshot.domainState.failure?.code === "GOOGLE_LOCATION_OUTSIDE_JAPAN"
            ? "The requested location was resolved outside Japan. Keenway currently only supports restaurants in Japan."
            : snapshot.domainState.failure?.code === "GOOGLE_LOCATION_UNRESOLVED"
            ? "The named location could not be resolved to coordinates by the available source; no result may claim nearby compliance"
            : snapshot.domainState.failure?.code === "GOOGLE_NETWORK_FAILED"
            ? "Google discovery failed at the network boundary before any candidate was observed; repeating the unchanged search cannot establish nearby results"
            : "The local per-run Google request budget is exhausted and no candidate has a remaining lawful fact path; no valid read action remains",
        );
        return { status: completed ? "TERMINAL" : "NO_PROGRESS", steps: step };
      }
      if (this.timedOut(deadlineAt)) {
        stepNumber += 1;
        const completed = await this.terminate(snapshot, deadlineAt, this.base(taskId, stepNumber, snapshot), "TIMEOUT", `Agent loop exceeded ${this.timeoutMs}ms`);
        return { status: completed ? "TERMINAL" : "TIMEOUT", steps: step };
      }

      const candidateId = userSelection && userBookingCandidate(snapshot.domainState, userSelection);
      if (candidateId) {
        stepNumber += 1;
        const choiceBase = this.base(taskId, stepNumber, snapshot);
        const after = await this.dispatch(snapshot, { type: "CANDIDATE_SELECTED", candidateId }, "USER", userSelection!.sourceEventId);
        await this.trajectories.append({ ...choiceBase, decisionSummary: "USER_MESSAGE: explicit booking request uniquely resolved by code; no Agent action or booking authorization.",
          observation: { type: "CANDIDATE_SELECTED", detail: "USER_MESSAGE: " + candidateId, candidateIds: [candidateId] },
          causalRefs: mergeCausalRefs({ ...choiceBase.causalRefs, eventIds: [userSelection!.sourceEventId] }, after.causalRefs),
          stateVersionAfter: after.snapshot.version, stateHashAfter: stateHash(after.snapshot.domainState), stepOutcome: "EXECUTED" });
        snapshot = after.snapshot;
      }
      const context = projectRestaurantAgentContext(snapshot.domainState, this.clock.now().toISOString(),{ remainingAutomaticMs: Math.max(0, deadlineAt.valueOf() - this.clock.now().valueOf()) });
      const slotRefreshCandidateId = snapshot.domainState.slotRefreshCandidateId;
      const reused = firstVisitRecheckCandidateIds(snapshot.domainState, this.clock.now().toISOString());
      const checkIds = slotRefreshCandidateId ? [slotRefreshCandidateId] : reused;
      const automaticAction: RestaurantAgentAction | undefined = checkIds.length
        ? { type: "CHECK_AVAILABILITY", candidateIds: checkIds }
        : determinedReadConclusion(snapshot.domainState, context);
      let decision = automaticAction
        ? { status: "PROPOSED" as const, action: automaticAction,
            decisionSummary: slotRefreshCandidateId ? "User refreshed this displayed restaurant."
              : reused.length ? "Recheck known candidates against the updated visit."
              : "The read rules determined this conclusion from current evidence.", modelAttempt: undefined }
        : await this.boundedDecision({
        taskId,
        context,
        recentExecutionHistory,
        capabilities: RESTAURANT_AGENT_CAPABILITIES,
        ...(lastRejection ? { lastRejection } : {}),
      }, deadlineAt, signal);
      stepNumber += 1;
      if (!automaticAction) snapshot = await this.runtime.snapshot(taskId);
      let base = this.base(taskId, stepNumber, snapshot, context);

      if (signal?.aborted) return this.abort(snapshot, taskId, step + 1, base, signal, deadlineAt);

      if (this.timedOut(deadlineAt)) {
        const completed = await this.terminate(
          snapshot,
          deadlineAt,
          base,
          "TIMEOUT",
          `Agent loop exceeded ${this.timeoutMs}ms while awaiting a decision`,
          decision.status === "PROPOSED"
            ? {
                agentAction: decision.action,
                ...(decision.decisionSummary ? { decisionSummary: decision.decisionSummary } : {}),
                ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}),
              }
            : decision.status === "INVALID_MODEL_OUTPUT" && decision.modelAttempt
              ? { modelAttempt: decision.modelAttempt }
              : {},
        );
        return { status: completed ? "TERMINAL" : "TIMEOUT", steps: step + 1 };
      }
      snapshot = await openDeliveryWindow(snapshot);
      base = this.base(taskId, stepNumber, snapshot, context);

      if (decision.status !== "PROPOSED") {
        if (snapshot.domainState.readEndWindow || snapshot.domainState.defaultBatchDeliveryWindow) {
          const done = await this.terminate(snapshot, deadlineAt, base, "NO_PROGRESS", "READ_TIME_RESERVE: the closing decision failed; conclude only from existing verified state");
          return { status: done ? "TERMINAL" : "MODEL_FAILURE", steps: step + 1 };
        }
        if (decision.status === "MODEL_FAILURE" && decision.errorCode === "MODEL_CALL_BUDGET_EXHAUSTED") {
          const completed = await this.terminate(snapshot, deadlineAt, base, "STEP_LIMIT", "MODEL_CALL_BUDGET_EXHAUSTED: the bounded investigation used its shared model-call budget");
          return { status: completed ? "TERMINAL" : "STEP_LIMIT", steps: step + 1 };
        }
        const reason = decision.status === "MODEL_FAILURE"
          ? `Model decision failed: ${decision.errorCode}`
          : `Model action was invalid: ${decision.errors.join("; ")}`;
        const code = decision.status === "MODEL_FAILURE" ? decision.errorCode : "AGENT_DECISION_FAILED";
        const after = await this.dispatch(snapshot, { type: "AGENT_DECISION_FAILED", code, reason }, "SYSTEM");
        await this.trajectories.append({
          ...base,
          ...(decision.status === "INVALID_MODEL_OUTPUT" && decision.modelAttempt ? { modelAttempt: decision.modelAttempt } : {}),
          causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs),
          stateVersionAfter: after.snapshot.version,
          stateHashAfter: stateHash(after.snapshot.domainState),
          stepOutcome: "MODEL_FAILURE",
        });
        return { status: "MODEL_FAILURE", steps: step + 1 };
      }

      const actionTime = this.clock.now();
      if (actionTime.valueOf() > deadlineAt.valueOf()) {
        const completed = await this.terminate(snapshot, deadlineAt, base, "TIMEOUT", "The read deadline passed before action execution");
        return { status: completed ? "TERMINAL" : "TIMEOUT", steps: step + 1 };
      }
      const now = actionTime.toISOString();
      const budget = { ...this.router.readBudgetStatus(), remainingModelCalls: this.remainingModelCalls?.(taskId), remainingAutomaticMs: Math.max(0, deadlineAt.valueOf() - actionTime.valueOf()) };
      const currentState = snapshot.domainState;
      if (decision.action.type === "PRESENT_RESULTS" && currentState.progressiveBatchCandidateIds !== undefined) {
        const { progressiveBatchCandidateIds: _commitments, ...uncommittedState } = currentState;
        const batch = restaurantPresentableCandidateIds(currentState, now);
        const proposed = decision.action.candidateIds;
        if (batch.length && (batch.length !== proposed.length || batch.some((id, index) => id !== proposed[index]))
          && validateRestaurantAction(uncommittedState, decision.action, now, budget).status === "ALLOWED") {
          decision = { ...decision, action: { type: "PRESENT_RESULTS", candidateIds: batch },
            decisionSummary: "Committed progressive batch retained; model proposed " + proposed.join(", ") };
        }
      }
      const verdict = validateRestaurantAction(currentState, decision.action, now, budget);
      if (verdict.status === "REJECTED") {
        if (verdict.code === "READ_TIME_RESERVED" && snapshot.domainState.readEndWindow) {
          const done = await this.terminate(snapshot, deadlineAt, base, "NO_PROGRESS", verdict.reason, {
            agentAction: decision.action, ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}), actionValidation: verdict,
          });
          return { status: done ? "TERMINAL" : "NO_PROGRESS", steps: step + 1 };
        }
        rejectedActions += 1;
        lastRejection = { code: verdict.code, reason: verdict.reason };
        const repeated = lastRejectedAction === JSON.stringify(decision.action);
        lastRejectedAction = JSON.stringify(decision.action);
        await this.trajectories.append({
          ...base,
          agentAction: decision.action,
          ...(decision.decisionSummary ? { decisionSummary: decision.decisionSummary } : {}),
          ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}),
          actionValidation: verdict,
          stateVersionAfter: snapshot.version,
          stateHashAfter: stateHash(snapshot.domainState),
          stepOutcome: "REJECTED",
        });
        recentExecutionHistory.push({ type: verdict.code, detail: verdict.reason });
        if (repeated || rejectedActions >= this.maxRejectedActions) {
          const current = await this.runtime.snapshot(taskId);
          stepNumber += 1;
          const completed = await this.terminate(
            current,
            deadlineAt,
            this.base(taskId, stepNumber, current),
            "REJECTION_LIMIT",
            repeated
              ? `Agent repeated the same rejected action after ${verdict.code}; corrective action was required`
              : `Agent exceeded ${this.maxRejectedActions} rejected actions without an executed action, request change, or new source observation; last rejection: ${verdict.code}`,
          );
          return { status: completed ? "TERMINAL" : "REJECTION_LIMIT", steps: step + 1 };
        }
        continue;
      }

      const state = snapshot.domainState;
      const alternativeDeadline = Math.min(deadlineAt.valueOf(), startedAt + 300_000);
      const nextArea = decision.action.type === "END_READ" && !state.alternativeAreaSearch
        && !state.failure && !state.searchContinuation?.lastFailureCode
        && !assessRestaurantRead(state, actionTime.toISOString()).endReadReason
        && alternativeDeadline - actionTime.valueOf() >= 150_000
        && (this.remainingModelCalls?.(taskId) ?? Infinity) > 4 && !this.router.readBudgetStatus().browserModelBudgetExhausted
        && !events.slice(investigationStart, initial.version).some(({event}) => event.type === "NEXT_BATCH_REPLENISHMENT_REQUESTED"
          || event.type === "AVAILABILITY_REFRESH_REQUESTED" || event.type === "CANDIDATE_FACTS_REFRESH_REQUESTED")
        ? nextAuthorizedRestaurantArea(state) : undefined;
      if (nextArea) {
        deadlineAt = new Date(alternativeDeadline);
        const after = await this.dispatch(snapshot, { type: "ALTERNATIVE_AREA_SEARCH_STARTED", area: nextArea, automatic: true }, "SYSTEM");
        await this.trajectories.append({ ...base, agentAction: decision.action, actionValidation: verdict,
          observation: { type: "DISCOVERY", detail: "ALTERNATIVE_AREA_SEARCH_STARTED: " + nextArea },
          causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs), stepOutcome: "EXECUTED",
          stateVersionAfter: after.snapshot.version, stateHashAfter: stateHash(after.snapshot.domainState) });
        recentExecutionHistory.push({ type: "ALTERNATIVE_AREA_SEARCH_STARTED", detail: nextArea });
        continue;
      }
      let execution;
      const readAction = decision.action.type === "SEARCH_RESTAURANTS" || decision.action.type === "INVESTIGATE_CANDIDATE_FACTS"
        || decision.action.type === "CHECK_AVAILABILITY";
      const reserveMs = deadlineAt.valueOf() - this.clock.now().valueOf() - RESTAURANT_READ_CONCLUSION_RESERVE_MS;
      const preserveDelivery = readAction && reserveMs > 0;
      const readController = preserveDelivery ? new AbortController() : undefined;
      let reserveReached = false;
      const onParentAbort = () => readController?.abort(signal?.reason);
      if (readController && signal) signal.addEventListener("abort", onParentAbort, { once: true });
      const reserveTimer = readController ? setTimeout(() => {
        reserveReached = true;
        readController.abort(Object.assign(new Error("Default result delivery reserve reached"), {code:"DELIVERY_RESERVE_REACHED"}));
      }, reserveMs) : undefined;
      const recordDeliveryReserve = async (persistStep: boolean) => {
        const detail = "DELIVERY_RESERVE_REACHED: source read stopped before the reserved result-delivery window";
        const observationType = decision.action.type === "CHECK_AVAILABILITY" ? "AVAILABILITY_UNKNOWN"
          : decision.action.type === "INVESTIGATE_CANDIDATE_FACTS" ? "CANDIDATE_FACTS_UNKNOWN" : "DISCOVERY_FAILED";
        if (persistStep) await this.trajectories.append({ ...base, agentAction: decision.action, ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}),
          actionValidation: verdict, observation: { type: observationType, detail },
          stateVersionAfter: snapshot.version, stateHashAfter: stateHash(snapshot.domainState), stepOutcome: "EXECUTION_FAILURE" });
        recentExecutionHistory.push({ type: "DELIVERY_RESERVE_REACHED", detail });
      };
      try {
        if (readAction) {
          try { await this.onReadStage?.(taskId,decision.action.type==="SEARCH_RESTAURANTS"?"FINDING":"CHECKING"); }
          catch { /* Progress observers do not change an authorized action. */ }
        }
        execution = await this.router.execute(
          decision.action,
          snapshot.domainState,
          decision.action.type === "PRESENT_RESULTS" ? actionTime.toISOString() : this.clock.now().toISOString(),
          snapshot.runId + ":investigation:" + String(snapshot.domainState.investigationRevision ?? 0),
          readController?.signal ?? signal,
          readAction ? {
            remaining: () => this.remainingModelCalls?.(taskId),
            qualified: () => {
              const now = this.clock.now().toISOString();
              return defaultBatchDeliveryCandidateIds(snapshot.domainState, now).length > 0
                || restaurantPresentableCandidateIds(snapshot.domainState, now).length === 0;
            },
          } : undefined,
          snapshot.domainState.intentDraft?.target?.selectionScope==="SPECIFIC_OUTLET"
            &&snapshot.domainState.intentDraft.target.query===userSelection?.query?userSelection.reference:undefined,
        );
      } catch (error) {
        if (reserveReached && !signal?.aborted && !(error && typeof error === "object" && "code" in error && error.code === "READ_CANCELLATION_UNSETTLED")) {
          await recordDeliveryReserve(true);
          continue;
        }
        if (signal?.aborted) return this.abort(snapshot, taskId, step + 1, base, signal, deadlineAt);
        const reason = error instanceof Error ? error.message : "Restaurant action execution failed";
        const code = error && typeof error === "object" && "code" in error && typeof error.code === "string"
          ? restaurantFailureCode(error.code, "AGENT_EXECUTION_FAILED") : "AGENT_EXECUTION_FAILED";
        if (code === "MODEL_CALL_BUDGET_EXHAUSTED" || code === "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED") {
          const completed = await this.terminate(snapshot, deadlineAt, base, "STEP_LIMIT", `${code}: ${reason}`, { agentAction: decision.action, ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}), actionValidation: verdict });
          return { status: completed ? "TERMINAL" : "STEP_LIMIT", steps: step + 1 };
        }
        const after = await this.dispatch(snapshot, { type: "AGENT_EXECUTION_FAILED", code, reason }, "SYSTEM");
        await this.trajectories.append({
          ...base,
          agentAction: decision.action,
          ...(decision.decisionSummary ? { decisionSummary: decision.decisionSummary } : {}),
          ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}),
          actionValidation: verdict,
          causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs),
          stateVersionAfter: after.snapshot.version,
          stateHashAfter: stateHash(after.snapshot.domainState),
          stepOutcome: "EXECUTION_FAILURE",
        });
        return { status: "EXECUTION_FAILURE", steps: step + 1 };
      } finally {
        if (reserveTimer) clearTimeout(reserveTimer);
        if (signal) signal.removeEventListener("abort", onParentAbort);
      }

      if (reserveReached && !signal?.aborted) {
        await recordDeliveryReserve(false);
        // One persisted trajectory per action. Completed checkpoints belong to
        // this returned event, rather than a second row with the same step id.
        if (execution.observation && !execution.observation.detail.startsWith("DELIVERY_RESERVE_REACHED")) {
          execution.observation.detail = `DELIVERY_RESERVE_REACHED: ${execution.observation.detail}`;
        }
      }
      // Admit completed checkpoints only against the snapshot that owned
      // the source action. A concurrent edit must never receive old evidence.
      if (signal?.aborted) {
        if (execution.availabilityStop === "CANCELLED" && execution.event?.type === "AVAILABILITY_CHECKED") {
          try { snapshot = (await this.dispatch(snapshot,execution.event,"ADAPTER")).snapshot; }
          catch (error) { if (!(error instanceof StaleTaskVersionError)) throw error; }
        }
        return this.abort(snapshot, taskId, step + 1, base, signal, deadlineAt);
      }

      const after = execution.event
        ? await this.dispatch(snapshot, execution.event, execution.route === "STRUCTURED_ADAPTER" || execution.route === "GENERIC_BROWSER" ? "ADAPTER" : "SYSTEM", undefined,
          execution.event.type === "RESULTS_PRESENTED" ? actionTime.toISOString() : undefined)
        : { snapshot, causalRefs: causalRefsForState(snapshot.domainState) };
      const outcome = execution.failure
        ? "EXECUTION_FAILURE"
        : terminal(after.snapshot.domainState)
          ? "TERMINAL"
          : waitingForUser(after.snapshot.domainState)
            ? "WAITING_USER"
            : "EXECUTED";
      await this.trajectories.append({
        ...base,
        agentAction: decision.action,
        ...(decision.decisionSummary ? { decisionSummary: decision.decisionSummary } : {}),
        ...(decision.modelAttempt ? {modelAttempt:decision.modelAttempt} : {}),
        actionValidation: verdict,
        ...(execution.route ? { executionRoute: execution.route } : {}),
        ...(execution.executionMetadata ? { executionMetadata: execution.executionMetadata } : {}),
        ...(execution.observation ? { observation: execution.observation } : {}),
        ...(decision.action.type === "BOOK_RESERVATION" && after.snapshot.domainState.proposal
          ? { proposalId: after.snapshot.domainState.proposal.id }
          : {}),
        causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs),
        stateVersionAfter: after.snapshot.version,
        stateHashAfter: stateHash(after.snapshot.domainState),
        stepOutcome: outcome,
      });
      if (execution.failure) {
        recentExecutionHistory.push({ type: execution.failure.code, detail: "Provider read failed" });
      } else if (execution.observation) {
        recentExecutionHistory.push(execution.observation);
      }
      if (outcome === "TERMINAL") return { status: "TERMINAL", steps: step + 1 };
      if (outcome === "WAITING_USER") return { status: "WAITING_USER", steps: step + 1 };
      if (execution.availabilityStop === "BUDGET") {
        stepNumber += 1;
        const completed=await this.terminate(after.snapshot,deadlineAt,this.base(taskId,stepNumber,after.snapshot),
          "STEP_LIMIT",execution.failure?.reason ?? "Availability model budget exhausted");
        return {status:completed?"TERMINAL":"STEP_LIMIT",steps:step+1};
      }
      if (execution.failure?.terminal) {
        stepNumber += 1;
        await this.terminate(
          after.snapshot,
          deadlineAt,
          this.base(taskId, stepNumber, after.snapshot),
          "EXECUTION_FAILURE",
          execution.failure.reason,
        );
        return { status: "EXECUTION_FAILURE", steps: step + 1 };
      }
      if (execution.failure) {
        rejectedActions += 1;
        if (rejectedActions >= this.maxRejectedActions) {
          stepNumber += 1;
          const completed = await this.terminate(after.snapshot, deadlineAt, this.base(taskId, stepNumber, after.snapshot), "NO_PROGRESS", `No new successful observation in ${rejectedActions} steps; last failure: ${execution.failure.code}`);
          return { status: completed ? "TERMINAL" : "NO_PROGRESS", steps: step + 1 };
        }
      } else {
        lastRejection = undefined;
        lastRejectedAction = undefined;
        rejectedActions = 0;
      }
    }

    const snapshot = await this.runtime.snapshot(taskId);
    stepNumber += 1;
    const completed = await this.terminate(
      snapshot,
      deadlineAt,
      this.base(taskId, stepNumber, snapshot),
      "STEP_LIMIT",
      `Agent loop reached its ${this.maxSteps} step limit`,
    );
    return { status: completed ? "TERMINAL" : "STEP_LIMIT", steps: this.maxSteps };
  }

  /** Root decisions must leave bounded time for persisted completion/projection. */
  private async boundedDecision(
    input: RestaurantAgentDecisionInput, deadline: Date, signal?: AbortSignal,
  ): Promise<RestaurantAgentDecisionResult> {
    const ms = Math.max(0, deadline.valueOf() - this.clock.now().valueOf() - RESTAURANT_READ_FINALIZE_ALLOWANCE_MS);
    const failed = (): RestaurantAgentDecisionResult => ({ status: "MODEL_FAILURE", errorCode: "TIMEOUT", retryable: false });
    if (ms <= 0 || signal?.aborted) return failed();
    const deadlineSignal = new AbortController();
    const requestSignal = signal ? AbortSignal.any([signal, deadlineSignal.signal]) : deadlineSignal.signal;
    let timer: ReturnType<typeof setTimeout> | undefined, abort: (() => void) | undefined;
    const cutoff = new Promise<RestaurantAgentDecisionResult>(resolve => {
      timer = setTimeout(() => { deadlineSignal.abort(); resolve(failed()); }, ms);
      abort = () => resolve(failed());
      signal?.addEventListener("abort", abort, { once: true });
    });
    try { return await Promise.race([this.decision.decide(input, requestSignal), cutoff]); }
    finally {
      if (timer) clearTimeout(timer);
      if (abort) signal?.removeEventListener("abort", abort);
    }
  }

  /** Called by the application orchestrator after a mandatory Policy/Commit/Verify chain completes. */
  async resumeAfterMandatoryCommandChain(taskId: string): Promise<RestaurantAgentLoopResult | undefined> {
    const snapshot = await this.runtime.snapshot(taskId);
    return snapshot.domainState.phase === "SELECTION_REQUIRED"
      ? this.run(taskId)
      : undefined;
  }

  private async cancel(
    snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>,
    taskId: string,
    stepNumber: number,
    signal: AbortSignal,
    deadlineAt: Date,
  ): Promise<RestaurantAgentLoopResult> {
    if (terminal(snapshot.domainState)) return { status: "TERMINAL", steps: stepNumber };
    const nextStep = stepNumber + 1;
    return this.abort(snapshot, taskId, nextStep, this.base(taskId, nextStep, snapshot), signal, deadlineAt);
  }

  private async abort(
    snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>,
    _taskId: string,
    steps: number,
    base: TrajectoryBase,
    signal: AbortSignal,
    deadlineAt: Date,
  ): Promise<RestaurantAgentLoopResult> {
    if (isRunDeadline(signal)) {
      const completed = await this.terminate(snapshot, deadlineAt, base, "TIMEOUT", cancellationReason(signal));
      return { status: completed ? "TERMINAL" : "TIMEOUT", steps };
    }
    // A shortlist may race each re-read. Bound retries, but never transfer an
    // old cancellation to a new user-started read with the same investigation ID.
    for (let attempt = 0; attempt < 4; attempt++) {
      const latest = await this.runtime.snapshot(snapshot.id);
      const events = await this.runtime.listEvents(snapshot.id);
      const replaced = events.slice(snapshot.version, latest.version).some(item => item.trace.actor === "USER"
        && ["SEMANTIC_PROPOSAL_COMPILED", "SEMANTIC_CONFLICT_RECORDED", "AVAILABILITY_REFRESH_REQUESTED",
          "CANDIDATE_FACTS_REFRESH_REQUESTED", "NEXT_BATCH_REPLENISHMENT_REQUESTED", "PAGE_QUESTION_REQUESTED"].includes(item.event.type));
      if (latest.runId !== snapshot.runId || latest.domainState.investigationRevision !== snapshot.domainState.investigationRevision
        || terminal(latest.domainState) || replaced) return {status:"CANCELLED",steps};
      try {
        await this.terminate(latest, deadlineAt, base, "CANCELLED", cancellationReason(signal));
        break;
      } catch (error) {
        if (!(error instanceof StaleTaskVersionError) || attempt === 3) throw error;
      }
    }
    return { status: "CANCELLED", steps };
  }

  private timedOut(deadlineAt: Date): boolean {
    return this.clock.now().valueOf() >= deadlineAt.valueOf();
  }

  private base(
    taskId: string,
    stepNumber: number,
    snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>,
    decisionContext?: RestaurantAgentContext,
  ): TrajectoryBase {
    return {
      id: `trajectory:${taskId}:${stepNumber}`,
      taskId,
      stepNumber,
      occurredAt: this.clock.now().toISOString(),
      stateVersionBefore: snapshot.version,
      stateHashBefore: stateHash(snapshot.domainState),
      causalRefs: causalRefsForState(snapshot.domainState),
      capabilities: RESTAURANT_AGENT_CAPABILITIES,
      ...(decisionContext ? {
        contextSchemaVersion: decisionContext.schemaVersion,
        decisionContext: structuredClone(decisionContext),
      } : {}),
    };
  }

  private async terminate(
    snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>,
    deadlineAt: Date,
    base: TrajectoryBase,
    termination: RestaurantAgentLoopTermination,
    reason: string,
    extra: Pick<RestaurantAgentTrajectoryStep, "agentAction" | "decisionSummary" | "modelAttempt" | "actionValidation"> | Record<string, never> = {},
  ): Promise<boolean> {
    // Presentation retains the ordinary Validator, Router and Reducer rules.
    // A system-owned no-result stop is a different event, not an Agent END_READ.
    const state = snapshot.domainState;
    let current = snapshot;
    let presentationGap = "";
    const windowNow = this.clock.now();
    const windowNowMs = windowNow.valueOf();
    if (windowNowMs <= deadlineAt.valueOf() && !restaurantReadStopIsSystem(termination, state.failure?.code)) {
      const now = windowNow.toISOString();
      const shortBatch = defaultBatchDeliveryCandidateIds(state, now);
      const candidateIds = shortBatch.length ? shortBatch
        : restaurantPresentableCandidateIds(state, now).slice(0, state.pendingResultBatchTarget);
      if (candidateIds.length) {
        if (shortBatch.length && (!state.defaultBatchDeliveryWindow || Date.parse(state.defaultBatchDeliveryWindow.deadlineAt) < windowNowMs)) {
          const windowDeadlineMs = Math.min(deadlineAt.valueOf(), windowNowMs + 45_000, state.readEndWindow ? Date.parse(state.readEndWindow.deadlineAt) : Infinity);
          if (Number.isFinite(windowDeadlineMs) && windowDeadlineMs >= windowNowMs) {
            current = (await this.dispatch(current, {
              type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt: new Date(windowDeadlineMs).toISOString(),
            }, "SYSTEM", undefined, now)).snapshot;
          }
        }
        // Validate against time sampled AFTER the persisted window was opened.
        const presentationAt = this.clock.now();
        const presentationTime = presentationAt.toISOString();
        const action = { type: "PRESENT_RESULTS" as const, candidateIds: current.domainState.progressiveBatchCandidateIds !== undefined
          ? restaurantPresentableCandidateIds(current.domainState, presentationTime) : candidateIds };
        const validation = validateRestaurantAction(current.domainState, action, presentationTime);
        if (validation.status === "ALLOWED" && presentationAt.valueOf() <= deadlineAt.valueOf()) {
          const execution = await this.router.execute(action, current.domainState, presentationTime);
          if (execution.event?.type !== "RESULTS_PRESENTED" || !execution.observation) throw new Error("Validated presentation did not produce its required event");
          const after = await this.dispatch(current, execution.event, "SYSTEM", undefined, presentationTime);
          const context = projectRestaurantAgentContext(current.domainState, presentationTime);
          await this.trajectories.append({ ...base, ...extra, decisionContext: context,
            contextSchemaVersion: context.schemaVersion, agentAction: action, actionValidation: validation,
            observation: execution.observation, causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs),
            stateVersionAfter: after.snapshot.version, stateHashAfter: stateHash(after.snapshot.domainState), stepOutcome: "TERMINAL" });
          return true;
        }
        presentationGap = `; presentation was not permitted: ${presentationAt.valueOf() > deadlineAt.valueOf() ? "the read deadline passed" : validation.status === "REJECTED" ? validation.code : validation.status}`;
      }
    }
    const after = await this.dispatch(current, { type: "AGENT_LOOP_TERMINATED", termination, reasonCode: this.remainingModelCalls?.(snapshot.id) === 0 ? "MODEL_CALL_BUDGET_EXHAUSTED" : this.router.readBudgetStatus().browserModelBudgetExhausted ? "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED" : state.failure?.code ?? `AGENT_LOOP_${termination}`, reason: reason + presentationGap }, "SYSTEM");
    const completed = after.snapshot.domainState.phase === "NO_VERIFIED_RESULT";
    const summary = after.snapshot.domainState.noVerifiedResult;
    await this.trajectories.append({
      ...base, ...extra,
      ...(completed && summary ? { observation: { type: "READ_ENDED" as const,
        detail: `AGENT_LOOP_${termination}: ${reason}`, candidateIds: summary.investigatedCandidateIds,
        unresolvedCandidateIds: summary.unresolvedCandidateIds, termination: summary.termination } } : {}),
      causalRefs: mergeCausalRefs(base.causalRefs, after.causalRefs),
      stateVersionAfter: after.snapshot.version, stateHashAfter: stateHash(after.snapshot.domainState),
      stepOutcome: completed ? "TERMINAL" : termination,
    });
    return completed;
  }

  private async dispatch(
    snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>,
    event: RestaurantEvent,
    actor: "SYSTEM" | "ADAPTER" | "USER",
    causationId?: string,
    occurredAt = this.clock.now().toISOString(),
  ): Promise<{ snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome>; causalRefs: RestaurantAgentTrajectoryCausalRefs }> {
    const id = this.createId("event:restaurant-agent");
    const result = await this.runtime.dispatch({
      id,
      taskId: snapshot.id,
      event: snapshot.domainState.intentDraft?.target?.selectionScope === "OPEN_ENDED"
        && !(snapshot.domainState.intentDraft.target.goal === "RECOMMENDATION" && snapshot.domainState.intentDraft.target.requestedResultCount === 1)
        && !snapshot.domainState.slotRefreshCandidateId
        && (event.type === "SEARCH_COMPLETED" || event.type === "AVAILABILITY_CHECKED" || event.type === "CANDIDATE_FACTS_CHECKED")
        ? { ...event, progressiveBatch: true } : event,
      occurredAt,
      trace: { schemaVersion: "1", runId: snapshot.runId, correlationId: id, actor, ...(causationId ? { causationId } : {}) },
    }, snapshot.version);
    // Persistence is authoritative; a disconnected UI observer must not make
    // a completed source read fail or alter its outcome.
    try { await this.onStateUpdated?.(snapshot.id); } catch { /* notification is best-effort */ }
    return {
      snapshot: result.snapshot,
      causalRefs: {
        eventIds: [id],
        commandIds: result.commands.map((command) => command.id),
        attemptIds: unique(result.commands.flatMap((command) => [
          ...(command.command.attemptId ? [command.command.attemptId] : []),
          ...(command.trace.attemptId ? [command.trace.attemptId] : []),
        ])),
        evidenceIds: result.snapshot.domainState.evidence ? [result.snapshot.domainState.evidence.evidenceId] : [],
      },
    };
  }
}
