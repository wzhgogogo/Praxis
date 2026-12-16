import assert from 'node:assert/strict';
import test from 'node:test';
import {assessRestaurantRead} from './read-assessment.js';
import {canContinueRestaurantRead} from './read-continuation.js';
import {validateRestaurantAction} from './action-validator.js';
import {restaurantBookingTaskDefinition} from './task-definition.js';
import {fixtureIntent,fixtureCandidates} from '../../harness/restaurant-fixtures.js';
import {restaurantAvailabilityRequestFingerprint, type RestaurantReadEvidence, type RestaurantTaskState} from './contracts.js';

test('same request after key-reordered persistence retains checked candidates through an empty late discovery batch; changed party resets',()=>{
 const ctx={taskId:'continuation',runId:'continuation',now:'2026-11-10T03:00:00Z',createId:(p:string)=>p};
 const state:RestaurantTaskState={schemaVersion:'25',phase:'SEARCHING',intent:Object.fromEntries(Object.entries(fixtureIntent).reverse()) as typeof fixtureIntent,candidates:structuredClone(fixtureCandidates),availability:{},availabilityChecks:{[fixtureCandidates[0]!.restaurant.id]:{status:'UNKNOWN',checkedAt:ctx.now,evidenceIds:[],reasonCode:'AVAILABILITY_RESULT_UNOBSERVED'}},readEvidence:[],searchRevision:2};
 for(const changed of [false,true]){
  const intent={...fixtureIntent,...(changed?{partySize:fixtureIntent.partySize+1}:{})};
  const next=restaurantBookingTaskDefinition.transition(state,{type:'SEARCH_COMPLETED',request:{intent},candidates:[],evidence:[],metadata:{provider:"TABELOG",route:"GENERIC_BROWSER",latencyMs:0}},ctx).state;
  assert.equal(next.candidates.length,changed?0:state.candidates.length);
  assert.deepEqual(next.availabilityChecks,changed?{}:state.availabilityChecks);
 }
});

test('a mixed second search batch admits the new candidate once and preserves the old check', () => {
 const ctx = {taskId:'continuation',runId:'continuation',now:'2026-11-10T03:00:00Z',createId:(prefix:string)=>prefix};
 const [first, fresh] = [fixtureCandidates[0]!, fixtureCandidates[1]!];
 const sourceEntityId = 'tokyo/A1301/A130101/13123456';
 const known = {...first, restaurant: {...first.restaurant, sourceIds: {...first.restaurant.sourceIds, tabelog: sourceEntityId}}};
 const knownId = known.restaurant.id;
 const requestFingerprint = restaurantAvailabilityRequestFingerprint(fixtureIntent);
 const evidence: RestaurantReadEvidence = {
  evidenceId:'known-no-slot',kind:'AVAILABILITY',provider:'TABELOG',candidateId:knownId,sourceEntityId,
  sourceUrl:'https://tabelog.com/'+sourceEntityId+'/',observedAt:ctx.now,requestFingerprint,
  claims:{date:fixtureIntent.date,partySize:fixtureIntent.partySize,visibleSlots:[]},
 };
 const check: RestaurantTaskState['availabilityChecks'][string] = {
  status:'UNAVAILABLE',checkedAt:ctx.now,evidenceIds:[evidence.evidenceId],reasonCode:'NO_MATCHING_SLOT',
  sourceProvider:'TABELOG',requestFingerprint,
 };
 const state: RestaurantTaskState = {schemaVersion:'25',phase:'SEARCHING',intent:fixtureIntent,candidates:[known],
  availability:{[knownId]:[]},availabilityChecks:{[knownId]:structuredClone(check)},readEvidence:[structuredClone(evidence)],searchRevision:2};
 const next = restaurantBookingTaskDefinition.transition(state,{
  type:'SEARCH_COMPLETED',request:{intent:fixtureIntent},candidates:[known,fresh],evidence:[],
  metadata:{provider:'TABELOG',route:'GENERIC_BROWSER',latencyMs:0},
 },ctx).state;
 assert.deepEqual(next.candidates.map(candidate=>candidate.restaurant.id),[knownId,fresh.restaurant.id]);
 assert.deepEqual(next.availabilityChecks,{[knownId]:check});
 assert.deepEqual(next.readEvidence,[evidence]);
});

