import { japanScopeDevelopment } from "../eval/restaurant/semantic/japan-scope-development.js";
import assert from "node:assert/strict";
import test from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { PilotReadQuota } from "./pilot-read-quota.js";
import { ModelGatewayError } from "../core/model/errors.js";
import { StaleTaskVersionError } from "./persistent-restaurant-agent.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../harness/workspace-fixture-server.js";

type Host=Awaited<ReturnType<typeof startWorkspaceFixture>>;
const userId="workspace-user";
async function create(host:Host){
  await host.application.store.upsertUser({id:userId,displayName:"Fixture"},host.clock.now().toISOString());
  return host.application.createCase(userId,datedWorkspaceRequest("Dinner for two in Tokyo"),"preparation-initial");
}
async function settled(host:Host,caseId:string){
  const until=Date.now()+10_000;
  while(Date.now()<until){const v=await host.application.getCase(userId,caseId);if(!v.restaurant.progress.active)return v;await delay(10);}
  throw new Error("Fixture read did not finish in 10 seconds");
}
function latch(){let release!:()=>void;const promise=new Promise<void>(r=>release=r);return{promise,release};}

test("stale same-Case refresh, batch and location requests never cancel an active read",{timeout:20_000},async()=>{
  const host=await startWorkspaceFixture({staged:true});
  try{
    const initial=await create(host);await host.waitForCheck();
    const v=await host.application.getCase(userId,initial.case.caseId);
    assert.equal(v.restaurant.progress.active,true);assert.ok(host.providerCalls.length);
    const input={userId,caseId:v.case.caseId,expectedVersion:v.case.taskVersion-1,requestId:"stale"};
    await assert.rejects(host.application.refreshAvailability({...input,requestId:"stale-refresh"}),StaleTaskVersionError);
    await assert.rejects(host.application.requestAnotherBatch({...input,requestId:"stale-batch"}),StaleTaskVersionError);
    await assert.rejects(host.application.recordLocation({...input,requestId:"stale-location",latitude:35.6,longitude:139.7}),StaleTaskVersionError);
    assert.equal(host.providerCalls.at(-1)?.aborted,false);
    assert.equal((await host.application.getCase(userId,v.case.caseId)).restaurant.progress.active,true);
    host.release();assert.equal((await settled(host,v.case.caseId)).case.phase,"PRESENT_RESULTS");
  }finally{host.release();await host.close();}
});

for(const kind of ["refresh","batch","location"] as const)test(`preparing ${kind}: concurrent getCase cannot fail the persisted preparation gap before read registration`,{timeout:25_000},async()=>{
  const host=await startWorkspaceFixture(),entered=latch(),release=latch();
  const append=host.application.store.appendMessage.bind(host.application.store);
  let pending:Promise<unknown>|undefined;
  try{
    const created=await create(host);let v=await settled(host,created.case.caseId);assert.equal(v.case.phase,"PRESENT_RESULTS");
    if(kind==="location"){
      await host.application.submitMessage({userId,conversationId:v.case.conversationId,expectedVersion:v.case.taskVersion,requestId:"nearby",message:"Change Tokyo to nearby"});
      v=await settled(host,v.case.caseId);assert.equal(v.restaurant.intentDraft?.area?.query,"nearby");
    }
    host.application.store.appendMessage=async input=>{if(input.requestId===`user:preparing-${kind}`){entered.release();await release.promise;}return append(input);};
    const input={userId,caseId:v.case.caseId,requestId:`preparing-${kind}`,expectedVersion:v.case.taskVersion};
    pending=kind==="refresh"?host.application.refreshAvailability(input):kind==="batch"?host.application.requestAnotherBatch(input):host.application.recordLocation({...input,latitude:35.6,longitude:139.7});
    await Promise.race([entered.promise,pending.then(()=>{throw new Error("Did not enter persisted preparation gap");})]);
    const during=await host.application.getCase(userId,v.case.caseId);
    assert.equal(during.case.phase,kind==="location"?"UNDERSTANDING":"SEARCHING");assert.equal(during.restaurant.progress.active,true,"preparation is an active read lifecycle");
    assert.notEqual(during.restaurant.readStatus.kind,"OTHER_FAILURE");
    release.release();await pending;const after=await settled(host,v.case.caseId);assert.notEqual(after.case.phase,"FAILED");
    const artifact=await host.application.exportReadArtifact(v.case.caseId);assert.doesNotMatch(JSON.stringify(artifact),/process interrupted|process was interrupted/i);
  }finally{release.release();await pending?.catch(()=>{});host.application.store.appendMessage=append;await host.close();}
});

for (const kind of ["refresh","location"] as const) test(`old HTTP ${kind} cannot write or abort the replacement read at the cancellation boundary`,{timeout:20_000},async()=>{
  const host = await startWorkspaceFixture();
  const parked = latch(), release = latch();
  let old: Promise<Response> | undefined;
  try {
    const created = await create(host);
    let view = await settled(host,created.case.caseId);
    if (kind === "location") {
      await host.application.submitMessage({
        userId, conversationId:view.case.conversationId, expectedVersion:view.case.taskVersion,
        requestId:"nearby", message:"Change Tokyo to nearby",
      });
      view = await settled(host,created.case.caseId);
      assert.equal(view.restaurant.intentDraft?.area?.query,"nearby");
    } else {
      assert.equal(view.case.phase,"PRESENT_RESULTS");
    }
    const session = await fetch(host.baseUrl+"/api/session",{
      method:"POST", headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:"workspace-fixture"}),
    });
    assert.equal(session.status,201);
    const cookie = session.headers.get("set-cookie")!.split(";")[0]!;
    const application = host.application as unknown as {
      cancelActiveRead(record:unknown, prior:unknown, reason:string):Promise<boolean>;
      withReadQuota(userId:string,taskId:string,requestId:string,kind:string,run:()=>Promise<unknown>):Promise<unknown>;
    };
    if (kind === "location") {
      const cancel = application.cancelActiveRead.bind(application);
      application.cancelActiveRead = async (...args) => {
        application.cancelActiveRead = cancel;
        const replaced = await cancel(...args);
        parked.release();
        await release.promise;
        return replaced;
      };
    } else {
      // An idle refresh skips cancellation. Park its admission after preflight
      // and prove the eventual optimistic dispatch still rejects stale input.
      const admit = application.withReadQuota.bind(application);
      application.withReadQuota = async (...args) => {
        application.withReadQuota = admit;
        parked.release();
        await release.promise;
        return admit(...args);
      };
    }
    const input = {userId,caseId:view.case.caseId,expectedVersion:view.case.taskVersion};
    const before = await host.application.exportReadArtifact(view.case.caseId);
    old = fetch(host.baseUrl+`/api/cases/${encodeURIComponent(view.case.caseId)}/${kind}`,{
      method:"POST", headers:{cookie,"content-type":"application/json"},
      body:JSON.stringify({requestId:"old",taskVersion:view.case.taskVersion,...(kind==="location"?{latitude:35.1,longitude:139.1}:{})}),
    });
    await Promise.race([parked.promise,old.then(response=>{throw new Error(`Old request returned before parking: ${response.status}`);})]);
    host.hold();
    if (kind === "location") {
      await host.application.recordLocation({...input,requestId:"new",latitude:35.6,longitude:139.7});
    } else {
      await host.application.submitMessage({
        userId,conversationId:view.case.conversationId,expectedVersion:view.case.taskVersion,requestId:"new",message:"Make it three guests",
      });
    }
    await host.waitForCheck();
    const replacement = host.providerCalls.at(-1)!;
    assert.equal(replacement.completed,false);
    release.release();
    const response = await old;
    assert.equal(response.status,409,JSON.stringify(await response.json()));
    assert.equal(replacement.aborted,false);
    assert.equal((await host.application.getCase(userId,view.case.caseId)).restaurant.progress.active,true);
    type EventWithActor = {trace:{actor:string},event:{type:string}};
    const after = await host.application.exportReadArtifact(view.case.caseId);
    const delta = (after.events as EventWithActor[]).slice((before.events as EventWithActor[]).length);
    assert.deepEqual(delta.filter(event=>event.trace.actor==="USER").map(event=>event.event.type),["SEMANTIC_PROPOSAL_COMPILED"]);
    host.release();
    const settledView = await settled(host,view.case.caseId);
    assert.equal(settledView.case.phase,"PRESENT_RESULTS");
    if (kind === "location") assert.equal(settledView.restaurant.intentDraft?.area?.coordinates?.latitude,35.6);
    else assert.equal(settledView.restaurant.intentDraft?.partySize,3);
  } finally {
    release.release();
    host.release();
    await old?.catch(()=>{});
    await host.close();
  }
});

