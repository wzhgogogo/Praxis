import { isDeviceNearbyArea } from "../../core/location/nearby.js";
import {canAskPageQuestion,canSettlePageQuestion,restaurantInvestigationReadRunId,restaurantReadyCandidateIds} from './read-assessment.js';
import {RESTAURANT_READ_ADMISSION_MS} from "./read-time-reserve.js";
import { assessRestaurantConditions } from "./condition-states.js";
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import type { ActionProposal } from "../../core/policy/contracts.js";
import type {
  TaskContext,
  TaskDefinition,
  TaskLifecycleState,
  TransitionResult,
} from "../../core/task-runtime/contracts.js";
import type {
  RestaurantAvailabilityCheck,
  RestaurantCandidateFactCheck,
  AvailabilityOffer,
  RestaurantBookingSelection,
  RestaurantCommand,
  RestaurantEvent,
  RestaurantAgentLoopTermination,
  RestaurantOutcome,
  RestaurantPhase,
  RestaurantTaskState,
} from "./contracts.js";
import { restaurantAvailabilityRequestFingerprint, restaurantSearchIntentFingerprint } from "./contracts.js";
import { applyRestaurantIntentPatch, completeRestaurantIntent, completeRestaurantSearchIntent } from "./intent-state.js";
import { restaurantIntentPatchHasChanges } from "./semantic-compiler.js";
import { assessRestaurantRead, restaurantCurrentFactEvidence, restaurantPresentableCandidateIds, restaurantPresentationEvidenceIds, restaurantProgressiveBatchCandidateIds } from "./read-assessment.js";
import { defaultBatchDeliveryCandidateIds, validateRestaurantAction } from "./action-validator.js";
import { restaurantReadStopIsSystem, restaurantUnverifiedReadSummary } from "./read-loop-termination.js";
import { canContinueRestaurantRead, canRetryFailedRestaurantRead, failedSourceRetryCandidateIds } from "./read-continuation.js";
import { bookingSourceEntranceFailed } from "./candidate-read-observations.js";
import { directAvailabilityCandidateIds, restaurantCandidateReadPriority } from "./candidate-read-priority.js";

function requirePhase(state: Readonly<RestaurantTaskState>, allowed: RestaurantPhase[], eventType: string) {
  if (!allowed.includes(state.phase)) {
    throw new Error(`Event ${eventType} is invalid while restaurant task is ${state.phase}`);
  }
}

