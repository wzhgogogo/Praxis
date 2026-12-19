import {canSettlePageQuestion} from './read-assessment.js';
import {restaurantReadActionFits,restaurantReadClosing} from "./read-time-reserve.js";
import { orderAvailabilityCandidates } from "./candidate-read-priority.js";
import { observedCandidateAvailabilityPath } from "./candidate-read-observations.js";
import type { RestaurantAgentAction } from "./agent-action.js";
import { type AvailabilityOffer, type RestaurantTaskState } from "./contracts.js";
import { completeRestaurantIntent, completeRestaurantSearchIntent, restaurantDiscoveryMissingFields } from "./intent-state.js";
import {namedOutletCandidateResolved,namedOutletCandidateCanInvestigate,namedOutletIdentityPrefix} from "./named-outlet-resolution.js";
import {
  assessRestaurantRead, immediateRequestWindowExpired,
  distinctDiscoveryResultCandidateIds, restaurantPendingBatchExcludedCandidateIds, restaurantPresentableCandidateIds,
  discoveryShortBatchDeliveryReady,
  discoveryPlanSearchBlockReason, weakNameResolutionWindow,
  type RestaurantPresentationReadiness,
} from "./read-assessment.js";

function candidateCorrection(reason: string, ids: readonly string[]): string {
  return reason + (ids.length ? " Legal candidates: " + ids.slice(0, 3).join(", ") + "." : " There are no legal candidates for this action.");
}

export type RestaurantActionRejectionCode =
  | "TASK_TERMINAL"
  | "INTENT_INCOMPLETE"
  | "CANDIDATE_UNKNOWN"
  | "OFFER_UNKNOWN"
  | "OFFER_CANDIDATE_MISMATCH"
  | "SCHEDULE_MISMATCH"
  | "OFFER_STALE"
  | "SELECTION_REQUIRED"
  | "ACTIVE_ATTEMPT"
  | "OUTCOME_UNKNOWN"
  | "AVAILABILITY_NOT_CHECKABLE"
  | "AVAILABILITY_ALREADY_CHECKED"
  | "REFRESH_TARGET_REQUIRED"
  | "PRESENTATION_READY"
  | "AVAILABILITY_BATCH_LIMIT"
  | "PRESENTATION_EVIDENCE_MISSING"
  | "FACTS_ALREADY_CHECKED"
  | "DISCOVERY_UNAVAILABLE"
  | "READ_BUDGET_EXHAUSTED"
  | "READ_TIME_RESERVED";

/** A browser/read batch is bounded separately from the discovery pool and UI. */
export const MAX_AVAILABILITY_CHECK_BATCH = 3;

export type RestaurantActionValidation =
  | { status: "ALLOWED" }
  | { status: "REQUIRES_AUTHORIZATION" }
  | { status: "REJECTED"; code: RestaurantActionRejectionCode; reason: string };

function rejected(code: RestaurantActionRejectionCode, reason: string): RestaurantActionValidation {
  return { status: "REJECTED", code, reason };
}

function isTerminal(state: Readonly<RestaurantTaskState>): boolean {
  return state.phase === "BOOKED_VERIFIED" || state.phase === "NO_VERIFIED_RESULT" || state.phase === "OUTCOME_UNKNOWN" || state.phase === "FAILED";
}

/** Compatibility projection; all logic belongs to read-assessment.ts. */
export function restaurantPresentationReadiness(state: Readonly<RestaurantTaskState>, now: string): RestaurantPresentationReadiness[] {
  return assessRestaurantRead(state, now).presentation;
}

function candidate(state: Readonly<RestaurantTaskState>, candidateId: string) {
  return state.candidates.find((item) => item.restaurant.id === candidateId);
}

function offer(state: Readonly<RestaurantTaskState>, candidateId: string, offerId: string): AvailabilityOffer | undefined {
  return state.availability[candidateId]?.find((item) => item.id === offerId);
}

