import assert from "node:assert/strict";
import test from "node:test";
import { setImmediate, setTimeout as delay } from "node:timers/promises";

import type { RestaurantAvailabilityRead, RestaurantCandidate, RestaurantReadEvidence, RestaurantTaskState } from "../domains/restaurant/contracts.js";
import { projectRestaurantAgentContext } from "../domains/restaurant/agent-context.js";
import { observedCandidateAvailabilityPath } from "../domains/restaurant/candidate-read-observations.js";
import { completeRestaurantSearchIntent } from "../domains/restaurant/intent-state.js";
import { groundTableCheckAvailability } from "../domains/restaurant/read-grounding.js";
import { namedOutletCandidateResolved } from "../domains/restaurant/named-outlet-resolution.js";
import { restaurantBookingTaskDefinition } from "../domains/restaurant/task-definition.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../harness/workspace-fixture-server.js";
import { RestaurantExecutionRouter } from "./restaurant-execution-router.js";

const now = "2026-11-20T10:00:00+09:00";
const ids = ["A", "B", "C"];
const userId = "workspace-user";

function latch() {
  let release!: () => void;
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}

function routerState(): RestaurantTaskState {
  const context = { taskId: "test", runId: "test", now, createId: (prefix: string) => prefix };
  const initial = restaurantBookingTaskDefinition.create({}, context);
  const candidates: RestaurantCandidate[] = ids.map(id => ({
    restaurant: { id, outletName: id, address: "Tokyo, Japan", sourceIds: {}, provenance: {} },
    matchReasons: [], warnings: [], executionConfidence: "HIGH",
  }));
  return { ...initial, phase: "SEARCHING", candidates, intentDraft: {
    schemaVersion: "3", timezone: "Asia/Tokyo", target: { goal: "AVAILABILITY", query: "dinner" },
    area: { query: "Tokyo" }, date: "2026-11-20", timeWindow: { earliest: "19:00", latest: "20:00" },
    partySize: 2, criteria: [],
  } };
}

function observation(id: string): RestaurantAvailabilityRead {
  return {
    offers: [], evidence: [], availabilityChecks: {
      [id]: { status: "UNAVAILABLE", checkedAt: now, evidenceIds: [], reasonCode: "NO_MATCHING_SLOT" },
    },
    metadata: { provider: "FIXTURE", route: "GENERIC_BROWSER", latencyMs: 10, modelUsage: { calls: 1 } },
  };
}

test("3e-3a availability begins A and B together, then C, and preserves successful siblings of a failed check", async () => {
  const gates = ids.map(latch);
  const started: string[] = [];
  const router = new RestaurantExecutionRouter(
    { executionRoute: "STRUCTURED_ADAPTER", async search() { throw new Error("Unexpected discovery"); } },
    { executionRoute: "GENERIC_BROWSER", async check(request) {
      const id = request.candidateIds[0]!;
      started.push(id);
      await gates[ids.indexOf(id)]!.wait;
      if (id === "B") throw new Error("isolated browser failure");
      const grounded = groundTableCheckAvailability(request.candidates[0]!, request, {
        candidateId: id,
        sourceEntityId: "tablecheck:fixture-" + id.toLowerCase(),
        sourceUrl: "https://www.tablecheck.com/en/fixture-" + id.toLowerCase(),
        observedAt: now,
        requestedDate: request.date,
        requestedPartySize: request.partySize,
        entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] },
        pageState: "AVAILABLE",
        visibleSlots: [id === "A" ? "19:30" : "19:00"],
      }, now);
      return { ...observation(id), offers: grounded.offers, evidence: grounded.evidence,
        availabilityChecks: { [id]: grounded.check } };
    } },
    { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 },
  );
  const pending = router.execute({ type: "CHECK_AVAILABILITY", candidateIds: ids }, routerState(), now);
  try {
    await setImmediate();
    assert.deepEqual([...started], ["A", "B"]);
    gates[1]!.release();
    await setImmediate();
    assert.deepEqual(started, ids);
    gates[2]!.release();
    await setImmediate();
    gates[0]!.release();
    const { event } = await pending;
    assert.equal(event?.type, "AVAILABILITY_CHECKED");
    assert.deepEqual(Object.keys(event.availabilityChecks), ids);
    assert.deepEqual(Object.values(event.availabilityChecks).map(check => check.status), ["AVAILABLE", "UNKNOWN", "AVAILABLE"]);
    assert.deepEqual(event.offers.map(offer => [offer.restaurantId, offer.dateTime]), [
      ["A", "2026-11-20T19:30:00+09:00"], ["C", "2026-11-20T19:00:00+09:00"],
    ]);
    for (const id of ["A", "C"]) {
      const proof: RestaurantReadEvidence | undefined = event.evidence.find(item => item.candidateId === id && item.kind === "AVAILABILITY");
      assert.ok(proof, id + " retains its availability evidence");
      assert.equal(proof.sourceUrl, "https://www.tablecheck.com/en/fixture-" + id.toLowerCase());
      assert.ok(event.availabilityChecks[id]!.evidenceIds.includes(proof.evidenceId));
    }
    assert.equal(event.evidence.some(item => item.candidateId === "B"), false);
    assert.equal(typeof event.metadata.latencyMs, "number");
    assert.deepEqual(event.metadata.candidateTimings?.map(timing => timing.candidateId), ids);
    assert.equal(event.metadata.modelUsage?.calls, 2);
  } finally {
    gates.forEach(gate => gate.release());
    await pending.catch(() => {});
  }
});