test("cached another-batch skips the cross-source copy of a delivered restaurant and preserves original-batch refresh",{timeout:20_000},async()=>{
  const host=await startWorkspaceFixture({cachedCrossSourceDuplicate:true});
  try{
    const initial=await create(host);
    let view=await settled(host,initial.case.caseId);
    assert.equal(view.case.phase,"PRESENT_RESULTS");
    const first=view.restaurant.presentedCandidateIds;
    assert.equal(first?.length,3);
    assert.ok(view.restaurant.readyCandidateIds.includes("fixture-cache-alias"));
    assert.equal(view.restaurant.readyCandidateIds.length,7);

    const originalReadCount=host.providerCalls.length;
    const scope={userId,caseId:view.case.caseId,expectedVersion:view.case.taskVersion,requestId:"refresh-first"};
    await host.application.refreshAvailability(scope);
    view=await settled(host,view.case.caseId);
    assert.deepEqual(view.restaurant.presentedCandidateIds,first);
    assert.deepEqual(host.providerCalls.slice(originalReadCount).map(call=>call.candidateId),first);

    const readsAfterRefresh=host.providerCalls.length;
    view=await host.application.requestAnotherBatch({...scope,expectedVersion:view.case.taskVersion,requestId:"cached-next"});
    assert.equal(view.case.phase,"PRESENT_RESULTS");
    assert.deepEqual(view.restaurant.presentedCandidateIds,["fixture-cache-0","fixture-cache-1","fixture-cache-2"]);
    assert.equal(host.providerCalls.length,readsAfterRefresh);
    assert.equal(host.searches.length,1);
  }finally{await host.close();}
});

test("Exhausted third batch restores only the preceding display and excludes any alias", { timeout: 20_000 }, async () => {
  const host = await startWorkspaceFixture({ cachedCrossSourceDuplicate: { newCandidates: 3 } });
  try {
    const created = await create(host);
    const first = await settled(host, created.case.caseId);
    const scope = { userId, caseId: created.case.caseId };
    assert.equal(first.restaurant.presentedCandidateIds?.length, 3);
    assert.equal(first.restaurant.readyCandidateIds.length, 7);
    const savedId = first.restaurant.presentedCandidateIds![0]!;
    const saved = await host.application.setShortlist({ ...scope, expectedVersion: first.case.taskVersion,
      requestId: "save-in-first", candidateId: savedId, shortlisted: true });
    const second = await host.application.requestAnotherBatch({ ...scope, expectedVersion: saved.case.taskVersion, requestId: "second" });
    assert.deepEqual(second.restaurant.presentedCandidateIds, ["fixture-cache-0", "fixture-cache-1", "fixture-cache-2"]);
    await host.application.requestAnotherBatch({ ...scope, expectedVersion: second.case.taskVersion, requestId: "third" });
    const exhausted = await settled(host, scope.caseId);
    assert.equal(exhausted.case.phase, "PRESENT_RESULTS");
    assert.equal(exhausted.restaurant.readStatus.kind, "RESULTS");
    assert.equal(exhausted.restaurant.readStatus.replenishmentNotice, "NO_MORE_RESULTS");
    assert.equal(exhausted.restaurant.readStatus.canContinue, false);
    assert.deepEqual(exhausted.restaurant.readyCandidateIds, second.restaurant.presentedCandidateIds);
    assert.deepEqual(exhausted.restaurant.presentedCandidateIds, second.restaurant.presentedCandidateIds);
    assert.deepEqual(Object.keys(exhausted.restaurant.conditionStates ?? {}), second.restaurant.presentedCandidateIds);
    assert.deepEqual(exhausted.restaurant.bookingHandoffs ?? [], second.restaurant.bookingHandoffs ?? []);
    assert.deepEqual(exhausted.restaurant.savedCandidates, [{ candidateId: savedId, outletName: "Fixture Sushi", current: false }]);
    assert.equal(host.searches.length, 1);
    assert.equal(host.providerCalls.length, 7);
    const artifact = await host.application.exportReadArtifact(scope.caseId);
    const events = artifact.events as Array<{ event: { type: string } }>;
    assert.equal(events.at(-1)?.event.type, "READ_ENDED_NO_VERIFIED_RESULT");
    const target = exhausted.restaurant.presentedCandidateIds![0]!;
    await host.application.refreshAvailability({ ...scope, expectedVersion: exhausted.case.taskVersion,
      candidateId: target, requestId: "refresh-after-exhaustion" });
    const refreshed = await settled(host, scope.caseId);
    assert.equal(refreshed.restaurant.readStatus.replenishmentNotice, undefined);
    assert.deepEqual(refreshed.restaurant.presentedCandidateIds, second.restaurant.presentedCandidateIds);
    assert.equal(host.providerCalls.at(-1)?.candidateId, target);
    assert.equal(refreshed.restaurant.availabilityChecks[target]?.slotRefresh, true);
    assert.match(refreshed.conversation.messages.at(-1)?.content ?? "", /^Found 3 restaurants\./);

  } finally { await host.close(); }
});

test("Searching and stopped next batch keep new verified outlets while excluding delivered outlets and their alias", { timeout: 20_000 }, async () => {
  const pool: { newCandidates: number; beforeDecision?: () => Promise<void> } = { newCandidates: 2 };
  const host = await startWorkspaceFixture({ cachedCrossSourceDuplicate: pool });
  const entered = latch(), release = latch();
  try {
    const created = await create(host);
    const first = await settled(host, created.case.caseId);
    assert.equal(first.restaurant.presentedCandidateIds?.length, 3);
    assert.ok(first.restaurant.readyCandidateIds.includes("fixture-cache-alias"));
    pool.beforeDecision = async () => { entered.release(); await release.promise; };
    await host.application.requestAnotherBatch({ userId, caseId: first.case.caseId, expectedVersion: first.case.taskVersion, requestId: "next-for-stop" });
    await entered.promise;
    const during = await host.application.getCase(userId, first.case.caseId);
    assert.equal(during.case.phase, "SEARCHING");
    assert.equal(during.restaurant.progress.active, true);
    assert.deepEqual(during.restaurant.readyCandidateIds, ["fixture-cache-0", "fixture-cache-1"]);
    const stopped = await host.application.cancelCase(userId, first.case.caseId, {readRunId:during.restaurant.sourceReadContext!.runId,expectedVersion:during.case.taskVersion});
    assert.equal(stopped.case.phase, "FAILED");
    assert.equal(stopped.restaurant.progress.stopped, true);
    assert.equal(stopped.restaurant.readStatus.replenishmentNotice, undefined);
    assert.deepEqual(stopped.restaurant.readyCandidateIds, during.restaurant.readyCandidateIds);
  } finally { release.release(); await host.close(); }
});

test("Patch B a hard deadline restores the previous batch when visible new candidates were never delivered", { timeout: 20_000 }, async () => {
  const pool: { newCandidates: number; beforeDecision?: () => Promise<void> } = { newCandidates: 2 };
  const host = await startWorkspaceFixture({ cachedCrossSourceDuplicate: pool, sourceValidityMs: 3_600_000 });
  try {
    const created = await create(host);
    const first = await settled(host, created.case.caseId);
    const previous = first.restaurant.presentedCandidateIds;
    assert.equal(previous?.length, 3);
    pool.beforeDecision = async () => {
      const active = await host.application.getCase(userId, first.case.caseId);
      assert.deepEqual(active.restaurant.readyCandidateIds, ["fixture-cache-0", "fixture-cache-1"]);
      host.clock.advance(500_001);
    };
    await host.application.requestAnotherBatch({ userId, caseId: first.case.caseId,
      expectedVersion: first.case.taskVersion, requestId: "replenishment-hard-deadline" });
    const timedOut = await settled(host, first.case.caseId);
    const artifact = await host.application.exportReadArtifact(first.case.caseId);
    const events = artifact.events as Array<{ event: { type: string; termination?: string } }>;
    assert.equal(events.at(-1)?.event.type, "AGENT_LOOP_TERMINATED");
    assert.equal(events.at(-1)?.event.termination, "TIMEOUT");
    assert.equal(timedOut.case.phase, "PRESENT_RESULTS");
    assert.equal(timedOut.restaurant.readStatus.replenishmentNotice, "INCOMPLETE");
    assert.equal(timedOut.restaurant.readStatus.canContinue, true);
    assert.deepEqual(timedOut.restaurant.presentedCandidateIds, previous);
  } finally { await host.close(); }
});

test("Round15 Stop during preparation cancels before any new source call",async()=>{
 const host=await startWorkspaceFixture(),entered=latch(),release=latch();
 const append=host.application.store.appendMessage.bind(host.application.store);
 let pending:Promise<unknown>|undefined;
 try{
  const first=await create(host),view=await settled(host,first.case.caseId),calls=host.providerCalls.length;
  host.application.store.appendMessage=async input=>{if(input.requestId==="user:stop-preparing"){entered.release();await release.promise;}return append(input);};
  pending=host.application.refreshAvailability({userId,caseId:view.case.caseId,expectedVersion:view.case.taskVersion,requestId:"stop-preparing"});
  await entered.promise;
  const current=await host.application.getCase(userId,view.case.caseId);
  const stopped=await host.application.cancelCase(userId,view.case.caseId,{readRunId:current.restaurant.sourceReadContext!.runId,expectedVersion:current.case.taskVersion});
  assert.equal(stopped.restaurant.progress.stopped,true);
  release.release();await pending;
  assert.equal(host.providerCalls.length,calls);
  assert.equal((await settled(host,view.case.caseId)).restaurant.progress.stopped,true);
 }finally{release.release();await pending;await host.close();}
});

test("Round15 Stop keeps CANCELLED after a concurrent shortlist advances the version",async()=>{
 const host=await startWorkspaceFixture({staged:true});
 try{
  const first=await create(host);await host.waitForCheck();
  const view=await host.application.getCase(userId,first.case.caseId);
  await host.application.setShortlist({userId,caseId:view.case.caseId,candidateId:view.restaurant.candidates[0]!.restaurant.id,shortlisted:true,expectedVersion:view.case.taskVersion,requestId:"save-before-stop"});
  const stopped=await host.application.cancelCase(userId,view.case.caseId,{readRunId:view.restaurant.sourceReadContext!.runId,expectedVersion:view.case.taskVersion});
  assert.equal(stopped.restaurant.progress.stopped,true);
  assert.equal(stopped.case.stopped,true);
 }finally{host.release();await host.close();}
});


