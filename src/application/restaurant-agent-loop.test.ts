import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { RestaurantAgentLoopCoordinator } from "./restaurant-agent-loop.js";
import { DeliveryReservedModelGateway } from "./delivery-reserved-model-gateway.js";
import { RestaurantExecutionRouter } from "./restaurant-execution-router.js";
import type { TaskSnapshot } from "../core/task-runtime/contracts.js";
import { restaurantAvailabilityRequestFingerprint, restaurantSearchIntentFingerprint, type RestaurantAgentLoopTermination, type RestaurantOutcome, type RestaurantTaskState, type RestaurantEvent } from "../domains/restaurant/contracts.js";
import { ScriptedRestaurantAgentDecisionPort, type RestaurantAgentDecisionPort } from "../domains/restaurant/agent-decision.js";
import type { RestaurantAgentAction } from "../domains/restaurant/agent-action.js";
import { defaultBatchDeliveryCandidateIds, defaultBatchHasOnlyNameResolutionRemaining, validateRestaurantAction } from "../domains/restaurant/action-validator.js";
import { assessRestaurantRead, discoveryShortBatchDeliveryReady } from "../domains/restaurant/read-assessment.js";
import { projectRestaurantAgentContext } from "../domains/restaurant/agent-context.js";
import { completeRestaurantIntent, completeRestaurantSearchIntent } from "../domains/restaurant/intent-state.js";
import { groundTableCheckAvailability } from "../domains/restaurant/read-grounding.js";
import { restaurantBookingTaskDefinition as definition } from "../domains/restaurant/task-definition.js";
import { InMemoryRestaurantAgentTrajectoryStore } from "../infrastructure/postgres/restaurant-agent-trajectory-store.js";

interface SavedState { name: string; now: string; reason: string; state: RestaurantTaskState; source: { stateVersionBefore: number }; }
const fixtures = JSON.parse(await readFile(new URL("./fixtures/p1-g2-h001-terminal-states.json", import.meta.url), "utf8")) as { states: SavedState[] };

// A real saved state is explicitly injected for terminal-path regression only.
// This is not an end-to-end discovery claim; the separate native composition
// tests retain the production Guard, network policy and evidence-producing path.
async function stop(fixture: SavedState, termination: RestaurantAgentLoopTermination = "REJECTION_LIMIT", runFailure?: "PROVIDER_REJECTED" | "UNCAUGHT_EXCEPTION" | "EXHAUSTED_BROWSER" | "EXHAUSTED_MODEL" | "FAILED_SEARCH", timing?: { now: () => Date; deadlineAt?: Date; afterPresentation?: (presentationTime: string) => void; decisions?: RestaurantAgentAction[]; router?: RestaurantExecutionRouter; remainingModelCalls?: () => number }) {
  let ticks = 0;
  const clock = { now: timing?.now ?? (() => new Date(Date.parse(fixture.now) + ticks++)) };
  let current: TaskSnapshot<RestaurantTaskState, RestaurantOutcome> = {
    id: "saved-h001", runId: "saved-h001", taskType: definition.type, definitionVersion: definition.version,
    domainState: structuredClone(fixture.state), lifecycleState: definition.getLifecycleState(fixture.state),
    outcome: definition.evaluateOutcome(fixture.state), version: fixture.source.stateVersionBefore,
    createdAt: fixture.now, updatedAt: fixture.now,
  };
  const initial = structuredClone(current);
  const events: string[] = [];
  const emitted: RestaurantEvent[] = [];
  const trajectories = new InMemoryRestaurantAgentTrajectoryStore();
  const router = timing?.router ?? new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { throw new Error("No network allowed"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("No network allowed"); } }, { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 },
  );
  const afterPresentation = timing?.afterPresentation;
  if (afterPresentation) {
    const execute = router.execute.bind(router);
    router.execute = async (action, state, now) => {
      const result = await execute(action, state, now);
      if (result.event?.type === "RESULTS_PRESENTED") {
        assert.ok(now);
        afterPresentation(now);
      }
      return result;
    };
  }
  let decisionCalls = 0;
  const decision = new ScriptedRestaurantAgentDecisionPort(timing?.decisions ?? ((runFailure === "EXHAUSTED_BROWSER" || runFailure === "FAILED_SEARCH") ? Array.from({length:12},()=>({type:"SEARCH_RESTAURANTS" as const})) : runFailure === "UNCAUGHT_EXCEPTION"
    ? [{ type: "CHECK_AVAILABILITY", candidateIds: assessRestaurantRead(fixture.state, fixture.now).checkableCandidateIds.slice(0, 1) }] : []));
  if (runFailure === "PROVIDER_REJECTED") decision.decide = async () => ({ status: "MODEL_FAILURE", errorCode: "PROVIDER_REJECTED", retryable: false });
  if (runFailure === "EXHAUSTED_BROWSER" || runFailure === "FAILED_SEARCH") {
    const code = runFailure === "FAILED_SEARCH" ? "SEARCH_FAILED" : "BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED";
    const originalDecide = decision.decide.bind(decision);
    decision.decide = async input => { decisionCalls++; return originalDecide(input); };
    router.execute = async () => ({ event: {type:"SEARCH_FAILED",code,reason:"Scripted failed search"}, observation: {type:"DISCOVERY_FAILED",detail:"No model budget"}, failure: {source:"PROVIDER",scope:"PROVIDER",code,reason:"Scripted failed search",terminal:false} });
  }
  if (runFailure === "EXHAUSTED_MODEL") decision.decide = async () => {
    throw new Error("Budget exhaustion must deliver without a model call");
  };
  if (runFailure === "UNCAUGHT_EXCEPTION") router.execute = async () => { throw new Error("Uncaught router exception"); };
  const coordinator = new RestaurantAgentLoopCoordinator({
    listEvents: async () => [],
    async snapshot() { return current; },
    async dispatch(envelope, expectedVersion) {
      assert.equal(expectedVersion, current.version);
      const result = definition.transition(current.domainState, envelope.event, {
        taskId: current.id, runId: current.runId, now: envelope.occurredAt, createId: prefix => prefix,
      });
      events.push(envelope.event.type);
      emitted.push(envelope.event);
      current = { ...current, domainState: result.state, version: current.version + 1,
        lifecycleState: definition.getLifecycleState(result.state), outcome: definition.evaluateOutcome(result.state), updatedAt: envelope.occurredAt };
      return { snapshot: current, commands: [], duplicateEvent: false };
    },
  }, decision, router, trajectories, clock, { maxSteps: 12, maxRejectedActions: 3, timeoutMs: 500_000,
    ...(runFailure === "EXHAUSTED_MODEL" ? { remainingModelCalls: () => 0 } : timing?.remainingModelCalls ? { remainingModelCalls: timing.remainingModelCalls } : {}),
  });
  // Deliberately exercise the same internal stop boundary as the recorded
  // trajectory, with a monotonically advancing clock rather than frozen time.
  if (runFailure || timing?.decisions) await coordinator.run(current.id, undefined, timing?.deadlineAt);
  else await Reflect.get(coordinator, "terminate").call(coordinator, current, timing?.deadlineAt ?? new Date(Date.parse(fixture.now)+500_000), {
    id: "stop", taskId: current.id, stepNumber: 1, occurredAt: fixture.now,
    stateVersionBefore: current.version, stateHashBefore: "saved-state",
    causalRefs: { eventIds: [], commandIds: [], attemptIds: [], evidenceIds: [] }, capabilities: [],
  }, termination, fixture.reason);
  return { initial, current, events, emitted, trajectories, decisionCalls };
}