type Workspace = Awaited<ReturnType<typeof startWorkspaceFixture>>;
async function startCase(host: Workspace, message="Dinner for two in Tokyo") {
  await host.application.store.upsertUser({ id: userId, displayName: "Fixture" }, host.clock.now().toISOString());
  return settle(host,await host.application.createCase(userId, datedWorkspaceRequest(message), "initial"));
}

async function settle(host:Workspace, initial:Awaited<ReturnType<Workspace["application"]["getCase"]>>) {
  let view=initial;
  const deadline = Date.now() + 5000;
  while (view.restaurant.progress.active && Date.now() < deadline) {
    await delay(10);
    view = await host.application.getCase(userId, view.case.caseId);
  }
  return view;
}

test("3e-3a targeted refresh checks only the displayed candidate and retains the batch", { timeout: 20_000 }, async () => {
  const host = await startWorkspaceFixture();
  try {
    const initial = await startCase(host);
    const displayed = initial.restaurant.presentedCandidateIds!;
    assert.equal(displayed.length, 3);
    const before = host.providerCalls.length;
    const input = { userId, caseId: initial.case.caseId, expectedVersion: initial.case.taskVersion, requestId: "one-restaurant", candidateId: displayed[0]! };
    const refreshed = await settle(host,await host.application.refreshAvailability(input));
    assert.deepEqual(host.providerCalls.slice(before).map(call => call.candidateId), [input.candidateId],
      JSON.stringify({phase:refreshed.case.phase,activities:refreshed.activities.slice(-5)}));
    assert.deepEqual(refreshed.restaurant.presentedCandidateIds, displayed);
    await assert.rejects(host.application.refreshAvailability({ ...input, expectedVersion: refreshed.case.taskVersion, requestId: "invalid", candidateId: "not-displayed" }), /presented/);
    assert.equal(host.providerCalls.length, before + 1);
  } finally {
    await host.close();
  }
});

test("3e-3a a failed targeted refresh leaves the other displayed checks and offers intact", { timeout: 20_000 }, async () => {
  const host = await startWorkspaceFixture({ refreshOutcome: "failed" });
  try {
    const initial = await startCase(host);
    const [candidateId, ...siblings] = initial.restaurant.presentedCandidateIds!;
    assert.ok(candidateId && siblings.length === 2);
    const before = host.providerCalls.length;
    const result = await settle(host, await host.application.refreshAvailability({
      userId, caseId: initial.case.caseId, expectedVersion: initial.case.taskVersion, requestId: "one-failed-refresh", candidateId,
    }));
    assert.deepEqual(host.providerCalls.slice(before).map(call => call.candidateId), [candidateId]);
    assert.deepEqual(result.restaurant.presentedCandidateIds, initial.restaurant.presentedCandidateIds);
    assert.equal(result.restaurant.availabilityChecks[candidateId]?.status, "UNKNOWN");
    assert.equal(result.restaurant.availability[candidateId]?.length ?? 0, 0);
    for (const id of siblings) {
      assert.deepEqual(result.restaurant.availabilityChecks[id], initial.restaurant.availabilityChecks[id]);
      assert.deepEqual(result.restaurant.availability[id], initial.restaurant.availability[id]);
    }
  } finally {
    await host.close();
  }
});