test("Round16 Stop retries CANCELLED when shortlist races between snapshot and dispatch", {timeout:20_000}, async()=>{
 const host=await startWorkspaceFixture({staged:true});
 try {
  const first=await create(host);await host.waitForCheck();
  const v=await host.application.getCase(userId,first.case.caseId);
  type Runtime=import("./persistent-restaurant-agent.js").PersistentRestaurantAgentApplication["runtime"];
  const runtime=(host.application as unknown as {runtime:Runtime}).runtime;
  const dispatch=runtime.dispatch.bind(runtime);let races=0;
  runtime.dispatch=async(envelope,version)=>{
   if(envelope.event.type==="AGENT_LOOP_TERMINATED"&&envelope.event.termination==="CANCELLED"&&races<2){
    races++;
    const current=await host.application.getCase(userId,v.case.caseId);
    await host.application.setShortlist({userId,caseId:v.case.caseId,candidateId:v.restaurant.candidates[0]!.restaurant.id,shortlisted:races===1,expectedVersion:current.case.taskVersion,requestId:"stop-race-"+races});
   }
   return dispatch(envelope,version);
  };
  const stopped=await host.application.cancelCase(userId,v.case.caseId,{readRunId:v.restaurant.sourceReadContext!.runId,expectedVersion:v.case.taskVersion});
  assert.equal(races,2);assert.equal(stopped.case.stopped,true);assert.equal(stopped.restaurant.progress.stopped,true);

 } finally {host.release();await host.close();}
});

test("Round16 first semantic preparation Stop cancels with zero source calls", {timeout:20_000}, async()=>{
 const entered=latch(),release=latch();
 const host=await startWorkspaceFixture({beforeSemantic:async()=>{entered.release();await release.promise;}});
 let pending:ReturnType<typeof create>|undefined;
 try {
  pending=create(host);await entered.promise;
  const cases=await host.application.listCases(userId);const id=cases[0]!.caseId;
  const v=await host.application.getCase(userId,id);
  const stopped=await host.application.cancelCase(userId,id,{readRunId:v.restaurant.sourceReadContext!.runId,expectedVersion:v.case.taskVersion});
  assert.equal(stopped.case.stopped,true);
  release.release();await pending;
  assert.equal(host.searches.length,0);assert.equal(host.providerCalls.length,0);
  const after=await settled(host,id);assert.equal(after.case.phase,"FAILED");assert.equal(after.case.stopped,true);
 } finally {release.release();await pending?.catch(()=>{});await host.close();}
});

test("Round16 old prepared refresh never claims replacement preparation handle", {timeout:20_000}, async()=>{
 const host=await startWorkspaceFixture(),oldEntered=latch(),newEntered=latch(),oldRelease=latch(),newRelease=latch();
 const append=host.application.store.appendMessage.bind(host.application.store);
 let old:Promise<unknown>|undefined,replacement:Promise<unknown>|undefined;
 try {
  const first=await create(host),v=await settled(host,first.case.caseId),calls=host.providerCalls.length;
  host.application.store.appendMessage=async input=>{
   if(input.requestId==="user:old-owner"){oldEntered.release();await oldRelease.promise;}
   if(input.requestId==="user:new-owner"){newEntered.release();await newRelease.promise;}
   return append(input);
  };
  old=host.application.refreshAvailability({userId,caseId:v.case.caseId,expectedVersion:v.case.taskVersion,requestId:"old-owner"});await oldEntered.promise;
  const during=await host.application.getCase(userId,v.case.caseId);
  replacement=host.application.submitMessage({userId,conversationId:v.case.conversationId,message:"Make it three guests",expectedVersion:during.case.taskVersion,requestId:"new-owner"});await newEntered.promise;
  oldRelease.release();await old;await delay(50);
  assert.equal(host.providerCalls.length,calls,"old request cannot start the replacement's sources");
  const latest=await host.application.getCase(userId,v.case.caseId);
  await host.application.cancelCase(userId,v.case.caseId,{readRunId:latest.restaurant.sourceReadContext!.runId,expectedVersion:latest.case.taskVersion});
  newRelease.release();await replacement;
  assert.equal(host.providerCalls.length,calls);assert.equal((await settled(host,v.case.caseId)).case.stopped,true);
 } finally {oldRelease.release();newRelease.release();await Promise.allSettled([old,replacement]);await host.close();}
});