for (const fixture of fixtures.states) test(`P1-G2 actual ${fixture.name} stop returns a user-facing outcome`, async () => {
  const result = await stop(fixture);
  console.log(JSON.stringify({ fixture: fixture.name, phaseBefore: result.initial.domainState.phase,
    failureBefore: result.initial.domainState.failure?.code ?? null, events: result.events,
    phaseAfter: result.current.domainState.phase }));
  assert.equal(result.current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.equal(result.current.outcome?.status, "NO_VERIFIED_RESULT");
  assert.ok(result.current.domainState.noVerifiedResult?.remainingGaps.some(gap => gap.includes("REJECTION_LIMIT")));
  assert.equal(result.current.domainState.presentedResults, undefined);
});

for (const [termination, code] of [
  ["REJECTION_LIMIT", "BROWSER_RUNTIME_FAILED"], ["NO_PROGRESS", "GOOGLE_LOCATION_UNRESOLVED"], ["STEP_LIMIT", "AVAILABILITY_FAILED"],
] as const) test(`P1-G2 ${termination} retains ${code} as a scoped reason`, async () => {
  const fixture = structuredClone(fixtures.states[0]!);
  fixture.state.failure = { code, message: "Recorded local read failure" };
  const { current } = await stop(fixture, termination);
  assert.equal(current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.equal(current.domainState.failure, undefined);
  const summary = current.domainState.noVerifiedResult!;
  assert.ok(summary.remainingGaps.some(gap => gap.includes(termination) && gap.includes(code)));
  const checked = fixture.state.candidates.filter(c => fixture.state.availabilityChecks[c.restaurant.id] || fixture.state.factChecks?.[c.restaurant.id]).map(c => c.restaurant.id);
  assert.deepEqual(summary.investigatedCandidateIds, checked);
  assert.ok(summary.remainingGaps.some(gap => gap.includes("NOT_CHECKED")), "unread outlets must remain explicit gaps");
  assert.ok(summary.remainingGaps.some(gap => gap.includes("unread discovery entries")));
});

for (const failure of ["PROVIDER_REJECTED", "UNCAUGHT_EXCEPTION"] as const) test(`P1-G2 actual ${failure} stays FAILED`, async () => {
  const result = await stop(fixtures.states[0]!, "REJECTION_LIMIT", failure);
  assert.equal(result.current.domainState.phase, "FAILED");
  assert.equal(result.current.domainState.failure?.code, failure === "PROVIDER_REJECTED" ? "PROVIDER_REJECTED" : "AGENT_EXECUTION_FAILED");
  assert.equal(result.current.domainState.noVerifiedResult, undefined);
});

for (const code of ["AUTHORIZATION_INVALID", "SIDE_EFFECT_UNCERTAIN"] as const) test(`P1-G2 ${code} cannot become a business completion`, async () => {
  const fixture = structuredClone(fixtures.states[0]!);
  fixture.state.failure = { code, message: "System safety failure" };
  const result = await stop(fixture);
  assert.equal(result.current.domainState.phase, "FAILED");
  assert.equal(result.current.domainState.noVerifiedResult, undefined);
});

const exhaustedFixture = JSON.parse(await readFile(new URL("./fixtures/p2-0-h001-exhausted-state.json", import.meta.url), "utf8")) as SavedState;
test("P2-0 actual h001 step-six exhausted state stops before another model proposal", async () => {
  const result = await stop(exhaustedFixture, "NO_PROGRESS", "EXHAUSTED_BROWSER");
  console.log(JSON.stringify({decisionCalls:result.decisionCalls,phase:result.current.domainState.phase,events:result.events}));
  assert.ok(result.decisionCalls <= 2, "known budget failure must not cause more agent proposals");
  assert.equal(result.current.domainState.phase,"NO_VERIFIED_RESULT");
});
test("P2-0 bounded timeout returns a truthful user result", async () => {
  const result = await stop(fixtures.states[0]!, "TIMEOUT");
  assert.equal(result.current.domainState.phase,"NO_VERIFIED_RESULT");
});

for (const type of ["SEARCH_RESTAURANTS", "INVESTIGATE_CANDIDATE_FACTS", "CHECK_AVAILABILITY"] as const) test(`P2-0 ${type} rejects a known exhausted budget before source work`, () => {
  const action = type === "SEARCH_RESTAURANTS" ? {type} : {type,candidateIds:exhaustedFixture.state.candidates.slice(0,1).map(c=>c.restaurant.id)};
  assert.equal(validateRestaurantAction(exhaustedFixture.state,action,exhaustedFixture.now).status,"REJECTED");
  const fresh=structuredClone(fixtures.states[0]!.state); delete fresh.failure;
  assert.equal(validateRestaurantAction(fresh,action,exhaustedFixture.now,{remainingModelCalls:0}).status,"REJECTED");
  assert.equal(validateRestaurantAction(fresh,action,exhaustedFixture.now,{browserModelBudgetExhausted:true}).status,"REJECTED");
});

test("P2-0 failed executions do not reset consecutive no-progress accounting", async () => {
  const fixture=structuredClone(exhaustedFixture); fixture.state.failure={code:"SEARCH_FAILED",message:"Scoped read failure"};
  const result=await stop(fixture,"NO_PROGRESS","FAILED_SEARCH");
  assert.equal(result.decisionCalls,3);
  assert.equal(result.current.domainState.phase,"NO_VERIFIED_RESULT");
  assert.ok(result.current.domainState.noVerifiedResult?.remainingGaps.some(g=>g.includes("NO_PROGRESS")));
});

test("P2-0 system-ended no-result records structured business termination", async () => {
  const result=await stop(exhaustedFixture,"NO_PROGRESS","EXHAUSTED_BROWSER");
  const reason=(result.current.domainState.noVerifiedResult as unknown as {termination?: {type:string;reasonCode:string;isSystemReason:boolean}})?.termination;
  assert.deepEqual(reason && {type:reason.type,reasonCode:reason.reasonCode,isSystemReason:reason.isSystemReason},
    {type:"NO_PROGRESS",reasonCode:"BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED",isSystemReason:false});
});

test("P2-0 failure classification is exhaustive across typed model/browser/Google contracts", async () => {
  const {RESTAURANT_FAILURE_CLASSIFICATION: classes,restaurantFailureCode}=await import("../domains/restaurant/failure-codes.js");
  const checked: Record<import("../core/model/errors.js").ModelGatewayErrorCode
    | import("../infrastructure/browser/browser-runtime-errors.js").BrowserRuntimeFailureCode
    | import("../integrations/google/google-places-contracts.js").GooglePlacesError["code"],"SYSTEM"|"BUSINESS"|"ENVIRONMENT">=classes;
  assert.equal(checked.BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED,"BUSINESS");
  assert.equal(checked.PROVIDER_REJECTED,"SYSTEM");
  // @ts-expect-error Adding a code without classifying it must not compile.
  const missing: Record<import("../domains/restaurant/failure-codes.js").RestaurantFailureCode|"NEW_UNCLASSIFIED_FAILURE","SYSTEM"|"BUSINESS"|"ENVIRONMENT">=classes;
  void missing;
  assert.equal(restaurantFailureCode("arbitrary provider code","SEARCH_FAILED"),"AGENT_EXECUTION_FAILED");
});

test("P2-0 an unrecognized persisted failure cannot default to business", async()=>{
  const {restaurantReadStopIsSystem}=await import("../domains/restaurant/read-loop-termination.js");
  assert.equal(restaurantReadStopIsSystem("NO_PROGRESS","unclassified persisted code" as import("../domains/restaurant/failure-codes.js").RestaurantFailureCode),true);
});

// Fixed pre-action Live checkpoint, reconstructed locally; not a website replay.
// The actual coordinator/context/Validator/Router/Reducer decide what is legal.
test('F6 slot3 26.596 seconds blocks the original availability action and ends honestly',async()=>{
 const f=JSON.parse(await readFile(new URL('./fixtures/f6-slot3-read-state.json',import.meta.url),'utf8'));
 const observedContexts:import('../domains/restaurant/agent-context.js').RestaurantAgentContext[]=[];let sourceCalls=0;
 const start=Date.parse(f.referenceTime),instant=start+f.maxAutomaticMs-f.remainingMs;
 const localClock={now:()=>new Date(instant)};
 const currentState:RestaurantTaskState={...f.state,schemaVersion:"25"};
 let current:TaskSnapshot<RestaurantTaskState,RestaurantOutcome>={id:'f6-slot3',runId:'f6-slot3',taskType:definition.type,definitionVersion:definition.version,version:8,lifecycleState:definition.getLifecycleState(currentState),domainState:currentState,outcome:definition.evaluateOutcome(currentState),createdAt:f.referenceTime,updatedAt:localClock.now().toISOString()};
 const events:RestaurantEvent[]=[];const trajectories=new InMemoryRestaurantAgentTrajectoryStore();
 const router=new RestaurantExecutionRouter({executionRoute:'STRUCTURED_ADAPTER',async search(){throw Error('No search expected');}},
  {executionRoute:'STRUCTURED_ADAPTER',async check(request){sourceCalls++;return {offers:[],evidence:[],availabilityChecks:Object.fromEntries(request.candidateIds.map(id=>[id,{status:'UNKNOWN' as const,checkedAt:localClock.now().toISOString(),evidenceIds:[]}])),metadata:{provider:'FIXTURE',route:'STRUCTURED_ADAPTER',latencyMs:0}};}},{structuredReadTimeoutMs:8000,browserReadTimeoutMs:500000});
 const scripted=new ScriptedRestaurantAgentDecisionPort([f.action,f.action,f.action]);
 const decision:RestaurantAgentDecisionPort={decide:async input=>{observedContexts.push(input.context);return scripted.decide(input);}};
 const coordinator=new RestaurantAgentLoopCoordinator({listEvents:async()=>[],snapshot:async()=>current,dispatch:async(envelope,version)=>{
  assert.equal(version,current.version);const changed=definition.transition(current.domainState,envelope.event,{taskId:current.id,runId:current.runId,now:envelope.occurredAt,createId:p=>p});events.push(envelope.event);
  current={...current,domainState:changed.state,version:current.version+1,lifecycleState:definition.getLifecycleState(changed.state),outcome:definition.evaluateOutcome(changed.state),updatedAt:envelope.occurredAt};return {snapshot:current,commands:[],duplicateEvent:false};
 }},decision,router,trajectories,localClock,{maxSteps:4,maxRejectedActions:3,timeoutMs:f.maxAutomaticMs,remainingModelCalls:()=>f.remainingModelCalls});
 await coordinator.run(current.id,undefined,new Date(start+f.maxAutomaticMs));
 assert.equal(sourceCalls,0,'the original slot3 CHECK_AVAILABILITY must never start with only 26.596 seconds');
 assert.deepEqual(observedContexts,[],"the only legal END_READ needs no model call");
 const step=(await trajectories.list(current.id)).at(-1);
 assert.deepEqual(step?.decisionContext?.legalActions.checkAvailability,[]);
 assert.deepEqual(step?.agentAction,{type:"END_READ"});
 assert.equal(step?.actionValidation?.status,"ALLOWED");
 assert.equal(step?.modelAttempt,undefined);
 assert.equal(current.domainState.phase,'NO_VERIFIED_RESULT');assert.equal(current.domainState.presentedResults,undefined);
 assert.ok(current.domainState.noVerifiedResult?.remainingGaps.some(gap=>/time|reserve|未|UNKNOWN|NOT_CHECKED/i.test(gap)));
 assert.equal(current.domainState.searchContinuation?.exhausted,f.state.searchContinuation?.exhausted,'closure cannot manufacture source exhaustion');
 assert.equal(events.filter(e=>e.type==='AVAILABILITY_CHECKED').length,0);
});

function qualifiedBudgetFixture(count: number): SavedState {
  const now = "2026-11-19T09:00:00.000Z";
  const candidates: RestaurantTaskState["candidates"] = Array.from({length:count}, (_, index) => {
    const id = String(index+1);
    return {
      restaurant:{id,outletName:"Fixture "+id,address:"Shinjuku "+id,sourceIds:{googlePlaces:"place-"+id},provenance:{}},
      matchReasons:[],warnings:[],executionConfidence:"HIGH",
    };
  });
  const readEvidence: RestaurantTaskState["readEvidence"] = candidates.flatMap(({restaurant:{id}}) => {
    const binding = {candidateId:id,sourceEntityId:"place-"+id,provider:"GOOGLE_PLACES" as const,observedAt:now,requestFingerprint:"fixture"};
    return [
      {...binding,evidenceId:"area-"+id,kind:"DISCOVERY" as const,claims:{areaQuery:"Shinjuku",areaMatch:true}},
      {...binding,evidenceId:"entity-"+id,kind:"ENTITY_MATCH" as const,claims:{},entityMatch:{confidence:"HIGH" as const,matchedBy:["FIXTURE"]}},
      {...binding,evidenceId:"fact-"+id,kind:"RESTAURANT_FACT" as const,claims:{}},
    ];
  });
  return {
    name:"qualified-budget",now,reason:"Model calls exhausted",source:{stateVersionBefore:10},
    state:{
      schemaVersion:"25",phase:"SEARCHING",pendingResultBatchTarget:3,searchRevision:1,
      intentDraft:{schemaVersion:"3",timezone:"Asia/Tokyo",target:{goal:"RECOMMENDATION",query:"restaurants",selectionScope:"OPEN_ENDED"},
        area:{query:"Shinjuku"},criteria:[]},
      candidates,readEvidence,availability:{},availabilityChecks:{},
    },
  };
}

for (const count of [3, 4]) test("fully qualified choice set of "+count+" keeps model selection only when needed", async () => {
  const fixture=qualifiedBudgetFixture(count);
  fixture.state.factChecks=Object.fromEntries(fixture.state.candidates.map(({restaurant:{id}})=>
    [id,{ status:"COMPLETED", checkedAt:fixture.now, evidenceIds:["fact-"+id] }]));
  const chosen={type:"PRESENT_RESULTS" as const,candidateIds:["4","2","3"]};
  const result=await stop(fixture,"NO_PROGRESS",undefined,{now:()=>new Date(fixture.now),decisions:[chosen]});
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds,count===3?["1","2","3"]:chosen.candidateIds);
  const step=(await result.trajectories.list(result.current.id)).at(-1);
  assert.equal(step?.actionValidation?.status,"ALLOWED");
  assert.equal(Boolean(step?.modelAttempt),count===4);
});

for (const count of [1,2]) test(`first short batch still delivers ${count} qualified restaurants after saving a card`,async()=>{
  const fixture = qualifiedBudgetFixture(count);
  fixture.state = definition.transition(fixture.state,{type:"SHORTLIST_UPDATED",candidateId:"1",shortlisted:true},
    {taskId:"fixture",runId:"fixture",now:fixture.now,createId:prefix=>prefix}).state;
  assert.deepEqual(fixture.state.selectionSession?.deliveredCandidateIds,[]);
  assert.deepEqual(fixture.state.selectionSession?.shortlistCandidateIds,["1"]);
  const result = await stop(fixture,"NO_PROGRESS","EXHAUSTED_MODEL");
  assert.equal(result.current.domainState.phase,"PRESENT_RESULTS");
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds,count===1?["1"]:["1","2"]);
  assert.ok(result.events.includes("DEFAULT_BATCH_DELIVERY_WINDOW_OPENED"));
  assert.deepEqual(result.current.domainState.selectionSession?.shortlistCandidateIds,["1"]);
});

