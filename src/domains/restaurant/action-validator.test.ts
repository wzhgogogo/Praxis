import {restaurantCandidateReadPriority} from "./candidate-read-priority.js";
import assert from "node:assert/strict";
import { test } from "node:test";

import { restaurantAvailabilityRequestFingerprint, restaurantSearchIntentFingerprint, type RestaurantTaskState } from "./contracts.js";
import { canContinueRestaurantRead, failedSourceRetryCandidateIds } from "./read-continuation.js";
import { MAX_AVAILABILITY_CHECK_BATCH, validateRestaurantAction } from "./action-validator.js";
import { assessRestaurantRead, discoveryPlanSearchBlockReason, restaurantCurrentFactEvidence, restaurantPresentationEvidenceIds, restaurantReadyCandidateIds } from "./read-assessment.js";
import { applyRestaurantIntentPatch, missingBlockingFields } from "./intent-state.js";
import { groundGoogleDiscovery } from "./read-grounding.js";
import { restaurantBookingTaskDefinition } from "./task-definition.js";
import { RestaurantExecutionRouter } from "../../application/restaurant-execution-router.js";
import { RestaurantAgentLoopCoordinator } from "../../application/restaurant-agent-loop.js";
import { projectRestaurantAgentContext } from "./agent-context.js";
import { ScriptedRestaurantAgentDecisionPort } from "./agent-decision.js";
import { InMemoryRestaurantAgentTrajectoryStore } from "../../infrastructure/postgres/restaurant-agent-trajectory-store.js";
import type { TaskSnapshot } from "../../core/task-runtime/contracts.js";
import { fixtureCandidates, fixtureIntent } from "../../harness/restaurant-fixtures.js";
import type { RestaurantOutcome } from "./contracts.js";

const incompleteState: RestaurantTaskState = {
  schemaVersion: "25",
  phase: "UNDERSTANDING",
  candidates: [],
  availability: {},
  availabilityChecks: {},
  readEvidence: [],
  searchRevision: 0,
};

const now = "2026-08-05T09:00:00.000Z";
const discoveryPlan = (cursor: number) => ({
  entries: ["tabelog", "tablecheck", "google-places"].map((sourceId) => ({
    sourceId,
    query: { positiveCriteria:[], category: "restaurant", location: { latitude: 35.658, longitude: 139.7, radiusMeters: 1_000, label: "Shibuya", areaMatchBasis: "TASK_LOCATION_RADIUS" as const } },
  })),
  cursor,
});

test("Empty continuation requires complete inputs and proven unread work, never an absent or exhausted cursor", () => {
  const { budgetPerPerson: _budget, ...rest } = fixtureIntent;
  const intent = { ...rest, criteria: [] };
  const base: RestaurantTaskState = { ...incompleteState, phase: "NO_VERIFIED_RESULT", searchRevision: 1,
    intentDraft: { ...intent, schemaVersion: "3" }, intent, candidates: fixtureCandidates.slice(0, 2) };
  assert.equal(canContinueRestaurantRead(base, now), true, "unread pool candidates are known work");
  const { timeWindow: _time, ...missingTime } = base.intentDraft!;
  assert.equal(canContinueRestaurantRead({ ...base, intentDraft: missingTime }, now), false);
  const empty = { ...base, candidates: [] };
  assert.equal(canContinueRestaurantRead(empty, now), false, "an unstarted search is not an observed continuation");
  const cursor = { intentFingerprint: restaurantSearchIntentFingerprint(intent), nextPageToken: "observed-next", usedPageTokens: [], pagesRead: 1, exhausted: false };
  assert.equal(canContinueRestaurantRead({ ...empty, searchContinuation: cursor }, now), true);
  for (const bad of [{ ...cursor, exhausted: true }, { ...cursor, usedPageTokens: ["observed-next"] }, { ...cursor, intentFingerprint: "different conditions" }]) {
    assert.equal(canContinueRestaurantRead({ ...empty, searchContinuation: bad }, now), false);
  }
  assert.throws(() => restaurantBookingTaskDefinition.transition(empty, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 },
    { taskId: "task", runId: "run", now, createId: prefix => prefix }), /proven unread work/);
});

test("Empty continuation preserves failed checks and rejects cross-purpose rereads; explicit all-failed retry stays separate", () => {
  const { budgetPerPerson: _budget, ...rest } = fixtureIntent;
  const intent = { ...rest, criteria: [] }, [a,b] = fixtureCandidates;
  const failed = { status: "UNKNOWN" as const, checkedAt: now, evidenceIds: [], sourceAttempts: [{ source: "TABLECHECK" as const, outcome: "FAILED" as const }] };
  const base: RestaurantTaskState = { ...incompleteState, phase: "NO_VERIFIED_RESULT", searchRevision: 1,
    intentDraft: { ...intent, schemaVersion: "3" }, intent, candidates: [a!,b!], availabilityChecks: { [a!.restaurant.id]: failed },
    noVerifiedResult: { termination: { type: "END_READ", reasonCode: "AGENT_END_READ", isSystemReason: false, initiator: "AGENT" }, endedAt: now, investigatedCandidateIds: [a!.restaurant.id], unresolvedCandidateIds: [b!.restaurant.id], remainingGaps: [] } };
  const resumed = restaurantBookingTaskDefinition.transition(base, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 },
    { taskId: "task", runId: "run", now, createId: prefix => prefix }).state;
  assert.deepEqual(resumed.availabilityChecks, base.availabilityChecks);
  assert.equal(validateRestaurantAction(resumed, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: [a!.restaurant.id] }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(resumed, { type: "CHECK_AVAILABILITY", candidateIds: [a!.restaurant.id] }, now).status, "REJECTED");
  const allFailed = { ...base, availabilityChecks: { ...base.availabilityChecks, [b!.restaurant.id]: failed } };
  assert.equal(canContinueRestaurantRead(allFailed, now), false);assert.deepEqual(failedSourceRetryCandidateIds(allFailed, now), [a!.restaurant.id,b!.restaurant.id]);
  const refreshed = restaurantBookingTaskDefinition.transition(allFailed, { type: "AVAILABILITY_REFRESH_REQUESTED", candidateIds: [a!.restaurant.id,b!.restaurant.id] },
    { taskId: "task", runId: "run", now, createId: prefix => prefix }).state;
  assert.equal(refreshed.phase, "SEARCHING");assert.equal(refreshed.noVerifiedResult, undefined);
  assert.deepEqual(refreshed.refreshRequestedCandidateIds, [a!.restaurant.id,b!.restaurant.id]);
});

test("Reducer derives missing fields and accumulates a criterion correction deterministically", () => {
  const first = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", partySize: 2, addCriteria: [{ text: "yakiniku", polarity: "POSITIVE", strength: "UNSPECIFIED" }] });
  const corrected = applyRestaurantIntentPatch(first, { schemaVersion: "3", partySize: 3, area: { query: "Shibuya" }, timeWindow: { earliest: "19:00", latest: "19:30" }, removeCriteria: [{ text: "YAKINIKU", polarity: "POSITIVE", strength: "UNSPECIFIED" }] });
  assert.deepEqual(missingBlockingFields(first), ["timeWindow", "area"]);
  assert.deepEqual(missingBlockingFields(corrected), []);
  assert.equal(corrected.partySize, 3);
  assert.deepEqual(corrected.criteria, []);
});

test("availability selection leaves all otherwise legal candidates to the model and preserves facts/refresh", () => {
  const ids = ["name-near", "direct-c", "outside", "direct-a", "direct-b"];
  const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", searchRevision: 1,
    intentDraft: { ...fixtureIntent, schemaVersion: "3", target: { goal: "AVAILABILITY", query: "restaurant" } }, intent: fixtureIntent,
    candidates: ids.map(id => ({ ...fixtureCandidates[0]!, restaurant: { ...fixtureCandidates[0]!.restaurant, id } })),
    readEvidence: ids.map(id => ({ evidenceId: id, candidateId: id, kind: "DISCOVERY", provider: "GOOGLE_PLACES", observedAt: now,
      requestFingerprint: "current", claims: { availabilityPath: id === "name-near" ? "NAME_RESOLUTION" : "DIRECT_SOURCE_PAGE",
        areaMatch: id !== "outside", areaMatchBasis: "TASK_LOCATION_RADIUS", distanceMeters: id === "outside" ? 1001 : 100 } })),
  };
  const originalFacts = assessRestaurantRead(state, now).factInvestigableCandidateIds;
  const context = projectRestaurantAgentContext(state, now);
  assert.deepEqual(context.candidates.map(candidate=>candidate.id), ids);
  assert.deepEqual(context.checkableCandidateIds, ["direct-c", "outside", "direct-a", "direct-b", "name-near"]);
  assert.deepEqual(context.legalActions.checkAvailability, context.checkableCandidateIds);
  assert.deepEqual(context.factInvestigableCandidateIds, originalFacts);
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["name-near"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["direct-c", "direct-b"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(state, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["name-near"] }, now).status, "ALLOWED");
  const fewer = { ...state, availabilityChecks: { "direct-c": { status: "UNKNOWN" as const, checkedAt: now, evidenceIds: [] } } };
  assert.deepEqual(projectRestaurantAgentContext(fewer, now).checkableCandidateIds, ["outside", "direct-a", "direct-b", "name-near"], "a checked direct is removed while all other legal candidates remain");
  const refresh = { ...state, availabilityChecks: { "name-near": { status: "AVAILABLE" as const, checkedAt: now, evidenceIds: [] } }, refreshRequestedCandidateIds: ["name-near"] };
  assert.equal(validateRestaurantAction(refresh, { type: "CHECK_AVAILABILITY", candidateIds: ["name-near"] }, now).status, "ALLOWED", "an explicit user refresh is not allocation of a new first-read batch");
});

test("Action validator binds search to complete authoritative intent", () => {
  assert.deepEqual(
    validateRestaurantAction(incompleteState, { type: "SEARCH_RESTAURANTS" }, now),
    { status: "REJECTED", code: "INTENT_INCOMPLETE", reason: "Restaurant search intent is missing required fields" },
  );
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" }, addCriteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }] });
  const state = { ...incompleteState, intentDraft: draft };
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS", retrievalHint: "broaden omakase search" }, now).status, "ALLOWED");
});