test("Round16 About question preparing Stop returns HTTP 200 and zero question sources", {timeout:20_000}, async()=>{
 const host=await startWorkspaceFixture({questions:true}),entered=latch(),release=latch();
 const append=host.application.store.appendMessage.bind(host.application.store);let pending:Promise<unknown>|undefined;
 try {
  const first=await create(host),v=await settled(host,first.case.caseId);
  host.application.store.appendMessage=async input=>{if(input.requestId==="user:question-stop"){entered.release();await release.promise;}return append(input);};
  pending=host.application.askRestaurantQuestion({userId,caseId:v.case.caseId,candidateId:v.restaurant.presentedCandidateIds![0]!,expectedVersion:v.case.taskVersion,requestId:"question-stop",question:"Is there a private room?"});await entered.promise;
  const session=await fetch(host.baseUrl+"/api/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:"workspace-fixture"})});
  const current=await host.application.getCase(userId,v.case.caseId);
  const response=await fetch(host.baseUrl+`/api/cases/${encodeURIComponent(v.case.caseId)}/run`,{method:"DELETE",headers:{cookie:session.headers.get("set-cookie")!.split(";")[0]!,"content-type":"application/json"},body:JSON.stringify({readRunId:current.restaurant.sourceReadContext!.runId,taskVersion:current.case.taskVersion})});
  assert.equal(response.status,200,await response.text());
  release.release();await pending;
  const after=await settled(host,v.case.caseId);assert.equal(after.case.phase,"PRESENT_RESULTS");assert.equal(after.restaurant.pageQuestion?.result?.status,"UNVERIFIED");
  assert.equal(after.restaurant.pageQuestion?.result&&"reason" in after.restaurant.pageQuestion.result?after.restaurant.pageQuestion.result.reason:undefined,"CANCELLED");
  assert.equal(host.questionRequests.length,0);
 } finally {release.release();await pending?.catch(()=>{});await host.close();}
});


for(const kind of ["first","edit"] as const)test(`Round17 ${kind} semantic commit: current persisted read ID cancels before handle identity catches up`,{timeout:20_000},async()=>{
 const host=await startWorkspaceFixture(),entered=latch(),release=latch();
 type Runtime=import("./persistent-restaurant-agent.js").PersistentRestaurantAgentApplication["runtime"];
 const runtime=(host.application as unknown as {runtime:Runtime}).runtime;
 const dispatch=runtime.dispatch.bind(runtime),append=host.application.store.appendMessage.bind(host.application.store);
 let pending:Promise<unknown>|undefined,appends=0;
 try{
  let existing:Awaited<ReturnType<typeof settled>>|undefined;
  if(kind==="edit"){const first=await create(host);existing=await settled(host,first.case.caseId);}
  const requestId=kind==="first"?"preparation-initial":"semantic-commit-stop";
  host.application.store.appendMessage=async input=>{if(input.requestId==="user:"+requestId)appends++;return append(input);};
  let armed=true;
  runtime.dispatch=async(envelope,version)=>{
   const result=await dispatch(envelope,version);
   if(armed&&envelope.event.type==="SEMANTIC_PROPOSAL_COMPILED"){
    armed=false;entered.release();await release.promise;
   }
   return result;
  };
  const calls=host.providerCalls.length,searches=host.searches.length;
  pending=existing?host.application.submitMessage({userId,conversationId:existing.case.conversationId,expectedVersion:existing.case.taskVersion,requestId,message:"Change 2 guests to 3"}):create(host);
  await entered.promise;
  const id=existing?.case.caseId??(await host.application.listCases(userId))[0]!.caseId;
  const current=await host.application.getCase(userId,id);
  const handles=(host.application as unknown as {preparingHandles:Map<string,{readRunId:string;startedVersion:number}>}).preparingHandles;
  assert.notEqual(handles.get(id)!.readRunId,current.restaurant.sourceReadContext!.runId,"the test parks before the read ID handback");
  if(kind==="first")assert.equal(current.case.taskVersion,1);
  const session=await fetch(host.baseUrl+"/api/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:"workspace-fixture"})});
  const response=await fetch(host.baseUrl+`/api/cases/${encodeURIComponent(id)}/run`,{method:"DELETE",headers:{cookie:session.headers.get("set-cookie")!.split(";")[0]!,"content-type":"application/json"},body:JSON.stringify({readRunId:current.restaurant.sourceReadContext!.runId,taskVersion:current.case.taskVersion})});
  const body=await response.json() as {view?:import("./agent-workspace.js").RestaurantCaseView;error?:string};
  assert.equal(response.status,200,JSON.stringify(body));assert.equal(body.view?.case.stopped,true);
  release.release();await pending;
  assert.equal(appends,0,"cancelled dispatch must not append the pending message or start source work");
  assert.equal(host.searches.length,searches);assert.equal(host.providerCalls.length,calls);
  assert.equal((await settled(host,id)).case.stopped,true);
 }finally{release.release();await pending?.catch(()=>{});runtime.dispatch=dispatch;host.application.store.appendMessage=append;await host.close();}
});

test("Round17 preparation becomes active during Stop identity re-read without a false conflict",{timeout:20_000},async()=>{
 const host=await startWorkspaceFixture({staged:true}),entered=latch(),release=latch();
 type Runtime=import("./persistent-restaurant-agent.js").PersistentRestaurantAgentApplication["runtime"];
 const runtime=(host.application as unknown as {runtime:Runtime}).runtime;
 const dispatch=runtime.dispatch.bind(runtime),snapshot=runtime.snapshot.bind(runtime);
 let pending:ReturnType<typeof create>|undefined;
 try{
  let commit=true;
  runtime.dispatch=async(envelope,version)=>{const result=await dispatch(envelope,version);if(commit&&envelope.event.type==="SEMANTIC_PROPOSAL_COMPILED"){commit=false;entered.release();await release.promise;}return result;};
  pending=create(host);await entered.promise;
  const id=(await host.application.listCases(userId))[0]!.caseId,current=await host.application.getCase(userId,id);
  let reading=true;
  runtime.snapshot=async taskId=>{const value=await snapshot(taskId);if(reading){reading=false;release.release();await host.waitForCheck();}return value;};
  const stopped=await host.application.cancelCase(userId,id,{readRunId:current.restaurant.sourceReadContext!.runId,expectedVersion:current.case.taskVersion});
  await pending;assert.equal(stopped.case.stopped,true);assert.equal(stopped.restaurant.progress.stopped,true);
  assert.equal(host.providerCalls.at(-1)?.aborted,true);
 }finally{release.release();host.release();runtime.snapshot=snapshot;await pending?.catch(()=>{});runtime.dispatch=dispatch;await host.close();}
});


test("Round18 preparation publication gap never advertises an unowned Stop",{timeout:20_000},async()=>{
 const published=latch(),publish=latch(),semantic=latch(),understand=latch();
 const host=await startWorkspaceFixture({beforeSemantic:async()=>{semantic.release();await understand.promise;}});
 const createConversation=host.application.store.createConversation.bind(host.application.store);let pending:ReturnType<typeof create>|undefined;
 try{
  host.application.store.createConversation=async input=>{const record=await createConversation(input);published.release();await publish.promise;return record;};
  pending=create(host);await published.promise;
  const id=(await host.application.listCases(userId))[0]!.caseId;
  const gap=await host.application.getCase(userId,id);
  assert.equal(gap.restaurant.progress.active,false,"a published Case without a handle cannot expose Stop");
  publish.release();await semantic.promise;
  const owned=await host.application.getCase(userId,id);
  assert.equal(owned.restaurant.progress.active,true);
  assert.equal(typeof (owned.restaurant.sourceReadContext as {handleId?:string}).handleId,"string");
  await host.application.cancelCase(userId,id,{readRunId:owned.restaurant.sourceReadContext!.runId,expectedVersion:owned.case.taskVersion});
  understand.release();await pending;assert.equal(host.searches.length,0);assert.equal(host.providerCalls.length,0);
 }finally{publish.release();understand.release();await pending?.catch(()=>{});await host.close();}
});

test("Round18 persisted semantic winner regains preparation from an uncommitted contender",{timeout:20_000},async()=>{
 const dispatching=latch(),write=latch(),contending=latch(),interpret=latch();
 const host=await startWorkspaceFixture({beforeSemantic:async text=>{if(text==="Change 2 guests to 4"){contending.release();await interpret.promise;}}});
 type Runtime=import("./persistent-restaurant-agent.js").PersistentRestaurantAgentApplication["runtime"];
 const runtime=(host.application as unknown as {runtime:Runtime}).runtime,dispatch=runtime.dispatch.bind(runtime);
 let winner:Promise<unknown>|undefined,loser:Promise<unknown>|undefined;
 try{
  const first=await create(host),v=await settled(host,first.case.caseId),calls=host.providerCalls.length;let hold=true;
  runtime.dispatch=async(envelope,version)=>{if(hold&&envelope.event.type==="SEMANTIC_PROPOSAL_COMPILED"){hold=false;dispatching.release();await write.promise;}return dispatch(envelope,version);};
  const input={userId,conversationId:v.case.conversationId,expectedVersion:v.case.taskVersion};
  winner=host.application.submitMessage({...input,requestId:"db-winner",message:"Change 2 guests to 3"});await dispatching.promise;
  loser=host.application.submitMessage({...input,requestId:"prepare-loser",message:"Change 2 guests to 4"});const loss=loser.then(()=>undefined,e=>e);
  await contending.promise;write.release();await winner;
  for(let i=0;i<100&&host.providerCalls.length===calls;i++)await delay(10);
  assert.ok(host.providerCalls.length>calls,"the committed winner must launch source work instead of becoming an orphan");
  interpret.release();assert.ok(await loss instanceof StaleTaskVersionError);
  const final=await settled(host,v.case.caseId);assert.equal(final.case.phase,"PRESENT_RESULTS");assert.equal(final.restaurant.intentDraft?.partySize,3);
 }finally{write.release();interpret.release();await Promise.allSettled([winner,loser]);runtime.dispatch=dispatch;await host.close();}
});

test("Round18 Stop wins semantic dispatch CAS without rejecting the cancelled input",{timeout:20_000},async()=>{
 const entered=latch(),write=latch(),host=await startWorkspaceFixture();
 type Runtime=import("./persistent-restaurant-agent.js").PersistentRestaurantAgentApplication["runtime"];
 const runtime=(host.application as unknown as {runtime:Runtime}).runtime,dispatch=runtime.dispatch.bind(runtime);let pending:ReturnType<typeof create>|undefined;
 try{
  let hold=true;runtime.dispatch=async(envelope,version)=>{if(hold&&envelope.event.type==="SEMANTIC_PROPOSAL_COMPILED"){hold=false;entered.release();await write.promise;}return dispatch(envelope,version);};
  pending=create(host);const outcome=pending.then(value=>({ok:true,value}),error=>({ok:false,error}));await entered.promise;
  const id=(await host.application.listCases(userId))[0]!.caseId,v=await host.application.getCase(userId,id);
  const stopped=await host.application.cancelCase(userId,id,{readRunId:v.restaurant.sourceReadContext!.runId,expectedVersion:v.case.taskVersion});assert.equal(stopped.case.stopped,true);
  write.release();const result=await outcome;assert.equal(result.ok,true,JSON.stringify(result));
  assert.equal(host.searches.length,0);assert.equal(host.providerCalls.length,0);assert.equal((await settled(host,id)).case.stopped,true);
 }finally{write.release();await pending?.catch(()=>{});runtime.dispatch=dispatch;await host.close();}
});

test("Round18 immutable handle cancels its active read after run ID and version advance",{timeout:20_000},async()=>{
 const entered=latch(),release=latch(),host=await startWorkspaceFixture({staged:true,beforeSemantic:async()=>{entered.release();await release.promise;}});
 let pending:ReturnType<typeof create>|undefined;
 try{
  pending=create(host);await entered.promise;
  const id=(await host.application.listCases(userId))[0]!.caseId,before=await host.application.getCase(userId,id);
  const handleId=before.restaurant.sourceReadContext!.handleId;assert.equal(typeof handleId,"string");
  release.release();await pending;await host.waitForCheck();
  const running=await host.application.getCase(userId,id);
  assert.equal(running.restaurant.sourceReadContext!.handleId,handleId);assert.notEqual(running.restaurant.sourceReadContext!.runId,before.restaurant.sourceReadContext!.runId);assert.ok(running.case.taskVersion>before.case.taskVersion);
  const session=await fetch(host.baseUrl+"/api/session",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({accessToken:"workspace-fixture"})});
  const response=await fetch(host.baseUrl+`/api/cases/${encodeURIComponent(id)}/run`,{method:"DELETE",headers:{cookie:session.headers.get("set-cookie")!.split(";")[0]!,"content-type":"application/json"},body:JSON.stringify({readRunId:before.restaurant.sourceReadContext!.runId,taskVersion:before.case.taskVersion,handleId})});
  assert.equal(response.status,200,await response.text());assert.equal((await settled(host,id)).case.stopped,true);assert.equal(host.providerCalls.at(-1)?.aborted,true);
 }finally{release.release();host.release();await pending?.catch(()=>{});await host.close();}
});


test('Round20 illegal terminal Cases reject page questions without source calls',async()=>{
 for(const options of [{outcome:'empty' as const},{semanticFailureMessage:datedWorkspaceRequest('Dinner for two in Tokyo')}]){
  const host=await startWorkspaceFixture({...options,questions:true});
  try{const first=await create(host),v=await settled(host,first.case.caseId);
   assert.ok(['NO_VERIFIED_RESULT','FAILED'].includes(v.case.phase));
   await assert.rejects(host.application.askRestaurantQuestion({userId,caseId:v.case.caseId,candidateId:v.restaurant.candidates[0]?.restaurant.id??'not-visible',requestId:'illegal-question',expectedVersion:v.case.taskVersion,question:'Is there a card requirement?'}),/displayed restaurant/);
   assert.equal(host.questionRequests.length,0);
  }finally{await host.close();}
 }
});

for (const kind of ["equivalent","area","model-failure","second-question","shortlist-wins","system-answer-first","conflict","invalid-successor"] as const) {
  test(`Round22 accepted question handover: ${kind}`,{timeout:25_000},async()=>{
    const entered=latch(),release=latch();
    const host=await startWorkspaceFixture({questions:true,semanticFailureMessage:"Fail pending question"});
    const append=host.application.store.appendMessage.bind(host.application.store);
    type Runtime=Host["application"]["runtime"];
    const runtime=(host.application as unknown as {runtime:Runtime}).runtime;
    const dispatch=runtime.dispatch.bind(runtime);
    let pending:Promise<unknown>|undefined;
    try{
      const initial=await create(host);
      let view=await settled(host,initial.case.caseId);
      const candidateId=view.restaurant.presentedCandidateIds![0]!;
      host.application.store.appendMessage=async input=>{
        if(input.requestId==="user:question-a"){entered.release();await release.promise;}
        return append(input);
      };
      pending=host.application.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId,question:"Card required?",requestId:"question-a",expectedVersion:view.case.taskVersion});
      await Promise.race([entered.promise,delay(5000).then(()=>{throw new Error("Question not admitted");})]);
      view=await host.application.getCase(userId,view.case.caseId);
      const acceptedVersion=view.case.taskVersion,q=view.restaurant.pageQuestion!;
      if(kind==="conflict"||kind==="invalid-successor"){
        const current=await runtime.snapshot(view.case.caseId);
        const event=kind==="conflict"
          ? {type:"SEMANTIC_CONFLICT_RECORDED" as const,conflict:{code:"CONTRADICTORY_PROPOSAL" as const,affectedFields:["area"],message:"Conflicting areas"}}
          : {type:"PAGE_QUESTION_REQUESTED" as const,question:{...q,requestId:"bad-q",candidateId:"unknown-outlet"}};
        const write=runtime.dispatch({id:"successor",taskId:current.id,event,occurredAt:host.clock.now().toISOString(),trace:{schemaVersion:"1",runId:current.runId,correlationId:"successor",actor:"USER"}},current.version);
        if(kind==="invalid-successor")await assert.rejects(write);
        else await write;
      } else if(kind==="second-question"){
        await host.application.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId,question:"Another card question?",requestId:"question-b",expectedVersion:acceptedVersion});
      }else{
        if(kind==="system-answer-first"){
          const current=await runtime.snapshot(view.case.caseId);
          await dispatch({id:"answer-first",taskId:current.id,event:{type:"PAGE_QUESTION_COMPLETED",requestId:q.requestId,readRunId:q.readRunId,result:{status:"ANSWERED",candidateId,answer:"Original answer",citations:[],checkedPages:[],sensitiveCategory:"NONE",confirmationRequired:false}},occurredAt:host.clock.now().toISOString(),trace:{schemaVersion:"1",runId:current.runId,correlationId:"answer-first",actor:"SYSTEM"}},current.version);
        }
        if(kind==="shortlist-wins"){
          let once=true;
          runtime.dispatch=async(envelope,version)=>{
            if(once&&envelope.event.type==="SEMANTIC_PROPOSAL_COMPILED"){
              once=false;
              await host.application.setShortlist({userId,caseId:view.case.caseId,candidateId,shortlisted:true,requestId:"save-winner",expectedVersion:acceptedVersion});
            }
            return dispatch(envelope,version);
          };
        }
        const editing=host.application.submitMessage({userId,conversationId:view.case.conversationId,requestId:"edit-b",expectedVersion:acceptedVersion,message:kind==="model-failure"?"Fail pending question":kind==="equivalent"?"Keep the same dinner conditions":"Change Tokyo to Osaka"});
        if(kind==="shortlist-wins") await assert.rejects(editing,StaleTaskVersionError);
        else await editing;
      }
      release.release();await pending;
      view=await settled(host,view.case.caseId);
      if(kind==="second-question")await settled(host,view.case.caseId);
      view=await host.application.getCase(userId,view.case.caseId);
      const events=await runtime.listEvents(view.case.caseId);
      const completions=events.filter(e=>e.event.type==="PAGE_QUESTION_COMPLETED"&&e.event.requestId===q.requestId);
      assert.equal(completions.length,1);
      const history=view.restaurant.questionHistory.find(item=>item.requestId===q.requestId)!;
      assert.ok(history,"accepted question retained in event projection");
      const answered=["system-answer-first","shortlist-wins","invalid-successor"].includes(kind);
      assert.equal(history.result!.status,answered?"ANSWERED":"UNVERIFIED");
      if(!answered){assert.equal(history.result!.status,"UNVERIFIED");if(history.result!.status==="UNVERIFIED")assert.equal(history.result!.reason,"CANCELLED");}
      if(kind==="shortlist-wins")assert.ok(view.restaurant.shortlistCandidateIds?.includes(candidateId));
      if(kind==="second-question"){
        assert.equal(view.restaurant.questionHistory.length,2);
        assert.equal(view.restaurant.questionHistory[0]!.result!.status,"ANSWERED");
        const admitted=events.find(e=>e.event.type==="PAGE_QUESTION_REQUESTED"&&e.event.question.requestId==="question-b")!;
        assert.ok(events.indexOf(completions[0]!)<events.indexOf(admitted),"first settlement precedes second admission");
        const retried=await host.application.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId,question:"Another card question?",requestId:"question-b",expectedVersion:acceptedVersion});
        assert.equal(retried.restaurant.questionHistory.length,2);
      }
      if(kind==="model-failure")assert.equal(view.case.phase,"FAILED");
      assert.equal(view.restaurant.pageQuestion?.result===undefined && !!view.restaurant.pageQuestion,false,"no workerless pending question");
    }finally{release.release();await pending?.catch(()=>{});runtime.dispatch=dispatch;host.application.store.appendMessage=append;await host.close();}
  });
}