test("previously delivered restaurants cannot open a first-batch short delivery window",()=>{
  const {state,now} = qualifiedBudgetFixture(2);
  state.selectionSession = {deliveredCandidateIds:["earlier"],viewedCandidateIds:[],shortlistCandidateIds:["1"]};
  assert.deepEqual(defaultBatchDeliveryCandidateIds(state,now),[]);
});

for (const continuing of [false,true]) test(`budget exhaustion delivers only three qualified ${continuing?"new":"first-batch"} restaurants`,async()=>{
  const fixture = qualifiedBudgetFixture(continuing?8:5);
  if (continuing) fixture.state.selectionSession = {deliveredCandidateIds:["1","2","3"],viewedCandidateIds:[],shortlistCandidateIds:[]};
  assert.equal(assessRestaurantRead(fixture.state,fixture.now).presentation.filter(item=>item.eligible).length,continuing?8:5);
  const result = await stop(fixture,"NO_PROGRESS","EXHAUSTED_MODEL");
  assert.equal(result.current.domainState.phase,"PRESENT_RESULTS");
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds,continuing?["4","5","6"]:["1","2","3"]);
  assert.deepEqual(result.events,["RESULTS_PRESENTED"]);
});

for (const exhausted of [false, true]) test(`expired read-end deadline with ${exhausted ? "exhausted" : "unread"} sources resolves without reopening a short window`, async () => {
  const fixture = qualifiedBudgetFixture(1);
  const { state, now } = fixture;
  state.readEndWindow = {
    reason: "DELIVERY_TIME", openedAt: new Date(Date.parse(now) - 1000).toISOString(), deadlineAt: now,
  };
  state.searchContinuation = { intentFingerprint: "recorded", usedPageTokens: [], pagesRead: 1, exhausted };
  if (exhausted) state.factChecks = { "1": { status: "COMPLETED", checkedAt: now, evidenceIds: ["fact-1"] } };
  const afterDeadline = new Date(Date.parse(now) + 1);
  const assessment = assessRestaurantRead(state, afterDeadline.toISOString());
  assert.deepEqual(assessment.factInvestigableCandidateIds, exhausted ? [] : ["1"]);
  assert.deepEqual(assessment.checkableCandidateIds, []);
  const { current, events, trajectories } = await stop(fixture, "NO_PROGRESS", "EXHAUSTED_MODEL", { now: () => afterDeadline });
  assert.equal(current.domainState.phase, exhausted ? "PRESENT_RESULTS" : "NO_VERIFIED_RESULT");
  assert.deepEqual(events, [exhausted ? "RESULTS_PRESENTED" : "AGENT_LOOP_TERMINATED"]);
  assert.equal((await trajectories.list(current.id)).at(-1)?.stepOutcome, "TERMINAL");
});