test("A native second-source search waits for the first batch candidates to be processed", () => {
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "AVAILABILITY", query: "omakase" },
    date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2,
    area: { query: "Shibuya" }, addCriteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }] });
  const candidateId = "tabelog:tokyo/A1304/A130401/100";
  const firstBatch: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", intentDraft: draft, searchRevision: 1,
    searchContinuation: { intentFingerprint: "current", usedPageTokens: [], pagesRead: 1, exhausted: false, discoveryPlan: discoveryPlan(1) },
    candidates: [{ restaurant: { id: candidateId, outletName: "Omakase", address: "Shibuya, Tokyo",
      sourceIds: { tabelog: "tokyo/A1304/A130401/100", tabelogNativeDetailUri: "https://tabelog.com/tokyo/A1304/A130401/100/", discoverySourceId: "tabelog", discoveryDetailUri: "https://tabelog.com/tokyo/A1304/A130401/100/" }, provenance: {} },
      matchReasons: [], warnings: [], executionConfidence: "MEDIUM" }],
  };
  assert.equal(validateRestaurantAction(firstBatch, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction({ ...firstBatch, factChecks: { [candidateId]: { status: "COMPLETED", checkedAt: now, evidenceIds: [] } } },
    { type: "SEARCH_RESTAURANTS" }, now).status, "ALLOWED", "unsupported HARD fact ends this candidate's read without a slot check");
  const supported: RestaurantTaskState = { ...firstBatch,
    factChecks: { [candidateId]: { status: "COMPLETED", checkedAt: now, evidenceIds: ["identity", "omakase-fact"], sourceProvider: "TABELOG" } },
    readEvidence: [
      { evidenceId: "identity", kind: "ENTITY_MATCH", provider: "TABELOG", candidateId, sourceEntityId: "tokyo/A1304/A130401/100", observedAt: now, requestFingerprint: "current", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["NATIVE_SOURCE_ID_AND_DETAIL"] } },
      { evidenceId: "omakase-fact", kind: "RESTAURANT_FACT", provider: "TABELOG", candidateId, sourceEntityId: "tokyo/A1304/A130401/100", observedAt: now, requestFingerprint: "current", claims: { verifiedHardCriteria: ["omakase"] } },
    ],
  };
  assert.equal(validateRestaurantAction(supported, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED", "a HARD-qualified first-batch outlet still needs its availability read");
  assert.equal(validateRestaurantAction({ ...supported, availabilityChecks: { [candidateId]: { status: "UNKNOWN", checkedAt: now, evidenceIds: [] } } },
    { type: "SEARCH_RESTAURANTS" }, now).status, "ALLOWED", "a completed inconclusive slot read permits the next bounded source");
});


test("Known Google primary-category conflicts neither block delivery nor the next source", () => {
  const sourceId = "google-places";
  const location = { latitude: 35.658, longitude: 139.7, radiusMeters: 1000, label: "Shibuya", areaMatchBasis: "TASK_LOCATION_RADIUS" as const };
  for (const exclusion of ["ramen restaurants", "ramen", "ramen shops"]) {
    for (const primaryType of ["ramen_restaurant", "japanese_restaurant"]) {
      const criterion = { text: exclusion, polarity: "NEGATIVE", strength: "HARD" } as const;
      const intentDraft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3",
        target: { goal: "RECOMMENDATION", query: "dinner", selectionScope: "OPEN_ENDED" },
        area: { query: location.label }, addCriteria: [criterion] });
      const result = groundGoogleDiscovery({
        placeId: "example", displayName: "Example", formattedAddress: "Shibuya, Tokyo, Japan",
        types: ["restaurant", "ramen_restaurant"], primaryType, location,
      }, { timezone: "Asia/Tokyo", areaQuery: location.label, evaluationLocation: location,
        observedAt: now, requestFingerprint: "fixture", negativeCriteria: [exclusion],
        criteria: [criterion], selectionScope: "OPEN_ENDED" });
      if (!result.accepted) assert.fail(result.reasonCode);
      const candidate = result.candidate;
      const candidateId = candidate.restaurant.id;
      candidate.restaurant.sourceIds.discoverySourceId = sourceId;
      const continuation = { intentFingerprint: "fixture", usedPageTokens: [], pagesRead: 1, exhausted: false,
        discoveryPlan: { entries: discoveryPlan(0).entries.reverse(), cursor: 1 } };
      const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", searchRevision: 1,
        intentDraft, candidates: [candidate], readEvidence: [result.evidence, ...result.additionalEvidence],
        searchContinuation: { ...continuation, currentDiscoveryBatch: { sourceId, candidateIds: [candidateId] } } };
      const rejected = primaryType === "ramen_restaurant";
      assert.equal(assessRestaurantRead(state, now).factInvestigableCandidateIds.includes(candidateId), !rejected);
      assert.equal(discoveryPlanSearchBlockReason(state, now) === undefined, rejected, "current batch");
      assert.equal(discoveryPlanSearchBlockReason({ ...state, searchContinuation: continuation }, now) === undefined, rejected, "previous source");
      assert.equal(validateRestaurantAction({ ...state, searchContinuation: { ...state.searchContinuation!, exhausted: true } },
        { type: "END_READ" }, now).status, rejected ? "ALLOWED" : "REJECTED");
    }
  }
});

test("An empty first native batch cannot end the read while the second bounded source remains", () => {
  const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", searchRevision: 1,
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "AVAILABILITY", query: "omakase" },
      date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shibuya" } }),
    searchContinuation: { intentFingerprint: "current", discoveryPlan: discoveryPlan(1), usedPageTokens: [], pagesRead: 1, exhausted: false },
  };
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(state, { type: "END_READ" }, now).status, "REJECTED");
});

test("A populated current native batch blocks both a new search and END until every candidate is investigated", () => {
  const candidateId = "tablecheck:current";
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    searchRevision: 2,
    intentDraft: applyRestaurantIntentPatch(undefined, {
      schemaVersion: "3", target: { goal: "AVAILABILITY", query: "omakase", selectionScope: "OPEN_ENDED" },
      date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shibuya" },
      addCriteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }],
    }),
    searchContinuation: {
      intentFingerprint: "current", usedPageTokens: [], pagesRead: 2, exhausted: false,
      discoveryPlan: discoveryPlan(2), currentDiscoveryBatch: { sourceId: "tablecheck", candidateIds: [candidateId] },
    },
    candidates: [{ restaurant: {
      id: candidateId, outletName: "Current TableCheck", address: "Shibuya, Tokyo",
      sourceIds: { tablecheck: "current", tablecheckNativeGuideUri: "https://www.tablecheck.com/en/current", discoverySourceId: "tablecheck", discoveryDetailUri: "https://www.tablecheck.com/en/current" }, provenance: {},
    }, matchReasons: [], warnings: [], executionConfidence: "MEDIUM" }],
  };
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(state, { type: "END_READ" }, now).status, "REJECTED");
  for (const status of ["UNKNOWN", "UNAVAILABLE", "AVAILABLE"] as const) {
    const checked = { ...state, availabilityChecks: { [candidateId]: {
      status, checkedAt: now, evidenceIds: [], ...(status === "UNKNOWN" ? { reasonCode: "BROWSER_TIMEOUT" as const } : {}),
      requestFingerprint: restaurantAvailabilityRequestFingerprint({ date: "2026-08-05", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:30" } }),
    } } };
    assert.equal(assessRestaurantRead(checked, now).factInvestigableCandidateIds.includes(candidateId), status === "AVAILABLE");
    assert.equal(discoveryPlanSearchBlockReason(checked, now) === undefined, status !== "AVAILABLE");
    if (status === "AVAILABLE") continue;
    for (const requested of ["refreshRequestedCandidateIds", "factRefreshRequestedCandidateIds"] as const) {
      assert.notEqual(discoveryPlanSearchBlockReason({ ...checked, [requested]: [candidateId] }, now), undefined);
    }
  }
});

test("Two native source records with unresolved same-outlet signals cannot fill two result positions", () => {
  const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "AVAILABILITY", query: "omakase" },
      date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shibuya" } }),
    candidates: [
      { restaurant: { id: "tabelog:a", outletName: "Same Omakase", address: "1-1 Shibuya, Tokyo", sourceIds: { tabelog: "a", tabelogNativeDetailUri: "https://tabelog.com/tokyo/a/", discoverySourceId: "tabelog", discoveryDetailUri: "https://tabelog.com/tokyo/a/" }, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "MEDIUM" },
      { restaurant: { id: "tablecheck:b", outletName: "Same Omakase", address: "1-1 Shibuya, Tokyo", sourceIds: { tablecheck: "b", tablecheckNativeGuideUri: "https://www.tablecheck.com/en/b", discoverySourceId: "tablecheck", discoveryDetailUri: "https://www.tablecheck.com/en/b" }, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "MEDIUM" },
    ],
  };
  const verdict = validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: ["tabelog:a", "tablecheck:b"] }, now);
  assert.equal(verdict.status, "REJECTED");
  assert.match("reason" in verdict ? verdict.reason : "", /distinct|duplicate|same outlet/i);
});

test("Availability keeps its delivery goal while candidate discovery waits only for discovery inputs", () => {
  const state: RestaurantTaskState = {
    ...incompleteState,
    intentDraft: applyRestaurantIntentPatch(undefined, {
      schemaVersion: "3",
      target: { goal: "AVAILABILITY", query: "find a team-dinner table" },
      date: "2026-08-07",
      partySize: 10,
      area: { query: "near Shibuya" },
      addCriteria: [{ text: "after work", polarity: "POSITIVE", strength: "HARD" }],
    }),
  };

  assert.equal(
    validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status,
    "ALLOWED",
    "candidate discovery has no current time-window parameter to bind",
  );
  assert.deepEqual(
    validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["unknown"] }, now),
    { status: "REJECTED", code: "INTENT_INCOMPLETE", reason: "Restaurant intent is missing required fields" },
    "a slot read still fails closed until it has its own complete parameters",
  );
});

test("A fact-only cafe request can present opening-hours-grounded results and may optionally investigate availability when parameters are complete", () => {
  const candidateId = "cafe-a";
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, date: "2026-08-05", timeWindow: { earliest: "12:00", latest: "17:00" }, partySize: 2,
    area: { query: "near Shibuya" }, addCriteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
  });
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", intentDraft: draft,
    candidates: [{ restaurant: { id: candidateId, outletName: "Cafe A", sourceIds: { googlePlaces: "place-a" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: { areaQuery: "near Shibuya", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "facts", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: { verifiedHardCriteria: ["cafe"], openingHoursMatch: true, openingHoursMatchedWindow: ["12:00", "17:00"] } },
    ],
  };
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: [candidateId] }, now).status, "ALLOWED");
  assert.deepEqual(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now), { status: "ALLOWED" });
});