function freshOffer(
  state: Readonly<RestaurantTaskState>,
  candidateId: string,
  offerId: string,
  now: string,
): RestaurantActionValidation | AvailabilityOffer {
  const found = offer(state, candidateId, offerId);
  if (!found) return rejected("OFFER_UNKNOWN", `Offer ${offerId} is not available for candidate ${candidateId}`);
  if (found.restaurantId !== candidateId) {
    return rejected("OFFER_CANDIDATE_MISMATCH", "Offer restaurant identity does not match its candidate");
  }
  if (Date.parse(found.expiresAt) <= Date.parse(now)) {
    return rejected("OFFER_STALE", `Offer ${offerId} has expired`);
  }
  if (found.bookingRecheckRequired) {
    return rejected("OFFER_STALE", `Offer ${offerId} requires a fresh pre-booking availability and terms check`);
  }
  return found;
}

function requireCompleteIntent(state: Readonly<RestaurantTaskState>):
  | { valid: true; intent: NonNullable<ReturnType<typeof completeRestaurantIntent>> }
  | { valid: false; verdict: RestaurantActionValidation } {
  const intent = completeRestaurantIntent(state.intentDraft);
  return intent
    ? { valid: true, intent }
    : { valid: false, verdict: rejected("INTENT_INCOMPLETE", "Restaurant intent is missing required fields") };
}

function requireCompleteSearchIntent(state: Readonly<RestaurantTaskState>):
  | { valid: true; intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>> }
  | { valid: false; verdict: RestaurantActionValidation } {
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  return intent
    ? { valid: true, intent }
    : { valid: false, verdict: rejected("INTENT_INCOMPLETE", "Restaurant search intent is missing required fields") };
}

/** A short result batch is truthful only after every ordinary bounded read is unavailable. */
function resultTargetCannotBeMetWithFurtherRead(state: Readonly<RestaurantTaskState>, now: string): boolean {
  const assessment = assessRestaurantRead(state, now);
  if (restaurantReadClosing(state, now)) return true;
  const discoveryAvailable = state.sourceReadState?.googlePlacesSearchBudget !== "EXHAUSTED" && state.searchContinuation?.exhausted !== true;
  return !discoveryAvailable && assessment.factInvestigableCandidateIds.length === 0 && assessment.checkableCandidateIds.length === 0;
}

/** Only the product default first batch may spend its final read window on delivery. */
export function defaultBatchDeliveryCandidateIds(state: Readonly<RestaurantTaskState>, now: string): string[] {
  if (state.phase !== "SEARCHING" || state.pendingResultBatchTarget !== 3
    || state.intentDraft?.target?.selectionScope !== "OPEN_ENDED"
    || state.intentDraft.target.requestedResultCount !== undefined
    || (state.selectionSession?.deliveredCandidateIds.length ?? 0) > 0
    || state.refreshRequestedCandidateIds?.length || state.factRefreshRequestedCandidateIds?.length) return [];
  const eligible = restaurantPresentableCandidateIds(state, now);
  return eligible.length >= 1 && eligible.length <= 2 ? eligible : [];
}

/** After discovery is exhausted, optional fact reads on already qualified cards need not delay delivery. */
export function exhaustedDefaultBatchCandidateIds(state: Readonly<RestaurantTaskState>, now: string): string[] {
  if (state.searchContinuation?.exhausted !== true) return [];
  const eligible = defaultBatchDeliveryCandidateIds(state, now);
  if (!eligible.length) return [];
  const assessment = assessRestaurantRead(state, now);
  return [...assessment.factInvestigableCandidateIds, ...assessment.checkableCandidateIds]
    .every(id => eligible.includes(id)) ? eligible : [];
}

/** Stop the first availability batch when only name lookups remain. */
export function defaultBatchHasOnlyNameResolutionRemaining(state: Readonly<RestaurantTaskState>, now: string): boolean {
  if (state.intentDraft?.target?.goal !== "AVAILABILITY") return false;
  const ready = defaultBatchDeliveryCandidateIds(state, now);
  if (ready.length !== 2) return false;
  const assessment = assessRestaurantRead(state, now);
  const pending = new Set([...assessment.checkableCandidateIds, ...assessment.factInvestigableCandidateIds]);
  const remaining = assessment.presentation.filter(item => !item.eligible && pending.has(item.candidateId));
  const instant = Date.parse(now);
  return remaining.length > 0 && remaining.every(({candidateId}) =>
    observedCandidateAvailabilityPath(state.readEvidence, candidateId, now, state.availabilityChecks[candidateId], state.reusingVisitFailedBookingSources?.[candidateId]) === "NAME_RESOLUTION"
    // Fresh inventory can still qualify after a fact read without a name lookup.
    && !state.availability[candidateId]?.some(offer => Date.parse(offer.displayExpiresAt ?? offer.expiresAt) > instant));
}

