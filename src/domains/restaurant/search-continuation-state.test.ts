import assert from 'node:assert/strict';
import test from 'node:test';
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