for(const boundary of ["before-handle-registration","non-replacing-edit"] as const)test(`Round22 accepted question ownership: ${boundary}`,{timeout:25_000},async()=>{
 const host=await startWorkspaceFixture({questions:true}),accepted=latch(),releaseFirst=latch(),secondPrepared=latch(),releaseSecond=latch();
 const app=host.application;
 const privateApp=app as unknown as {runtime:Host["application"]["runtime"];agentLoop:{run(...args:unknown[]):Promise<unknown>};interpreter:import('./restaurant-message-handler.js').RestaurantSemanticInterpreterPort};
 const runtime=privateApp.runtime,dispatch=runtime.dispatch.bind(runtime),loop=privateApp.agentLoop,run=loop.run.bind(loop),append=app.store.appendMessage.bind(app.store),interpret=privateApp.interpreter.interpret.bind(privateApp.interpreter);
 let first:Promise<unknown>|undefined,second:Promise<unknown>|undefined;
 try{
  const initial=await create(host),view=await settled(host,initial.case.caseId),candidateId=view.restaurant.presentedCandidateIds![0]!;
  let loopRuns=0;loop.run=async(...args)=>{loopRuns++;return run(...args);};
  runtime.dispatch=async(envelope,version)=>{const result=await dispatch(envelope,version);if(boundary==="before-handle-registration"&&envelope.event.type==="PAGE_QUESTION_REQUESTED"&&envelope.event.question.requestId==="early-question"){accepted.release();await releaseFirst.promise;}return result;};
  app.store.appendMessage=async input=>{
   if(boundary==="non-replacing-edit"&&input.requestId==="user:early-question"){accepted.release();await releaseFirst.promise;}
   if(input.requestId==="user:following-question"){secondPrepared.release();await releaseSecond.promise;}
   return append(input);
  };
  first=app.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId,question:"Card required?",requestId:"early-question",expectedVersion:view.case.taskVersion});await accepted.promise;
  const current=await app.getCase(userId,view.case.caseId);
  if(boundary==="before-handle-registration"){
   second=app.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId,question:"Another card question?",requestId:"following-question",expectedVersion:current.case.taskVersion});await secondPrepared.promise;
   releaseFirst.release();await first;
  }else{
   privateApp.interpreter.interpret=async()=>({status:"PROPOSED",proposal:{schemaVersion:"4",facts:[]},attempts:[]});
   await app.submitMessage({userId,conversationId:view.case.conversationId,requestId:"no-op",expectedVersion:current.case.taskVersion,message:"Keep this unchanged"});
  }
  assert.equal(loopRuns,0,"a superseded or non-replacing request cannot start the accepted question's worker");
  assert.equal(host.questionRequests.length,0);
  releaseFirst.release();releaseSecond.release();await Promise.all([first,second]);
  const done=await settled(host,view.case.caseId);assert.equal(loopRuns,1);assert.equal(done.restaurant.pageQuestion?.result?.status,"ANSWERED");
  const events=await runtime.listEvents(view.case.caseId),completions=events.filter(e=>e.event.type==="PAGE_QUESTION_COMPLETED"&&e.event.requestId==="early-question");assert.equal(completions.length,1);
  assert.equal(done.restaurant.questionHistory.length,boundary==="before-handle-registration"?2:1);
  if(boundary==="before-handle-registration")assert.equal(completions[0]!.event.type==="PAGE_QUESTION_COMPLETED"&&completions[0]!.event.result.status==="UNVERIFIED"&&completions[0]!.event.result.reason,"CANCELLED");
 }finally{releaseFirst.release();releaseSecond.release();await Promise.allSettled([first,second].filter(Boolean));runtime.dispatch=dispatch;loop.run=run;privateApp.interpreter.interpret=interpret;app.store.appendMessage=append;await host.close();}
});