const now = "2026-08-05T09:00:00.000Z";
const ctx = { taskId: "reopen", runId: "reopen", now, createId: (prefix: string) => prefix };
const reducer = restaurantBookingTaskDefinition;
const intent = { ...fixtureIntent, criteria: [], target: { goal: "AVAILABILITY" as const, query: "restaurant" } };

function discovered(candidates: RestaurantTaskState["candidates"] = []) {
  const initial: RestaurantTaskState = { schemaVersion: "25", phase: "UNDERSTANDING",
    intentDraft: { ...intent, schemaVersion: "3" }, candidates: [], availability: {}, availabilityChecks: {},
    readEvidence: [], searchRevision: 0, investigationRevision: 1 };
  return search(initial, candidates);
}

function search(state: RestaurantTaskState, candidates: RestaurantTaskState["candidates"] = []) {
  return reducer.transition(state, {
    type: "SEARCH_COMPLETED", request: { intent }, candidates, evidence: [],
    metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 },
  }, ctx).state;
}

const endRead = { type: "READ_ENDED_NO_VERIFIED_RESULT", investigatedCandidateIds: [], unresolvedCandidateIds: [], remainingGaps: [] } satisfies import("./contracts.js").RestaurantEvent;

for (const kind of ["EDIT", "RETRY", "VISIT_REUSE"] as const) {
  test("Patch B a fresh " + kind + " cannot end before any current read", () => {
    const before = kind === "EDIT" ? reducer.transition(discovered(), endRead, ctx).state
      : kind === "RETRY" ? reducer.transition(discovered(), { type: "AGENT_LOOP_TERMINATED", termination: "EXECUTION_FAILURE", reason: "fixture" }, ctx).state
      : discovered(fixtureCandidates.slice(0, 1));
    const reset = reducer.transition(before, kind === "RETRY" ? { type: "FAILED_READ_RETRY_REQUESTED" }
      : { type: "SEMANTIC_PROPOSAL_COMPILED", patch: { schemaVersion: "3", ...(kind === "EDIT" ? { area: { query: "Shinjuku" } } : { partySize: 4 }) }, ...(kind === "VISIT_REUSE" ? { allowVisitReuse: true as const } : {}) }, ctx).state;
    assert.ok(reset.searchRevision > 0);
    if (kind === "VISIT_REUSE") assert.equal(reset.reusingVisitCandidates, true);
    assert.equal(assessRestaurantRead(reset, now).investigationRecorded, false);
    assert.equal(assessRestaurantRead(reset, now).canEndRead, false);
    assert.equal(validateRestaurantAction(reset, { type: "END_READ" }, now).status, "REJECTED");
  });
}

test("Patch B replenishment preserves the displayed batch after a real empty continuation and each non-system stop", () => {
  const state = discovered(fixtureCandidates.slice(0, 1));
  const id = state.candidates[0]!.restaurant.id;
  const presentedResults = { candidateIds: [id], evidenceIds: ["prior-read"], presentedAt: now, conditionStates: {} };
  const presented: RestaurantTaskState = { ...state, phase: "PRESENT_RESULTS", presentedResults,
    selectionSession: { deliveredCandidateIds: [id], viewedCandidateIds: [], shortlistCandidateIds: [] } };
  const pending = reducer.transition(presented, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 }, ctx).state;
  const empty = search(pending);
  for (const termination of ["END_READ", "TIMEOUT", "NO_PROGRESS", "STEP_LIMIT", "CANCELLED"] as const) {
    const result = reducer.transition(empty, termination === "END_READ" ? endRead
      : { type: "AGENT_LOOP_TERMINATED", termination, reason: "fixture" }, ctx).state;
    assert.equal(result.phase, "PRESENT_RESULTS", termination);
    assert.deepEqual(result.presentedResults, presentedResults);
    assert.equal(result.replenishmentNotice, termination === "END_READ" ? "NO_MORE_RESULTS" : termination === "CANCELLED" ? "STOPPED" : "INCOMPLETE");
    assert.equal(result.pendingResultBatchTarget, undefined);
    assert.equal(result.readEndWindow, undefined);
    assert.equal(result.defaultBatchDeliveryWindow, undefined);
    for (const refresh of [
      { type: "AVAILABILITY_REFRESH_REQUESTED", candidateIds: [id], targeted: true },
      { type: "CANDIDATE_FACTS_REFRESH_REQUESTED", candidateIds: [id] },
    ] as const) {
      const refreshing = reducer.transition(result, { ...refresh, candidateIds: [id] }, ctx).state;
      assert.equal(refreshing.replenishmentNotice, undefined);
    }

  }
});