export function defaultBatchDeliveryWindowActive(state: Readonly<RestaurantTaskState>, now: string): boolean {
  const window = state.defaultBatchDeliveryWindow;
  const current = Date.parse(now);
  return window !== undefined && Number.isFinite(current)
    && current >= Date.parse(window.openedAt) && current <= Date.parse(window.deadlineAt)
    && defaultBatchDeliveryCandidateIds(state, now).length > 0;
}

export interface RestaurantReadBudgetStatus { remainingModelCalls?: number | undefined; browserModelBudgetExhausted?: boolean; remainingAutomaticMs?: number }

export function restaurantReadBudgetExhausted(state: Readonly<RestaurantTaskState>, budget: RestaurantReadBudgetStatus = {}): boolean {
  return budget.remainingModelCalls !== undefined && budget.remainingModelCalls <= 0 || budget.browserModelBudgetExhausted === true
    || state.failure?.code === "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED" || state.failure?.code === "MODEL_CALL_BUDGET_EXHAUSTED";
}

export function visitReuseBlocksSearch(
  state: Readonly<RestaurantTaskState>,
  now: string,
  assessment?: ReturnType<typeof assessRestaurantRead>,
): boolean {
  if (!state.reusingVisitCandidates) return false;
  const readiness = assessment ?? assessRestaurantRead(state, now);
  const eligible = distinctDiscoveryResultCandidateIds(state, readiness.presentation.filter(item => item.eligible).map(item => item.candidateId));
  return eligible.length >= (state.pendingResultBatchTarget ?? 1)
    || state.intentDraft?.target?.goal === "AVAILABILITY" && readiness.checkableCandidateIds.length > 0;
}