test("the real Reducer accepts short delivery at the deadline even after the clock advances before dispatch", async () => {
  const fixture = qualifiedBudgetFixture(1);
  const atDeadline = Date.parse(fixture.now);
  fixture.state.readEndWindow = { reason: "MODEL_CALL", openedAt: new Date(atDeadline - 1000).toISOString(), deadlineAt: fixture.now };
  let instant = atDeadline;
  let routed = false;
  const { current, events } = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(instant),
    afterPresentation(presentationTime) {
      assert.equal(presentationTime, fixture.now);
      routed = true;
      instant += 1;
    },
  });
  assert.equal(routed, true);
  assert.equal(instant, atDeadline + 1);
  assert.equal(current.updatedAt, fixture.now);
  assert.equal(current.domainState.phase, "PRESENT_RESULTS");
  assert.deepEqual(events, ["DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", "RESULTS_PRESENTED"]);
});

test("another batch continues past a cross-source duplicate, ends when exhausted, and delivers a genuinely new outlet", async () => {
  const { state, now } = qualifiedBudgetFixture(3);
  const [a, alias, b] = state.candidates;
  a!.restaurant.sourceIds.discoverySourceId = "tabelog";
  alias!.restaurant.sourceIds.discoverySourceId = "tablecheck";
  alias!.restaurant.outletName = a!.restaurant.outletName;
  alias!.restaurant.address = a!.restaurant.address;
  b!.restaurant.sourceIds.discoverySourceId = "google-places";
  state.candidates = [a!, alias!];
  state.selectionSession = { deliveredCandidateIds: ["1"], viewedCandidateIds: [], shortlistCandidateIds: [] };
  state.factChecks = Object.fromEntries(["1", "2", "3"].map(id => [id, { status: "COMPLETED", checkedAt: now, evidenceIds: ["fact-" + id] }]));
  const entries = ["tabelog", "tablecheck", "google-places"].map(sourceId => ({
    sourceId, query: { positiveCriteria: [], category: "restaurant",
      location: { latitude: 35.69, longitude: 139.7, radiusMeters: 1000, label: "Shinjuku", areaMatchBasis: "TASK_LOCATION_RADIUS" as const } },
  }));
  state.searchContinuation = {
    intentFingerprint: restaurantSearchIntentFingerprint(completeRestaurantSearchIntent(state.intentDraft)!),
    usedPageTokens: [], pagesRead: 2, exhausted: false, discoveryPlan: { entries, cursor: 2 },
    currentDiscoveryBatch: { sourceId: "tablecheck", candidateIds: ["2"] },
  };
  const context = projectRestaurantAgentContext(state, now);
  assert.equal(assessRestaurantRead(state, now).presentation.find(item => item.candidateId === "2")?.eligible, true);
  assert.deepEqual(context.legalActions.presentResults, []);
  assert.equal(context.legalActions.search, true);
  assert.equal(discoveryShortBatchDeliveryReady(state, now), false);
  for (const candidateId of ["1", "2"]) {
    const result = validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: [candidateId] }, now);
    assert.equal(result.status, "REJECTED");
    assert.equal("code" in result && result.code, "PRESENTATION_EVIDENCE_MISSING");
  }
  for (const reason of ["DELIVERY_TIME", "MODEL_CALL"] as const) {
    assert.equal(assessRestaurantRead({ ...state, readEndWindow: { reason, openedAt: now, deadlineAt: now } }, now).canEndRead, true);
  }

  const exhausted: RestaurantTaskState = { ...state, searchContinuation: { ...state.searchContinuation, exhausted: true, discoveryPlan: { entries, cursor: 3 } } };
  const assessment = assessRestaurantRead(exhausted, now);
  assert.deepEqual(assessment.factInvestigableCandidateIds, []);
  assert.deepEqual(assessment.checkableCandidateIds, []);
  assert.equal(assessment.canEndRead, true);

  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { throw new Error("No source calls expected"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("No source calls expected"); } },
    { structuredReadTimeoutMs: 8000, browserReadTimeoutMs: 20_000 },
  );
  const reduce = (snapshot: RestaurantTaskState, event: RestaurantEvent) =>
    definition.transition(snapshot, event, { taskId: "batch", runId: "batch", now, createId: prefix => prefix }).state;
  const end = { type: "END_READ" as const };
  assert.equal(validateRestaurantAction(exhausted, end, now).status, "ALLOWED");
  const ended = await router.execute(end, exhausted, now);
  assert.equal(ended.event?.type, "READ_ENDED_NO_VERIFIED_RESULT");
  assert.equal(reduce(exhausted, ended.event!).phase, "NO_VERIFIED_RESULT");

  const withNew: RestaurantTaskState = {
    ...exhausted, candidates: [a!, alias!, b!],
    searchContinuation: { ...exhausted.searchContinuation!, currentDiscoveryBatch: { sourceId: "google-places", candidateIds: ["3"] } },
  };
  assert.deepEqual(projectRestaurantAgentContext(withNew, now).legalActions.presentResults, ["3"]);
  const present = { type: "PRESENT_RESULTS" as const, candidateIds: ["3"] };
  assert.equal(validateRestaurantAction(withNew, present, now).status, "ALLOWED");
  const presented = await router.execute(present, withNew, now);
  assert.equal(presented.event?.type, "RESULTS_PRESENTED");
  const delivered = reduce(withNew, presented.event!);
  assert.deepEqual(delivered.presentedResults?.candidateIds, ["3"]);
  assert.deepEqual(delivered.selectionSession?.deliveredCandidateIds, ["1", "3"]);
});