test("3e-3a editing only party size checks existing candidates at the new size without discovery", { timeout: 20_000 }, async () => {
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10}, semanticProposal: message => message==="Change to 5 guests."
    ? { schemaVersion: "4", facts: [{ field: "PARTY_SIZE", operation: "CORRECT", value: { kind: "PARTY_SIZE", value: 5 } }] }
    : undefined });
  try {
    const original = await startCase(host);
    const before = host.providerCalls.length;
    const discovery = host.searches.length;
    const result = await settle(host,await host.application.submitMessage({
      userId, conversationId: original.conversation.id, requestId: "edit-guests", expectedVersion: original.case.taskVersion, message: "Change to 5 guests.",
    }));
    assert.equal(host.searches.length, discovery);
    assert.ok(host.providerCalls.length > before,JSON.stringify({phase:result.case.phase,activities:result.activities.slice(-5),draft:result.restaurant.intentDraft}));
    assert.ok(host.providerCalls.slice(before).every(call => call.partySize === 5));
    assert.ok(Object.values(result.restaurant.availability).flat().every(offer => offer.partySize === 5));
    const receipt=await editReceipt(host,original.case.caseId);
    assert.equal(receipt.phaseMs.FINDING,undefined);
    assert.equal(typeof receipt.phaseMs.CHECKING,"number");
    assert.equal(typeof receipt.firstCardMs,"number");
    assert.equal(typeof receipt.batchPresentedMs,"number");
  } finally {
    await host.close();
  }
});


async function editReceipt(host:Workspace,caseId:string) {
  const deadline=Date.now()+5000;
  while(Date.now()<deadline) {
    const events=await host.database.query<{props:{phaseMs:Record<string,number>;firstCardMs?:number;batchPresentedMs?:number}}>(
      "SELECT props FROM pilot_analytics_events WHERE case_id=$1 AND stage='EDIT' AND event_type='READ_FINISHED'",[caseId]);
    if(events.rows[0])return events.rows[0].props;
    await delay(10);
  }
  throw new Error("Missing EDIT receipt");
}

test("3e-3a a 4-to-5 edit rechecks A once before replenishing D and keeps both offers", {timeout:20_000},async()=>{
  const host=await startWorkspaceFixture({pilot:{dailyReadLimit:10},visitRefill:true});
  try {
    const original=await startCase(host,"Dinner for 4 in Tokyo");
    const presented=original.restaurant.presentedCandidateIds;
    assert.ok(presented,JSON.stringify({phase:original.case.phase,activities:original.activities.slice(-4),draft:original.restaurant.intentDraft}));
    const [a]=presented;
    assert.ok(a);
    assert.equal(original.restaurant.intentDraft?.partySize,4);
    assert.equal(presented.length,2);
    const before=host.providerCalls.length;
    const previousSearchCount=host.searches.length;
    const result=await settle(host,await host.application.submitMessage({
      userId,conversationId:original.conversation.id,requestId:"visit-refill",
      expectedVersion: original.case.taskVersion,message:"Change 4 guests to 5",
    }));
    assert.deepEqual(result.restaurant.presentedCandidateIds,[a,"fixture-refill-d"]);
    assert.equal(host.searches.length,previousSearchCount+1);
    assert.equal(host.searches.at(-1)?.intent.partySize,5);
    assert.equal(host.searches.at(-1)?.continuation,undefined);
    assert.deepEqual(host.providerCalls.slice(before).map(call=>[call.candidateId,call.partySize]),[[a,5],["fixture-restaurant-2",5],["fixture-refill-d",5]]);
    assert.ok(result.restaurant.presentedCandidateIds.every(id=>result.restaurant.availability[id]!.some(offer=>offer.partySize===5)));
    const actionTypes=result.activities.slice(original.activities.length).map(item=>item.type);
    assert.ok(actionTypes.indexOf("AVAILABILITY_CHECKED")<actionTypes.indexOf("SEARCH_COMPLETED"),JSON.stringify(actionTypes));
    const receipt=await editReceipt(host,original.case.caseId);
    assert.equal(typeof receipt.phaseMs.CHECKING,"number");
    assert.equal(typeof receipt.phaseMs.FINDING,"number");
  } finally { await host.close(); }
});