function requireSemanticMutablePhase(state: Readonly<RestaurantTaskState>, eventType: string): void {
  requirePhase(
    state,
    ["UNDERSTANDING", "OUT_OF_SCOPE", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED", "AWAITING_AUTHORIZATION", "PRESENT_RESULTS", "NO_VERIFIED_RESULT", "FAILED"],
    eventType,
  );
}

function resetForSemanticUpdate(
  state: Readonly<RestaurantTaskState>,
  intentDraft: RestaurantTaskState["intentDraft"],
): RestaurantTaskState {
  const {
    intent: _intent,
    alternativeAreaSearch: _alternativeAreaSearch,
    candidates: _candidates,
    availability: _availability,
    availabilityChecks: _availabilityChecks,
    factChecks: _factChecks,
    readEvidence: _readEvidence,
    selectedCandidateId: _selectedCandidateId,
    selectedOfferId: _selectedOfferId,
    presentedResults: _presentedResults,
    replenishmentNotice: _replenishmentNotice,
    noVerifiedResult: _noVerifiedResult,
    pendingUserQuestion: _pendingUserQuestion,
    pageQuestion: _pageQuestion,
    proposal: _proposal,
    authorization: _authorization,
    semanticConflict: _semanticConflict,
    failure: _failure,
    refreshRequestedCandidateIds: _refreshRequestedCandidateIds,
    slotRefreshCandidateId: _slotRefreshCandidateId,
    reusingVisitCandidates: _reusingVisitCandidates,
    reusingVisitPriorityCandidateIds: _reusingVisitPriorityCandidateIds,
    reusingVisitCandidateOrder: _reusingVisitCandidateOrder,
    reusingVisitFailedBookingSources: _reusingVisitFailedBookingSources,
    factRefreshRequestedCandidateIds: _factRefreshRequestedCandidateIds,
    pendingResultBatchTarget: _pendingResultBatchTarget,
    progressiveBatchCandidateIds: _progressiveBatch,
    progressiveRetiredCandidateIds: _progressiveRetired,
    defaultBatchDeliveryWindow: _defaultBatchDeliveryWindow,
    readEndWindow: _readEndWindow,
    sourceReadState: _sourceReadState,
    searchContinuation: _searchContinuation,
    ...remaining
  } = state;
  return {
    ...remaining,
    phase: "UNDERSTANDING",
    investigationRevision: (state.investigationRevision ?? 0) + 1,
    ...(intentDraft ? { intentDraft } : {}),
    candidates: [],
    availability: {},
    availabilityChecks: {},
    factChecks: {},
    readEvidence: [],
    // A user-owned shortlist is not an assertion that an old result remains
    // eligible after date/area/party changes. Keep it as a recheckable memory
    // while every source-backed candidate/evidence field is conservatively reset.
    ...(state.selectionSession ? {
      selectionSession: {
        deliveredCandidateIds: [],
        viewedCandidateIds: [],
        shortlistCandidateIds: [...state.selectionSession.shortlistCandidateIds],
        ...(state.selectionSession.feedback?.length ? { feedback: [...state.selectionSession.feedback] } : {}),
      },
    } : {}),
  };
}

function restorePresentedBatch(
  state: Readonly<RestaurantTaskState>,
  notice: NonNullable<RestaurantTaskState["replenishmentNotice"]>,
): RestaurantTaskState | undefined {
  if (state.pendingResultBatchTarget === undefined || !state.presentedResults?.candidateIds.length) return undefined;
  const { pendingResultBatchTarget: _target, progressiveBatchCandidateIds: _progressiveBatch, progressiveRetiredCandidateIds: _progressiveRetired, readEndWindow: _end, defaultBatchDeliveryWindow: _delivery,
    noVerifiedResult: _noResult, failure: _failure, pendingUserQuestion: _question, ...remaining } = state;
  return { ...remaining, phase: "PRESENT_RESULTS", replenishmentNotice: notice };
}

function reuseVisitCandidates(
  state: Readonly<RestaurantTaskState>,
  draft: NonNullable<RestaurantTaskState["intentDraft"]>,
  reset: RestaurantTaskState,
  now: string,
): RestaurantTaskState {
  const previous = state.intentDraft;
  const intent = completeRestaurantSearchIntent(draft);
  if (!previous || !intent || !state.intent || !state.candidates.length
    || (intent.target?.goal === "AVAILABILITY" && !completeRestaurantIntent(draft))) return reset;
  const requirements = (input: typeof draft) => ({
    target: input.target ? {...input.target,goal:undefined} : undefined,
    area:input.area, criteria:input.criteria, budgetPerPerson:input.budgetPerPerson,
  });
  const visit = (input: typeof draft) => ({
    date:input.date,timeWindow:input.timeWindow,permittedAlternativeTimeWindow:input.permittedAlternativeTimeWindow,partySize:input.partySize,
  });
  const previousGoal=previous.target?.goal;
  const nextGoal=draft.target?.goal;
  const compatibleGoal=previousGoal===nextGoal || previousGoal==="RECOMMENDATION"&&nextGoal==="AVAILABILITY";
  if (!compatibleGoal || !isDeepStrictEqual(requirements(previous),requirements(draft))
    || isDeepStrictEqual(visit(previous),visit(draft))) return reset;

  const staticClaim = new Set(["areaQuery","areaMatch","locationBasis","areaMatchBasis","evaluationLocationLabel",
    "distanceMeters","placeId","outletName","observedOutletName","address","primaryType","restaurantTypeFacts",
    "verifiedHardCriteria","verifiedNegativeCriteria","violatedNegativeCriteria","negativeCriterionJudgments",
    "namedOutletStatus","requestedOutletName","namedOutletCandidateCount","namedOutletSearchComplete","namedOutletLocalities",
    "selectedIdentity:googlePlaces","selectedIdentity:tabelog","selectedIdentity:tablecheck",
    "availabilityPath","observationKind","types","sourceCategories","discoveryScopeStatus",
    "candidateLatitude","candidateLongitude","websiteUri","discoverySourceId","nativeDiscoverySource"]);
  const currentFactIds = new Set(state.candidates.flatMap(candidate=>restaurantCurrentFactEvidence(state,candidate.restaurant.id)
    .map(item=>item.evidenceId)));
  const readEvidence = state.readEvidence.flatMap(item=>{
    if (item.kind==="AVAILABILITY" || item.provider==="MODEL_JUDGMENT"
      || item.kind==="RESTAURANT_FACT"&&!currentFactIds.has(item.evidenceId)) return [];
    const {priceFacts:_price,sourceFieldQuotes,supersedesEvidenceIds:_supersedes,...record}=item;
    const quotes=sourceFieldQuotes?.filter(quote=>quote.field==="CATEGORY"||quote.field==="NAME"||quote.field==="GOOGLE_TYPE");
    const claims=Object.fromEntries(Object.entries(item.claims).filter(([key])=>staticClaim.has(key) &&
      (item.provider==="GOOGLE_PLACES"||!["verifiedHardCriteria","verifiedNegativeCriteria","violatedNegativeCriteria","negativeCriterionJudgments"].includes(key))));
    if (item.kind==="RESTAURANT_FACT"&&!Object.keys(claims).length&&!quotes?.length) return [];
    return [{...structuredClone(record),claims:structuredClone(claims),...(quotes?.length?{sourceFieldQuotes:structuredClone(quotes)}:{})}];
  });
  const presented = state.presentedResults?.candidateIds;
  const currentShown = presented?.length ? presented : state.candidates.map(candidate=>candidate.restaurant.id)
    .filter(id=>state.availabilityChecks[id]?.status==="AVAILABLE");
  const delivered = new Set(state.selectionSession?.deliveredCandidateIds);
  const failedBookingSources = Object.fromEntries(state.candidates.flatMap(({restaurant:{id}}) => {
    const check = state.availabilityChecks[id];
    const sources = (["TABELOG", "TABLECHECK"] as const).filter(source =>
      bookingSourceEntranceFailed(check, source, state.reusingVisitFailedBookingSources?.[id]));
    return sources.length ? [[id,sources] as const] : [];
  }));
  const direct = directAvailabilityCandidateIds(state, now, failedBookingSources);
  const failedEntrance = (id: string) => Boolean(failedBookingSources[id]?.length) && !direct.has(id);
  const priority = currentShown.filter(id => !failedEntrance(id));
  const shownPosition = new Map(priority.map((id, index) => [id, index]));
  const rank = (id: string) => {
    if (failedEntrance(id)) return Number.MAX_SAFE_INTEGER;
    const position = shownPosition.get(id);
    if (position !== undefined) return position;
    if (delivered.has(id)) return priority.length;
    return priority.length + 1 + 2 * restaurantCandidateReadPriority(state, id, now) + (direct.has(id) ? 0 : 1);
  };
  const candidateOrder = state.candidates.map(({ restaurant }) => ({ id: restaurant.id, rank: rank(restaurant.id) }))
    .sort((left, right) => left.rank - right.rank).map(({ id }) => id);
  const pendingResultBatchTarget=requestedResultBatchTarget(intent);
  return {
    ...reset,phase:"SEARCHING",intent,reusingVisitCandidates:true,
    ...(priority.length ? { reusingVisitPriorityCandidateIds: priority } : {}),
    reusingVisitCandidateOrder: candidateOrder,
    ...(Object.keys(failedBookingSources).length ? {reusingVisitFailedBookingSources:failedBookingSources} : {}),
    candidates:state.candidates.map(candidate=>({...structuredClone(candidate),matchReasons:[]})),
    readEvidence,...(pendingResultBatchTarget!==undefined?{pendingResultBatchTarget}:{}),
  };
}

function sameSearchIntent(left: RestaurantTaskState["intent"], right: RestaurantTaskState["intent"]): boolean {
  return isDeepStrictEqual(left, right);
}

/**
 * A result target is a semantic request property, not a UI pagination cap.
 * Legacy saved targets intentionally have no inferred scope, so they retain
 * their original one-or-more-result behavior instead of being silently
 * expanded to three results.
 */
function requestedResultBatchTarget(intent: RestaurantTaskState["intent"]): number | undefined {
  const target = intent?.target;
  if (target?.selectionScope !== "OPEN_ENDED") return undefined;
  return target.requestedResultCount ?? 3;
}

function mergeCandidates(
  existing: RestaurantTaskState["candidates"],
  incoming: RestaurantTaskState["candidates"],
): RestaurantTaskState["candidates"] {
  const byId = new Map(existing.map((candidate) => [candidate.restaurant.id, structuredClone(candidate)]));
  for (const candidate of incoming) if (!byId.has(candidate.restaurant.id)) byId.set(candidate.restaurant.id, structuredClone(candidate));
  // Provider/loop budgets bound discovery.  A hidden pool truncation would
  // silently discard candidates while a larger availability budget appears
  // usable, so preserve every observed candidate for this task revision.
  return [...byId.values()];
}

function mergeEvidence(
  existing: RestaurantTaskState["readEvidence"],
  incoming: RestaurantTaskState["readEvidence"],
): RestaurantTaskState["readEvidence"] {
  const byId = new Map(existing.map((evidence) => [evidence.evidenceId, structuredClone(evidence)]));
  for (const evidence of incoming) byId.set(evidence.evidenceId, structuredClone(evidence));
  return [...byId.values()];
}

function selectedBooking(state: Readonly<RestaurantTaskState>): RestaurantBookingSelection {
  const candidate = state.candidates.find((item) => item.restaurant.id === state.selectedCandidateId);
  const offer = state.selectedCandidateId && state.selectedOfferId
    ? state.availability[state.selectedCandidateId]?.find((item) => item.id === state.selectedOfferId)
    : undefined;
  if (!candidate || !offer) throw new Error("Selected restaurant candidate and offer are unavailable");
  if (offer.restaurantId !== candidate.restaurant.id) throw new Error("Selected offer restaurant identity does not match candidate");
  return { candidate, offer };
}

function requireAttemptMatches(state: Readonly<RestaurantTaskState>, attemptId: string, eventType: string): void {
  if (!state.activeAttemptId || state.activeAttemptId !== attemptId) {
    throw new Error(
      `Event ${eventType} attempt ${attemptId} does not match active attempt ${state.activeAttemptId ?? "none"}`,
    );
  }
}

function termsHash(selection: RestaurantBookingSelection): string {
  const { candidate, offer } = selection;
  const terms = JSON.stringify({
    restaurantId: candidate.restaurant.id,
    offerId: offer.id,
    dateTime: offer.dateTime,
    partySize: offer.partySize,
    seating: offer.seating ?? null,
    plan: offer.plan ?? null,
    price: offer.price ?? null,
    cancellationTerms: offer.cancellationTerms ?? null,
  });
  return createHash("sha256").update(terms).digest("hex");
}

function createProposal(context: TaskContext, selection: RestaurantBookingSelection): ActionProposal {
  const { candidate, offer } = selection;
  const proposal: ActionProposal = {
    id: context.createId("proposal"),
    taskId: context.taskId,
    actionType: "BOOK",
    target: {
      type: "RESTAURANT_OUTLET",
      id: candidate.restaurant.id,
      counterparty: candidate.restaurant.outletName,
    },
    termsHash: termsHash(selection),
    risk: "LOW",
    reversible: true,
  };
  if (offer.price) proposal.amount = { value: offer.price.amount, currency: offer.price.currency };
  return proposal;
}

function returnToSelection(
  state: Readonly<RestaurantTaskState>,
  failure: NonNullable<RestaurantTaskState["failure"]>,
  lastExecutionResult?: RestaurantTaskState["lastExecutionResult"],
): RestaurantTaskState {
  const { activeAttemptId: _activeAttemptId, authorization: _authorization, proposal: _proposal, ...remaining } = state;
  return {
    ...remaining,
    phase: "SELECTION_REQUIRED",
    ...(lastExecutionResult ? { lastExecutionResult } : {}),
    failure,
  };
}

function lifecycleFor(phase: RestaurantPhase): TaskLifecycleState {
  switch (phase) {
    case "UNDERSTANDING": return "CREATED";
    case "SEARCHING":
    case "SELECTION_REQUIRED":
    case "EXECUTING":
    case "VERIFYING": return "RUNNING";
    case "AWAITING_AUTHORIZATION":
    case "OUT_OF_SCOPE":
    case "NEEDS_INPUT": return "WAITING_USER";
    case "OUTCOME_UNKNOWN": return "NEEDS_ATTENTION";
    case "BOOKED_VERIFIED": return "SUCCEEDED";
    // A batch is presented, not closed. Only an explicit user event can
    // continue/revise this selection session; the Agent loop itself stops.
    case "PRESENT_RESULTS": return "WAITING_USER";
    case "NO_VERIFIED_RESULT": return "SUCCEEDED";
    case "FAILED": return "FAILED";
  }
}

function ensureAvailabilityObservation(
  request: Extract<RestaurantEvent, { type: "AVAILABILITY_CHECKED" }> ["request"],
  offers: AvailabilityOffer[],
  availabilityChecks: Record<string, RestaurantAvailabilityCheck>,
): void {
  for (const candidateId of request.candidateIds) {
    if (!availabilityChecks[candidateId]) {
      throw new Error(`Availability observation is missing a check result for ${candidateId}`);
    }
  }
  for (const offer of offers) {
    if (!request.candidateIds.includes(offer.restaurantId)) {
      throw new Error(`Availability observation includes unrequested candidate ${offer.restaurantId}`);
    }
    if (offer.partySize !== request.partySize || offer.dateTime.slice(0, 10) !== request.date) {
      throw new Error("Availability observation does not match its requested date or party size");
    }
    const time = offer.dateTime.slice(11, 16);
    if (time < request.timeWindow.earliest || time > request.timeWindow.latest) {
      throw new Error("Availability observation does not match its requested time window");
    }
    if (availabilityChecks[offer.restaurantId]?.status !== "AVAILABLE") {
      throw new Error("Availability offer requires an AVAILABLE availability check");
    }
  }
}

function reduceEvent(
  state: Readonly<RestaurantTaskState>,
  event: Readonly<RestaurantEvent>,
  context: TaskContext,
): TransitionResult<RestaurantTaskState, RestaurantCommand> {
  switch (event.type) {
    case "PAGE_QUESTION_REQUESTED": {
      const q = event.question;
      if (q.result || !q.requestId || !q.question.trim() || q.question.length > 2000
        || !canAskPageQuestion(state,q.candidateId,restaurantReadyCandidateIds(state,context.now))
        || !state.candidates.some(c => c.restaurant.id === q.candidateId)
        || !q.readRunId
        || !Number.isFinite(Date.parse(q.readStartedAt)) || !Number.isFinite(Date.parse(q.deadlineAt))) throw new Error("Question must bind an explicitly displayed outlet and the current read run");
      if (state.pageQuestion && !state.pageQuestion.result) throw new Error("Settle the accepted question before replacing it");
      return { state: { ...state, pageQuestion: structuredClone(q) }, commands: [] };
    }
    case "PAGE_QUESTION_COMPLETED": {
      const q = state.pageQuestion;
      if (!q || q.result || q.requestId !== event.requestId || q.readRunId !== event.readRunId
        || event.result.candidateId !== q.candidateId || !canSettlePageQuestion(state, q, restaurantInvestigationReadRunId(state, context.runId))) throw new Error("Stale or mismatched restaurant question result");
      return { state: { ...state, pageQuestion: { ...q, result: structuredClone(event.result) } }, commands: [] };
    }

    case "FAILED_READ_RETRY_REQUESTED":
      if (!canRetryFailedRestaurantRead(state)) throw new Error("Retry requires a failed restaurant investigation with an authoritative draft");
      return { state: resetForSemanticUpdate(state, structuredClone(state.intentDraft)), commands: [] };
    case "OUT_OF_SCOPE_REQUEST_REJECTED":
      requireSemanticMutablePhase(state, event.type);
      return { state: state.phase === "UNDERSTANDING" && !state.intentDraft
        ? { ...state, phase: "OUT_OF_SCOPE" } : structuredClone(state), commands: [] };
    case "SEMANTIC_PROPOSAL_COMPILED": {
      requireSemanticMutablePhase(state, event.type);
      if (!restaurantIntentPatchHasChanges(event.patch)) return { state: structuredClone(state), commands: [] };
      if (state.pageQuestion && !state.pageQuestion.result) throw new Error("Settle the accepted question before revising the intent");
      const intentDraft = applyRestaurantIntentPatch(state.intentDraft, event.patch);
      // Reaffirming identical conditions does not refresh or erase source
      // evidence. Actual value/provenance changes still invalidate the read.
      if (state.phase === "PRESENT_RESULTS" && isDeepStrictEqual(intentDraft, state.intentDraft)
        && assessRestaurantRead(state, context.now).presentation.some(item => item.eligible)) {
        // The new user turn still owns a new G1 document/terms scope. Reuse
        // current inventory, never answers or terms from the previous run.
        return { state: { ...structuredClone(state), investigationRevision: (state.investigationRevision ?? 0) + 1 }, commands: [] };
      }
      const reset=resetForSemanticUpdate(state,intentDraft);
      return { state:event.allowVisitReuse?reuseVisitCandidates(state,intentDraft,reset,context.now):reset,commands:[] };
    }
    case "EVALUATION_LOCATION_BOUND": {
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT"], event.type);
      const area = state.intentDraft?.area;
      if (!area || !isDeviceNearbyArea(area.query)) {
        throw new Error("An evaluation location may be bound only to an explicit nearby request");
      }
      if (area.coordinates !== undefined) {
        throw new Error("An evaluation location must not replace an already bound location");
      }
      const { unresolvedLandmark: _unresolvedLandmark, ...resolvedArea } = area;
      return {
        state: {
          ...state,
          intentDraft: {
            ...state.intentDraft!,
            area: {
              ...resolvedArea,
              ...(event.coordinates.radiusMeters !== undefined ? { radiusMeters: event.coordinates.radiusMeters } : {}),
              coordinates: {
                latitude: event.coordinates.latitude,
                longitude: event.coordinates.longitude,
                ...(event.coordinates.accuracyMeters !== undefined ? { accuracyMeters: event.coordinates.accuracyMeters } : {}),
                observedAt: event.coordinates.observedAt,
                source: "EVALUATION",
              },
            },
          },
        },
        commands: [],
      };
    }
    case "SEMANTIC_CONFLICT_RECORDED":
      requireSemanticMutablePhase(state, event.type);
      if (state.pageQuestion && !state.pageQuestion.result) throw new Error("Settle the accepted question before ending its investigation");
      return {
        state: {
          ...resetForSemanticUpdate(state, state.intentDraft ? structuredClone(state.intentDraft) : undefined),
          phase: "NEEDS_INPUT",
          semanticConflict: structuredClone(event.conflict),
        },
        commands: [],
      };
    case "SEMANTIC_INTERPRETATION_FAILED":
      requireSemanticMutablePhase(state, event.type);
      if (state.pageQuestion && !state.pageQuestion.result) throw new Error("Settle the accepted question before ending its investigation");
      return {
        state: {
          ...state,
          phase: "FAILED",
          failure: { code: "SEMANTIC_INTERPRETATION_FAILED", message: event.reason },
        },
        commands: [],
      };
    case "AGENT_ASKED_USER":
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      return {
        state: { ...state, phase: "NEEDS_INPUT", pendingUserQuestion: { question: event.question, ...(event.relatedFields ? { relatedFields: [...event.relatedFields] } : {}) } },
        commands: [],
      };
    case "READ_END_WINDOW_OPENED": {
      requirePhase(state, ["UNDERSTANDING", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      const remainingMs = Date.parse(event.deadlineAt) - Date.parse(context.now);
      if (!Number.isFinite(remainingMs) || remainingMs < 0 || remainingMs > (event.reason==='DELIVERY_TIME'?Math.max(...Object.values(RESTAURANT_READ_ADMISSION_MS)):45_000)
        || event.reason==='MODEL_CALL' && restaurantPresentableCandidateIds(state,context.now).length>0) throw new Error("Read-end reserve requires a bounded deadline and a code-owned reason");
      return { state: { ...state, readEndWindow: { openedAt: context.now, deadlineAt: event.deadlineAt, reason:event.reason } }, commands: [] };
    }
    case "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED": {
      requirePhase(state, ["SEARCHING"], event.type);
      const remainingMs = Date.parse(event.deadlineAt) - Date.parse(context.now);
      if ((state.defaultBatchDeliveryWindow && Date.parse(state.defaultBatchDeliveryWindow.deadlineAt) >= Date.parse(context.now))
        || !Number.isFinite(remainingMs) || remainingMs < 0 || remainingMs > 45_000
        || defaultBatchDeliveryCandidateIds(state, context.now).length === 0) {
        throw new Error("Default batch delivery window requires a current eligible short batch inside the reserved deadline");
      }
      return { state: { ...state, defaultBatchDeliveryWindow: { openedAt: context.now, deadlineAt: event.deadlineAt } }, commands: [] };
    }
    case "AGENT_DECISION_FAILED":
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      {
        const { pendingUserQuestion: _pendingUserQuestion, ...remaining } = state;
      return {
        state: {
          ...remaining,
          phase: "FAILED",
          failure: { code: event.code, message: event.reason },
        },
        commands: [],
      };
      }
    case "AGENT_EXECUTION_FAILED":
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      if (state.slotRefreshCandidateId) {
        const {slotRefreshCandidateId: _target,refreshRequestedCandidateIds: _pending,readEndWindow: _reserve,...remaining}=state;
        return {state:{...remaining,phase:"PRESENT_RESULTS",failure:{code:event.code,message:event.reason}},commands:[]};
      }
      {
        const { pendingUserQuestion: _pendingUserQuestion, ...remaining } = state;
      return {
        state: {
          ...remaining,
          phase: "FAILED",
          failure: { code: event.code, message: event.reason },
        },
        commands: [],
      };
      }
    case "AGENT_LOOP_TERMINATED": {
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      if (state.slotRefreshCandidateId) {
        const {slotRefreshCandidateId: _target,refreshRequestedCandidateIds: _pending,readEndWindow: _reserve,...remaining}=state;
        return {state:{...remaining,phase:"PRESENT_RESULTS"},commands:[]};
      }
      const cancelled = event.termination === "CANCELLED";
      if (state.pendingResultBatchTarget !== undefined && (cancelled
        ? restaurantReadyCandidateIds(state, context.now).length === 0
        : !restaurantReadStopIsSystem(event.termination, state.failure?.code))) {
        const restored = restorePresentedBatch(state, cancelled ? "STOPPED" : "INCOMPLETE");
        if (restored) return { state: restored, commands: [] };
      }
      {
        const { pendingUserQuestion: _pendingUserQuestion, ...remaining } = state;
        if (!restaurantReadStopIsSystem(event.termination, state.failure?.code)) {
          const summary = restaurantUnverifiedReadSummary(state, context.now);
          const checks = [...Object.values(state.availabilityChecks), ...Object.values(state.factChecks ?? {})];
          const providers = [...new Set([...state.readEvidence.map(evidence => evidence.provider),
            ...checks.flatMap(check => [...(check.sourceProvider ? [check.sourceProvider] : []), ...(check.sourceAttempts ?? []).map(attempt => attempt.source)])])];
          const unreadSources = state.searchContinuation?.discoveryPlan?.entries.slice(state.searchContinuation.discoveryPlan.cursor).map(entry => entry.sourceId) ?? [];
          const { failure: _failure, readEndWindow: _readEndWindow, defaultBatchDeliveryWindow: _deliveryWindow, ...completed } = remaining;
          return { state: { ...completed, phase: "NO_VERIFIED_RESULT", noVerifiedResult: {
            ...summary, termination: { type: event.termination, reasonCode: event.reasonCode ?? state.failure?.code ?? `AGENT_LOOP_${event.termination}`, isSystemReason: false, initiator: "SYSTEM" }, endedAt: context.now, remainingGaps: [
              ...summary.remainingGaps.filter(gap => !gap.startsWith("MODEL_CALL_RESERVE:")),
              `AGENT_LOOP_${event.termination}: ${event.reason}${state.failure ? `; ${state.failure.code}: ${state.failure.message}` : ""}`,
              `Sources with recorded reads or attempts: ${providers.join(", ") || "none"}; unread discovery entries: ${unreadSources.join(", ") || "none recorded"}. Unread outlets and missing evidence remain unknown; this does not establish that all restaurants have no seats.`,
            ],
          } }, commands: [] };
        }
        return {
          state: {
            ...remaining,
            phase: "FAILED",
            failure: {
              code: event.termination === "NO_PROGRESS" && state.failure?.code === "GOOGLE_NETWORK_FAILED"
                ? state.failure.code : `AGENT_LOOP_${event.termination}`,
              message: event.reason,
            },
          },
          commands: [],
        };
      }
    }
    case "ALTERNATIVE_AREA_SEARCH_STARTED": {
      const draft = state.intentDraft;
      const area = draft?.area;
      const searched = state.alternativeAreaSearch?.searched ?? [];
      if (!draft || !area?.alternatives?.includes(event.area) || searched.includes(event.area)
        || draft.target?.selectionScope !== "OPEN_ENDED" || state.selectionSession?.deliveredCandidateIds.length || state.presentedResults
        || (event.automatic ? state.phase !== "SEARCHING" || state.alternativeAreaSearch !== undefined
          || state.pendingResultBatchTarget !== requestedResultBatchTarget(state.intent)
          : state.phase !== "NO_VERIFIED_RESULT" && state.phase !== "FAILED")) {
        throw new Error("Alternative area must come from an explicit either/or request without delivered results");
      }
      const updated = applyRestaurantIntentPatch(draft, { schemaVersion: "3",
        area: { query: event.area, alternatives: area.alternatives.filter(value => value !== event.area) },
      });
      const reset = resetForSemanticUpdate(state, updated);
      if (event.automatic) {
        reset.investigationRevision = state.investigationRevision ?? 0;
        if (state.pendingResultBatchTarget !== undefined) reset.pendingResultBatchTarget = state.pendingResultBatchTarget;
      }
      return { state: { ...reset, alternativeAreaSearch: { searched: [...searched, area.query], automatic: event.automatic } }, commands: [] };
    }
    case "SEARCH_COMPLETED":
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      {
        const searchContinuation = event.continuation ?? {
          intentFingerprint: restaurantSearchIntentFingerprint(event.request.intent),
          usedPageTokens: [],
          pagesRead: 1,
          exhausted: true,
        };
        if (searchContinuation.intentFingerprint !== restaurantSearchIntentFingerprint(event.request.intent)) {
          throw new Error("Search continuation does not match the authoritative search intent");
        }
        if (event.request.continuation && event.request.continuation.intentFingerprint !== searchContinuation.intentFingerprint) {
          throw new Error("Search response continuation does not match its request cursor");
        }
        const {
          selectedCandidateId: _selectedCandidateId,
          selectedOfferId: _selectedOfferId,
          presentedResults,
          reusingVisitCandidates: _reusedVisit,
          reusingVisitPriorityCandidateIds: _reusedVisitPriority,
          reusingVisitCandidateOrder: _reusedVisitOrder,
          reusingVisitFailedBookingSources: _reusedVisitFailures,
          pendingUserQuestion: _pendingUserQuestion,
          failure: _failure,
          ...remaining
        } = state;
      const isContinuation = sameSearchIntent(state.intent, event.request.intent);
      const pendingResultBatchTarget = state.pendingResultBatchTarget
        ?? (isContinuation ? undefined : requestedResultBatchTarget(event.request.intent));
      return {
        state: {
          ...remaining,
          phase: "SEARCHING",
          intent: structuredClone(event.request.intent),
          candidates: isContinuation ? mergeCandidates(state.candidates, event.candidates) : event.candidates.map((candidate) => structuredClone(candidate)),
          availability: isContinuation ? structuredClone(state.availability) : {},
          availabilityChecks: isContinuation ? structuredClone(state.availabilityChecks) : {},
          factChecks: isContinuation ? structuredClone(state.factChecks ?? {}) : {},
          readEvidence: isContinuation ? mergeEvidence(state.readEvidence, event.evidence) : event.evidence.map((item) => structuredClone(item)),
          searchContinuation: {
            ...structuredClone(searchContinuation),
            ...(isContinuation && event.request.continuation?.deferredNameResolutionCandidateIds
              ? { deferredNameResolutionCandidateIds: [...event.request.continuation.deferredNameResolutionCandidateIds] } : {}),
          },
          searchRevision: state.searchRevision + 1,
          ...(isContinuation && pendingResultBatchTarget !== undefined && presentedResults ? { presentedResults } : {}),
          ...(pendingResultBatchTarget !== undefined ? { pendingResultBatchTarget } : {}),
        },
        commands: [],
      };
      }
    case "SEARCH_FAILED":
      requirePhase(state, ["UNDERSTANDING", "NEEDS_INPUT", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      if (event.code === "GOOGLE_LOCATION_AMBIGUOUS") {
        return {
          state: {
            ...state,
            phase: "NEEDS_INPUT",
            pendingUserQuestion: { question: "That place name has multiple matching locations. Please enter its address, district, or a more specific station name." },
            failure: { code: event.code, message: event.reason },
          },
          commands: [],
        };
      }
      return {
        state: {
          ...state,
          phase: "SEARCHING",
          failure: { code: event.code ?? "SEARCH_FAILED", message: event.reason },
          ...(event.code === "GOOGLE_LOCAL_REQUEST_BUDGET_EXCEEDED"
            ? { sourceReadState: { ...(state.sourceReadState ?? { googlePlacesSearchBudget: "AVAILABLE" as const }), googlePlacesSearchBudget: "EXHAUSTED" as const } }
            : {}),
        },
        commands: [],
      };
    case "AVAILABILITY_FAILED":
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED"], event.type);
      return {
        state: { ...state, phase: "SEARCHING", failure: { code: "AVAILABILITY_FAILED", message: event.reason } },
        commands: [],
      };
    case "CANDIDATE_FACTS_CHECKED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED"], event.type);
      if (!event.request.candidateIds.every((candidateId) => state.candidates.some((candidate) => candidate.restaurant.id === candidateId))) {
        throw new Error("Candidate fact observation references an unknown candidate");
      }
      if (!event.request.candidateIds.every((candidateId) => event.factChecks[candidateId] !== undefined)) {
        throw new Error("Candidate fact observation is missing a check result");
      }
      for (const candidateId of event.request.candidateIds) {
        const check = event.factChecks[candidateId]!;
        if (!check.evidenceIds.every((evidenceId) => event.evidence.some((evidence) => evidence.evidenceId === evidenceId && evidence.candidateId === candidateId))) {
          throw new Error("Candidate fact check must reference evidence from the same observation");
        }
      }
      const { failure: _failure, factRefreshRequestedCandidateIds: priorFactRefreshRequestedCandidateIds, ...remaining } = state;
      const refreshed = new Set(event.request.candidateIds);
      const remainingFactRefresh = priorFactRefreshRequestedCandidateIds?.filter((candidateId) => !refreshed.has(candidateId)) ?? [];
      return {
        state: {
          ...remaining,
          phase: "SEARCHING",
          // Candidate fact reads are independent bounded observations.  A
          // later batch replaces only its own candidate entries; dropping the
          // prior map would make already-read candidates legal again.
          factChecks: {
            ...(state.factChecks ?? {}),
            ...Object.fromEntries(Object.entries(event.factChecks).map(([candidateId, check]) => {
              const evidenceProviders = [...new Set(check.evidenceIds.flatMap((evidenceId) => event.evidence
                .filter((evidence) => evidence.evidenceId === evidenceId && evidence.candidateId === candidateId)
                .map((evidence) => evidence.provider)))];
              // A check with evidence from multiple providers must be scoped by
              // its evidence IDs, not stamped with the batch's final provider.
              // An empty failed observation still belongs to its adapter.
              const evidenceSourceProvider = evidenceProviders.length === 1 && evidenceProviders[0] !== "MODEL_JUDGMENT"
                ? evidenceProviders[0] as NonNullable<RestaurantCandidateFactCheck["sourceProvider"]>
                : undefined;
              const sourceProvider: RestaurantCandidateFactCheck["sourceProvider"] = check.sourceProvider
                ?? evidenceSourceProvider
                ?? (evidenceProviders.length === 0 ? event.metadata.provider : undefined);
              const attemptedProviders = new Set(check.sourceAttempts?.map((attempt) => attempt.source)
                ?? (sourceProvider ? [sourceProvider] : evidenceProviders.filter((provider) => provider !== "MODEL_JUDGMENT")));
              const supersededEvidenceIds = [...new Set([
                ...(state.factChecks?.[candidateId]?.supersededEvidenceIds ?? []),
                ...state.readEvidence.filter((evidence) => evidence.candidateId === candidateId && evidence.kind === "RESTAURANT_FACT"
                  && evidence.provider !== "MODEL_JUDGMENT" && (attemptedProviders.has(evidence.provider)
                    || (event.request.recheck && state.factChecks?.[candidateId]?.evidenceIds.includes(evidence.evidenceId)))
                  && !check.evidenceIds.includes(evidence.evidenceId)).map((evidence) => evidence.evidenceId),
              ])];
              const storedCheck: RestaurantCandidateFactCheck = {
                ...structuredClone(check),
                ...(sourceProvider !== undefined ? { sourceProvider } : {}),
                supersededEvidenceIds,
              };
              return [candidateId, storedCheck];
            })) as Record<string, RestaurantCandidateFactCheck>,
          },
          readEvidence: mergeEvidence(state.readEvidence, event.evidence),
          ...(remainingFactRefresh.length ? { factRefreshRequestedCandidateIds: remainingFactRefresh } : {}),
          ...(event.metadata.failureCode === "GOOGLE_LOCAL_REQUEST_BUDGET_EXCEEDED"
            ? {
                failure: { code: event.metadata.failureCode, message: "The local per-run Google request budget is exhausted" },
                sourceReadState: { ...(state.sourceReadState ?? { googlePlacesSearchBudget: "AVAILABLE" as const }), googlePlacesSearchBudget: "EXHAUSTED" as const },
              }
            : {}),
        },
        commands: [],
      };
    }
    case "AVAILABILITY_REFRESH_REQUESTED": {
      requirePhase(state, ["PRESENT_RESULTS", "NO_VERIFIED_RESULT"], event.type);
      const allowedIds = state.phase === "NO_VERIFIED_RESULT" ? failedSourceRetryCandidateIds(state, context.now) : state.presentedResults?.candidateIds ?? [];
      if (!allowedIds.length || event.candidateIds.length === 0 || new Set(event.candidateIds).size !== event.candidateIds.length) {
        throw new Error("Availability refresh requires unique previously presented candidates");
      }
      if (!event.candidateIds.every((candidateId) => allowedIds.includes(candidateId))) {
        throw new Error("Availability refresh is limited to previously presented candidates");
      }
      const { presentedResults, failure: _failure, readEndWindow: _readEndWindow, replenishmentNotice: _notice, noVerifiedResult: _noResult, ...remaining } = state;
      if (event.targeted) {
        if (state.phase!=="PRESENT_RESULTS" || !presentedResults || event.candidateIds.length!==1)
          throw new Error("A booking-card refresh requires one currently presented candidate");
        const id=event.candidateIds[0]!;
        const {[id]:_offers,...availability}=state.availability;
        const availabilityChecks = {...state.availabilityChecks,
          [id]: {status:"UNKNOWN" as const,checkedAt:context.now,evidenceIds:[],slotRefresh:true as const}};
        return {state:{...remaining,phase:"SEARCHING",availability,availabilityChecks,presentedResults,
          slotRefreshCandidateId:id,refreshRequestedCandidateIds:[id]},commands:[]};
      }
      return {
        state: { ...remaining, phase: "SEARCHING", refreshRequestedCandidateIds: [...event.candidateIds] },
        commands: [],
      };
    }
    case "CANDIDATE_FACTS_REFRESH_REQUESTED": {
      requirePhase(state, ["PRESENT_RESULTS"], event.type);
      if (!state.presentedResults || event.candidateIds.length === 0 || new Set(event.candidateIds).size !== event.candidateIds.length) {
        throw new Error("Recommendation refresh requires unique previously presented candidates");
      }
      if (!event.candidateIds.every((candidateId) => state.presentedResults!.candidateIds.includes(candidateId))) {
        throw new Error("Recommendation refresh is limited to previously presented candidates");
      }
      const { presentedResults: _presentedResults, failure: _failure, readEndWindow: _readEndWindow, replenishmentNotice: _notice, ...remaining } = state;
      return { state: { ...remaining, phase: "SEARCHING", factRefreshRequestedCandidateIds: [...event.candidateIds] }, commands: [] };
    }
    case "AVAILABILITY_CHECKED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED"], event.type);
      ensureAvailabilityObservation(event.request, event.offers, event.availabilityChecks);
      const availability = structuredClone(state.availability);
      const availabilityChecks = structuredClone(state.availabilityChecks);
      const candidates = structuredClone(state.candidates);
      for (const candidateId of event.request.candidateIds) {
        availability[candidateId] = event.offers
          .filter((offer) => offer.restaurantId === candidateId)
          .map((offer) => structuredClone(offer));
        availabilityChecks[candidateId] = {
          ...structuredClone(event.availabilityChecks[candidateId]!),
          ...(candidateId===state.slotRefreshCandidateId ? {slotRefresh:true} : {}),
          sourceProvider: event.availabilityChecks[candidateId]!.sourceProvider ?? event.metadata.provider,
          ...(event.availabilityChecks[candidateId]!.sourceAttempts
            ? {}
            : event.metadata.providerAttempts
              ? {
                  sourceAttempts: event.metadata.providerAttempts
                    .filter((attempt) => attempt.candidateId === candidateId)
                    .map((attempt) => ({
                      source: attempt.provider,
                      outcome: attempt.outcome === "PROVIDER_FAILURE" ? "FAILED" as const : attempt.outcome,
                      ...(attempt.failureCode ? { reasonCode: attempt.failureCode } : {}),
                    })),
                }
              : {}),
          requestFingerprint: restaurantAvailabilityRequestFingerprint(event.request),
        };
      }
      for (const update of event.candidateFactUpdates ?? []) {
        const candidate = candidates.find((item) => item.restaurant.id === update.candidateId);
        if (!candidate) throw new Error(`Candidate fact update references unknown candidate ${update.candidateId}`);
        if (!update.evidenceIds.every((id) => event.evidence.some((evidence) => evidence.evidenceId === id && evidence.candidateId === update.candidateId))) {
          throw new Error("Candidate fact update must reference evidence from the same availability observation");
        }
        candidate.matchReasons = [...new Set([...candidate.matchReasons, ...update.matchReasons])];
      }
      {
        const { failure: _failure, refreshRequestedCandidateIds: priorRefreshRequestedCandidateIds, slotRefreshCandidateId, ...remaining } = state;
        const refreshed = new Set(event.request.candidateIds);
        const remainingRefresh = priorRefreshRequestedCandidateIds?.filter((candidateId) => !refreshed.has(candidateId)) ?? [];
        const superseded = new Set(event.request.recheck?.previousEvidenceIds);
        const evidence = event.evidence.map((item) => item.candidateId && event.request.recheck
          ? {...item,supersedesEvidenceIds:event.metadata.candidateTimings
            ? state.readEvidence.filter(prior=>prior.candidateId===item.candidateId&&superseded.has(prior.evidenceId)).map(prior=>prior.evidenceId)
            : [...event.request.recheck.previousEvidenceIds]}
          : structuredClone(item));
        const updated: RestaurantTaskState = {...remaining,phase:"SEARCHING",availability,availabilityChecks,candidates,
          readEvidence:[...state.readEvidence,...evidence],
          ...(remainingRefresh.length ? { refreshRequestedCandidateIds: remainingRefresh } : {})};
        if (slotRefreshCandidateId) {
          if (event.request.candidateIds.length!==1 || !refreshed.has(slotRefreshCandidateId) || !state.presentedResults)
            throw new Error("Availability refresh result must describe the targeted card");
          const presentation = state.presentedResults;
          const targetEvidenceIds = new Set(state.readEvidence.filter(item=>item.candidateId===slotRefreshCandidateId).map(item=>item.evidenceId));
          const required = restaurantPresentationEvidenceIds(updated,slotRefreshCandidateId,context.now);
          return {state:{...updated,phase:"PRESENT_RESULTS",presentedResults:{...presentation,
            evidenceIds:[...new Set([...presentation.evidenceIds.filter(id=>!targetEvidenceIds.has(id)),...(required??[])])],
            conditionStates:{...presentation.conditionStates,
              [slotRefreshCandidateId]:assessRestaurantConditions(state.intentDraft!,restaurantCurrentFactEvidence(updated,slotRefreshCandidateId),context.now,required)},
          }},commands:[]};
        }
        return {
          state: updated,
          commands: [],
        };
      }
    }
    case "RESULTS_PRESENTED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED", "PRESENT_RESULTS"], event.type);
      if (state.phase === "PRESENT_RESULTS" && event.candidateIds.some((candidateId) => state.selectionSession?.deliveredCandidateIds.includes(candidateId))) {
        throw new Error("A subsequent result batch must contain only previously unshown candidates");
      }
      const validation = validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: event.candidateIds }, context.now);
      if (validation.status !== "ALLOWED") {
        throw new Error(`Results presentation is not grounded: ${validation.status === "REJECTED" ? validation.reason : "authorization is not applicable"}`);
      }
      const availableEvidence = new Set(state.readEvidence.map((item) => item.evidenceId));
      if (event.evidenceIds.length === 0 || !event.evidenceIds.every((id) => availableEvidence.has(id))) {
        throw new Error("Results presentation must reference current authoritative evidence");
      }
      const citedEvidence = new Set(event.evidenceIds);
      if (event.candidateIds.some(id => restaurantPresentationEvidenceIds(state, id, context.now)?.some(required => !citedEvidence.has(required)))) {
        throw new Error("Results presentation omitted current required evidence citations");
      }
      const { pendingResultBatchTarget: _pendingResultBatchTarget, progressiveBatchCandidateIds: _progressiveBatch, progressiveRetiredCandidateIds: _progressiveRetired, defaultBatchDeliveryWindow: _defaultBatchDeliveryWindow, noVerifiedResult: _noResult, replenishmentNotice: _notice, ...remaining } = state;
      const resultBatchTarget = state.pendingResultBatchTarget === undefined
        ? undefined
        : { candidateCount: state.pendingResultBatchTarget, met: event.candidateIds.length === state.pendingResultBatchTarget };
      return {
        state: {
          ...remaining,
          phase: "PRESENT_RESULTS",
          presentedResults: { candidateIds: [...event.candidateIds], evidenceIds: [...event.evidenceIds], presentedAt: context.now, conditionStates: Object.fromEntries(event.candidateIds.map(id => [id, assessRestaurantConditions(state.intentDraft!, restaurantCurrentFactEvidence(state, id), context.now, restaurantPresentationEvidenceIds(state, id, context.now))])) },
          selectionSession: {
            deliveredCandidateIds: [...new Set([...(state.selectionSession?.deliveredCandidateIds ?? []), ...event.candidateIds])],
            viewedCandidateIds: [...(state.selectionSession?.viewedCandidateIds ?? [])],
            shortlistCandidateIds: [...(state.selectionSession?.shortlistCandidateIds ?? [])],
            ...(state.selectionSession?.feedback?.length ? { feedback: [...state.selectionSession.feedback] } : {}),
            ...(resultBatchTarget ? { resultBatchTarget } : {}),
          },
        },
        commands: [],
      };
    }
    case "NEXT_BATCH_REPLENISHMENT_REQUESTED": {
      requirePhase(state, ["PRESENT_RESULTS", "NO_VERIFIED_RESULT"], event.type);
      if (!Number.isSafeInteger(event.targetCandidateCount) || event.targetCandidateCount < 1 || event.targetCandidateCount > 3) {
        throw new Error("A requested next result batch must have a bounded target of one to three candidates");
      }
      if ((state.phase === "NO_VERIFIED_RESULT" || state.replenishmentNotice) ? !canContinueRestaurantRead(state, context.now) : !state.presentedResults?.candidateIds.length) throw new Error("Another result batch requires presented results or proven unread work");
      const { readEndWindow: _end, defaultBatchDeliveryWindow: _delivery, progressiveBatchCandidateIds: _progressiveBatch, progressiveRetiredCandidateIds: _progressiveRetired, failure: _failure, replenishmentNotice: _notice, ...remaining } = state;
      return {
        state: {
          ...remaining,
          phase: "SEARCHING",
          ...(state.alternativeAreaSearch?.automatic
            ? { alternativeAreaSearch: { ...state.alternativeAreaSearch, automatic: false } } : {}),
          pendingResultBatchTarget: event.targetCandidateCount,
        },
        commands: [],
      };
    }
    case "RESULT_VIEWED": {
      requirePhase(state, ["PRESENT_RESULTS"], event.type);
      if (!state.presentedResults?.candidateIds.includes(event.candidateId)) {
        throw new Error("A result can be viewed only from the current presented batch");
      }
      return {
        state: {
          ...state,
          selectionSession: {
            deliveredCandidateIds: [...(state.selectionSession?.deliveredCandidateIds ?? state.presentedResults.candidateIds)],
            viewedCandidateIds: [...new Set([...(state.selectionSession?.viewedCandidateIds ?? []), event.candidateId])],
            shortlistCandidateIds: [...(state.selectionSession?.shortlistCandidateIds ?? [])],
            ...(state.selectionSession?.feedback?.length ? { feedback: [...state.selectionSession.feedback] } : {}),
            ...(state.selectionSession?.resultBatchTarget ? { resultBatchTarget: structuredClone(state.selectionSession.resultBatchTarget) } : {}),
          },
        },
        commands: [],
      };
    }
    case "SHORTLIST_UPDATED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED", "PRESENT_RESULTS", "NO_VERIFIED_RESULT"], event.type);
      if (!state.candidates.some((candidate) => candidate.restaurant.id === event.candidateId) && !state.selectionSession?.shortlistCandidateIds.includes(event.candidateId)) {
        throw new Error("A shortlist entry must reference a discovered restaurant candidate");
      }
      const prior = state.selectionSession?.shortlistCandidateIds ?? [];
      const shortlistCandidateIds = event.shortlisted
        ? [...new Set([...prior, event.candidateId])]
        : prior.filter((candidateId) => candidateId !== event.candidateId);
      return {
        state: {
          ...state,
          selectionSession: {
            deliveredCandidateIds: [...(state.selectionSession?.deliveredCandidateIds ?? state.presentedResults?.candidateIds ?? [])],
            viewedCandidateIds: [...(state.selectionSession?.viewedCandidateIds ?? [])],
            shortlistCandidateIds,
            ...(state.selectionSession?.feedback?.length ? { feedback: [...state.selectionSession.feedback] } : {}),
            ...(state.selectionSession?.resultBatchTarget ? { resultBatchTarget: structuredClone(state.selectionSession.resultBatchTarget) } : {}),
          },
        },
        commands: [],
      };
    }
    case "SELECTION_FEEDBACK_RECORDED": {
      requirePhase(state, ["PRESENT_RESULTS"], event.type);
      const feedback = event.feedback.trim();
      if (!feedback || feedback.length > 300) throw new Error("Selection feedback must be a non-empty bounded user statement");
      return {
        state: {
          ...state,
          selectionSession: {
            deliveredCandidateIds: [...(state.selectionSession?.deliveredCandidateIds ?? state.presentedResults?.candidateIds ?? [])],
            viewedCandidateIds: [...(state.selectionSession?.viewedCandidateIds ?? [])],
            shortlistCandidateIds: [...(state.selectionSession?.shortlistCandidateIds ?? [])],
            feedback: [...new Set([...(state.selectionSession?.feedback ?? []), feedback])],
            ...(state.selectionSession?.resultBatchTarget ? { resultBatchTarget: structuredClone(state.selectionSession.resultBatchTarget) } : {}),
          },
        },
        commands: [],
      };
    }
    case "READ_ENDED_NO_VERIFIED_RESULT": {
      requirePhase(state, ["UNDERSTANDING", "SEARCHING", "SELECTION_REQUIRED"], event.type);
      const validation = validateRestaurantAction(state, { type: "END_READ" }, context.now);
      if (validation.status !== "ALLOWED") throw new Error(`Read cannot end normally: ${validation.status === "REJECTED" ? validation.reason : "authorization is not applicable"}`);
      const known = new Set(state.candidates.map((candidate) => candidate.restaurant.id));
      if (!event.investigatedCandidateIds.every((candidateId) => known.has(candidateId)) || !event.unresolvedCandidateIds.every((candidateId) => known.has(candidateId))) {
        throw new Error("Normal read completion must only describe known candidates");
      }
      const restored = restorePresentedBatch(state, state.readEndWindow ? "INCOMPLETE" : "NO_MORE_RESULTS");
      if (restored) return { state: restored, commands: [] };
      const { failure, ...remaining } = state;
      return {
        state: {
          ...remaining,
          ...(failure && failure.code !== "DELIVERY_RESERVE_REACHED" ? { failure } : {}),
          phase: "NO_VERIFIED_RESULT",
          noVerifiedResult: {
            termination: { type: "END_READ", reasonCode: "AGENT_END_READ", isSystemReason: false, initiator: "AGENT" },
            endedAt: context.now,
            investigatedCandidateIds: [...event.investigatedCandidateIds],
            unresolvedCandidateIds: [...event.unresolvedCandidateIds],
            remainingGaps: [...event.remainingGaps],
          },
        },
        commands: [],
      };
    }
    case "CANDIDATE_SELECTED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED"], event.type);
      const candidate = state.candidates.find((item) => item.restaurant.id === event.candidateId);
      if (!candidate) throw new Error(`Candidate not found: ${event.candidateId}`);
      if (event.offerId && !state.availability[event.candidateId]?.some((offer) => offer.id === event.offerId)) {
        throw new Error(`Offer not found for candidate: ${event.offerId}`);
      }
      const { selectedOfferId: _selectedOfferId, ...remaining } = state;
      return {
        state: { ...remaining, phase: "SEARCHING", selectedCandidateId: candidate.restaurant.id, ...(event.offerId ? { selectedOfferId: event.offerId } : {}) },
        commands: [],
      };
    }
    case "BOOKING_PROPOSED": {
      requirePhase(state, ["SEARCHING", "SELECTION_REQUIRED"], event.type);
      if (state.selectedCandidateId !== event.candidateId || state.selectedOfferId !== event.offerId) {
        throw new Error("Booking proposal requires the selected candidate and offer");
      }
      const selection = selectedBooking(state);
      return { state: { ...state, phase: "AWAITING_AUTHORIZATION", proposal: createProposal(context, selection) }, commands: [] };
    }
    case "AUTHORIZE": {
      requirePhase(state, ["AWAITING_AUTHORIZATION"], event.type);
      if (!state.proposal) throw new Error("Cannot authorize without an action proposal");
      if (event.authorization.proposalId !== state.proposal.id) {
        throw new Error("Authorization must bind the current booking proposal");
      }
      const selection = selectedBooking(state);
      return {
        state: { ...state, authorization: event.authorization },
        commands: [{ type: "EVALUATE_BOOKING_POLICY", category: "POLICY", idempotencyKey: `${context.taskId}:policy:${state.proposal.id}:${event.authorization.id}`, proposal: state.proposal, authorization: event.authorization, offerExpiresAt: selection.offer.expiresAt }],
      };
    }
    case "POLICY_APPROVED": {
      requirePhase(state, ["AWAITING_AUTHORIZATION"], event.type);
      if (!state.proposal || !state.authorization) throw new Error("Policy approval requires proposal and authorization");
      const selection = selectedBooking(state);
      const attemptId = context.createId("attempt");
      return {
        state: { ...state, phase: "EXECUTING", activeAttemptId: attemptId },
        commands: [{ type: "COMMIT_BOOKING", category: "EXTERNAL_WRITE", idempotencyKey: `${context.taskId}:commit:${state.proposal.id}`, attemptId, proposal: state.proposal, authorization: state.authorization, selection }],
      };
    }
    case "POLICY_DENIED":
      requirePhase(state, ["AWAITING_AUTHORIZATION"], event.type);
      return { state: { ...state, failure: { code: event.code, message: "Policy rejected the booking action" } }, commands: [] };
    case "COMMIT_SUCCEEDED": {
      requirePhase(state, ["EXECUTING"], event.type);
      requireAttemptMatches(state, event.result.attemptId, event.type);
      return {
        state: { ...state, phase: "VERIFYING", activeAttemptId: event.result.attemptId, lastExecutionResult: event.result },
        commands: [{ type: "VERIFY_BOOKING", category: "VERIFY", idempotencyKey: `${context.taskId}:verify:${event.result.attemptId}`, attemptId: event.result.attemptId, selection: selectedBooking(state), executionResult: event.result }],
      };
    }
    case "COMMIT_FAILED":
      requirePhase(state, ["EXECUTING"], event.type);
      requireAttemptMatches(state, event.result.attemptId, event.type);
      return { state: returnToSelection(state, { code: "COMMIT_FAILED", message: event.result.reason }, event.result), commands: [] };
    case "COMMIT_UNCERTAIN": {
      requirePhase(state, ["EXECUTING"], event.type);
      requireAttemptMatches(state, event.result.attemptId, event.type);
      return {
        state: { ...state, phase: "OUTCOME_UNKNOWN", activeAttemptId: event.result.attemptId, lastExecutionResult: event.result, failure: { code: "SIDE_EFFECT_UNCERTAIN", message: event.result.reason } },
        commands: [{ type: "VERIFY_BOOKING", category: "VERIFY", idempotencyKey: `${context.taskId}:verify:${event.result.attemptId}`, attemptId: event.result.attemptId, selection: selectedBooking(state), executionResult: event.result }],
      };
    }
    case "BOOKING_VERIFIED":
      requirePhase(state, ["VERIFYING", "OUTCOME_UNKNOWN"], event.type);
      requireAttemptMatches(state, event.evidence.attemptId, event.type);
      return { state: { ...state, phase: "BOOKED_VERIFIED", evidence: event.evidence, reservation: { providerReference: event.evidence.claims.providerReference, restaurantId: event.evidence.claims.restaurantId, dateTime: event.evidence.claims.dateTime, partySize: event.evidence.claims.partySize } }, commands: [] };
    case "BOOKING_ABSENT":
      requirePhase(state, ["VERIFYING", "OUTCOME_UNKNOWN"], event.type);
      return { state: returnToSelection(state, { code: "BOOKING_ABSENT", message: `Provider confirmed no booking at ${event.checkedAt}` }, state.lastExecutionResult), commands: [] };
    case "VERIFICATION_INCONCLUSIVE":
      requirePhase(state, ["VERIFYING", "OUTCOME_UNKNOWN"], event.type);
      return { state: { ...state, phase: "OUTCOME_UNKNOWN", ...(event.evidence ? { evidence: event.evidence } : {}), failure: { code: "OUTCOME_UNKNOWN", message: "Booking result could not be verified" } }, commands: [] };
    default:
      throw new Error(`Unsupported restaurant event: ${(event as { type: string }).type}`);
  }
}