test('Round22 accepted successor keeps preparation while the prior question finishes',{timeout:25_000},async()=>{
 const started=latch(),atMessage=latch(),release=latch();
 const host=await startWorkspaceFixture({questions:{beforeAnswer:async(_input,signal)=>{started.release();if(!signal.aborted)await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));}}});
 const append=host.application.store.appendMessage.bind(host.application.store);let editing:Promise<unknown>|undefined;
 try{
  const first=await create(host),view=await settled(host,first.case.caseId);
  await host.application.askRestaurantQuestion({userId,caseId:view.case.caseId,candidateId:view.restaurant.presentedCandidateIds![0]!,question:'Card required?',requestId:'active-question',expectedVersion:view.case.taskVersion});await started.promise;
  const active=await host.application.getCase(userId,view.case.caseId);
  host.application.store.appendMessage=async input=>{if(input.requestId==='user:gap-edit'){atMessage.release();await release.promise;}return append(input);};
  editing=host.application.submitMessage({userId,conversationId:view.case.conversationId,requestId:'gap-edit',expectedVersion:active.case.taskVersion,message:'Change Tokyo to Osaka'});await atMessage.promise;
  const during=await host.application.getCase(userId,view.case.caseId);assert.equal(during.case.phase,'UNDERSTANDING','committed successor must not look like an interrupted process before handle registration');
  release.release();await editing;assert.equal((await settled(host,view.case.caseId)).case.phase,'PRESENT_RESULTS');
 }finally{release.release();await editing?.catch(()=>{});host.application.store.appendMessage=append;await host.close();}
});

for(const boundary of ['message','worker-cleanup'] as const)for(const operation of ['stop','edit'] as const)test(`Round25 R1 committed successor ${operation} across ${boundary}`,{timeout:30_000},async()=>{
 const started=latch(),parked=latch(),release=latch();
 const host=await startWorkspaceFixture({questions:{beforeAnswer:async(_q,signal)=>{started.release();if(!signal.aborted)await new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}));}}});
 const app=host.application,append=app.store.appendMessage.bind(app.store);let editing:Promise<unknown>|undefined;
 let off=()=>{};
 try{
  const initial=await create(host),ready=await settled(host,initial.case.caseId),id=ready.case.caseId;
  await app.askRestaurantQuestion({userId,caseId:id,candidateId:ready.restaurant.presentedCandidateIds![0]!,question:'Card required?',requestId:'round25-q',expectedVersion:ready.case.taskVersion});await started.promise;
  const old=await app.getCase(userId,id),beforeSearch=host.searches.length,beforeCheck=host.providerCalls.length;
  if(boundary==='message')app.store.appendMessage=async input=>{if(input.requestId==='user:round25-successor'){parked.release();await release.promise;}return append(input);};
  else off=app.subscribeReadFinished(async()=>{parked.release();await release.promise;});
  editing=app.submitMessage({userId,conversationId:ready.case.conversationId,requestId:'round25-successor',expectedVersion:old.case.taskVersion,message:'Change Tokyo to Osaka'});
  await parked.promise;
  const committed=await app.getCase(userId,id);assert.notEqual(committed.restaurant.sourceReadContext!.handleId,old.restaurant.sourceReadContext!.handleId,'publish the committed successor before any asynchronous cleanup/write');
  await assert.rejects(app.cancelCase(userId,id,{readRunId:old.restaurant.sourceReadContext!.runId,expectedVersion:old.case.taskVersion,handleId:old.restaurant.sourceReadContext!.handleId!}),StaleTaskVersionError);
  if(operation==='stop'){
   const stopped=await app.cancelCase(userId,id,{readRunId:committed.restaurant.sourceReadContext!.runId,expectedVersion:committed.case.taskVersion,handleId:committed.restaurant.sourceReadContext!.handleId!});assert.equal(stopped.case.stopped,true);
  } else {
   const newerCommit=latch();app.store.appendMessage=async input=>{if(input.requestId==='user:round25-newer')newerCommit.release();return append(input);};
   const newer=app.submitMessage({userId,conversationId:ready.case.conversationId,requestId:'round25-newer',expectedVersion:committed.case.taskVersion,message:'Change 2 guests to 7'});
   await Promise.race([newerCommit.promise,newer.then(()=>{throw new Error('Newer edit missed commit boundary');})]);off();release.release();assert.equal((await newer).restaurant.intentDraft?.partySize,7);
  }
  off();release.release();await editing;const final=await settled(host,id);
  if(operation==='stop'){assert.equal(final.case.stopped,true);assert.equal(host.searches.length,beforeSearch);assert.equal(host.providerCalls.length,beforeCheck);}
  else assert.equal(final.restaurant.intentDraft?.partySize,7,'the late older continuation cannot reclaim the read');
 }finally{off();release.release();await editing?.catch(()=>{});app.store.appendMessage=append;await host.close();}
});

test('Round26 R1 cancelled question worker storage fault cannot fail committed successor read',{timeout:25_000},async()=>{
 const {AsyncLocalStorage}=await import('node:async_hooks');
 const started=latch(),gate=latch(),owned=new AsyncLocalStorage<boolean>();
 let markQuestion=false,questionSignal:AbortSignal|undefined,failedOnce=false;
 const host=await startWorkspaceFixture({questions:{beforeAnswer:async(_input,signal)=>{
  questionSignal=signal;started.release();
  if(!signal.aborted)await Promise.race([gate.promise,new Promise<void>(resolve=>signal.addEventListener('abort',()=>resolve(),{once:true}))]);
 }}});
 const app=host.application,privateApp=app as unknown as {agentLoop:{run:(...args:unknown[])=>Promise<unknown>};runtime:Host['application']['runtime']};
 const run=privateApp.agentLoop.run.bind(privateApp.agentLoop),snap=privateApp.runtime.snapshot.bind(privateApp.runtime);
 try{
  const initial=await create(host),ready=await settled(host,initial.case.caseId),id=ready.case.caseId;
  const searchBefore=host.searches.length,slotBefore=host.providerCalls.length;
  privateApp.agentLoop.run=(...args)=>{if(!markQuestion)return run(...args);markQuestion=false;return owned.run(true,()=>run(...args));};
  privateApp.runtime.snapshot=async(...args)=>{
   if(owned.getStore()&&questionSignal?.aborted&&!failedOnce){failedOnce=true;throw new Error('Fixture: cancelled question storage read failed');}
   return snap(...args);
  };
  markQuestion=true;
  await app.askRestaurantQuestion({userId,caseId:id,candidateId:ready.restaurant.presentedCandidateIds![0]!,question:'Card required?',requestId:'r26-question-before-edit',expectedVersion:ready.case.taskVersion});
  await started.promise;
  const active=await app.getCase(userId,id);
  await app.submitMessage({userId,conversationId:ready.case.conversationId,requestId:'r26-change-to-osaka',expectedVersion:active.case.taskVersion,message:'Change Tokyo to Osaka'});
  const final=await settled(host,id);
  assert.equal(failedOnce,true);
  assert.equal(final.case.phase,'PRESENT_RESULTS');
  assert.equal(final.restaurant.intentDraft?.area?.query,'Osaka');
  assert.equal(host.searches.length-searchBefore,1);
  assert.ok(host.providerCalls.length-slotBefore>=1);
  const events=(await privateApp.runtime.listEvents(id)).slice(active.case.taskVersion);
  assert.equal(events.some(row=>row.event.type==='AGENT_LOOP_TERMINATED'&&row.event.termination==='EXECUTION_FAILURE'),false);
 }finally{gate.release();privateApp.agentLoop.run=run;privateApp.runtime.snapshot=snap;await host.close();}
});

test("Phase 3e: failed search only restarts on explicit retry and preserves the draft", {timeout:30_000}, async () => {
  let fail = true;
  const host = await startWorkspaceFixture({
    beforeAgentDecision: () => { if (fail) throw new ModelGatewayError("Fixture transport failure", "NETWORK", true); },
    semanticProposal: message => /^(谢谢|thanks|ok|算了|再试一次|try again)$/.test(message) ? {schemaVersion:"4",facts:[]} : undefined,
  });
  try {
    for (const [index, retry] of ["再试一次", "try again", "button"].entries()) {
      fail = true;
      await host.application.store.upsertUser({id:userId,displayName:"Fixture"},host.clock.now().toISOString());
      const initial = await host.application.createCase(userId,datedWorkspaceRequest("Dinner for two in Tokyo"),"retry-initial-"+index);
      let view = await settled(host, initial.case.caseId);
      assert.equal(view.restaurant.readStatus.kind, "OTHER_FAILURE");
      assert.equal(view.restaurant.readStatus.canRetry, true);
      const draft = view.restaurant.intentDraft;
      const providerCalls = host.providerCalls.length, searches = host.searches.length, modelCalls = host.requests.length;
      const send = (message: string) => host.application.submitMessage({
        userId, conversationId:view.case.conversationId, expectedVersion:view.case.taskVersion, requestId:message, message,
      });
      for (const message of ["谢谢", "thanks", "ok", "算了"]) {
        await send(message);
        view = await settled(host, view.case.caseId);
        assert.equal(view.case.phase, "FAILED", message);
        assert.equal(host.providerCalls.length, providerCalls, message);
        assert.equal(host.searches.length, searches, message);
        assert.equal(host.requests.length, modelCalls, message);
      }
      fail = false;
      if (retry === "button") {
        await host.application.refreshAvailability({userId,caseId:view.case.caseId,requestId:"explicit-retry",expectedVersion:view.case.taskVersion});
      } else await send(retry);
      const recovered = await settled(host, view.case.caseId);
      assert.equal(recovered.case.phase, "PRESENT_RESULTS");
      assert.deepEqual(recovered.restaurant.intentDraft, draft);
      assert.ok(host.providerCalls.length > providerCalls);
      assert.equal(host.searches.length, searches + 1);
    }
  } finally { await host.close(); }
});