for (const edit of [
  {message:"Change Mon, Nov 2 to 2026-11-03",reuse:true,date:"2026-11-03"},
  {message:"Change 19:00–19:30 to 20:00",reuse:true,time:"20:00"},
  {message:"Change Tokyo to Ginza",reuse:false,area:"Ginza"},
  {message:"Add quiet room",reuse:false,criterion:"quiet room"},
] as const) test("3e-3a edit route for "+edit.message,{timeout:20_000},async()=>{
  const host=await startWorkspaceFixture({semanticProposal:message=>message==="Add quiet room"?{
    schemaVersion:"4",facts:[{field:"CRITERION",operation:"ASSERT",value:{kind:"CRITERION",text:"quiet room",polarity:"POSITIVE",strength:"SOFT"}}],
  }:undefined});
  try {
    const original=await startCase(host);
    const previous=host.searches.length,checks=host.providerCalls.length;
    const result=await settle(host,await host.application.submitMessage({
      userId,conversationId:original.conversation.id,requestId:"edit-route",
      expectedVersion:original.case.taskVersion,message:edit.message,
    }));
    assert.equal(host.searches.length,previous+(edit.reuse?0:1));
    assert.ok(host.providerCalls.length>checks);
    if("date" in edit)assert.ok(host.providerCalls.slice(checks).every(call=>call.date===edit.date));
    if("time" in edit)assert.ok(host.providerCalls.slice(checks).every(call=>call.timeWindow.earliest===edit.time));
    if("area" in edit)assert.equal(result.restaurant.intentDraft?.area?.query,edit.area);
    if("criterion" in edit)assert.deepEqual(result.restaurant.intentDraft?.criteria.map(item=>item.text),[edit.criterion]);
  } finally { await host.close(); }
});

test("3e-3a keeps named outlet locality, selected identity and direct path on a visit edit",()=>{
  const original=routerState();
  const outlet=original.candidates[0]!;
  outlet.restaurant={...outlet.restaurant,outletName:"Restaurant Ginza",address:"Tokyo Ginza, Japan",sourceIds:{tabelog:"13000001"}};
  const draft={...original.intentDraft!,target:{goal:"AVAILABILITY" as const,query:"Restaurant",selectionScope:"SPECIFIC_OUTLET" as const},partySize:4};
  const readEvidence:RestaurantReadEvidence[]=[
    {evidenceId:"discovery",kind:"DISCOVERY",provider:"TABELOG",candidateId:"A",observedAt:now,requestFingerprint:"discovery",
      claims:{requestedOutletName:"Restaurant",namedOutletStatus:"REQUIRES_IDENTITY",namedOutletSearchComplete:true,namedOutletCandidateCount:1,
        namedOutletLocalities:["Ginza"],availabilityPath:"DIRECT_SOURCE_PAGE","selectedIdentity:tabelog":"13000001",openingHoursMatch:true}},
    {evidenceId:"identity",kind:"ENTITY_MATCH",provider:"TABELOG",candidateId:"A",sourceEntityId:"13000001",
      observedAt:now,requestFingerprint:"identity",entityMatch:{confidence:"HIGH",matchedBy:["EXACT_NAME_AND_ADDRESS"]},
      claims:{observationKind:"PUBLIC_PAGE",outletName:"Restaurant Ginza"}},
  ];
  const before:RestaurantTaskState={...original,phase:"PRESENT_RESULTS",candidates:[outlet],readEvidence,intentDraft:draft,intent:completeRestaurantSearchIntent(draft)!};
  const resolved=(state:RestaurantTaskState)=>namedOutletCandidateResolved(state,"A");
  assert.equal(resolved(before),true);
  const after=restaurantBookingTaskDefinition.transition(before,{type:"SEMANTIC_PROPOSAL_COMPILED",allowVisitReuse:true,patch:{schemaVersion:"3",partySize:5}},
    {taskId:"named",runId:"named",now,createId:prefix=>prefix}).state;
  assert.equal(resolved(after),true);
  assert.equal(observedCandidateAvailabilityPath(after.readEvidence,"A",now),"DIRECT_SOURCE_PAGE");
  assert.equal(after.readEvidence[0]?.claims.openingHoursMatch,undefined);
  const wrongIdentity=structuredClone(after);
  wrongIdentity.readEvidence[0]!.claims["selectedIdentity:tabelog"]="13000999";
  assert.equal(resolved(wrongIdentity),false);
});