test("an open-ended result target rejects an early partial batch but records a source-limited shortfall", () => {
  const candidateIds = ["first-grounded-cafe", "second-grounded-cafe"];
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3",
    target: { goal: "RECOMMENDATION", query: "recommend cafes", selectionScope: "OPEN_ENDED" },
    area: { query: "Shibuya" },
    addCriteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
  });
  const base: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    pendingResultBatchTarget: 3,
    candidates: candidateIds.map((candidateId) => ({ restaurant: { id: candidateId, outletName: candidateId, sourceIds: { googlePlaces: `place-${candidateId}` }, address: "Shibuya, Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const })),
    readEvidence: candidateIds.flatMap((candidateId) => [
      { evidenceId: `area-${candidateId}`, kind: "DISCOVERY" as const, provider: "GOOGLE_PLACES" as const, candidateId, sourceEntityId: `place-${candidateId}`, observedAt: now, requestFingerprint: "request", claims: { areaQuery: "Shibuya", areaMatch: true } },
      { evidenceId: `identity-${candidateId}`, kind: "ENTITY_MATCH" as const, provider: "GOOGLE_PLACES" as const, candidateId, sourceEntityId: `place-${candidateId}`, observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH" as const, matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: `facts-${candidateId}`, kind: "RESTAURANT_FACT" as const, provider: "GOOGLE_PLACES" as const, candidateId, sourceEntityId: `place-${candidateId}`, observedAt: now, requestFingerprint: "request", claims: { verifiedHardCriteria: ["cafe"] } },
    ]),
  };
  const early = validateRestaurantAction({ ...base, searchContinuation: { intentFingerprint: "request", usedPageTokens: [], pagesRead: 1, exhausted: false } }, { type: "PRESENT_RESULTS", candidateIds }, now);
  assert.deepEqual(early, {
    status: "REJECTED", code: "PRESENTATION_EVIDENCE_MISSING",
    reason: "The requested next batch requires 3 distinct qualified restaurants before it can be presented",
  });
  const windowState = restaurantBookingTaskDefinition.transition(base, { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt: "2026-08-05T09:00:45.000Z" },
    { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(validateRestaurantAction(windowState, { type: "PRESENT_RESULTS", candidateIds: [candidateIds[0]!] }, now).status, "REJECTED", "a window cannot hide the second eligible restaurant");
  assert.equal(validateRestaurantAction(windowState, { type: "PRESENT_RESULTS", candidateIds }, now).status, "ALLOWED");

  const ended: RestaurantTaskState = {
    ...base, searchContinuation: { intentFingerprint: "request", usedPageTokens: [], pagesRead: 1, exhausted: true },
  };
  assert.equal(validateRestaurantAction(ended, { type: "PRESENT_RESULTS", candidateIds }, now).status,"ALLOWED",
    "optional facts for already eligible cards should not block the first delivery");
  const third = {...structuredClone(base.candidates[0]!),restaurant:{...base.candidates[0]!.restaurant,id:"unread-cafe"}};
  assert.equal(validateRestaurantAction({...ended,candidates:[...ended.candidates,third]}, {type:"PRESENT_RESULTS",candidateIds},now).status,"REJECTED");
  assert.equal(validateRestaurantAction(ended, {type:"PRESENT_RESULTS",candidateIds:candidateIds.slice(0,1)},now).status,"REJECTED",
    "do not hide the other eligible card");
  const archivedBudget = {...ended,sourceReadState:{googlePlacesSearchBudget:"EXHAUSTED" as const}};
  const exhausted = validateRestaurantAction(archivedBudget, { type: "PRESENT_RESULTS", candidateIds }, now);
  assert.deepEqual(exhausted, { status: "ALLOWED" });

  const transitioned = restaurantBookingTaskDefinition.transition({
    ...base,
    sourceReadState: { googlePlacesSearchBudget: "EXHAUSTED" },
    searchContinuation: { intentFingerprint: "request", usedPageTokens: [], pagesRead: 1, exhausted: true },
  }, {
    type: "RESULTS_PRESENTED", candidateIds, evidenceIds: base.readEvidence.map((item) => item.evidenceId),
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix });
  assert.deepEqual(transitioned.state.selectionSession?.resultBatchTarget, { candidateCount: 3, met: false });
});

test("a cited category UNKNOWN can be eligible without creating a verified-negative claim, while only cited safety uncertainty can be admitted", () => {
  const candidateId = "category-unknown";
  const base: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, {
      schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "restaurants", selectionScope: "OPEN_ENDED" }, area: { query: "Tokyo" },
      addCriteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }],
    }),
    candidates: [{ restaurant: { id: candidateId, outletName: "Category Unknown", sourceIds: { googlePlaces: "place-category" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-category", observedAt: now, requestFingerprint: "request", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "identity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-category", observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "raw-type", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-category", observedAt: now, requestFingerprint: "request", claims: { restaurantTypeFacts: ["restaurant"] } },
      { evidenceId: "category-unknown", kind: "RESTAURANT_FACT", provider: "MODEL_JUDGMENT", candidateId, observedAt: now, requestFingerprint: "request", claims: { categoryUnknownNegativeCriteria: ["fast food"], supportingEvidenceIds: ["raw-type"] } },
    ],
  };
  assert.equal(validateRestaurantAction(base, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "ALLOWED");
  for (const restaurantTypeFacts of [undefined, [], ["  "], 42]) {
    const unsupported = structuredClone(base);
    unsupported.readEvidence[2]!.claims = restaurantTypeFacts === undefined ? {} : { restaurantTypeFacts };
    assert.equal(validateRestaurantAction(unsupported, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "REJECTED", `invalid raw type facts: ${JSON.stringify(restaurantTypeFacts)}`);
  }
  const violated = structuredClone(base);
  violated.readEvidence[3]!.claims = { violatedNegativeCriteria: ["fast food"], supportingEvidenceIds: ["raw-type"] };
  assert.equal(validateRestaurantAction(violated, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "REJECTED");
  const safety = structuredClone(base);
  safety.intentDraft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "restaurants", selectionScope: "OPEN_ENDED" }, area: { query: "Tokyo" },
    addCriteria: [{ text: "peanut contamination", polarity: "NEGATIVE", strength: "HARD" }],
  });
  const present = { type: "PRESENT_RESULTS" as const, candidateIds: [candidateId] };
  assert.equal(validateRestaurantAction(safety, present, now).status, "REJECTED");
  const medical = structuredClone(base);
  medical.intentDraft!.criteria = [{ text: "celiac", polarity: "POSITIVE", strength: "HARD" }];
  medical.readEvidence[3]!.claims = { safetyUnverifiedCriteria: ["celiac"], supportingEvidenceIds: ["raw-type"] };
  assert.equal(validateRestaurantAction(medical, present, now).status, "ALLOWED");
  medical.intentDraft!.criteria.push({ text: "private room", polarity: "POSITIVE", strength: "HARD" });
  assert.equal(validateRestaurantAction(medical, present, now).status, "REJECTED");
  medical.intentDraft!.criteria.pop();
  medical.readEvidence.push({ ...medical.readEvidence[3]!, evidenceId: "conflict", claims: {
    violatedHardCriteria: ["celiac"], supportingEvidenceIds: ["raw-type"],
  } });
  assert.equal(validateRestaurantAction(medical, present, now).status, "REJECTED");
  medical.intentDraft = applyRestaurantIntentPatch(medical.intentDraft, {
    schemaVersion: "3", target: { goal: "AVAILABILITY", query: "restaurant", selectionScope: "OPEN_ENDED" },
    date: "2026-08-05", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" },
  });
  assert.equal(validateRestaurantAction(medical, { type: "CHECK_AVAILABILITY", candidateIds: [candidateId] }, now).status, "REJECTED");
});

test("an unscheduled recommendation can present place facts without inventing opening hours", () => {
  const candidateId = "cafe-unscheduled";
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "Ginza" },
    addCriteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
  });
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", intentDraft: draft,
    candidates: [{ restaurant: { id: candidateId, outletName: "Cafe A", sourceIds: { googlePlaces: "place-a" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "request", claims: { areaQuery: "Ginza", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "facts", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "request", claims: { verifiedHardCriteria: ["cafe"] } },
    ],
  };
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status, "ALLOWED");
  assert.deepEqual(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now), { status: "ALLOWED" });
});

test("recommendation admission and card conditions use the requested meal's facts", () => {
  const candidate = fixtureCandidates[0]!;
  const candidateId = candidate.restaurant.id;
  const criterion = "gluten-free options";
  const source = { provider: "TABLECHECK" as const, candidateId, sourceEntityId: "shop", observedAt: now, requestFingerprint: "fixture" };
  const scope = (label: string) => ({ serviceScopeField: "service", serviceScopeGroup: "menu", serviceScopeValue: label });
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", candidates: [candidate],
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "restaurant" },
      area: { query: "Tokyo" }, date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" },
      addCriteria: [{ text: criterion, polarity: "POSITIVE", strength: "HARD" }] }),
    readEvidence: [
      { ...source, kind: "DISCOVERY", evidenceId: "area", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { ...source, kind: "ENTITY_MATCH", evidenceId: "identity", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } },
      { ...source, kind: "RESTAURANT_FACT", evidenceId: "hours", claims: { openingHoursMatch: true } },
      { ...source, kind: "RESTAURANT_FACT", evidenceId: "lunch", claims: { ...scope("ランチ"), verifiedHardCriteria: [criterion] } },
      { ...source, kind: "RESTAURANT_FACT", evidenceId: "dinner", claims: { ...scope("dinner"), violatedHardCriteria: [criterion] } },
    ],
  };
  assert.equal(restaurantPresentationEvidenceIds(state, candidateId, now), undefined);
  const noon = { ...state, intentDraft: { ...state.intentDraft!, timeWindow: { earliest: "12:00", latest: "12:30" } } };
  const admitted = restaurantPresentationEvidenceIds(noon, candidateId, now);
  assert.ok(admitted);
  assert.ok(admitted.includes("lunch") && admitted.includes("hours"));
  assert.ok(!admitted.includes("dinner"));
  const card = restaurantBookingTaskDefinition.transition(noon, { type: "RESULTS_PRESENTED", candidateIds: [candidateId], evidenceIds: admitted },
    { taskId: "task", runId: "run", now, createId: prefix => prefix });
  assert.equal(card.state.presentedResults?.conditionStates?.[candidateId]?.[0]?.status, "MET");
  const anyMeal = { ...state, intentDraft: { ...state.intentDraft! } };
  delete anyMeal.intentDraft.timeWindow;
  assert.equal(restaurantPresentationEvidenceIds(anyMeal, candidateId, now), undefined);
});

test("The requested goal, not party size, determines whether availability evidence is required", () => {
  const candidateId = "cafe-a";
  const common = {
    schemaVersion: "3" as const, date: "2026-08-05", timeWindow: { earliest: "12:00", latest: "17:00" }, partySize: 2,
    area: { query: "near Shibuya" }, addCriteria: [{ text: "cafe", polarity: "POSITIVE" as const, strength: "HARD" as const }],
  };
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING",
    candidates: [{ restaurant: { id: candidateId, outletName: "Cafe A", sourceIds: { googlePlaces: "place-a" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: { areaQuery: "near Shibuya", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "facts", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place-a", observedAt: now, requestFingerprint: "request", claims: { verifiedHardCriteria: ["cafe"], openingHoursMatch: true } },
    ],
  };
  const recommendation = { ...state, intentDraft: applyRestaurantIntentPatch(undefined, { ...common, target: { goal: "RECOMMENDATION", query: "recommend a cafe" } }) };
  const availability = { ...state, intentDraft: applyRestaurantIntentPatch(undefined, { ...common, target: { goal: "AVAILABILITY", query: "find a bookable cafe" } }) };
  assert.equal(validateRestaurantAction(recommendation, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(availability, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: [candidateId] }, now).status, "ALLOWED");
  assert.deepEqual(validateRestaurantAction(availability, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now), {
    status: "REJECTED", code: "PRESENTATION_EVIDENCE_MISSING", reason: `Candidate ${candidateId} lacks fresh evidenced availability for the authoritative request`,
  });
});

test("An availability goal missing party size asks for input rather than searching as a recommendation", () => {
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "AVAILABILITY", query: "find a table" }, date: "2026-08-05",
    timeWindow: { earliest: "19:00", latest: "20:00" }, area: { query: "Shinjuku" },
  });
  assert.deepEqual(validateRestaurantAction({ ...incompleteState, intentDraft: draft }, { type: "SEARCH_RESTAURANTS" }, now), {
    status: "REJECTED", code: "INTENT_INCOMPLETE", reason: "Availability requested but party size is missing",
  });
});