test("Round14 loop: main presentation dispatch shares the validated instant at a one-millisecond boundary", async () => {
  const fixture = qualifiedBudgetFixture(1);
  const edge = Date.parse(fixture.now);
  fixture.state.defaultBatchDeliveryWindow = { openedAt: new Date(edge - 1000).toISOString(), deadlineAt: fixture.now };
  let instant = edge;
  let executions = 0;
  const result = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(instant),
    decisions: [{ type: "PRESENT_RESULTS", candidateIds: ["1"] }],
    afterPresentation(time) {
      assert.equal(time, fixture.now);
      executions++;
      instant++;
    },
  });
  assert.equal(executions, 1);
  assert.equal(result.current.domainState.phase, "PRESENT_RESULTS");
  assert.equal(result.current.updatedAt, fixture.now);
  assert.deepEqual(result.events, ["RESULTS_PRESENTED"]);
});

for (const opened of [false, true]) test(`Round14 loop: whole-read deadline blocks fallback after expiry ${opened ? "with" : "without"} an open read-end window`, async () => {
  const fixture = qualifiedBudgetFixture(1);
  const deadline = new Date(fixture.now);
  if (opened) fixture.state.readEndWindow = {
    reason: "DELIVERY_TIME",
    openedAt: new Date(deadline.valueOf() - 1000).toISOString(),
    deadlineAt: new Date(deadline.valueOf() + 1000).toISOString(),
  };
  const { current, events } = await stop(fixture, "TIMEOUT", undefined, {
    now: () => new Date(deadline.valueOf() + 1), deadlineAt: deadline,
  });
  assert.equal(current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.deepEqual(events, ["AGENT_LOOP_TERMINATED"]);
  assert.equal(current.domainState.presentedResults, undefined);
});

test("Round14 loop: fallback before the whole-read deadline cannot extend its delivery window", async () => {
  const fixture = qualifiedBudgetFixture(1);
  const deadline = new Date(Date.parse(fixture.now) + 5000);
  const { emitted, events } = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(fixture.now), deadlineAt: deadline,
  });
  assert.deepEqual(events, ["DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", "RESULTS_PRESENTED"]);
  const window = emitted.find(event => event.type === "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED");
  assert.equal(window?.deadlineAt, deadline.toISOString());
});

test("Round14 loop: aliases from a delivered batch leave the four closing calls protected", async () => {
  const fixture = qualifiedBudgetFixture(2);
  const {state, now} = fixture;
  const [delivered, alias] = state.candidates;
  delivered!.restaurant.sourceIds.discoverySourceId = "tabelog";
  alias!.restaurant.sourceIds.discoverySourceId = "tablecheck";
  alias!.restaurant.outletName = delivered!.restaurant.outletName;
  alias!.restaurant.address = delivered!.restaurant.address;
  state.selectionSession = { deliveredCandidateIds: ["1"], viewedCandidateIds: [], shortlistCandidateIds: [] };
  state.factChecks = Object.fromEntries(["1", "2"].map(id => [id, { status: "COMPLETED", checkedAt: now, evidenceIds: ["fact-" + id] }]));
  state.searchContinuation = {
    intentFingerprint: restaurantSearchIntentFingerprint(completeRestaurantSearchIntent(state.intentDraft)!),
    usedPageTokens: [], pagesRead: 2, exhausted: false,
    discoveryPlan: {
      entries: ["tabelog", "tablecheck", "google-places"].map(sourceId => ({
        sourceId, query: { positiveCriteria: [], category: "restaurant", location: {
          latitude: 35.69, longitude: 139.7, radiusMeters: 1000, label: "Shinjuku", areaMatchBasis: "TASK_LOCATION_RADIUS",
        } },
      })),
      cursor: 2,
    },
    currentDiscoveryBatch: { sourceId: "tablecheck", candidateIds: ["2"] },
  };
  assert.equal(assessRestaurantRead(state, now).presentation.find(item => item.candidateId === "2")?.eligible, true);
  assert.equal(projectRestaurantAgentContext(state, now).legalActions.search, true);
  assert.deepEqual(projectRestaurantAgentContext(state, now).legalActions.presentResults, []);
  let remaining = 5, delegated = 0, sourceAttempts = 0;
  const reserve = new DeliveryReservedModelGateway({
    async complete() { delegated++; throw new Error("Unexpected nested model call"); },
  });
  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() {
      sourceAttempts++;
      remaining = 4;
      await reserve.complete({
        taskId: "fixture", purpose: "fixture-nested-read", promptVersion: "fixture", messages: [],
        responseFormat: "TEXT", outputSchema: { name: "fixture", version: "1" }, timeoutMs: 1000, fallback: "FAIL_CLOSED",
      });
      throw new Error("The reserved call must be rejected");
    } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("Unexpected availability check"); } },
    { structuredReadTimeoutMs: 8000, browserReadTimeoutMs: 20_000, modelReadReserve: reserve },
  );
  const { current, events } = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(now), router, remainingModelCalls: () => remaining,
    decisions: [{ type: "SEARCH_RESTAURANTS" }, { type: "END_READ" }],
  });
  assert.equal(sourceAttempts, 1);
  assert.equal(delegated, 0);
  assert.ok(events.includes("READ_END_WINDOW_OPENED"), events.join(", "));
  assert.equal(current.domainState.readEndWindow?.reason, "MODEL_CALL");
  assert.equal(current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.equal(current.domainState.presentedResults, undefined);
});

function nameResolutionTailFixture() {
  const fixture = qualifiedBudgetFixture(3);
  const thirdFact = fixture.state.readEvidence.find(item => item.evidenceId === "fact-3")!;
  fixture.state.readEvidence = fixture.state.readEvidence.filter(item => item !== thirdFact);
  for (const evidence of fixture.state.readEvidence.filter(item => item.kind === "DISCOVERY")) {
    evidence.claims.availabilityPath = evidence.candidateId === "3" ? "NAME_RESOLUTION" : "DIRECT_SOURCE_PAGE";
  }
  return { fixture, thirdFact };
}