test("Phase 3e: first card accounting occurs in the progressive Case update", {timeout:20_000}, async t => {
  const firstCard = PilotReadQuota.prototype.markFirstCard;
  const marks: string[] = [];
  const host = await startWorkspaceFixture();
  try {
    const marking = t.mock.method(PilotReadQuota.prototype,"markFirstCard",function(this: PilotReadQuota, taskId: string) {
      marks.push(taskId);
      return firstCard.call(this,taskId);
    });
    try {
      const quota = new PilotReadQuota({} as ConstructorParameters<typeof PilotReadQuota>[0], () => host.clock.now());
      // Observe the real update path without adding an unrelated Pilot login or admission fixture.
      quota.run = async (_uid, _task, _request, _stage, work) => work();
      Object.assign(host.application,{readQuota:quota});
      let sawReady = false;
      const checks: Array<{ready:string[];marks:number}> = [];
      const unsubscribe = host.application.subscribeCaseUpdates(view => {
        if (view.case.phase === "SEARCHING" && view.restaurant.readyCandidateIds.length > 0) {
          sawReady = true;
          checks.push({ready:view.restaurant.readyCandidateIds,marks:marks.length});
        }
      });
      const initial = await create(host);
      await settled(host,initial.case.caseId);
      unsubscribe();
      assert.ok(sawReady);
      assert.ok(checks[0]!.marks > 0, "record first card before the first ready projection is published");
    } finally { marking.mock.restore(); }
  } finally { await host.close(); }
});


test("Phase 3e closeout: a FAILED case with all source attempts failed can retry from the button or text", { timeout: 25_000 }, async () => {
  let failAfterChecks = Infinity;
  const host: Host = await startWorkspaceFixture({
    outcome: "all-sources-failed",
    unreadPageOnSourceFailure: true,
    beforeAgentDecision: () => {
      if (host.providerCalls.length >= failAfterChecks) throw new ModelGatewayError("Fixture decision failure", "NETWORK", true);
    },
    semanticProposal: message => message === "再试一次" ? { schemaVersion: "4", facts: [] } : undefined,
  });
  try {
    await host.application.store.upsertUser({ id: userId, displayName: "Fixture" }, host.clock.now().toISOString());
    const failed = [];
    for (const method of ["button", "text"] as const) {
      failAfterChecks = host.providerCalls.length + 3;
      const initial = await host.application.createCase(userId, datedWorkspaceRequest("Dinner for two in Tokyo"), "all-failed-" + method);
      const view = await settled(host, initial.case.caseId);
      assert.equal(view.case.phase, "FAILED");
      assert.equal(view.restaurant.readStatus.kind, "ALL_SOURCES_FAILED");
      failed.push({ method, view });
    }
    failAfterChecks = Infinity;
    host.recoverSources();
    for (const { method, view } of failed) {
      assert.equal(view.restaurant.readStatus.canRetry, true, method);
      const input = { userId, expectedVersion: view.case.taskVersion, requestId: "retry-all-failed-" + method };
      const searches = host.searches.length;
      if (method === "button") {
        await host.application.refreshAvailability({ ...input, caseId: view.case.caseId });
      } else {
        await host.application.submitMessage({ ...input, conversationId: view.case.conversationId, message: "再试一次" });
      }
      const recovered = await settled(host, view.case.caseId);
      assert.equal(recovered.case.phase, "PRESENT_RESULTS", method);
      assert.deepEqual(recovered.restaurant.intentDraft, view.restaurant.intentDraft);
      assert.equal(host.searches.length, searches + 1);
    }
  } finally {
    await host.close();
  }
});


async function readReceipt(host: Host, caseId: string, stage: "SEARCH" | "EDIT" | "REFRESH") {
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
    const rows = await host.database.query<{
      failure_code: string | null;
      props: { phaseMs: Record<string,number>; firstCardMs?: number; batchPresentedMs?: number };
    }>("SELECT failure_code, props FROM pilot_analytics_events WHERE case_id=$1 AND stage=$2 AND event_type='READ_FINISHED'", [caseId,stage]);
    if (rows.rows.length) return rows.rows[0]!;
    await delay(10);
  }
  throw new Error("No persisted " + stage + " READ_FINISHED receipt");
}

const editFive = "Change 2 guests to 5";
function sendEdit(host: Host, view: Awaited<ReturnType<typeof settled>>, message: string, requestId: string) {
  return host.application.submitMessage({
    userId, conversationId:view.case.conversationId, expectedVersion:view.case.taskVersion, message, requestId,
  });
}

test("3e-1.1 a failed semantic edit asks for the change again without starting another paid read", {timeout:20_000}, async () => {
  let failEdit = true;
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10},beforeSemantic:async message => {
    if (message === editFive && failEdit) throw new ModelGatewayError("Fixture failed interpretation","NETWORK",false);
  }});
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    await readReceipt(host,original.case.caseId,"SEARCH");
    assert.equal(original.case.phase,"PRESENT_RESULTS");
    assert.equal(original.restaurant.intentDraft?.partySize,2);
    const failed = await sendEdit(host,original,editFive,"failed-edit-five");
    assert.equal(failed.restaurant.readStatus.kind,"MODEL_FAILURE");
    assert.equal(failed.restaurant.intentDraft?.partySize,2);
    const usage = async () => ({
      models:host.requests.length, searches:host.searches.length, providers:host.providerCalls.length,
      admitted:(await host.database.query<{count:number}>("SELECT count(*)::int AS count FROM pilot_read_requests WHERE uid=$1",[userId])).rows[0]!.count,
    });
    const before = await usage();
    const retry = await sendEdit(host,failed,"再试一次","retry-failed-edit-five");
    const stillFailed = await settled(host,retry.case.caseId);
    assert.deepEqual(await usage(),before);
    assert.equal(stillFailed.restaurant.readStatus.kind,"MODEL_FAILURE");
    const priorMessageIds = new Set(failed.conversation.messages.map(message => message.id));
    const reply = stillFailed.conversation.messages.find(message => message.role === "ASSISTANT" && !priorMessageIds.has(message.id));
    assert.match(reply?.content ?? "", /send.*change again/i);
    failEdit = false;
    await sendEdit(host,stillFailed,editFive,"resubmit-edit-five");
    const revised = await settled(host,original.case.caseId);
    assert.equal(revised.case.phase,"PRESENT_RESULTS");
    assert.equal(revised.restaurant.intentDraft?.partySize,5);
    const checks = host.providerCalls.slice(before.providers);
    assert.ok(checks.length);
    assert.ok(checks.every(check=>check.partySize===5));
  } finally { await host.close(); }
});

test("3e-1.1 an empty patch cannot cover a persisted semantic failure", {timeout:20_000}, async () => {
  const acknowledgement = "嗯，知道了";
  let failEdit = true;
  const host = await startWorkspaceFixture({
    beforeSemantic: async message => {
      if (message === editFive && failEdit) throw new ModelGatewayError("Fixture failed interpretation","NETWORK",false);
    },
    semanticProposal: message => message === acknowledgement ? {schemaVersion:"4",facts:[]} : undefined,
  });
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    assert.equal(original.restaurant.intentDraft?.partySize,2);
    assert.equal(original.restaurant.presentedCandidateIds?.length,3);
    const failed = await sendEdit(host,original,editFive,"failed-edit-empty-patch");
    assert.equal(failed.restaurant.readStatus.kind,"MODEL_FAILURE");

    const emptyPatch = await sendEdit(host,failed,acknowledgement,"commit-empty-acknowledgement");
    assert.equal(emptyPatch.case.phase,"FAILED");
    assert.ok(emptyPatch.case.taskVersion > failed.case.taskVersion,"the fixture must persist an empty patch");
    const calls = () => [host.requests.length,host.searches.length,host.providerCalls.length];
    const afterEmptyPatch = calls();
    const retried = await sendEdit(host,emptyPatch,"再试一次","retry-after-empty-patch");
    const reopened = await host.application.getCase(userId,original.case.caseId);
    for (const view of [emptyPatch,retried,reopened]) {
      assert.equal(view.case.phase,"FAILED");
      assert.equal(view.restaurant.readStatus.kind,"MODEL_FAILURE");
      assert.equal(view.restaurant.readStatus.canRetry,false);
      assert.deepEqual(view.restaurant.readyCandidateIds,[]);
      assert.deepEqual(view.restaurant.presentedCandidateIds ?? [],[]);
    }
    assert.deepEqual(calls(),afterEmptyPatch);

    failEdit = false;
    await sendEdit(host,reopened,editFive,"recover-after-empty-patch");
    const recovered = await settled(host,original.case.caseId);
    assert.equal(recovered.restaurant.readStatus.kind,"RESULTS");
    assert.equal(recovered.restaurant.intentDraft?.partySize,5);
    assert.ok(recovered.restaurant.presentedCandidateIds?.length);
    const fresh = host.providerCalls.slice(afterEmptyPatch[2]);
    assert.ok(fresh.length);
    assert.ok(fresh.every(check=>check.partySize===5));
  } finally { await host.close(); }
});