test("Patch B empty replenishment without previously displayed cards stays empty", () => {
  const first = discovered(fixtureCandidates.slice(0, 1));
  const empty: RestaurantTaskState = { ...first, phase: "NO_VERIFIED_RESULT" };
  const pending = reducer.transition(empty, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 }, ctx).state;
  const completed = reducer.transition(pending, endRead, ctx).state;
  assert.equal(completed.phase, "NO_VERIFIED_RESULT");
});

test("Patch B a timed-out Find more can resume a new candidate with facts but no availability", () => {
  const state = discovered(fixtureCandidates.slice(0, 2));
  const [a, b] = state.candidates.map(candidate => candidate.restaurant.id) as [string, string];
  const requestFingerprint = restaurantAvailabilityRequestFingerprint(intent);
  const fact = { status: "COMPLETED", checkedAt: now, evidenceIds: [] } as const;
  const presented: RestaurantTaskState = { ...state, phase: "PRESENT_RESULTS",
    presentedResults: { candidateIds: [a], evidenceIds: [], presentedAt: now, conditionStates: {} },
    selectionSession: { deliveredCandidateIds: [a], viewedCandidateIds: [], shortlistCandidateIds: [] },
  };
  const pending = reducer.transition(presented, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 }, ctx).state;
  const interrupted = reducer.transition({ ...pending, factChecks: { [b]: { ...fact, evidenceIds: [] } } },
    { type: "AGENT_LOOP_TERMINATED", termination: "TIMEOUT", reason: "Fixture timeout after facts" }, ctx).state;
  const resume = () => reducer.transition(interrupted, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 }, ctx).state;
  assert.equal(interrupted.searchContinuation?.exhausted, true);
  assert.equal(canContinueRestaurantRead(interrupted, now), true);
  const resumed = resume();
  assert.deepEqual(assessRestaurantRead(resumed, now).checkableCandidateIds, [b]);
  assert.equal(validateRestaurantAction(resumed, { type: "CHECK_AVAILABILITY", candidateIds: [b] }, now).status, "ALLOWED");
  assert.equal(validateRestaurantAction(resumed, { type: "CHECK_AVAILABILITY", candidateIds: [a] }, now).status, "REJECTED");
  assert.equal(canContinueRestaurantRead({ ...interrupted, phase: "NO_VERIFIED_RESULT" }, now), false);
  assert.equal(canContinueRestaurantRead({ ...interrupted, availabilityChecks: { [b]: {
    status: "UNAVAILABLE", checkedAt: now, evidenceIds: [], reasonCode: "NO_MATCHING_SLOT", requestFingerprint, sourceProvider: "TABELOG",
  } } }, now), false);

  const criterion = { id: "criterion:0", text: "private room", strength: "HARD", polarity: "POSITIVE" } as const;
  const conflict = { evidenceId: "conflict", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES",
    candidateId: b, sourceEntityId: "fixture-b", observedAt: now, requestFingerprint, claims: { violatedHardCriteria: [criterion.text] },
  } as const;
  const conflicting: RestaurantTaskState = { ...interrupted,
    intentDraft: { ...interrupted.intentDraft!, criteria: [criterion] },
    factChecks: { [b]: { ...fact, evidenceIds: [conflict.evidenceId] } },
    readEvidence: [
      { ...conflict, claims: { violatedHardCriteria: [criterion.text] } },
      { ...conflict, evidenceId: "bound-identity", kind: "ENTITY_MATCH", claims: {},
        entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } },
    ],
  };
  assert.equal(canContinueRestaurantRead(conflicting, now), false);
});