for (const stop of ["CANCELLED","BUDGET","RESERVE"] as const) test("3e-3a "+stop+" closes in-flight siblings and keeps completed checkpoints",async()=>{
  const parent=new AbortController(), first=latch(), budget=latch();
  const started:string[]=[],closed:string[]=[];
  const state=routerState();
  state.candidates.push({...state.candidates[0]!,restaurant:{...state.candidates[0]!.restaurant,id:"D"}});
  const router=new RestaurantExecutionRouter(
    {executionRoute:"STRUCTURED_ADAPTER",async search(){throw new Error("Unexpected discovery");}},
    {executionRoute:"GENERIC_BROWSER",async check(request,signal){
      const id=request.candidateIds[0]!;
      started.push(id);
      try {
        if(id==="A"){await first.wait;return observation(id);}
        if(id==="B"&&stop==="BUDGET"){
          await budget.wait;
          throw Object.assign(new Error("shared budget"),{code:"BROWSER_GLOBAL_MODEL_BUDGET_EXCEEDED"});
        }
        return await new Promise<RestaurantAvailabilityRead>((_,reject)=>{
          if(signal.aborted)reject(signal.reason);
          else signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
        });
      }finally{closed.push(id);}
    }},
    {structuredReadTimeoutMs:1000,browserReadTimeoutMs:1000},
  );
  const pending=router.execute({type:"CHECK_AVAILABILITY",candidateIds:[...ids,"D"]},state,now,undefined,parent.signal);
  try{
    await setImmediate();
    assert.deepEqual([...started],["A","B"]);
    first.release();await setImmediate();
    assert.deepEqual([...started],["A","B","C"]);
    if(stop==="BUDGET")budget.release();
    else parent.abort(stop==="RESERVE"?Object.assign(new Error("Delivery reserve"),{code:"DELIVERY_RESERVE_REACHED"}):new Error("Stop"));
    const result=await pending;
    assert.deepEqual([...closed].sort(),["A","B","C"]);
    assert.equal(result.event?.type,"AVAILABILITY_CHECKED");
    assert.equal(result.event.availabilityChecks.A?.status,"UNAVAILABLE");
    if(stop==="RESERVE")assert.deepEqual(result.event.metadata.reserveReached,{reason:"DELIVERY_TIME",completedCandidateIds:["A"]});
    else {
      assert.equal(result.availabilityStop,stop);
      assert.deepEqual(result.event.request.candidateIds,["A"]);
    }
  } finally {
    first.release();budget.release();parent.abort();
    await pending.catch(()=>{});
  }
});


test("3e-3a supports recommendation-to-availability reuse only, with legacy edit replay still resetting",()=>{
  for (const [from,to,reuse,legacy] of [
    ["RECOMMENDATION","AVAILABILITY",true,false],
    ["AVAILABILITY","RECOMMENDATION",false,false],
    ["AVAILABILITY","AVAILABILITY",false,true],
  ] as const) {
    const old=routerState();
    const draft={...old.intentDraft!,target:{goal:from,query:"dinner",selectionScope:"OPEN_ENDED" as const}};
    const prior={...old,intentDraft:draft,intent:completeRestaurantSearchIntent(draft)!};
    const next=restaurantBookingTaskDefinition.transition(prior,{
      type:"SEMANTIC_PROPOSAL_COMPILED",...(legacy?{}:{allowVisitReuse:true}),
      patch:{schemaVersion:"3",target:{...draft.target,goal:to},partySize:5},
    },{taskId:"case",runId:"case",now,createId:prefix=>prefix}).state;
    assert.equal(!!next.reusingVisitCandidates,reuse,from+" to "+to);
    assert.equal(next.candidates.length,reuse?3:0);
  }
});