/** Domain-owned invariant guard. It never chooses an action and never invokes a provider. */
export function validateRestaurantAction(
  state: Readonly<RestaurantTaskState>,
  action: RestaurantAgentAction,
  now: string,
  budget: RestaurantReadBudgetStatus = {},
  currentReadRunId?: string,
): RestaurantActionValidation {
  if (state.phase === "OUTCOME_UNKNOWN") {
    return rejected("OUTCOME_UNKNOWN", "An unknown booking outcome must be verified before any new action");
  }
  if (state.pageQuestion && !state.pageQuestion.result) {
    const q = state.pageQuestion;
    if (action.type !== "ANSWER_PAGE_QUESTION") return rejected("PRESENTATION_READY", "Only the pending displayed-outlet question may be answered");
    if (!currentReadRunId || !canSettlePageQuestion(state, q, currentReadRunId)) return rejected("CANDIDATE_UNKNOWN", "Question outlet must belong to the currently presented batch");
    if (budget.remainingModelCalls !== undefined && budget.remainingModelCalls <= 0 || budget.browserModelBudgetExhausted) return rejected("READ_BUDGET_EXHAUSTED", "The question model budget is exhausted");
    if (Date.parse(q.deadlineAt) <= Date.parse(now)) return rejected("READ_TIME_RESERVED", "The question deadline expired");
    return { status: "ALLOWED" };
  }
  if (action.type === "ANSWER_PAGE_QUESTION") return rejected("CANDIDATE_UNKNOWN", "No explicit displayed-outlet question is pending");
  if (isTerminal(state)) return rejected("TASK_TERMINAL", `Task is terminal in ${state.phase}`);
  if (state.slotRefreshCandidateId && action.type!=="CHECK_AVAILABILITY")
    return rejected("REFRESH_TARGET_REQUIRED","Only the displayed restaurant can be refreshed");
  if (restaurantReadClosing(state,now) && !['END_READ','PRESENT_RESULTS'].includes(action.type)) return rejected('READ_TIME_RESERVED','The remaining read budget is reserved for an honest conclusion or qualified presentation');
  if (!restaurantReadActionFits(action.type,budget.remainingAutomaticMs)) return rejected('READ_TIME_RESERVED','The remaining time cannot fit this action median plus the twenty-second conclusion reserve');
  if (action.type === "ASK_USER") return defaultBatchDeliveryWindowActive(state,now) ? rejected('PRESENTATION_READY','Present existing qualified results in the closing window') : { status: "ALLOWED" };
  const namedTargets=action.type==="SELECT_CANDIDATE"?[action.candidateId]
    :action.type==="CHECK_AVAILABILITY"||action.type==="INVESTIGATE_CANDIDATE_FACTS"?action.candidateIds:[];
  if(namedTargets.some(id=>!namedOutletCandidateResolved(state,id)
    &&!((action.type==="INVESTIGATE_CANDIDATE_FACTS"||action.type==="CHECK_AVAILABILITY"&&!namedOutletIdentityPrefix(state).length)
      &&namedOutletCandidateCanInvestigate(state,id))))return rejected("SELECTION_REQUIRED","Resolve the named branch before selection or availability; a bounded identity prefix only permits fact reads");
  if (["SEARCH_RESTAURANTS", "INVESTIGATE_CANDIDATE_FACTS", "CHECK_AVAILABILITY"].includes(action.type) && restaurantReadBudgetExhausted(state, budget))
    return rejected("READ_BUDGET_EXHAUSTED", "The current read has no browser/global model budget remaining");

  if (action.type === "END_READ") {
    const assessment = assessRestaurantRead(state, now);
    return assessment.canEndRead
      ? { status: "ALLOWED" }
      : rejected("PRESENTATION_EVIDENCE_MISSING", assessment.endReadBlockReason ?? "The current read cannot end safely");
  }

  if (["SEARCH_RESTAURANTS", "INVESTIGATE_CANDIDATE_FACTS", "CHECK_AVAILABILITY"].includes(action.type) && /^(MODEL_CALL_RESERVE|READ_TIME_RESERVE|IMMEDIATE_SOURCES_CLOSED)/.test(assessRestaurantRead(state, now).endReadReason ?? ""))
    return rejected("DISCOVERY_UNAVAILABLE", assessRestaurantRead(state, now).endReadReason!);

  if (["SEARCH_RESTAURANTS", "INVESTIGATE_CANDIDATE_FACTS", "CHECK_AVAILABILITY"].includes(action.type) && immediateRequestWindowExpired(state, now))
    return rejected("INTENT_INCOMPLETE", "IMMEDIATE_REQUEST_EXPIRED: End this read or ask for a new nearest-bookable-time window");

  if ((action.type === "INVESTIGATE_CANDIDATE_FACTS" || action.type === "CHECK_AVAILABILITY")
    && state.pendingResultBatchTarget !== undefined && action.candidateIds.some(id => state.noVerifiedResult?.investigatedCandidateIds.includes(id))) {
    const assessment = assessRestaurantRead(state, now);
    const reason = "Empty-result continuation cannot reinvestigate an already investigated outlet.";
    return action.type === "CHECK_AVAILABILITY"
      ? rejected("AVAILABILITY_ALREADY_CHECKED", candidateCorrection(reason, orderAvailabilityCandidates(state, assessment.checkableCandidateIds, now)))
      : rejected("FACTS_ALREADY_CHECKED", candidateCorrection(reason, assessment.factInvestigableCandidateIds));
  }

  if (action.type === "SEARCH_RESTAURANTS") {
    if (visitReuseBlocksSearch(state, now))
      return rejected("DISCOVERY_UNAVAILABLE", "Check the existing candidates for the updated visit before replenishing");
    if (state.factRefreshRequestedCandidateIds?.length) return rejected("REFRESH_TARGET_REQUIRED", "Complete the pending fact refresh for the displayed restaurants first");
    if (defaultBatchDeliveryWindowActive(state, now)) return rejected("PRESENTATION_READY", "The default batch delivery window is open; present the currently eligible results before the read deadline");
    const nativeBlock = discoveryPlanSearchBlockReason(state, now);
    if (nativeBlock) return rejected("DISCOVERY_UNAVAILABLE", nativeBlock);
    if (state.sourceReadState?.googlePlacesSearchBudget === "EXHAUSTED") {
      return rejected("DISCOVERY_UNAVAILABLE", "The local per-run Google request budget is exhausted; changing retrieval wording cannot restore it");
    }
    if (state.searchContinuation?.exhausted) return rejected("DISCOVERY_UNAVAILABLE", "The current bounded discovery plan is exhausted; changing retrieval wording cannot restart it");
    const intent = requireCompleteSearchIntent(state);
    if (!intent.valid) return intent.verdict;
    const missing = restaurantDiscoveryMissingFields(state.intentDraft);
    if (missing.length) return rejected("INTENT_INCOMPLETE", missing.length === 1 && missing[0] === "partySize"
      ? "Availability requested but party size is missing" : "Clarify the missing fields before searching: " + missing.join(", "));
    return { status: "ALLOWED" };
  }

  if (action.type === "INVESTIGATE_CANDIDATE_FACTS") {
    if (defaultBatchDeliveryWindowActive(state, now)) return rejected("PRESENTATION_READY", "The default batch delivery window is open; present the currently eligible results before the read deadline");
    const intent = requireCompleteSearchIntent(state);
    if (!intent.valid) return intent.verdict;
    if (action.candidateIds.length === 0 || new Set(action.candidateIds).size !== action.candidateIds.length) {
      return rejected("CANDIDATE_UNKNOWN", "Fact investigation requires one or more unique known candidate IDs");
    }
    if (!action.candidateIds.every((candidateId) => candidate(state, candidateId))) {
      return rejected("CANDIDATE_UNKNOWN", "Facts can only be investigated for known candidates");
    }
    if (action.candidateIds.length > MAX_AVAILABILITY_CHECK_BATCH) {
      return rejected("AVAILABILITY_BATCH_LIMIT", `Fact investigations are limited to ${MAX_AVAILABILITY_CHECK_BATCH} candidates per batch`);
    }
    const refreshTargets = state.factRefreshRequestedCandidateIds ?? [];
    if (refreshTargets.length > 0 && !action.candidateIds.every((candidateId) => refreshTargets.includes(candidateId))) {
      return rejected("REFRESH_TARGET_REQUIRED", "A pending recommendation refresh may only inspect its previously presented candidate targets");
    }
    const alreadyChecked = action.candidateIds.filter((candidateId) => state.factChecks?.[candidateId] !== undefined && !refreshTargets.includes(candidateId));
    if (alreadyChecked.length) return rejected("FACTS_ALREADY_CHECKED", candidateCorrection(`Facts were already checked for ${alreadyChecked.join(", ")} in this request.`, assessRestaurantRead(state, now).factInvestigableCandidateIds));
    if (action.candidateIds.some(id => restaurantPendingBatchExcludedCandidateIds(state).includes(id))) {
      return rejected("PRESENTATION_EVIDENCE_MISSING", candidateCorrection("This batch excludes restaurants from earlier batches.", assessRestaurantRead(state, now).factInvestigableCandidateIds));
    }
    return { status: "ALLOWED" };
  }

  if (action.type === "CHECK_AVAILABILITY") {
    if (state.factRefreshRequestedCandidateIds?.length) return rejected("REFRESH_TARGET_REQUIRED", "Complete the pending fact refresh for the displayed restaurants first");
    if (defaultBatchDeliveryWindowActive(state, now)) return rejected("PRESENTATION_READY", "The default batch delivery window is open; present the currently eligible results before the read deadline");
    const intent = requireCompleteIntent(state);
    if (!intent.valid) return intent.verdict;
    const presentation = restaurantPresentationReadiness(state, now);
    const refreshTargets = state.refreshRequestedCandidateIds ?? [];
    if (refreshTargets.length > 0 && !action.candidateIds.every((candidateId) => refreshTargets.includes(candidateId))) {
      return rejected("REFRESH_TARGET_REQUIRED", "A pending user refresh may only check its previously presented candidate targets");
    }
    // A user explicitly asked to refresh the full previously presented set.  A
    // newly fresh A must not prevent the remaining B target from receiving its
    // bounded read; partial presentation would silently abandon that request.
    if (action.candidateIds.length === 0 || new Set(action.candidateIds).size !== action.candidateIds.length) {
      return rejected("CANDIDATE_UNKNOWN", "Availability requires one or more unique known candidate IDs");
    }
    if (!action.candidateIds.every((candidateId) => candidate(state, candidateId))) {
      return rejected("CANDIDATE_UNKNOWN", "Availability can only be checked for known candidates");
    }
    if (action.candidateIds.length > MAX_AVAILABILITY_CHECK_BATCH) {
      return rejected("AVAILABILITY_BATCH_LIMIT", `Availability checks are limited to ${MAX_AVAILABILITY_CHECK_BATCH} candidates per batch`);
    }
    const nameResolution = weakNameResolutionWindow(state, now);
    if (nameResolution && action.candidateIds.filter(id => nameResolution.weakIds.includes(id) && !state.availabilityChecks[id]).length > nameResolution.remaining) {
      return rejected("AVAILABILITY_BATCH_LIMIT", "Only " + nameResolution.remaining + " additional weak Google outlets can enter name resolution before trying the next discovery source.");
    }
    const recheckable = new Map(
      restaurantPresentationReadiness(state, now)
        .flatMap((item) => item.recheckReason ? [[item.candidateId, item.recheckReason] as const] : []),
    );
    const unavailable = action.candidateIds.filter((candidateId) =>
      state.availabilityChecks[candidateId] !== undefined && !recheckable.has(candidateId),
    );
    const allowedIds = assessRestaurantRead(state, now).checkableCandidateIds;
    if (!unavailable.length && action.candidateIds.every(id => allowedIds.includes(id))) return { status: "ALLOWED" };
    const ordered = orderAvailabilityCandidates(state, allowedIds, now);
    if (unavailable.length) {
      return rejected("AVAILABILITY_ALREADY_CHECKED", candidateCorrection(`Availability was already checked for ${unavailable.join(", ")} and no expiry or user refresh permits a recheck.`, ordered));
    }
    return rejected("AVAILABILITY_NOT_CHECKABLE", candidateCorrection("Choose only IDs in the current checkable scope.", ordered));
  }

  if (action.type === "PRESENT_RESULTS") {
    const intent = requireCompleteSearchIntent(state);
    if (!intent.valid) return intent.verdict;
    if (action.candidateIds.length === 0 || new Set(action.candidateIds).size !== action.candidateIds.length) {
      return rejected("CANDIDATE_UNKNOWN", "Presenting results requires one or more unique known candidate IDs");
    }
    const delivered = state.pendingResultBatchTarget === undefined ? [] : state.selectionSession?.deliveredCandidateIds ?? [];
    if (action.candidateIds.some(candidateId => delivered.includes(candidateId))) {
      return rejected("PRESENTATION_EVIDENCE_MISSING", candidateCorrection("The requested next batch may contain only previously unshown restaurants.", restaurantPresentableCandidateIds(state, now)));
    }
    if (distinctDiscoveryResultCandidateIds(state, action.candidateIds, delivered).length !== action.candidateIds.length) {
      return rejected("PRESENTATION_EVIDENCE_MISSING", "Native source records with unresolved same-outlet signals cannot count as distinct restaurants");
    }
    if (state.pendingResultBatchTarget !== undefined) {
      if (action.candidateIds.length > state.pendingResultBatchTarget) {
        return rejected("PRESENTATION_EVIDENCE_MISSING", `The current result target allows at most ${state.pendingResultBatchTarget} qualified restaurants`);
      }
      const short = action.candidateIds.length < state.pendingResultBatchTarget;
      const settledDefaultBatch = short ? exhaustedDefaultBatchCandidateIds(state, now) : [];
      const fullShortBatch = settledDefaultBatch.length === action.candidateIds.length
        && action.candidateIds.every(id => settledDefaultBatch.includes(id));
      if (short && !fullShortBatch && !defaultBatchDeliveryWindowActive(state, now)
        && !resultTargetCannotBeMetWithFurtherRead(state, now) && !discoveryShortBatchDeliveryReady(state, now)) {
        return rejected("PRESENTATION_EVIDENCE_MISSING", `The requested next batch requires ${state.pendingResultBatchTarget} distinct qualified restaurants before it can be presented`);
      }
      if (action.candidateIds.length < state.pendingResultBatchTarget && defaultBatchDeliveryWindowActive(state, now)) {
        const eligible = defaultBatchDeliveryCandidateIds(state, now);
        if (action.candidateIds.length !== eligible.length || action.candidateIds.some((candidateId) => !eligible.includes(candidateId))) {
          return rejected("PRESENTATION_EVIDENCE_MISSING", "The delivery window must include every currently eligible unshown restaurant");
        }
      }
    }
    if ((state.refreshRequestedCandidateIds?.length ?? 0) > 0) {
      return rejected("PRESENTATION_EVIDENCE_MISSING", "All user-requested refresh targets require one new availability observation before results can be presented");
    }
    if ((state.factRefreshRequestedCandidateIds?.length ?? 0) > 0) {
      return rejected("PRESENTATION_EVIDENCE_MISSING", "All user-requested recommendation refresh targets require one new fact observation before results can be presented");
    }
    for (const candidateId of action.candidateIds) {
      if (!candidate(state, candidateId)) return rejected("CANDIDATE_UNKNOWN", "Results can only include known candidates");
      const readiness = assessRestaurantRead(state, now).presentation.find((item) => item.candidateId === candidateId);
      if (!readiness?.eligible) return rejected("PRESENTATION_EVIDENCE_MISSING", readiness?.missingReason ?? `Candidate ${candidateId} lacks current evidence for the authoritative request`);
    }
    if (state.progressiveBatchCandidateIds !== undefined && state.pendingResultBatchTarget !== undefined) {
      const batch = restaurantPresentableCandidateIds(state, now);
      if (action.candidateIds.length !== batch.length || action.candidateIds.some((id, index) => id !== batch[index])) {
        return rejected("PRESENTATION_EVIDENCE_MISSING", candidateCorrection("Deliver the current committed batch in order.", batch));
      }
    }
    return { status: "ALLOWED" };
  }

  if (!candidate(state, action.candidateId)) {
    return rejected("CANDIDATE_UNKNOWN", `Candidate ${action.candidateId} is not in authoritative discovery results`);
  }
  if (action.type === "SELECT_CANDIDATE") {
    if (!action.offerId) return { status: "ALLOWED" };
    const checkedOffer = freshOffer(state, action.candidateId, action.offerId, now);
    return "status" in checkedOffer ? checkedOffer : { status: "ALLOWED" };
  }

  const intent = requireCompleteIntent(state);
  if (!intent.valid) return intent.verdict;

  if (state.activeAttemptId) return rejected("ACTIVE_ATTEMPT", "A booking attempt is already active");
  if (state.selectedCandidateId !== action.candidateId || state.selectedOfferId !== action.offerId) {
    return rejected("SELECTION_REQUIRED", "Booking requires the Agent to select the same candidate and offer first");
  }
  const checkedOffer = freshOffer(state, action.candidateId, action.offerId, now);
  if ("status" in checkedOffer) return checkedOffer;
  if (
    checkedOffer.dateTime.slice(0, 10) !== intent.intent.date ||
    checkedOffer.partySize !== intent.intent.partySize ||
    checkedOffer.dateTime.slice(11, 16) < intent.intent.timeWindow.earliest ||
    checkedOffer.dateTime.slice(11, 16) > intent.intent.timeWindow.latest
  ) {
    return rejected("SCHEDULE_MISMATCH", "Offer does not match the authoritative date, time window, and party size");
  }
  return { status: "REQUIRES_AUTHORIZATION" };
}