function transition(
  state: Readonly<RestaurantTaskState>,
  event: Readonly<RestaurantEvent>,
  context: TaskContext,
): TransitionResult<RestaurantTaskState, RestaurantCommand> {
  const result = reduceEvent(state, event, context);
  const next = result.state;
  // The marker is recorded by the live application. Historical events replay
  // with their original selection semantics and never acquire new commitments.
  if ("progressiveBatch" in event && event.progressiveBatch
    && next.pendingResultBatchTarget !== undefined
    && next.intentDraft?.target?.selectionScope === "OPEN_ENDED"
    && !(next.intentDraft.target.goal === "RECOMMENDATION" && next.intentDraft.target.requestedResultCount === 1)
    && !next.slotRefreshCandidateId
    && (next.phase === "SEARCHING" || next.phase === "SELECTION_REQUIRED")) {
    const eligible = assessRestaurantRead(next, context.now).presentation.filter(item => item.eligible).map(item => item.candidateId);
    const previous = next.progressiveBatchCandidateIds ?? [];
    next.progressiveBatchCandidateIds = restaurantProgressiveBatchCandidateIds(next, eligible);
    const retired = previous.filter(id => !next.progressiveBatchCandidateIds!.includes(id));
    if (retired.length) {
      next.progressiveRetiredCandidateIds = [...new Set([...(next.progressiveRetiredCandidateIds ?? []), ...retired])];
    }
  } else if (next.phase === "NO_VERIFIED_RESULT" || next.phase === "PRESENT_RESULTS") {
    const exposed = [...(state.progressiveRetiredCandidateIds ?? []), ...(state.progressiveBatchCandidateIds ?? [])];
    if (exposed.length) {
      // A restored previous batch is not a new delivery. Its still-qualified
      // unfinished candidates remain available to resume the interrupted read.
      const unfinished = next.replenishmentNotice ? restaurantReadyCandidateIds(state, context.now) : [];
      const delivered = exposed.filter(id => !unfinished.includes(id));
      if (delivered.length) {
        const session = next.selectionSession ?? { deliveredCandidateIds: [], viewedCandidateIds: [], shortlistCandidateIds: [] };
        next.selectionSession = { ...session, deliveredCandidateIds: [...new Set([...session.deliveredCandidateIds, ...delivered])] };
      }
    }
    delete next.progressiveBatchCandidateIds;
    delete next.progressiveRetiredCandidateIds;
  }
  return result;
}