test("3e-1.1 a semantic failure with retained old cards records no EDIT presentation timings", {timeout:20_000}, async () => {
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10},semanticFailureMessage:editFive});
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    await readReceipt(host,original.case.caseId,"SEARCH");
    assert.ok(original.restaurant.readyCandidateIds.length);
    const failed = await sendEdit(host,original,editFive,"edit-no-new-cards");
    assert.equal(failed.restaurant.readStatus.kind,"MODEL_FAILURE");
    const {props} = await readReceipt(host,original.case.caseId,"EDIT");
    assert.equal(props.firstCardMs,undefined);
    assert.equal(props.batchPresentedMs,undefined);
  } finally { await host.close(); }
});

test("3e-1.1 EDIT first card and batch timings include interpretation and belong to the revised visit", {timeout:20_000}, async () => {
  const understandingMs = 100;
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10},beforeSemantic:async message => {
    if (message === editFive) await delay(understandingMs);
  }});
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    await readReceipt(host,original.case.caseId,"SEARCH");
    assert.ok(original.restaurant.readyCandidateIds.length);
    await sendEdit(host,original,editFive,"edit-gets-new-cards");
    const revised = await settled(host,original.case.caseId);
    assert.equal(revised.case.phase,"PRESENT_RESULTS");
    assert.equal(revised.restaurant.intentDraft?.partySize,5);
    const {props} = await readReceipt(host,original.case.caseId,"EDIT");
    assert.ok(typeof props.firstCardMs === "number" && props.firstCardMs >= understandingMs - 10, JSON.stringify(props));
    assert.ok(typeof props.batchPresentedMs === "number" && props.batchPresentedMs >= props.firstCardMs, JSON.stringify(props));
  } finally { await host.close(); }
});

test("3e-1.1 REFRESH READ_FINISHED starts in CHECKING", {timeout:20_000}, async () => {
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10}});
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    await readReceipt(host,original.case.caseId,"SEARCH");
    const prior = host.providerCalls.length;
    await host.application.refreshAvailability({userId,caseId:original.case.caseId,expectedVersion:original.case.taskVersion,requestId:"phase-refresh"});
    await settled(host,original.case.caseId);
    assert.ok(host.providerCalls.length > prior);
    const {props} = await readReceipt(host,original.case.caseId,"REFRESH");
    assert.equal(props.phaseMs.UNDERSTANDING,undefined);
    assert.ok(typeof props.phaseMs.CHECKING === "number",JSON.stringify(props.phaseMs));
  } finally { await host.close(); }
});

test("3e-1.1 a returned semantic failure writes the exact READ_FINISHED failure code", {timeout:20_000}, async () => {
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10},semanticFailureMessage:editFive});
  try {
    const created = await create(host);
    const original = await settled(host,created.case.caseId);
    await readReceipt(host,original.case.caseId,"SEARCH");
    const failed = await sendEdit(host,original,editFive,"edit-failure-receipt");
    assert.equal(failed.case.phase,"FAILED");
    assert.equal(failed.restaurant.readStatus.kind,"MODEL_FAILURE");
    const row = await readReceipt(host,original.case.caseId,"EDIT");
    assert.equal(row.failure_code,"SEMANTIC_INTERPRETATION_FAILED");
  } finally { await host.close(); }
});

test("3e-dev-09 refusals preserve an existing dinner and leave a new case idle", {timeout:20_000}, async t => {
  const refusals = new Map<string, typeof japanScopeDevelopment.refusals[number][2]>(
    japanScopeDevelopment.refusals.map(([,message,reason])=>[message,reason]));
  const outside = japanScopeDevelopment.refusals.find(([id])=>id === japanScopeDevelopment.accountForExistingResults)![1];
  const host = await startWorkspaceFixture({
    semanticProposal: message => {
      const reason = refusals.get(message);
      return reason ? {schemaVersion:"5",scope:"OUT_OF_SCOPE",scopeReason:reason,facts:[]} : undefined;
    },
  });
  try {
    const created = await create(host);
    const before = await settled(host,created.case.caseId);
    assert.equal(before.case.phase,"PRESENT_RESULTS");
    const {agentLoop} = host.application as unknown as {agentLoop:import("./restaurant-agent-loop.js").RestaurantAgentLoopCoordinator};
    const runs = t.mock.method(agentLoop,"run");
    const calls = () => ({
      loop:runs.mock.callCount(),
      agent:host.requests.filter(request=>request.purpose!=="restaurant_semantic_interpret").length,
      search:host.searches.length, sources:host.providerCalls.length,
    });
    const usage = calls();
    const rejected = await sendEdit(host,before,outside,"scope-edit");
    assert.equal(rejected.restaurant.scopeNotice?.reason,"UNSUPPORTED_ACTION");
    assert.equal(rejected.case.phase,"PRESENT_RESULTS");
    assert.deepEqual(rejected.restaurant.intentDraft,before.restaurant.intentDraft);
    assert.deepEqual(rejected.restaurant.presentedCandidateIds,before.restaurant.presentedCandidateIds);
    for (const [id,message,reason] of japanScopeDevelopment.refusals) {
      const empty = await host.application.createCase(userId,message,"scope-"+id);
      assert.equal(empty.case.phase,"OUT_OF_SCOPE",id);
      assert.equal(empty.restaurant.progress.active,false,id);
      assert.equal(empty.restaurant.scopeNotice?.reason,reason,id);
    }
    assert.deepEqual(calls(),usage);
    await sendEdit(host,rejected,editFive,"scope-edit-recovered");
    const recovered = await settled(host,before.case.caseId);
    assert.equal(recovered.restaurant.scopeNotice,undefined);
    assert.equal(recovered.restaurant.intentDraft?.partySize,5);
  } finally { await host.close(); }
});


for (const outcome of ["outside-japan", "unresolved-location", "empty"] as const) test(`Patch A assistant explains a no-result read for ${outcome}`, {timeout:20_000}, async () => {
  const host = await startWorkspaceFixture({outcome});
  try {
    const created = await create(host);
    const view = await settled(host, created.case.caseId);
    assert.equal(view.case.phase, "NO_VERIFIED_RESULT");
    const message = view.conversation.messages.findLast(row => row.role === "ASSISTANT")?.content ?? "";
    assert.doesNotMatch(message, /bounded read-only investigation|all restaurants are (?:fully booked|unavailable)/i);
    if (outcome === "outside-japan") {
      assert.equal(view.restaurant.readStatus.emptyReason, "OUTSIDE_JAPAN");
      assert.match(message, /That location appears to be outside Japan/);
      assert.match(message, /try a neighborhood, station, or city in Japan/);
      assert.equal(host.searches.length, 1);
    } else if (outcome === "unresolved-location") {
      assert.equal(view.restaurant.readStatus.emptyReason, "LOCATION_UNRESOLVED");
      assert.match(message, /couldn't verify the location/);
      assert.equal(host.searches.length, 1);
    } else {
      assert.equal(view.restaurant.readStatus.emptyReason, undefined);
      assert.match(message, /couldn't confirm a restaurant matching all of your criteria this time/);
      assert.match(message, /Other places nearby may still have availability/);
    }
  } finally { await host.close(); }
});

for (const [code, name, expected] of [
  ["BROWSER_RUNTIME_UNAVAILABLE", "InternalFixtureError", "BROWSER_RUNTIME_UNAVAILABLE"],
  ["SECRET_CANARY_64", "SECRET_CANARY_CLASS", "AGENT_LOOP_EXECUTION_FAILURE"],
  ["Bearer secret-canary", "Unsafe name https://example.test/", "AGENT_LOOP_EXECUTION_FAILURE"],
] as const) test("Patch B unexpected runtime diagnostics record only a safe reason " + expected, async () => {
  const logs: unknown[] = [];
  const host = await startWorkspaceFixture({pilot:{dailyReadLimit:10,readLog:event=>logs.push(event)},redactProviderErrors:true});
  const app = host.application as unknown as { agentLoop: {run:(...args:unknown[])=>Promise<unknown>}; runtime:Host["application"]["runtime"] };
  const run = app.agentLoop.run.bind(app.agentLoop);
  app.agentLoop.run = async () => { throw Object.assign(new Error("https://example.test/?auth=secret-canary"), {code,name}); };
  try {
    const view = await create(host);
    const final = await settled(host,view.case.caseId);
    assert.equal(final.case.phase,"FAILED");
    const events = await app.runtime.listEvents(view.case.caseId);
    const event = events.findLast(row => row.event.type === "AGENT_LOOP_TERMINATED")?.event;
    assert.equal(event?.type === "AGENT_LOOP_TERMINATED" && event.reasonCode,expected);
    assert.equal(event?.type === "AGENT_LOOP_TERMINATED" && event.reason, "The read service could not complete this investigation");
    assert.ok(logs.some(row => (row as {reasonCode?:string}).reasonCode === expected));
    assert.doesNotMatch(JSON.stringify({events,logs,activities:final.activities}), /SECRET_CANARY|secret-canary|example\.test\/\?auth/);
  } finally { app.agentLoop.run = run; await host.close(); }
});