test("A depleted Google discovery budget cannot be bypassed by a new retrieval hint", () => {
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, date: "2026-08-05",
    timeWindow: { earliest: "12:00", latest: "17:00" }, area: { query: "Shinjuku" },
  });
  assert.deepEqual(validateRestaurantAction({ ...incompleteState, intentDraft: draft, failure: { code: "GOOGLE_LOCAL_REQUEST_BUDGET_EXCEEDED", message: "budget exhausted" }, sourceReadState: { googlePlacesSearchBudget: "EXHAUSTED" } }, { type: "SEARCH_RESTAURANTS", retrievalHint: "different wording" }, now), {
    status: "REJECTED", code: "DISCOVERY_UNAVAILABLE", reason: "The local per-run Google request budget is exhausted; changing retrieval wording cannot restore it",
  });
});

test("only a source-confirmed named-place ambiguity asks the user to disambiguate", () => {
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "near Central Station" } }),
  };
  const result = restaurantBookingTaskDefinition.transition(state, {
    type: "SEARCH_FAILED", code: "GOOGLE_LOCATION_AMBIGUOUS", reason: "multiple source places",
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix });
  assert.equal(result.state.phase, "NEEDS_INPUT");
  assert.match(result.state.pendingUserQuestion?.question ?? "", /multiple matching locations/);
  assert.equal(result.state.failure?.code, "GOOGLE_LOCATION_AMBIGUOUS");
});

test("candidate fact investigation is bound to known candidates and cannot repeat the same request", () => {
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, date: "2026-08-05",
    timeWindow: { earliest: "12:00", latest: "17:00" }, area: { query: "Shinjuku" },
  });
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    candidates: [{ restaurant: { id: "cafe-a", outletName: "Cafe A", sourceIds: { googlePlaces: "place-a" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
  };
  assert.equal(validateRestaurantAction(state, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["cafe-a"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(state, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["missing"] }, now).status, "REJECTED");
  assert.deepEqual(
    validateRestaurantAction({ ...state, factChecks: { "cafe-a": { status: "UNKNOWN", checkedAt: now, evidenceIds: [], reasonCode: "GOOGLE_TIMEOUT" } } }, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["cafe-a"] }, now),
    { status: "REJECTED", code: "FACTS_ALREADY_CHECKED", reason: "Facts were already checked for cafe-a in this request. There are no legal candidates for this action." },
  );
});

test("Action validator blocks unknown candidates, stale offers, and booking schedule mismatches", () => {
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } });
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    candidates: [{ restaurant: { id: "a", outletName: "A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    availability: { a: [{ id: "stale", restaurantId: "a", source: "fixture", dateTime: "2026-08-05T19:00:00+09:00", timezone: "Asia/Tokyo", partySize: 2, bookingMode: "INSTANT", executionMode: "API", checkedAt: now, expiresAt: now }] },
  };
  assert.equal(validateRestaurantAction(state, { type: "SELECT_CANDIDATE", candidateId: "missing" }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["missing"] }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(state, { type: "SELECT_CANDIDATE", candidateId: "a", offerId: "stale" }, now).status, "REJECTED");
  const fresh = { ...state.availability.a![0]!, id: "fresh", expiresAt: "2026-08-05T09:02:00.000Z" };
  const selected = { ...state, selectedCandidateId: "a", selectedOfferId: "fresh" };
  const book = { type: "BOOK_RESERVATION" as const, candidateId: "a", offerId: "fresh" };
  assert.equal(validateRestaurantAction({ ...selected, availability: { a: [fresh] } }, book, now).status, "REQUIRES_AUTHORIZATION");
  for (const [label, patch] of [
    ["wrong date", { dateTime: "2026-08-06T19:00:00+09:00" }],
    ["wrong party", { partySize: 3 }],
    ["too early", { dateTime: "2026-08-05T18:59:00+09:00" }],
    ["too late", { dateTime: "2026-08-05T19:31:00+09:00" }],
  ] as const) {
    const verdict = validateRestaurantAction({ ...selected, availability: { a: [{ ...fresh, ...patch }] } }, book, now);
    assert.equal(verdict.status, "REJECTED", label);
    if (verdict.status === "REJECTED") assert.equal(verdict.code, "SCHEDULE_MISMATCH", label);
  }

});

test("Action validator rejects availability reads that would repeat a candidate already checked for the current search", () => {
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } });
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    candidates: [
      { restaurant: { id: "a", outletName: "A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "LOW" },
      { restaurant: { id: "b", outletName: "B", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "LOW" },
    ],
    availabilityChecks: { a: { status: "UNKNOWN", checkedAt: now, evidenceIds: [], reasonCode: "ENTITY_MATCH_UNCERTAIN" } },
  };
  assert.deepEqual(
    validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now),
    { status: "REJECTED", code: "AVAILABILITY_ALREADY_CHECKED", reason: "Availability was already checked for a and no expiry or user refresh permits a recheck. Legal candidates: b." },
  );
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["b"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["a", "b"] }, now).status, "REJECTED");
});

test("Action validator keeps investigation batches bounded without truncating the candidate pool", () => {
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } });
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    candidates: Array.from({ length: MAX_AVAILABILITY_CHECK_BATCH + 1 }, (_, index) => ({ restaurant: { id: `candidate-${index}`, outletName: `Candidate ${index}`, sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "LOW" as const })),
  };
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: state.candidates.slice(0, MAX_AVAILABILITY_CHECK_BATCH).map((item) => item.restaurant.id) }, now).status, "ALLOWED");
  assert.deepEqual(
    validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: state.candidates.map((item) => item.restaurant.id) }, now),
    { status: "REJECTED", code: "AVAILABILITY_BATCH_LIMIT", reason: `Availability checks are limited to ${MAX_AVAILABILITY_CHECK_BATCH} candidates per batch` },
  );
});