for (const verified of [false,true]) test(verified
  ? "Phase 3e: two ready cards keep checking a third Google candidate with a verified Tabelog outlet"
  : "Phase 3e: two qualified availability cards end a name-resolution-only tail before the source read", async () => {
  const { fixture } = nameResolutionTailFixture();
  const visit = { date: "2026-11-20", timeWindow: { earliest: "19:00", latest: "19:00" }, partySize: 2 };
  Object.assign(fixture.state.intentDraft!, visit);
  fixture.state.intentDraft!.target!.goal = "AVAILABILITY";
  for (const candidate of fixture.state.candidates.slice(0, 2)) {
    const id = candidate.restaurant.id;
    const grounded = groundTableCheckAvailability(candidate, {
      ...visit, candidateIds: [id], candidates: [candidate], hardCriteria: [],
    }, {
      candidateId: id, sourceEntityId: "tablecheck:fixture-" + id,
      sourceUrl: "https://www.tablecheck.com/en/fixture-" + id, observedAt: fixture.now,
      requestedDate: visit.date, requestedPartySize: visit.partySize,
      entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] }, pageState: "AVAILABLE", visibleSlots: ["19:00"],
    }, fixture.now);
    fixture.state.availability[id] = grounded.offers;
    fixture.state.availabilityChecks[id] = grounded.check;
    fixture.state.readEvidence.push(...grounded.evidence);
  }
  assert.deepEqual(defaultBatchDeliveryCandidateIds(fixture.state, fixture.now), ["1", "2"]);
  assert.ok(assessRestaurantRead(fixture.state, fixture.now).checkableCandidateIds.includes("3"));
  const decisions = [{ type: "CHECK_AVAILABILITY" as const, candidateIds: ["3"] },
    { type: "PRESENT_RESULTS" as const, candidateIds: ["1", "2"] }];
  if (verified) {
    const sourceEntityId = "tokyo/A1304/A130401/100";
    const sourceUrl = "https://tabelog.com/" + sourceEntityId + "/";
    for (const candidate of fixture.state.candidates) {
      const id = candidate.restaurant.id;
      candidate.restaurant.sourceIds = {googlePlaces:"google-"+id};
    }
    fixture.state.readEvidence.push({
      evidenceId:"verified-3",candidateId:"3",provider:"TABELOG",kind:"ENTITY_MATCH",
      sourceEntityId,sourceUrl,observedAt:fixture.now,requestFingerprint:"previous-read",claims:{},
      entityMatch:{confidence:"HIGH",matchedBy:["NAME_AND_ADDRESS"]},
    });
    let checks = 0;
    const router = new RestaurantExecutionRouter(
      {executionRoute:"STRUCTURED_ADAPTER",async search(){throw Error("Unexpected search");}},
      {executionRoute:"STRUCTURED_ADAPTER",async check(request){
        checks++;
        assert.deepEqual(request.candidateIds,["3"]);
        assert.deepEqual(request.verifiedOutletPages,[{candidateId:"3",provider:"TABELOG",sourceEntityId,sourceUrl}]);
        return {offers:[],evidence:[],availabilityChecks:{"3":{status:"UNAVAILABLE",checkedAt:fixture.now,evidenceIds:[]}},
          metadata:{provider:"FIXTURE",route:"STRUCTURED_ADAPTER",latencyMs:0}};
      }},
      {structuredReadTimeoutMs:8_000,browserReadTimeoutMs:20_000},
    );
    assert.equal(defaultBatchHasOnlyNameResolutionRemaining(fixture.state,fixture.now),false);
    const result=await stop(fixture,"NO_PROGRESS",undefined,{now:()=>new Date(fixture.now),decisions,router});
    assert.equal(checks,1);
    assert.equal(result.events[0],"AVAILABILITY_CHECKED","the first action must actually check C before presenting A and B");
    return;
  }
  const deadEnds = qualifiedBudgetFixture(5).state;
  for (const [id, status] of [["4", "UNAVAILABLE"], ["5", "UNKNOWN"]] as const) {
    fixture.state.candidates.push(deadEnds.candidates.find(item => item.restaurant.id === id)!);
    fixture.state.readEvidence.push(...deadEnds.readEvidence.filter(item => item.candidateId === id && item.kind === "DISCOVERY")
      .map(item => ({ ...item, claims: { ...item.claims, availabilityPath: "DIRECT_SOURCE_PAGE" } })));
    fixture.state.availabilityChecks[id] = { status, checkedAt: fixture.now, evidenceIds: [],
      requestFingerprint: restaurantAvailabilityRequestFingerprint(visit),
      ...(status === "UNKNOWN" ? { reasonCode: "BROWSER_TIMEOUT" as const } : {}) };
  }
  assert.deepEqual(assessRestaurantRead(fixture.state, fixture.now).factInvestigableCandidateIds, ["1", "2", "3"]);
  assert.equal(defaultBatchHasOnlyNameResolutionRemaining(fixture.state, fixture.now), true);
  const result = await stop(fixture, "NO_PROGRESS", undefined, { now: () => new Date(fixture.now), decisions });
  assert.deepEqual(result.events.slice(0, 2), ["DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", "RESULTS_PRESENTED"]);
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds, ["1", "2"]);

  fixture.state.readEvidence.find(item => item.evidenceId === "area-3")!.claims.availabilityPath = "DIRECT_SOURCE_PAGE";
  const control = await stop(fixture, "NO_PROGRESS", undefined, { now: () => new Date(fixture.now), decisions });
  assert.notEqual(control.events[0], "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED", "preserve the direct path to the third card");
});


test("Phase 3e closeout: a recommendation keeps investigating the third candidate's facts", async () => {
  const { fixture, thirdFact } = nameResolutionTailFixture();
  const factReads: string[][] = [];
  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { throw new Error("No new discovery needed"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("No availability read needed"); } },
    { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 },
    { executionRoute: "STRUCTURED_ADAPTER", async inspectFacts(request) {
      factReads.push(request.candidateIds);
      return {
        evidence: [thirdFact],
        factChecks: { "3": { status: "COMPLETED", checkedAt: fixture.now, evidenceIds: [thirdFact.evidenceId] } },
        metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 },
      };
    } },
  );
  assert.deepEqual(defaultBatchDeliveryCandidateIds(fixture.state, fixture.now), ["1", "2"]);
  const decisions: RestaurantAgentAction[] = [
    { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["3"] },
    { type: "PRESENT_RESULTS", candidateIds: ["1", "2", "3"] },
  ];
  const result = await stop(fixture, "NO_PROGRESS", undefined, { now: () => new Date(fixture.now), decisions, router });
  assert.deepEqual(factReads, [["3"]]);
  assert.deepEqual(result.events, ["CANDIDATE_FACTS_CHECKED", "RESULTS_PRESENTED"]);
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds, ["1", "2", "3"]);
});


test("Find more after an empty batch corrects the old outlet to ranked unread candidates", async () => {
  const fixture = qualifiedBudgetFixture(3);
  const state = fixture.state;
  state.intentDraft = { ...state.intentDraft!, target: { ...state.intentDraft!.target!, goal: "AVAILABILITY" },
    date: "2026-11-20", timeWindow: { earliest: "19:00", latest: "19:00" }, partySize: 2 };
  state.intent = completeRestaurantSearchIntent(state.intentDraft)!;
  state.candidates[2]!.restaurant.sourceIds.tabelogNativeDetailUri = "https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
  state.phase = "NO_VERIFIED_RESULT";
  delete state.pendingResultBatchTarget;
  state.availabilityChecks = { "1": { status: "UNAVAILABLE", checkedAt: fixture.now, evidenceIds: [], reasonCode: "NO_MATCHING_SLOT" } };
  state.noVerifiedResult = {
    endedAt: fixture.now,
    investigatedCandidateIds: ["1"],
    unresolvedCandidateIds: ["2", "3"],
    remainingGaps: [],
    termination: { type: "END_READ", initiator: "AGENT", reasonCode: "AGENT_END_READ", isSystemReason: false },
  };
  state.searchContinuation = { intentFingerprint: restaurantSearchIntentFingerprint(state.intent), usedPageTokens: [], pagesRead: 1, exhausted: true };
  fixture.state = definition.transition(state, { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED", targetCandidateCount: 3 },
    { taskId: "empty-more", runId: "empty-more", now: fixture.now, createId: prefix => prefix }).state;
  const requested: string[] = [];
  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { throw new Error("Unused discovery"); } },
    { executionRoute: "STRUCTURED_ADAPTER", async check(request) {
      requested.push(...request.candidateIds);
      return { offers: [], evidence: [], availabilityChecks: Object.fromEntries(request.candidateIds.map(id => [
        id, { status: "UNAVAILABLE" as const, checkedAt: fixture.now, evidenceIds: [], reasonCode: "NO_MATCHING_SLOT" },
      ])), metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
    } },
    { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 },
  );
  const result = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(fixture.now), router,
    decisions: [{ type: "CHECK_AVAILABILITY", candidateIds: ["1"] },
      { type: "CHECK_AVAILABILITY", candidateIds: ["3", "2"] }, { type: "END_READ" }],
  });
  const steps = await result.trajectories.list(result.current.id);
  assert.deepEqual(steps[0]?.actionValidation, { status: "REJECTED", code: "AVAILABILITY_ALREADY_CHECKED",
    reason: "Empty-result continuation cannot reinvestigate an already investigated outlet. Legal candidates: 3, 2." });
  assert.equal(steps[1]?.actionValidation?.status, "ALLOWED");
  assert.deepEqual(requested, ["3", "2"]);
  assert.equal(result.current.domainState.noVerifiedResult?.termination.type, "END_READ");

  const factsVerdict = validateRestaurantAction(fixture.state, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["1"] }, fixture.now);
  assert.deepEqual(factsVerdict, { status: "REJECTED", code: "FACTS_ALREADY_CHECKED",
    reason: "Empty-result continuation cannot reinvestigate an already investigated outlet. Legal candidates: 2, 3." });
});