test("3e-3a.1 EDIT preserves display order, prioritizes streamed cards, and clears priority on a new search",()=>{
  const original=routerState();
  const [a,b,c]=original.candidates;
  const draft={...original.intentDraft!,target:{goal:"AVAILABILITY" as const,query:"dinner",selectionScope:"OPEN_ENDED" as const}};
  const before:RestaurantTaskState={...original,phase:"PRESENT_RESULTS",intentDraft:draft,intent:completeRestaurantSearchIntent(draft)!,
    candidates:[a!,b!,c!],selectionSession:{deliveredCandidateIds:["A","B"],viewedCandidateIds:[],shortlistCandidateIds:[]},
    availabilityChecks:{A:{status:"UNKNOWN",checkedAt:now,evidenceIds:[]},C:{status:"AVAILABLE",checkedAt:now,evidenceIds:[]}}};
  const context={taskId:"edit-priority",runId:"edit-priority",now,createId:(prefix:string)=>prefix};
  const edit=(state:RestaurantTaskState)=>restaurantBookingTaskDefinition.transition(state,
    {type:"SEMANTIC_PROPOSAL_COMPILED",allowVisitReuse:true,patch:{schemaVersion:"3",partySize:5}},context).state;
  const streamed=edit(before);
  assert.deepEqual(streamed.reusingVisitPriorityCandidateIds,["C"]);
  assert.deepEqual(streamed.reusingVisitCandidateOrder,["C","A","B"]);
  const shown=edit({...before,presentedResults:{candidateIds:["C","B"],presentedAt:now,evidenceIds:[],conditionStates:{}}});
  assert.deepEqual(shown.reusingVisitPriorityCandidateIds,["C","B"]);
  assert.deepEqual(shown.reusingVisitCandidateOrder,["C","B","A"]);
  const reset=restaurantBookingTaskDefinition.transition(shown,{type:"SEMANTIC_PROPOSAL_COMPILED",allowVisitReuse:true,
    patch:{schemaVersion:"3",area:{query:"Ginza"}}},context).state;
  assert.equal(reset.reusingVisitPriorityCandidateIds,undefined);
});

test("An EDIT demotes only the failed booking entrance and retains independent source identity",()=>{
  const state=routerState();
  state.intent=completeRestaurantSearchIntent(state.intentDraft!)!;
  state.candidates=state.candidates.map(candidate=>({...candidate,restaurant:{...candidate.restaurant,sourceIds:{googlePlaces:candidate.restaurant.id}}}));
  state.readEvidence=[
    ...["A","B"].map(id=>({evidenceId:"tabelog-"+id,kind:"ENTITY_MATCH" as const,provider:"TABELOG" as const,candidateId:id,
      sourceEntityId:id,sourceUrl:"https://tabelog.com/en/tokyo/A1301/A130101/"+id+"/",observedAt:now,
      requestFingerprint:id,entityMatch:{confidence:"HIGH" as const,matchedBy:["EXACT_NAME_AND_ADDRESS"]},claims:{}})),
    {evidenceId:"tablecheck-B",kind:"ENTITY_MATCH",provider:"TABLECHECK",candidateId:"B",sourceEntityId:"B",
      sourceUrl:"https://www.tablecheck.com/en/known-b",observedAt:now,requestFingerprint:"B",
      entityMatch:{confidence:"HIGH",matchedBy:["EXACT_NAME_AND_ADDRESS"]},claims:{}},
  ];
  for (const id of ["A","B"]) state.availabilityChecks[id]={status:"SOURCE_UNSUPPORTED",checkedAt:now,evidenceIds:[],
    sourceAttempts:[{source:"TABELOG",outcome:"SOURCE_UNSUPPORTED",reasonCode:"ONLINE_AVAILABILITY_UNSUPPORTED"}]};
  state.readEvidence.push({evidenceId:"a-entry",kind:"DISCOVERY",provider:"TABELOG",candidateId:"A",observedAt:now,
    requestFingerprint:"A",claims:{availabilityPath:"DIRECT_SOURCE_PAGE"}});
  assert.equal(observedCandidateAvailabilityPath(state.readEvidence,"A",now,state.availabilityChecks.A),"NAME_RESOLUTION");
  assert.equal(observedCandidateAvailabilityPath(state.readEvidence,"B",now,state.availabilityChecks.B),"DIRECT_SOURCE_PAGE");
  const after=restaurantBookingTaskDefinition.transition(state,{type:"SEMANTIC_PROPOSAL_COMPILED",allowVisitReuse:true,patch:{schemaVersion:"3",partySize:5}},
    {taskId:"edit",runId:"edit",now,createId:prefix=>prefix}).state;
  assert.deepEqual(after.reusingVisitCandidateOrder,["B","C","A"]);
  assert.ok(after.readEvidence.some(row=>row.evidenceId==="tabelog-A"));
  assert.deepEqual(after.availabilityChecks,{});
  const context = projectRestaurantAgentContext(after,now);
  assert.equal(context.candidateStates.A?.availabilityPath,"NAME_RESOLUTION");
  assert.equal(context.candidateStates.B?.availabilityPath,"DIRECT_SOURCE_PAGE");
});