export const restaurantBookingTaskDefinition: TaskDefinition<RestaurantTaskState, RestaurantEvent, RestaurantCommand, RestaurantOutcome> = {
  type: "restaurant.booking",
  version: "24",
  create() {
    return {
      schemaVersion: "25",
      phase: "UNDERSTANDING",
      candidates: [],
      availability: {},
      availabilityChecks: {},
      readEvidence: [],
      searchRevision: 0,
    };
  },
  transition,
  getLifecycleState(state) { return state.pageQuestion && !state.pageQuestion.result ? "RUNNING" : lifecycleFor(state.phase); },
  evaluateOutcome(state) {
    if (state.phase === "BOOKED_VERIFIED" && state.reservation) return { status: "BOOKED_VERIFIED", reservation: state.reservation };
    // Presentation is a paused selection state rather than a terminal task
    // outcome, so persistence/reload can accept later browse or feedback events.
    if (state.phase === "NO_VERIFIED_RESULT" && state.noVerifiedResult) return {
      status: "NO_VERIFIED_RESULT",
      investigatedCandidateIds: [...state.noVerifiedResult.investigatedCandidateIds],
      unresolvedCandidateIds: [...state.noVerifiedResult.unresolvedCandidateIds],
      remainingGaps: [...state.noVerifiedResult.remainingGaps],
    };
    if (state.phase === "OUTCOME_UNKNOWN" && state.activeAttemptId) return { status: "OUTCOME_UNKNOWN", attemptId: state.activeAttemptId };
    if (state.phase === "FAILED" && state.failure) return { status: "FAILED", reason: state.failure.message };
    return null;
  },
};