test("Patch A stops outside-Japan discovery after one search", async () => {
  const fixture = structuredClone(fixtures.states[0]!);
  Object.assign(fixture.state, { phase: "SEARCHING", candidates: [], availability: {}, availabilityChecks: {}, readEvidence: [] });
  delete fixture.state.failure;
  delete fixture.state.searchContinuation;
  let searches = 0;
  const router = new RestaurantExecutionRouter({
    executionRoute: "STRUCTURED_ADAPTER",
    async search() {
      searches++;
      throw Object.assign(new Error("Resolved location is overseas"), { code: "GOOGLE_LOCATION_OUTSIDE_JAPAN" });
    },
  }, {
    executionRoute: "STRUCTURED_ADAPTER",
    async check() { throw new Error("No availability call expected"); },
  }, { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 });
  const { current } = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(fixture.now), router,
    decisions: Array.from({length: 5}, () => ({type: "SEARCH_RESTAURANTS"})),
  });
  assert.equal(searches, 1);
  assert.equal(current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.equal(current.domainState.noVerifiedResult?.termination?.reasonCode, "GOOGLE_LOCATION_OUTSIDE_JAPAN");
});

for (const scenario of ["EDIT_WITH_SUMMARIES", "RETRY_WITH_LIST"] as const) test(`Patch B ${scenario} executes with only current investigation history`, async () => {
  const fixture = structuredClone(fixtures.states[0]!);
  const now = fixture.now;
  const taskId = "patch-b-history";
  const ctx = { taskId, runId: taskId, now, createId: (prefix: string) => prefix };
  const history: import("../core/task-runtime/contracts.js").EventEnvelope<RestaurantEvent>[] = [];
  const priorState: RestaurantTaskState = { ...fixture.state,
    phase: scenario === "EDIT_WITH_SUMMARIES" ? "NO_VERIFIED_RESULT" : "FAILED",
    ...(scenario === "RETRY_WITH_LIST" ? { failure: { code: "AGENT_LOOP_EXECUTION_FAILURE", message: "fixture" } } : {}),
    searchRevision: 2, investigationRevision: 1 };
  let snapshot: TaskSnapshot<RestaurantTaskState, RestaurantOutcome> = {
    id: taskId, runId: taskId, taskType: definition.type, definitionVersion: definition.version,
    version: 0, createdAt: now, updatedAt: now, domainState: priorState,
    lifecycleState: definition.getLifecycleState(priorState), outcome: definition.evaluateOutcome(priorState),
  };
  const trajectories = new InMemoryRestaurantAgentTrajectoryStore();
  await trajectories.append({ id: "prior-step", taskId, stepNumber: 7, occurredAt: now,
    stateVersionBefore: 0, stateHashBefore: "prior-state", capabilities: [], stepOutcome: "EXECUTION_FAILURE",
    observation: { type: "DISCOVERY_FAILED", detail: "prior failure" },
    causalRefs: { eventIds: [], commandIds: [], attemptIds: [], evidenceIds: [] } });
  let summaries = 0;
  const store = Object.assign(trajectories, scenario === "EDIT_WITH_SUMMARIES" ? {
    async listRecentSummaries(id: string) {
      summaries++;
      return (await trajectories.list(id)).map(({ stepNumber, stepOutcome, stateVersionBefore, observation }) => ({
        stepNumber, stepOutcome, stateVersionBefore, ...(observation ? { observation } : {}),
      }));
    },
  } : {});
  const runtime = {
    listEvents: async () => history,
    async snapshot() { return snapshot; },
    async dispatch(envelope: import("../core/task-runtime/contracts.js").EventEnvelope<RestaurantEvent>) {
      history.push(envelope);
      const { state } = definition.transition(snapshot.domainState, envelope.event, ctx);
      snapshot = { ...snapshot, version: snapshot.version + 1, domainState: state,
        lifecycleState: definition.getLifecycleState(state), outcome: definition.evaluateOutcome(state) };
      return { snapshot, commands: [], duplicateEvent: false };
    },
  };
  await runtime.dispatch({ id: "edit", taskId, occurredAt: now,
    trace: { schemaVersion: "1", runId: taskId, correlationId: "edit", actor: "USER" },
    event: scenario === "EDIT_WITH_SUMMARIES"
      ? { type: "SEMANTIC_PROPOSAL_COMPILED", patch: { schemaVersion: "3", area: { query: "Shinjuku" } } }
      : { type: "FAILED_READ_RETRY_REQUESTED" } });
  let searches = 0;
  let first: unknown;
  const scripted = new ScriptedRestaurantAgentDecisionPort([{ type: "SEARCH_RESTAURANTS" }]);
  const decide = scripted.decide.bind(scripted);
  scripted.decide = input => { first ??= structuredClone(input.recentExecutionHistory); return decide(input); };
  const router = new RestaurantExecutionRouter({ executionRoute: "STRUCTURED_ADAPTER", async search() {
    searches++;
    return { candidates: [], evidence: [], metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
  } }, { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("No check expected"); } },
  { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 });
  await new RestaurantAgentLoopCoordinator(runtime, scripted, router, store,
    { now: () => new Date(now) }, { maxSteps: 2, maxRejectedActions: 1, timeoutMs: 120_000 }).run(taskId);
  assert.deepEqual(first, []);
  assert.equal(summaries, scenario === "EDIT_WITH_SUMMARIES" ? 1 : 0);
  assert.equal(searches, 1);
  assert.equal((await trajectories.list(taskId))[1]?.stepNumber, 8);
});