test("PRESENT_RESULTS fails closed until area, HARD criterion, identity, and availability are evidenced", async () => {
  const candidate = { restaurant: { id: "a", outletName: "A", sourceIds: {}, address: "Shinjuku, Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const };
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "AVAILABILITY", query: "find a table" }, date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2,
    area: { query: "Shinjuku" }, addCriteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }],
  });
  const base: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", intentDraft: draft, candidates: [candidate],
    availability: { a: [{ id: "fresh", restaurantId: "a", source: "TABELOG", dateTime: "2026-08-05T19:00:00+09:00", timezone: "Asia/Tokyo", partySize: 2, bookingMode: "REQUEST", executionMode: "BROWSER", checkedAt: now, expiresAt: "2026-08-05T09:02:00.000Z", displayExpiresAt: "2026-08-05T09:02:00.000Z" }] },
    availabilityChecks: { a: { status: "AVAILABLE", checkedAt: now, evidenceIds: ["fact", "availability"], displayExpiresAt: "2026-08-05T09:02:00.000Z" } },
  };
  assert.equal(validateRestaurantAction(base, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED");
  const grounded: RestaurantTaskState = {
    ...base,
    readEvidence: [
      { evidenceId: "discovery", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId: "a", observedAt: now, requestFingerprint: "x", claims: { areaQuery: "Shinjuku", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "TABELOG", candidateId: "a", observedAt: now, requestFingerprint: "x", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["NORMALIZED_NAME_AND_ADDRESS"] } },
      { evidenceId: "fact", kind: "RESTAURANT_FACT", provider: "TABELOG", candidateId: "a", observedAt: now, requestFingerprint: "x", claims: { verifiedHardCriteria: ["omakase"] } },
      { evidenceId: "availability", kind: "AVAILABILITY", provider: "TABELOG", candidateId: "a", observedAt: now, expiresAt: "2026-08-05T09:02:00.000Z", displayExpiresAt: "2026-08-05T09:02:00.000Z", requestFingerprint: "x", claims: { date: "2026-08-05", partySize: 2, visibleSlots: ["19:00"] } },
    ],
  };
  assert.deepEqual(validateRestaurantAction(grounded, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now), { status: "ALLOWED" });
  // A bounded two-card batch is committed by source arrival, not pool order.
  const ids = ["b", "c", "d", "a"];
  const bound = applyRestaurantIntentPatch(draft, { schemaVersion: "3", target: {
    goal: "AVAILABILITY", query: "find a table", selectionScope: "OPEN_ENDED", requestedResultCount: 2,
  } });
  const pool: RestaurantTaskState = { ...grounded, intentDraft: bound, pendingResultBatchTarget: 2,
    candidates: ids.map(id => ({ ...candidate, restaurant: { ...candidate.restaurant, id, outletName: id } })),
    availability: {}, availabilityChecks: {}, readEvidence: [],
  };
  const tc = { taskId: "task", runId: "run", now, createId: (prefix: string) => prefix };
  function observed(state: RestaurantTaskState, id: string, good = true, marked = true) {
    return restaurantBookingTaskDefinition.transition(state, {
      type: "AVAILABILITY_CHECKED", ...(marked ? { progressiveBatch: true as const } : {}),
      request: { date: "2026-08-05", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:30" }, candidateIds: [id], candidates: [state.candidates.find(c => c.restaurant.id === id)!], hardCriteria: ["omakase"] },
      offers: good ? [{ ...grounded.availability.a![0]!, id: "slot-" + id, restaurantId: id }] : [],
      availabilityChecks: { [id]: { ...grounded.availabilityChecks.a!, status: good ? "AVAILABLE" : "UNAVAILABLE",
        evidenceIds: good ? ["fact-" + id, "availability-" + id] : [] } },
      evidence: good ? grounded.readEvidence.map(e => ({ ...e, candidateId: id, evidenceId: e.evidenceId + "-" + id })) : [],
      metadata: { provider: "TABELOG", route: "GENERIC_BROWSER", latencyMs: 0 },
    }, tc).state;
  }
  const historic = observed(pool, "a", true, false);
  assert.equal(historic.progressiveBatchCandidateIds, undefined, "historical observations keep their original projection");
  let progressive = observed(pool, "a");
  assert.deepEqual(restaurantReadyCandidateIds(progressive, now), ["a"]);
  for (const id of ["b", "c", "d"]) progressive = observed(progressive, id);
  assert.deepEqual(restaurantReadyCandidateIds(progressive, now), ["a", "b"]);
  const progressiveContext = projectRestaurantAgentContext(progressive, now);
  assert.deepEqual(progressiveContext.legalActions.presentResults, ["a", "b"]);
  assert.deepEqual(progressiveContext.presentation.filter(item => item.eligible).map(item => item.candidateId).sort(), ["a", "b"]);
  assert.equal(validateRestaurantAction(progressive, { type: "PRESENT_RESULTS", candidateIds: ["b", "c"] }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(progressive, { type: "PRESENT_RESULTS", candidateIds: ["a", "b"] }, now).status, "ALLOWED");
  const invalidated = observed(progressive, "a", false);
  assert.deepEqual(invalidated.progressiveBatchCandidateIds, ["b", "c"]);
  assert.deepEqual(restaurantReadyCandidateIds(invalidated, now), ["b", "c"]);
  assert.equal(validateRestaurantAction(invalidated, { type: "PRESENT_RESULTS", candidateIds: ["a", "b"] }, now).status, "REJECTED");
  const deliveredBatch = restaurantBookingTaskDefinition.transition(invalidated, {
    type: "RESULTS_PRESENTED", candidateIds: ["b", "c"],
    evidenceIds: invalidated.readEvidence.map(e => e.evidenceId),
  }, tc).state;
  assert.equal(deliveredBatch.progressiveBatchCandidateIds, undefined);
  assert.deepEqual(deliveredBatch.selectionSession?.deliveredCandidateIds, ["b", "c", "a"]);
  const another = restaurantBookingTaskDefinition.transition(deliveredBatch, {
    type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 2, progressiveBatch: true,
  }, tc).state;
  assert.deepEqual(restaurantReadyCandidateIds(another, now), ["d"]);
  assert.equal(another.candidates.length, ids.length);

  // One outlet can expose multiple public service categories. A fact proven
  // for one category cannot qualify the different category whose slot is
  // being presented, even when every other request value matches.
  const serviceScope = { field: "reservation[service_category]", group: "form:0|name:reservation[service_category]", value: "sushi", label: "Sushi" };
  const scopedMismatchedFact: RestaurantTaskState = {
    ...grounded,
    availability: { a: [{ ...grounded.availability.a![0]!, serviceScope }] },
    readEvidence: grounded.readEvidence.map((evidence) => evidence.evidenceId === "availability"
      ? { ...evidence, claims: { ...evidence.claims, serviceScopeField: serviceScope.field, serviceScopeGroup: serviceScope.group, serviceScopeValue: serviceScope.value, serviceScopeLabel: serviceScope.label } }
      : evidence.evidenceId === "fact"
        ? { ...evidence, claims: { ...evidence.claims, serviceScopeField: serviceScope.field, serviceScopeGroup: serviceScope.group, serviceScopeValue: "bar", serviceScopeLabel: "Bar" } }
        : evidence),
  };
  assert.equal(validateRestaurantAction(scopedMismatchedFact, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED");
  const scopedUnboundFact: RestaurantTaskState = {
    ...scopedMismatchedFact,
    readEvidence: scopedMismatchedFact.readEvidence.map((evidence) => evidence.evidenceId === "fact"
      ? { ...evidence, claims: { verifiedHardCriteria: ["omakase"] } }
      : evidence),
  };
  assert.equal(validateRestaurantAction(scopedUnboundFact, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED",
    "an outlet-wide menu fact cannot qualify a selected service category without source scope binding");
  const scopedMatchingFact: RestaurantTaskState = {
    ...scopedMismatchedFact,
    readEvidence: scopedMismatchedFact.readEvidence.map((evidence) => evidence.evidenceId === "fact"
      ? { ...evidence, claims: { ...evidence.claims, serviceScopeValue: serviceScope.value, serviceScopeLabel: serviceScope.label } }
      : evidence),
  };
  assert.equal(validateRestaurantAction(scopedMatchingFact, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "ALLOWED");
  const outletConflictInOtherScope: RestaurantTaskState = {
    ...scopedMatchingFact,
    readEvidence: scopedMatchingFact.readEvidence.map((evidence) => evidence.evidenceId === "fact"
      ? { ...evidence, claims: { ...evidence.claims, violatedNegativeCriteria: ["hot pot restaurant"], serviceScopeValue: "bar" } }
      : evidence),
    intentDraft: applyRestaurantIntentPatch(scopedMatchingFact.intentDraft, { schemaVersion: "3", addCriteria: [{ text: "hot pot restaurant", polarity: "NEGATIVE", strength: "HARD" }] }),
  };
  assert.equal(validateRestaurantAction(outletConflictInOtherScope, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED", "a restaurant-level negative conflict cannot be hidden by choosing a different service category");
  const glutenFree = "gluten-free options";
  const dinner = { ...serviceScope, value: "dinner", label: "Dinner" };
  const glutenFreeDinner: RestaurantTaskState = {
    ...scopedMatchingFact,
    intentDraft: applyRestaurantIntentPatch(draft, { schemaVersion: "3", replaceCriteria: [{ text: glutenFree, polarity: "POSITIVE", strength: "HARD" }] }),
    availability: { a: [{ ...grounded.availability.a![0]!, serviceScope: dinner }] },
    readEvidence: scopedMatchingFact.readEvidence.map(evidence => evidence.evidenceId === "availability" || evidence.evidenceId === "fact"
      ? { ...evidence, claims: { ...evidence.claims, serviceScopeValue: dinner.value, serviceScopeLabel: dinner.label,
        ...(evidence.evidenceId === "fact" ? { verifiedHardCriteria: [glutenFree] } : {}) } } : evidence),
  };
  const scopedConflict = (meal: "lunch" | "dinner") => ({ ...glutenFreeDinner, readEvidence: [...glutenFreeDinner.readEvidence,
    { ...grounded.readEvidence[2]!, evidenceId: "gluten-free-conflict",
      claims: { violatedHardCriteria: [glutenFree], serviceScopeField: dinner.field, serviceScopeGroup: dinner.group, serviceScopeValue: meal } }] });
  const presentDinner = { type: "PRESENT_RESULTS" as const, candidateIds: ["a"] };
  const lunchConflict = scopedConflict("lunch");
  assert.equal(validateRestaurantAction(lunchConflict, presentDinner, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction({ ...lunchConflict, availability: {}, availabilityChecks: {} },
    { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(scopedConflict("dinner"), presentDinner, now).status, "REJECTED");
  const outletConflict = { ...glutenFreeDinner, readEvidence: [...glutenFreeDinner.readEvidence,
    { ...grounded.readEvidence[2]!, evidenceId: "outlet-gluten-free-conflict", claims: { violatedHardCriteria: [glutenFree] } }] };
  assert.equal(validateRestaurantAction(outletConflict, presentDinner, now).status, "REJECTED");
  const defaultBatch: RestaurantTaskState = {
    ...grounded, intentDraft: applyRestaurantIntentPatch(grounded.intentDraft, { schemaVersion: "3", target: { goal: "AVAILABILITY", query: "find a table", selectionScope: "OPEN_ENDED" } }),
    pendingResultBatchTarget: 3,
  };
  assert.equal(validateRestaurantAction(defaultBatch, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED");
  const deadlineAt = "2026-08-05T09:00:45.000Z";
  const delivery = restaurantBookingTaskDefinition.transition(defaultBatch, { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt },
    { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(validateRestaurantAction(delivery, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(delivery, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "ALLOWED");
  assert.throws(() => restaurantBookingTaskDefinition.transition(delivery, { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt },
    { taskId: "task", runId: "run", now, createId: (prefix) => prefix }), "one active run cannot reopen its own window");
  const laterNow = "2026-08-05T09:01:00.000Z";
  const laterDeadline = "2026-08-05T09:01:45.000Z";
  const nextRun = restaurantBookingTaskDefinition.transition(delivery, { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt: laterDeadline },
    { taskId: "task", runId: "run", now: laterNow, createId: (prefix) => prefix }).state;
  assert.deepEqual(nextRun.defaultBatchDeliveryWindow, { openedAt: laterNow, deadlineAt: laterDeadline }, "an expired prior-run window cannot suppress a later read run");
  let providerCalls = 0;
  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { providerCalls++; throw new Error("delivery must not call search"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { providerCalls++; throw new Error("delivery must not call availability"); } }, { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 },
  );
  const executed = await router.execute({ type: "PRESENT_RESULTS", candidateIds: ["a"] }, delivery, now);
  assert.equal(executed.event?.type, "RESULTS_PRESENTED");
  if (executed.event?.type !== "RESULTS_PRESENTED") throw new Error("Router failed to execute presentation");
  const delivered = restaurantBookingTaskDefinition.transition(delivery, executed.event,
    { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(delivered.phase, "PRESENT_RESULTS");
  assert.deepEqual(delivered.selectionSession?.resultBatchTarget, { candidateCount: 3, met: false });
  assert.equal(providerCalls, 0);
  let current: TaskSnapshot<RestaurantTaskState, RestaurantOutcome> = {
    id: "task", runId: "run", taskType: "restaurant_booking", definitionVersion: "10", lifecycleState: restaurantBookingTaskDefinition.getLifecycleState(defaultBatch),
    domainState: defaultBatch, outcome: null, version: 1, createdAt: now, updatedAt: now,
  };
  const coordinator = new RestaurantAgentLoopCoordinator({
    listEvents: async () => [],
    async snapshot() { return current; },
    async dispatch(envelope, expectedVersion) {
      assert.equal(expectedVersion, current.version);
      const transition = restaurantBookingTaskDefinition.transition(current.domainState, envelope.event,
        { taskId: current.id, runId: current.runId, now: envelope.occurredAt, createId: (prefix) => prefix });
      current = { ...current, domainState: transition.state, version: current.version + 1, updatedAt: envelope.occurredAt,
        lifecycleState: restaurantBookingTaskDefinition.getLifecycleState(transition.state) };
      return { snapshot: current, commands: [], duplicateEvent: false };
    },
  }, new ScriptedRestaurantAgentDecisionPort([{ type: "PRESENT_RESULTS", candidateIds: ["a"] }]), router,
    new InMemoryRestaurantAgentTrajectoryStore(), { now: () => new Date(now) }, { maxRejectedActions: 3,  timeoutMs: 300_000, maxSteps: 2 }, (prefix) => prefix);
  const coordinated = await coordinator.run("task", undefined, new Date(deadlineAt));
  assert.equal(coordinated.status, "TERMINAL", "the budget event, Agent action, Router and Reducer must complete inside the reserve");
  assert.equal(current.domainState.phase, "PRESENT_RESULTS");
  assert.deepEqual(current.domainState.selectionSession?.resultBatchTarget, { candidateCount: 3, met: false });
  assert.equal(providerCalls, 0);
  current = { ...current, domainState: defaultBatch, lifecycleState: restaurantBookingTaskDefinition.getLifecycleState(defaultBatch) };
  const cancelledSignal = new AbortController();
  cancelledSignal.abort(new Error("User cancelled"));
  assert.equal((await coordinator.run("task", cancelledSignal.signal, new Date(deadlineAt))).status, "CANCELLED");
  assert.equal(current.domainState.defaultBatchDeliveryWindow, undefined, "cancellation cannot open a delivery window or present results");
  const explicitCount = { ...defaultBatch, intentDraft: applyRestaurantIntentPatch(defaultBatch.intentDraft, { schemaVersion: "3", target: { goal: "AVAILABILITY", query: "find a table", selectionScope: "OPEN_ENDED", requestedResultCount: 3 } }) };
  assert.throws(() => restaurantBookingTaskDefinition.transition(explicitCount, { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", deadlineAt },
    { taskId: "task", runId: "run", now, createId: (prefix) => prefix }));
  assert.equal(validateRestaurantAction(delivery, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, "2026-08-05T09:03:00.000Z").status, "REJECTED", "expired evidence cannot use a past delivery window");
  const timely = validateRestaurantAction(grounded, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now);
  assert.equal(timely.status, "REJECTED");
  if (timely.status === "REJECTED") assert.equal(timely.code, "AVAILABILITY_ALREADY_CHECKED");
  for (const omitted of grounded.readEvidence) {
    const verdict = validateRestaurantAction({ ...grounded, readEvidence: grounded.readEvidence.filter((item) => item !== omitted) }, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now);
    assert.equal(verdict.status, "REJECTED", `missing ${omitted.kind}`);
    if (verdict.status === "REJECTED") assert.equal(verdict.code, "PRESENTATION_EVIDENCE_MISSING", omitted.kind);
  }

  const transition = restaurantBookingTaskDefinition.transition(grounded, {
    type: "RESULTS_PRESENTED", candidateIds: ["a"], evidenceIds: grounded.readEvidence.map((item) => item.evidenceId),
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix });
  assert.equal(transition.state.phase, "PRESENT_RESULTS");
  assert.equal(restaurantBookingTaskDefinition.getLifecycleState(transition.state), "WAITING_USER");
  assert.equal(restaurantBookingTaskDefinition.evaluateOutcome(transition.state), null);
});

test("an immediate availability result cannot be presented after its own validity window", () => {
  const candidateId = "immediate";
  const validNow = "2026-08-05T09:01:30.000Z";
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, {
      schemaVersion: "3", target: { goal: "AVAILABILITY", query: "right now" }, area: { query: "Shinjuku" }, date: "2026-08-05", timeWindow: { earliest: "18:00", latest: "18:30" }, partySize: 2,
      temporalResolution: {
        policyVersion: "restaurant-temporal-materialization@6", referenceTime: "2026-08-05T09:00:00.000Z", timezone: "Asia/Tokyo",
        timeWindow: { expression: "right now", resolvedTimeWindow: { earliest: "18:00", latest: "18:30" }, basis: "RELATIVE_OFFSET_MINUTES:0" },
        immediateAvailability: { validUntil: "2026-08-05T09:30:00.000Z", sourceSlotPolicy: "EARLIEST_IN_WINDOW" },
      },
    }),
    candidates: [{ restaurant: { id: candidateId, outletName: "Immediate", sourceIds: {}, address: "Shinjuku, Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    availability: { [candidateId]: [{ id: "slot", restaurantId: candidateId, source: "TABLECHECK", dateTime: "2026-08-05T18:10:00+09:00", timezone: "Asia/Tokyo", partySize: 2, bookingMode: "REQUEST", executionMode: "BROWSER", checkedAt: validNow, expiresAt: "2026-08-05T09:02:00.000Z", displayExpiresAt: "2026-08-05T09:02:00.000Z" }] },
    availabilityChecks: { [candidateId]: { status: "AVAILABLE", checkedAt: validNow, evidenceIds: ["discovery", "entity", "availability"], displayExpiresAt: "2026-08-05T09:02:00.000Z" } },
    readEvidence: [
      { evidenceId: "discovery", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, observedAt: validNow, requestFingerprint: "d", claims: { areaQuery: "Shinjuku", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "TABLECHECK", candidateId, observedAt: validNow, requestFingerprint: "e", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["NORMALIZED_NAME_AND_ADDRESS"] } },
      { evidenceId: "availability", kind: "AVAILABILITY", provider: "TABLECHECK", candidateId, observedAt: validNow, requestFingerprint: "a", displayExpiresAt: "2026-08-05T09:02:00.000Z", claims: { date: "2026-08-05", partySize: 2, visibleSlots: ["18:10"] } },
    ],
  };
  assert.equal(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, validNow).status, "ALLOWED");
  const expired = validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, "2026-08-05T09:30:01.000Z");
  assert.equal(expired.status, "REJECTED");
  if (expired.status === "REJECTED") assert.match(expired.reason, /immediate availability observation has expired/);
});

test("Expired display evidence permits a bounded recheck without extending the prior observation", () => {
  const draft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } });
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: draft,
    candidates: [{ restaurant: { id: "a", outletName: "A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    availability: { a: [{ id: "old", restaurantId: "a", source: "TABELOG", dateTime: "2026-08-05T19:00:00+09:00", timezone: "Asia/Tokyo", partySize: 2, bookingMode: "REQUEST", executionMode: "BROWSER", checkedAt: "2026-08-05T08:49:00.000Z", expiresAt: "2026-08-05T08:49:00.000Z", displayExpiresAt: "2026-08-05T08:59:00.000Z" }] },
    availabilityChecks: { a: { status: "AVAILABLE", checkedAt: "2026-08-05T08:49:00.000Z", displayExpiresAt: "2026-08-05T08:59:00.000Z", evidenceIds: ["old-evidence"] } },
  };
  assert.deepEqual(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now), { status: "ALLOWED" });
  assert.equal(state.availability.a![0]!.displayExpiresAt, "2026-08-05T08:59:00.000Z");
});

test("User refresh reopens only displayed candidates and preserves prior evidence", () => {
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "PRESENT_RESULTS",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } }),
    candidates: [{ restaurant: { id: "a", outletName: "A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    availability: { a: [{ id: "old-slot", restaurantId: "a", source: "TABELOG", dateTime: "2026-08-05T19:00:00+09:00", timezone: "Asia/Tokyo", partySize: 2, bookingMode: "REQUEST", executionMode: "BROWSER", checkedAt: now, expiresAt: "2026-08-05T09:02:00.000Z", displayExpiresAt: "2026-08-05T09:02:00.000Z" }] },
    availabilityChecks: { a: { status: "AVAILABLE", checkedAt: now, evidenceIds: ["old-evidence"], displayExpiresAt: "2026-08-05T09:02:00.000Z" } },
    readEvidence: [{ evidenceId: "old-evidence", kind: "AVAILABILITY", provider: "TABELOG", candidateId: "a", observedAt: now, requestFingerprint: "x", claims: {} }],
    presentedResults: { candidateIds: ["a"], evidenceIds: ["old-evidence"], presentedAt: now, conditionStates: {} },
  };
  const next = restaurantBookingTaskDefinition.transition(state, { type: "AVAILABILITY_REFRESH_REQUESTED", candidateIds: ["a"] }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(next.phase, "SEARCHING");
  assert.deepEqual(next.refreshRequestedCandidateIds, ["a"]);
  assert.deepEqual(next.readEvidence.map((item) => item.evidenceId), ["old-evidence"]);
  const verdict = validateRestaurantAction(next, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now);
  assert.equal(verdict.status, "REJECTED");
  if (verdict.status === "REJECTED") assert.equal(verdict.code, "PRESENTATION_EVIDENCE_MISSING");
  assert.equal(validateRestaurantAction(next, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now).status, "ALLOWED");
  const checked = restaurantBookingTaskDefinition.transition(next, {
    type: "AVAILABILITY_CHECKED",
    request: { candidateIds: ["a"], candidates: [next.candidates[0]!], date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, hardCriteria: [], recheck: { reason: "USER_REQUESTED_REFRESH", previousEvidenceIds: ["old-evidence"] } },
    offers: [], availabilityChecks: { a: { status: "UNKNOWN", checkedAt: now, evidenceIds: [], reasonCode: "AVAILABILITY_SOURCES_EXHAUSTED" } }, evidence: [], metadata: { provider: "TABELOG", route: "GENERIC_BROWSER", latencyMs: 1 },
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(checked.refreshRequestedCandidateIds, undefined);
  assert.equal(checked.availabilityChecks.a?.status, "UNKNOWN");
  assert.deepEqual(checked.availability.a, [], "A failed current refresh must never restore the old displayed slot");
});

test("Recommendation refresh reopens displayed facts without routing through availability", () => {
  const candidate = { restaurant: { id: "a", outletName: "Cafe A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const };
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "PRESENT_RESULTS",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "Tokyo" } }),
    candidates: [candidate], presentedResults: { candidateIds: ["a"], evidenceIds: ["old-facts"], presentedAt: now, conditionStates: {} },
    factChecks: { a: { status: "COMPLETED", checkedAt: now, evidenceIds: ["old-facts"] } },
    readEvidence: [{ evidenceId: "old-facts", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId: "a", observedAt: now, requestFingerprint: "old", claims: { verifiedHardCriteria: ["cafe"] } }],
  };
  const refreshed = restaurantBookingTaskDefinition.transition(state, { type: "CANDIDATE_FACTS_REFRESH_REQUESTED", candidateIds: ["a"] }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(refreshed.phase, "SEARCHING");
  assert.deepEqual(refreshed.factRefreshRequestedCandidateIds, ["a"]);
  assert.equal(validateRestaurantAction(refreshed, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(refreshed, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["a"] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(refreshed, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now).status, "REJECTED");
  const completed = restaurantBookingTaskDefinition.transition(refreshed, {
    type: "CANDIDATE_FACTS_CHECKED", request: { candidateIds: ["a"], candidates: [candidate], intent: { timezone: "Asia/Tokyo", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "Tokyo" }, criteria: [] } },
    factChecks: { a: { status: "UNKNOWN", checkedAt: now, evidenceIds: [], reasonCode: "WEBSITE_FACT_READ_FAILED" } }, evidence: [], metadata: { provider: "RESTAURANT_WEBSITE", route: "GENERIC_BROWSER", latencyMs: 1 },
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(completed.factRefreshRequestedCandidateIds, undefined);
  assert.equal(completed.factChecks?.a?.status, "UNKNOWN");
});

test("a requested website-fact refresh replaces only stale same-source commercial terms", () => {
  const candidate = { restaurant: { id: "a", outletName: "Cafe A", sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const };
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "PRESENT_RESULTS",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe with cancellation details" }, area: { query: "Tokyo" } }),
    candidates: [candidate], presentedResults: { candidateIds: ["a"], evidenceIds: ["old-facts"], presentedAt: now, conditionStates: {} },
    factChecks: { a: { status: "COMPLETED", checkedAt: now, evidenceIds: ["old-facts"], sourceProvider: "RESTAURANT_WEBSITE" } },
    readEvidence: [{
      evidenceId: "website-entity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE", candidateId: "a", sourceEntityId: "website:a",
      observedAt: now, requestFingerprint: "old", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] },
    }, {
      evidenceId: "old-facts", kind: "RESTAURANT_FACT", provider: "RESTAURANT_WEBSITE", candidateId: "a", sourceEntityId: "website:a",
      observedAt: now, requestFingerprint: "old", claims: { coursePriceYen: 7500, noShowTerms: "No-show: 100% fee." },
    }],
  };
  const refreshed = restaurantBookingTaskDefinition.transition(state, { type: "CANDIDATE_FACTS_REFRESH_REQUESTED", candidateIds: ["a"] }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  const completed = restaurantBookingTaskDefinition.transition(refreshed, {
    type: "CANDIDATE_FACTS_CHECKED",
    request: { candidateIds: ["a"], candidates: [candidate], intent: { timezone: "Asia/Tokyo", target: { goal: "RECOMMENDATION", query: "recommend a cafe with cancellation details" }, area: { query: "Tokyo" }, criteria: [] }, recheck: { reason: "USER_REQUESTED_REFRESH" } },
    factChecks: { a: { status: "COMPLETED", checkedAt: "2026-08-05T10:00:00.000Z", evidenceIds: ["new-facts"], sourceProvider: "RESTAURANT_WEBSITE" } },
    evidence: [{
      evidenceId: "new-facts", kind: "RESTAURANT_FACT", provider: "RESTAURANT_WEBSITE", candidateId: "a", sourceEntityId: "website:a",
      observedAt: "2026-08-05T10:00:00.000Z", requestFingerprint: "new", claims: { coursePriceYen: 8000, cancellationTerms: "Cancellation: no fee until 17:00." },
    }], metadata: { provider: "RESTAURANT_WEBSITE", route: "GENERIC_BROWSER", latencyMs: 1 },
  }, { taskId: "task", runId: "run", now: "2026-08-05T10:00:00.000Z", createId: (prefix) => prefix }).state;

  assert.deepEqual(completed.factChecks?.a?.supersededEvidenceIds, ["old-facts"]);
  assert.deepEqual(restaurantCurrentFactEvidence(completed, "a").map((evidence) => evidence.evidenceId), ["new-facts"]);
  assert.deepEqual(restaurantCurrentFactEvidence(completed, "a")[0]?.claims, { coursePriceYen: 8000, cancellationTerms: "Cancellation: no fee until 17:00." });
  assert.equal(JSON.stringify(restaurantCurrentFactEvidence(completed, "a")).includes("No-show: 100% fee."), false);
});

test("a fresh UNKNOWN fact observation cannot be masked by a historical qualifying fact", () => {
  const candidateId = "a";
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, {
      schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "Tokyo" },
      addCriteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
    }),
    candidates: [{ restaurant: { id: candidateId, outletName: "Cafe A", address: "Tokyo", sourceIds: {}, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    factChecks: { [candidateId]: { status: "UNKNOWN", checkedAt: now, evidenceIds: [], reasonCode: "WEBSITE_FACT_READ_FAILED" } },
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "request", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place", observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "historical-positive", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "place", observedAt: now, requestFingerprint: "old", claims: { verifiedHardCriteria: ["cafe"] } },
    ],
  };
  assert.equal(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "REJECTED");
  const current = { ...state, factChecks: { [candidateId]: { status: "COMPLETED" as const, checkedAt: now, evidenceIds: ["current-positive"] } }, readEvidence: [...state.readEvidence, { evidenceId: "current-positive", kind: "RESTAURANT_FACT" as const, provider: "GOOGLE_PLACES" as const, candidateId, sourceEntityId: "place", observedAt: now, requestFingerprint: "current", claims: { verifiedHardCriteria: ["cafe"] } }] };
  assert.equal(validateRestaurantAction(current, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "ALLOWED");
});

test("A completed refresh target does not block another target or permit partial presentation", () => {
  const state: RestaurantTaskState = {
    ...incompleteState,
    phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", date: "2026-08-05", timeWindow: { earliest: "19:00", latest: "19:30" }, partySize: 2, area: { query: "Shinjuku" } }),
    candidates: ["a", "b"].map((id) => ({ restaurant: { id, outletName: id.toUpperCase(), sourceIds: {}, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" as const })),
    refreshRequestedCandidateIds: ["b"],
  };
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["b"] }, now).status, "ALLOWED");
  const partial = validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now);
  assert.equal(partial.status, "REJECTED");
  if (partial.status === "REJECTED") assert.equal(partial.code, "PRESENTATION_EVIDENCE_MISSING");
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["a"] }, now).status, "REJECTED");
});

test("a grounded current no-slot observation excludes a recommendation instead of reviving an older opening-hours fact", () => {
  const candidateId = "cafe-no-slot";
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, date: "2026-08-05", timeWindow: { earliest: "12:00", latest: "17:00" }, partySize: 2,
    area: { query: "Tokyo" }, addCriteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
  });
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", intentDraft: draft,
    candidates: [{ restaurant: { id: candidateId, outletName: "Cafe", sourceIds: { googlePlaces: "p" }, address: "Tokyo", provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "p", observedAt: now, requestFingerprint: "search", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "identity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "p", observedAt: now, requestFingerprint: "search", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "open-before-slot", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, sourceEntityId: "p", observedAt: now, requestFingerprint: "facts", claims: { verifiedHardCriteria: ["cafe"], openingHoursMatch: true } },
      { evidenceId: "no-slot", kind: "AVAILABILITY", provider: "TABLECHECK", candidateId, sourceEntityId: "tablecheck:p", observedAt: now, requestFingerprint: "availability", claims: { date: "2026-08-05", partySize: 2, visibleSlots: [] } },
    ],
  };
  const reduced = restaurantBookingTaskDefinition.transition(state, {
    type: "AVAILABILITY_CHECKED",
    request: {
      candidateIds: [candidateId], candidates: state.candidates, date: "2026-08-05",
      timeWindow: { earliest: "12:00", latest: "17:00" }, partySize: 2, hardCriteria: ["cafe"],
    },
    offers: [],
    availabilityChecks: { [candidateId]: { status: "UNAVAILABLE", checkedAt: now, evidenceIds: ["no-slot"], reasonCode: "NO_MATCHING_SLOT" } },
    evidence: [state.readEvidence[3]!],
    metadata: { provider: "TABLECHECK", route: "GENERIC_BROWSER", latencyMs: 1 },
  }, { taskId: "task", runId: "run", now, createId: (prefix) => prefix }).state;
  assert.equal(
    reduced.availabilityChecks[candidateId]?.requestFingerprint,
    restaurantAvailabilityRequestFingerprint({ date: "2026-08-05", timeWindow: { earliest: "12:00", latest: "17:00" }, partySize: 2 }),
  );
  const verdict = validateRestaurantAction(reduced, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now);
  assert.equal(verdict.status, "REJECTED");
  if (verdict.status === "REJECTED") assert.match(verdict.reason, /no-matching-slot/);
});

test("a provider fact from the current availability observation supplements rather than erases the current fact read", () => {
  const candidateId = "provider-fact";
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend omakase" }, area: { query: "Tokyo" },
    addCriteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }],
  });
  const state: RestaurantTaskState = {
    ...incompleteState, phase: "SEARCHING", intentDraft: draft,
    candidates: [{ restaurant: { id: candidateId, outletName: "Sushi", address: "Tokyo", sourceIds: {}, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    factChecks: { [candidateId]: { status: "COMPLETED", checkedAt: now, evidenceIds: ["google-fact"] } },
    availabilityChecks: { [candidateId]: { status: "AVAILABLE", checkedAt: now, evidenceIds: ["provider-identity", "provider-fact", "provider-slot"] } },
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "search", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "google-identity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "facts", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "google-fact", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "facts", claims: {} },
      { evidenceId: "provider-identity", kind: "ENTITY_MATCH", provider: "TABLECHECK", candidateId, observedAt: now, requestFingerprint: "availability", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } },
      { evidenceId: "provider-fact", kind: "RESTAURANT_FACT", provider: "TABLECHECK", candidateId, observedAt: now, requestFingerprint: "availability", claims: { verifiedHardCriteria: ["omakase"] } },
      { evidenceId: "provider-slot", kind: "AVAILABILITY", provider: "TABLECHECK", candidateId, observedAt: now, requestFingerprint: "availability", claims: {} },
    ],
  };
  assert.equal(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now).status, "ALLOWED");
  assert.ok(restaurantPresentationEvidenceIds(state, candidateId, now)?.includes("provider-fact"));
});


test("C6a expired immediate window ends without investigating another candidate", async () => {
  const expired = { ...incompleteState, phase: "SEARCHING" as const,
    intentDraft: { ...fixtureIntent, schemaVersion: "3" as const,
      temporalResolution: { policyVersion: "restaurant-temporal-materialization@6" as const,
        referenceTime: "2026-08-05T09:00:00.000Z", timezone: "Asia/Tokyo" as const,
        immediateAvailability: { validUntil: "2026-08-05T09:30:00.000Z", sourceSlotPolicy: "EARLIEST_IN_WINDOW" as const } } },
    candidates: fixtureCandidates, searchRevision: 1 };
  const later = "2026-08-05T09:30:01.000Z";
  assert.equal(validateRestaurantAction(expired, { type: "END_READ" }, later).status, "ALLOWED");
  for (const action of [{ type: "SEARCH_RESTAURANTS" as const },
    { type: "CHECK_AVAILABILITY" as const, candidateIds: [fixtureCandidates[0]!.restaurant.id] },
    { type: "INVESTIGATE_CANDIDATE_FACTS" as const, candidateIds: [fixtureCandidates[0]!.restaurant.id] }])
    assert.equal(validateRestaurantAction(expired, action, later).status, "REJECTED");
  let sourceCalls = 0;
  const router = new RestaurantExecutionRouter({ executionRoute: "STRUCTURED_ADAPTER", async search() { sourceCalls++; throw new Error("Expired request must not discover"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { sourceCalls++; throw new Error("Expired request must not query inventory"); } }, { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 });
  const execution = await router.execute({ type: "END_READ" }, expired, later);
  assert.equal(execution.event?.type, "READ_ENDED_NO_VERIFIED_RESULT");
  if (execution.event?.type !== "READ_ENDED_NO_VERIFIED_RESULT") throw new Error("Missing ending");
  assert.match(execution.event.remainingGaps.join(" "), /nearest bookable time/);
  const ended = restaurantBookingTaskDefinition.transition(expired, execution.event, { taskId: "expiry", runId: "expiry", now: later, createId: prefix => prefix });
  assert.equal(ended.state.phase, "NO_VERIFIED_RESULT");
  assert.equal(sourceCalls, 0);
});

test("source price statuses disclose soft shortfalls but gate hard budgets before presentation", () => {
  const candidateId = "budget-cafe";
  const make = (strength: "SOFT" | "HARD", amount?: number, structured = false): RestaurantTaskState => ({ ...incompleteState, phase: "SEARCHING",
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "recommend a cafe" }, area: { query: "Tokyo" }, addCriteria: [{ text: structured ? "cafe" : "around 3,000 yen per person", polarity: "POSITIVE", strength }], ...(structured ? { budgetPerPerson: { max: 3000, currency: "JPY" } } : {}) }),
    candidates: [{ restaurant: { id: candidateId, outletName: "Budget Cafe", address: "Tokyo", sourceIds: {}, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" }],
    readEvidence: [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId, observedAt: now, requestFingerprint: "request", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "entity", kind: "ENTITY_MATCH", provider: "TABLECHECK", candidateId, sourceEntityId: "outlet", observedAt: now, requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } },
      { evidenceId: "facts", kind: "RESTAURANT_FACT", provider: "TABLECHECK", candidateId, sourceEntityId: "outlet", sourceUrl: "https://www.tablecheck.com/en/budget-cafe", observedAt: now, requestFingerprint: "request", claims: { verifiedHardCriteria: ["cafe"] }, ...(amount ? { priceFacts: { schemaVersion: "restaurant-price-facts@1", listedCoursePricesYen: [{ amount, kind: "MEAL", meal: "UNSPECIFIED", tax: "INCLUDED", quote: `Course JPY ${amount} including tax`, sourceUrl: "https://www.tablecheck.com/en/budget-cafe" }] } } : {}) },
    ],
  });
  const present = { type: "PRESENT_RESULTS" as const, candidateIds: [candidateId] };
  assert.equal(validateRestaurantAction(make("HARD", 3300), present, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(make("HARD", 4000), present, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(make("HARD"), present, now).status, "REJECTED");
  const soft = make("SOFT", 4000);
  assert.equal(validateRestaurantAction(soft, present, now).status, "ALLOWED");
  const evidenceIds = restaurantPresentationEvidenceIds(soft, candidateId, now)!;
  const shown = restaurantBookingTaskDefinition.transition(soft, { type: "RESULTS_PRESENTED", candidateIds: [candidateId], evidenceIds }, { taskId: "price", runId: "price", now, createId: prefix => prefix }).state;
  assert.equal(shown.presentedResults?.conditionStates?.[candidateId]?.[0]?.status, "NOT_MET");
  assert.equal(validateRestaurantAction(make("HARD",2500,true),present,now).status,"ALLOWED");
  for(const state of [make("HARD",4000,true),make("HARD",undefined,true)]){
    assert.equal(validateRestaurantAction(state,present,now).status,"REJECTED","a structured HARD cap rejects an excessive or unverified price");
    assert.throws(()=>restaurantBookingTaskDefinition.transition(state,{type:"RESULTS_PRESENTED",candidateIds:[candidateId],evidenceIds:["area","entity","facts"]},{taskId:"cap",runId:"cap",now,createId:p=>p}),/not grounded/);
  }
});


test("ADR0045 median admission uses the same inclusive thresholds in context and execution validation", () => {
  // Local construction: no saved website response or injected legalActions.
  const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", searchRevision: 1,
    intentDraft: { ...fixtureIntent, schemaVersion: "3", criteria: [] },
    candidates: fixtureCandidates.slice(0, 1),
  };
  for (const [type, minimum, key] of [
    ["SEARCH_RESTAURANTS", 65_154, "search"],
    ["INVESTIGATE_CANDIDATE_FACTS", 50_383.5, "investigateCandidateFacts"],
    ["CHECK_AVAILABILITY", 66_453, "checkAvailability"],
  ] as const) {
    const action = type === "SEARCH_RESTAURANTS" ? { type } : { type, candidateIds: [fixtureCandidates[0]!.restaurant.id] };
    assert.equal(validateRestaurantAction(state, action, now).status, "ALLOWED", type + " ordinary lawful control");
    for (const remainingAutomaticMs of [minimum - 0.5, minimum, minimum + 0.5]) {
      const context = projectRestaurantAgentContext(state, now, { remainingAutomaticMs });
      const value = context.legalActions[key];
      assert.equal(Array.isArray(value) ? value.length > 0 : value, remainingAutomaticMs >= minimum, type);
      const verdict = validateRestaurantAction(state, action, now, { remainingAutomaticMs });
      assert.equal(verdict.status, remainingAutomaticMs >= minimum ? "ALLOWED" : "REJECTED", type);
      if (verdict.status === "REJECTED") assert.equal(verdict.code, "READ_TIME_RESERVED");
    }
  }
});


test("3c explicit empty continuation preserves source exhaustion and every later read still passes the ordinary budget and evidence guards",()=>{
 const {budgetPerPerson:_budget,...intent}=fixtureIntent;
 const state:RestaurantTaskState={...incompleteState,phase:"NO_VERIFIED_RESULT",searchRevision:1,
  intentDraft:{...intent,schemaVersion:"3",criteria:[]},intent:{...intent,criteria:[]},
  candidates:fixtureCandidates.slice(0,1),sourceReadState:{googlePlacesSearchBudget:"EXHAUSTED"}};
 const before=structuredClone(state);assert.equal(canContinueRestaurantRead(state,now),true);
 assert.deepEqual(state,before,"projection alone cannot resume or schedule a read");
 const resumed=restaurantBookingTaskDefinition.transition(state,{type:"NEXT_BATCH_REPLENISHMENT_REQUESTED",targetCandidateCount:3},{taskId:"explicit-more",runId:"same-run",now,createId:p=>p});
 assert.deepEqual(resumed.commands,[]);assert.deepEqual(resumed.state.sourceReadState,state.sourceReadState);
 assert.equal(validateRestaurantAction(resumed.state,{type:"SEARCH_RESTAURANTS"},now).status,"REJECTED");
 const read={type:"CHECK_AVAILABILITY" as const,candidateIds:[fixtureCandidates[0]!.restaurant.id]};
 for(const budget of [{remainingModelCalls:0},{browserModelBudgetExhausted:true},{remainingAutomaticMs:0}]){
  assert.equal(validateRestaurantAction(resumed.state,read,now,budget).status,"REJECTED");
 }
 assert.equal(validateRestaurantAction(resumed.state,{type:"PRESENT_RESULTS",candidateIds:read.candidateIds},now).status,"REJECTED","continuation grants no TableCheck identity or inventory evidence");
});

test("A single recommendation exposes only the ultimately selected restaurant", () => {
  const ids = ["a", "b"];
  const state: RestaurantTaskState = { ...incompleteState, phase: "SEARCHING", pendingResultBatchTarget: 1,
    intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3",
      target: { goal: "RECOMMENDATION", query: "dinner", selectionScope: "OPEN_ENDED", requestedResultCount: 1 },
      area: { query: "Tokyo" } }) };
  assert.deepEqual(restaurantReadyCandidateIds(state, now, ["a"]), []);
  assert.deepEqual(restaurantReadyCandidateIds(state, now, ids), []);
  const presented = { ...state, phase: "PRESENT_RESULTS" as const,
    presentedResults: { candidateIds: ["b"], evidenceIds: [], presentedAt: now, conditionStates: {} } };
  assert.deepEqual(restaurantReadyCandidateIds(presented, now, ids), ["b"]);
  const normal = { ...state, pendingResultBatchTarget: 3, intentDraft: { ...state.intentDraft!,
    target: { ...state.intentDraft!.target!, requestedResultCount: 3 } } };
  assert.deepEqual(restaurantReadyCandidateIds(normal, now, ["a"]), ["a"]);
});

test("Find more in an automatic alternative area removes only that round's discovery cap", () => {
  const id = fixtureCandidates[0]!.restaurant.id;
  const intentDraft = applyRestaurantIntentPatch(undefined, { schemaVersion: "3",
    target: { goal: "RECOMMENDATION", selectionScope: "OPEN_ENDED", query: "dinner" },
    area: { query: "Akihabara", alternatives: ["Kanda"] } });
  const state: RestaurantTaskState = { ...incompleteState, phase: "PRESENT_RESULTS", searchRevision: 2, intentDraft,
    candidates: [fixtureCandidates[0]!],
    presentedResults: { candidateIds: [id], evidenceIds: [], presentedAt: now, conditionStates: {} },
    selectionSession: { deliveredCandidateIds: [id], viewedCandidateIds: [], shortlistCandidateIds: [] },
    alternativeAreaSearch: { searched: ["Ueno"], automatic: true },
    searchContinuation: { intentFingerprint: "fixture", exhausted: false, usedPageTokens: [], pagesRead: 1,
      discoveryPlan: discoveryPlan(1), currentDiscoveryBatch: { sourceId: "tabelog", candidateIds: [] } } };
  const next = restaurantBookingTaskDefinition.transition(state, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 },
    { taskId: "fixture", runId: "fixture", now, createId: prefix => prefix }).state;
  assert.deepEqual(next.intentDraft?.area, intentDraft.area);
  assert.deepEqual(next.alternativeAreaSearch, { searched: ["Ueno"], automatic: false });
  assert.deepEqual(next.presentedResults?.candidateIds, [id]);
  assert.equal(projectRestaurantAgentContext(next, now).legalActions.search, true);
  assert.equal(validateRestaurantAction(next, { type: "END_READ" }, now).status, "REJECTED");
});

test("A plain open availability target asks for the missing date and time without searching", () => {
  const draft = applyRestaurantIntentPatch(undefined, {
    schemaVersion: "3", target: { goal: "AVAILABILITY", query: "dinner", selectionScope: "OPEN_ENDED" },
    area: { query: "Shinjuku" }, partySize: 2,
  });
  const state = { ...incompleteState, intentDraft: draft };
  assert.deepEqual(projectRestaurantAgentContext(state, now).missingBlockingFields, ["date", "timeWindow"]);
  assert.equal(projectRestaurantAgentContext(state, now).legalActions.search, false);
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED");
  const withFacts = { ...state, intentDraft: { ...draft, target: { ...draft.target!, independentFactRequest: true as const } } };
  assert.equal(projectRestaurantAgentContext(withFacts, now).legalActions.search, true);
  assert.equal(validateRestaurantAction(withFacts, { type: "SEARCH_RESTAURANTS" }, now).status, "ALLOWED");
});

test("classification ranking uses hard cuisine before unrelated soft preferences",()=>{
  const candidateId="fixture-izakaya";
  const state = { ...incompleteState, intentDraft: applyRestaurantIntentPatch(undefined,{
    schemaVersion:"3", addCriteria:[
      {text:"izakaya",polarity:"POSITIVE",strength:"HARD"},
      {text:"hidden gem",polarity:"POSITIVE",strength:"SOFT"},
    ],
  }), readEvidence:[{evidenceId:"class",kind:"DISCOVERY" as const,provider:"GOOGLE_PLACES" as const,
    candidateId,sourceEntityId:"place",observedAt:now,requestFingerprint:"fixture",claims:{primaryType:"izakaya"}}]};
  assert.equal(restaurantCandidateReadPriority(state,candidateId),1);
  state.intentDraft.criteria[0]!.strength="SOFT";
  assert.equal(restaurantCandidateReadPriority(state,candidateId),3,"pure soft ranking still needs all preference leads");
  state.intentDraft.criteria.pop();
  assert.equal(restaurantCandidateReadPriority(state,candidateId),1);
});