test("A targeted refresh publishes its terminal view and finishes quota before read cleanup settles", {timeout:20_000}, async () => {
  const atClose = latch(), releaseClose = latch();
  let holdCleanup = false;
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10},beforeReadCleanup:async()=>{
    if(holdCleanup){atClose.release();await releaseClose.wait;}
  }});
  try {
    const initial = await startCase(host);
    await host.application.stopActiveReads();
    const candidateId=initial.restaurant.presentedCandidateIds?.[0];
    assert.ok(candidateId);
    const {caseId,taskVersion}=initial.case;
    const views: Array<typeof initial> = [];
    const unsubscribe=host.application.subscribeCaseUpdates(view=>{if(view.case.caseId===caseId)views.push(view);});
    holdCleanup=true;
    await host.application.refreshAvailability({userId,caseId,candidateId,requestId:"held-cleanup-refresh",expectedVersion:taskVersion});
    const reached=await Promise.race([atClose.wait.then(()=>true),delay(5_000,false,{ref:false})]);
    assert.equal(reached,true,"refresh reached blocked worker close");
    unsubscribe();
    const final=views.at(-1);
    assert.ok(final&&final.case.taskVersion>taskVersion);
    assert.equal(final.restaurant.progress.active,false);
    assert.ok(final.restaurant.availability[candidateId]?.length);
    assert.ok(final.conversation.messages.length>initial.conversation.messages.length);
    assert.equal(final.conversation.messages.at(-1)?.role,"ASSISTANT");
    assert.equal((await host.database.query("SELECT request_key FROM pilot_read_requests WHERE finished_at IS NULL")).rows.length,0);
    const [finished] = (await host.database.query("SELECT id FROM pilot_analytics_events WHERE event_type='READ_FINISHED' AND stage='REFRESH'")).rows;
    assert.ok(finished,"the refresh quota was settled");
    let drained=false;
    const stop=host.application.stopActiveReads().then(()=>{drained=true;});
    await setImmediate();
    assert.equal(drained,false,"shutdown still owns the pending browser close");
    releaseClose.release();
    await stop;
    assert.equal(drained,true);
  } finally {
    releaseClose.release();
    await host.close();
  }
});

test("Phase 3e-3b-2 EDIT with no old cards dispatches the direct and healthy candidates first", {timeout:20_000}, async () => {
  const host=await startWorkspaceFixture({visitPriority:"fallback",outcome:"empty",provider:"TABELOG"});
  try {
    const before=await startCase(host);
    const [a,b,c]=before.restaurant.candidates.map(candidate=>candidate.restaurant.id);
    assert.equal(before.restaurant.presentedCandidateIds?.length ?? 0,0);
    assert.equal(before.restaurant.availabilityChecks[a!]?.reasonCode,"ONLINE_AVAILABILITY_UNSUPPORTED");
    const priorCalls=host.providerCalls.length;
    await settle(host,await host.application.submitMessage({
      userId,conversationId:before.conversation.id,requestId:"fallback-visit-order",
      expectedVersion:before.case.taskVersion,message:"Change 2 guests to 5",
    }));
    assert.deepEqual(host.providerCalls.slice(priorCalls,priorCalls+2).map(call=>[call.candidateId,call.partySize]),[[c,5],[b,5]]);
  }finally{await host.close();}
});