for (const mode of ["early", "late", "reserve", "cutoff"] as const) test("3e-5a either/or accepts one automatic area within the same read: " + mode, async () => {
  const fixture = qualifiedBudgetFixture(0);
  const { state } = fixture;
  state.intentDraft = { ...state.intentDraft!, area: { query: "Ueno", alternatives: ["Akihabara", "Kanda"] },
    target: { goal: "RECOMMENDATION", query: "dinner", selectionScope: "OPEN_ENDED" } };
  state.phase = "UNDERSTANDING";
  delete state.intent;
  delete state.searchContinuation;
  const areas: string[] = [];
  let elapsed = 0;
  let remaining = 50;
  const router = new RestaurantExecutionRouter({ executionRoute: "STRUCTURED_ADAPTER", async search(request) {
    areas.push(request.intent.area!.query);
    assert.equal(request.continuation, undefined, "a prior region cursor never binds the other area");
    if (mode === "late") elapsed += 240_000;
    if (mode === "cutoff") elapsed += areas.length === 1 ? 140_000 : 161_000;
    if (mode === "reserve") remaining = 4;
    return { candidates: [], evidence: [], metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
  } }, { executionRoute: "STRUCTURED_ADAPTER", async check() { throw new Error("No availability required"); } },
  { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 });
  const result = await stop(fixture, "NO_PROGRESS", undefined, {
    now: () => new Date(Date.parse(fixture.now) + elapsed), router, remainingModelCalls: () => remaining,
    decisions: [{ type: "SEARCH_RESTAURANTS" }, { type: "SEARCH_RESTAURANTS" }],
  });
  assert.equal(result.current.domainState.phase, "NO_VERIFIED_RESULT");
  assert.deepEqual(areas, mode === "early" || mode === "cutoff" ? ["Ueno", "Akihabara"] : ["Ueno"]);
  if (mode === "cutoff") assert.equal(result.current.domainState.noVerifiedResult?.termination.type, "TIMEOUT");
  assert.equal(result.current.domainState.investigationRevision ?? 0, result.initial.domainState.investigationRevision ?? 0);
  if (mode === "early" || mode === "cutoff") {
    assert.deepEqual(result.current.domainState.alternativeAreaSearch?.searched, ["Ueno"]);
    assert.deepEqual(result.current.domainState.intentDraft?.area?.alternatives, ["Kanda"]);
  } else {
    assert.deepEqual(result.current.domainState.intentDraft?.area?.alternatives, ["Akihabara", "Kanda"]);
  }
});

test("the sole automatic-area batch still checks its remaining weak outlet when no source switch is legal", () => {
  const { state, now } = qualifiedBudgetFixture(3);
  const area = { query: "Akihabara" };
  state.intentDraft = { ...state.intentDraft!, area, date: "2026-11-20", partySize: 2,
    timeWindow: { earliest: "19:00", latest: "19:00" },
    target: { goal: "AVAILABILITY", query: "dinner", selectionScope: "OPEN_ENDED" } };
  state.intent = completeRestaurantSearchIntent(state.intentDraft)!;
  state.alternativeAreaSearch = { automatic: true, searched: ["Ueno"] };
  for (const candidate of state.candidates) candidate.executionConfidence = "LOW";
  const location = { latitude: 35.7, longitude: 139.7, radiusMeters: 1000, label: area.query,
    areaMatchBasis: "TASK_LOCATION_RADIUS" as const };
  state.searchContinuation = { intentFingerprint: restaurantSearchIntentFingerprint(state.intent), pagesRead: 1, usedPageTokens: [],
    exhausted: false, currentDiscoveryBatch: { sourceId: "google-places", candidateIds: ["1", "2", "3"] },
    discoveryPlan: { cursor: 1, entries: ["tabelog", "google-places", "tablecheck"].map(sourceId =>
      ({ sourceId, query: { positiveCriteria: [], category: "restaurant", location } })) } };
  const check = { status: "UNAVAILABLE" as const, checkedAt: now, evidenceIds: [],
    requestFingerprint: restaurantAvailabilityRequestFingerprint(completeRestaurantIntent(state.intentDraft)!),
    nameResolutionAttempted: true as const };
  state.availabilityChecks = { "1": check, "2": check };
  const context = projectRestaurantAgentContext(state, now);
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["3"] }, now).status, "ALLOWED");
  assert.deepEqual(context.legalActions.checkAvailability, ["3"]);
  assert.equal(context.legalActions.search, false);
  assert.equal(validateRestaurantAction(state, { type: "SEARCH_RESTAURANTS" }, now).status, "REJECTED");
  assert.equal(validateRestaurantAction(state, { type: "END_READ" }, now).status, "REJECTED");
});

for (const anotherBatch of [false, true]) test("3e-5a checks two weak outlets, then TableCheck, then the eligible remainder " + (anotherBatch ? "for Find more" : "on first search"), async () => {
  const fixture = qualifiedBudgetFixture(3);
  const { state, now } = fixture;
  state.intentDraft = { ...state.intentDraft!, date: "2026-11-20", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" },
    target: { goal: "AVAILABILITY", query: "restaurant in Shinjuku", topic: "restaurant", selectionScope: "OPEN_ENDED" }, criteria: [] };
  state.intent = completeRestaurantSearchIntent(state.intentDraft)!;
  state.availability = {};
  state.availabilityChecks = {};
  state.readEvidence = state.readEvidence.filter(e => e.kind === "DISCOVERY").map(e =>
    ({ ...e, claims: { ...e.claims, primaryType: "restaurant", types: ["restaurant", "food"] } }));
  state.factChecks = {};
  if (anotherBatch) state.selectionSession = { deliveredCandidateIds: ["old"], viewedCandidateIds: [], shortlistCandidateIds: [] };
  for (const candidate of state.candidates) {
    candidate.restaurant.sourceIds = { googlePlaces: candidate.restaurant.id, discoverySourceId: "google-places" };
    candidate.executionConfidence = "LOW";
  }
  const fingerprint = restaurantSearchIntentFingerprint(state.intent);
  const location = { latitude: 35.7, longitude: 139.7, radiusMeters: 1000, label: state.intent.area!.query, areaMatchBasis: "TASK_LOCATION_RADIUS" as const };
  state.searchContinuation = { intentFingerprint: fingerprint, pagesRead: 1, usedPageTokens: [], exhausted: false,
    currentDiscoveryBatch: { sourceId: "google-places", candidateIds: ["1", "2", "3"] },
    discoveryPlan: { cursor: 0, entries: ["google-places", "tablecheck"].map(sourceId =>
      ({ sourceId, query: { positiveCriteria: [], category: "restaurant", location } })) } };
  assert.equal(validateRestaurantAction(state, { type: "CHECK_AVAILABILITY", candidateIds: ["1", "2", "3"] }, now).status, "REJECTED");
  const calls: string[] = [];
  const router = new RestaurantExecutionRouter({ executionRoute: "STRUCTURED_ADAPTER", async search(request) {
    const plan = request.continuation!.discoveryPlan!;
    assert.equal(plan.entries[plan.cursor]!.sourceId, "tablecheck");
    assert.deepEqual(request.continuation?.deferredNameResolutionCandidateIds, ["3"]);
    calls.push("tablecheck");
    return { candidates: [], evidence: [], metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 },
      continuation: { intentFingerprint: fingerprint, pagesRead: 1, usedPageTokens: [], exhausted: true,
        discoveryPlan: { ...plan, cursor: 2 }, currentDiscoveryBatch: { sourceId: "tablecheck", candidateIds: [] } } };
  } }, { executionRoute: "STRUCTURED_ADAPTER", async check(request) {
    const id = request.candidateIds[0]!;
    calls.push(id);
    const candidate = request.candidates[0]!;
    const row = groundTableCheckAvailability(candidate, request, { candidateId: id, observedAt: now,
      sourceEntityId: "tablecheck:" + id, sourceUrl: "https://www.tablecheck.com/en/" + id,
      requestedDate: request.date, requestedPartySize: request.partySize,
      entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] },
      pageState: id === "3" ? "AVAILABLE" : "NO_MATCHING_SLOT", visibleSlots: id === "3" ? ["19:00"] : [],
    }, now);
    return { offers: row.offers, evidence: row.evidence,
      availabilityChecks: { [id]: { ...row.check, nameResolutionAttempted: true } },
      metadata: { provider: "TABLECHECK", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
  } }, { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 }, {
    executionRoute: "STRUCTURED_ADAPTER", async inspectFacts(request) {
      assert.deepEqual(request.candidateIds, ["3"]);
      return { evidence: [], factChecks: { "3": { status: "COMPLETED", checkedAt: now, evidenceIds: [] } },
        metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
    },
  });
  const result = await stop(fixture, "NO_PROGRESS", undefined, { now: () => new Date(now), router, decisions: [
    { type: "CHECK_AVAILABILITY", candidateIds: ["1", "2"] },
    { type: "SEARCH_RESTAURANTS" },
    { type: "END_READ" },
    { type: "CHECK_AVAILABILITY", candidateIds: ["3"] },
    { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["3"] },
    { type: "PRESENT_RESULTS", candidateIds: ["3"] },
  ] });
  assert.deepEqual(calls, ["1", "2", "tablecheck", "3"]);
  assert.deepEqual(result.current.domainState.presentedResults?.candidateIds, ["3"], JSON.stringify(result.emitted.map(e => e.type)));
  assert.equal((await result.trajectories.list(result.current.id)).find(step => step.agentAction?.type === "END_READ")?.actionValidation?.status, "REJECTED");
});
