import assert from "node:assert/strict";
import { test } from "node:test";
import type { Page } from "playwright-core";
import type { RestaurantCaseView } from "../../application/agent-workspace.js";
import type { RestaurantSemanticProposal } from "../../domains/restaurant/semantic-proposal.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";
import {
  createFixtureBrowser, createOriginWorkspaceContext, signInWorkspaceFixture,
  captureWorkspaceScreenshot, waitForWorkspaceCards,
} from "./workspace-browser-fixture.js";

const browser = createFixtureBrowser({headless:true,args:["--disable-background-networking"]});
const date = "2026-11-02";
const firstMessage = datedWorkspaceRequest("Find sushi in Tokyo for two at 19:00, preferably quiet");
const changeTime = "Actually 19:30 instead";
const proposal = (message:string):RestaurantSemanticProposal|undefined => {
  if (message === changeTime) return {schemaVersion:"4",facts:[
    {field:"TIME_WINDOW",operation:"CORRECT",value:{kind:"TIME_WINDOW",earliest:"19:30",latest:"19:30",raw:"19:30"}},
  ]};
  if (message !== firstMessage) return undefined;
  return {schemaVersion:"4",facts:[
    {field:"TARGET",operation:"ASSERT",value:{kind:"TARGET",goal:"AVAILABILITY",query:"sushi in Tokyo",selectionScope:"OPEN_ENDED",goalBasis:{type:"BOOKING_WORDING",reason:"Fixture",quotes:[message]}}},
    {field:"AREA",operation:"ASSERT",value:{kind:"AREA",query:"Tokyo"}},
    {field:"DATE",operation:"ASSERT",value:{kind:"DATE",value:date,raw:date}},
    {field:"TIME_WINDOW",operation:"ASSERT",value:{kind:"TIME_WINDOW",earliest:"19:00",latest:"19:00",raw:"19:00"}},
    {field:"PARTY_SIZE",operation:"ASSERT",value:{kind:"PARTY_SIZE",value:2,source:"EXPLICIT"}},
    {field:"CRITERION",operation:"ASSERT",value:{kind:"CRITERION",text:"quiet",polarity:"POSITIVE",strength:"SOFT"}},
  ]};
};
type Host=Awaited<ReturnType<typeof startWorkspaceFixture>>;
async function view(page:Page,caseId:string):Promise<RestaurantCaseView>{
  const response=await page.request.get("/api/cases/"+encodeURIComponent(caseId));
  assert.equal(response.status(),200);
  return (await response.json()).view;
}
async function until<T>(read:()=>Promise<T>,condition:(v:T)=>boolean):Promise<T>{
  const deadline=Date.now()+10_000;
  for(;;){
    const value=await read();
    if(condition(value))return value;
    assert.ok(Date.now()<deadline,"expected state was not reached: "+JSON.stringify(value).slice(0,400));
    await new Promise(resolve=>setTimeout(resolve,50));
  }
}
async function clickPost(page:Page,path:string,click:()=>Promise<void>){
  const response=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname.endsWith(path));
  await click();
  const r=await response;
  assert.ok(r.ok(),path+" returned "+r.status());
  return r.request().postDataJSON();
}
async function start(page:Page,host:Host){
  await signInWorkspaceFixture(page,host);
  const response=page.waitForResponse(r=>r.request().method()==="POST"&&new URL(r.url()).pathname==="/api/cases");
  await page.locator("#message").fill(firstMessage);
  await page.locator("#send").click();
  const r=await response;
  assert.ok(r.ok());
  return ((await r.json()).view as RestaurantCaseView).case.caseId;
}
const cardID=async(page:Page)=>(await page.locator("#candidate-card").getAttribute("data-candidate-id"))!;
const capture=(page:Page,name:string)=>captureWorkspaceScreenshot(page,process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT,name);
function diagnostics(page:Page){
  const errors:string[]=[];let departures=0;
  page.on("pageerror",e=>errors.push("pageerror: "+e.message));
  page.on("console",m=>{if(m.type()==="error"&&!m.text().includes("401 (Unauthorized)"))errors.push("console: "+m.text());});
  page.on("response",r=>{if(r.status()>=500)errors.push("HTTP "+r.status()+" "+new URL(r.url()).pathname);});
  page.on("request",r=>{if(r.method()==="POST"&&r.url().endsWith("/booking-departures"))departures++;});
  return ()=>{assert.deepEqual(errors,[]);assert.equal(departures,0);};
}
async function settled(page:Page,id:string){
  return until(()=>view(page,id),v=>!v.restaurant.progress.active);
}
async function more(page:Page,batchSize:number){
  for(let i=0;i<batchSize;i++)await page.locator("#next").click();
  await page.locator("#find-more").waitFor();
  await clickPost(page,"/another-batch",()=>page.locator("#find-more").click());
}
async function chips(page:Page,party:number,time:string){
  for(const label of ["Tokyo","Mon, Nov 2",party+" guests",time,"quiet"]){
    await page.locator("#request-conditions").getByRole("button",{name:label,exact:true}).waitFor();
  }
}
function contract(v:RestaurantCaseView,party:number,time:string,now?:number){
  const r=v.restaurant,d=r.intentDraft!;
  assert.equal(d.area?.query,"Tokyo");assert.equal(d.date,date);assert.equal(d.partySize,party);
  assert.deepEqual(d.timeWindow,{earliest:time,latest:time});assert.equal(d.target?.query,"sushi in Tokyo");
  assert.deepEqual(d.criteria,[{text:"quiet",polarity:"POSITIVE",strength:"SOFT"}]);
  for(const id of r.presentedCandidateIds??[]){
    const offers=r.availability[id]??[];
    assert.ok(offers.length,id+" should have an offer");
    for(const offer of offers){
      assert.equal(offer.restaurantId,id);assert.equal(offer.partySize,party);
      assert.equal(offer.dateTime.slice(0,16),date+"T"+time);
    }
    const links=(r.bookingHandoffs??[]).filter(h=>h.candidateId===id);
    if(now===undefined||offers.some(o=>!o.displayExpiresAt||Date.parse(o.displayExpiresAt)>now))assert.ok(links.length,id+" should have a current handoff");
    for(const handoff of links){
      const offer=offers.find(o=>o.id===handoff.offerId);assert.ok(offer);
      const url=new URL(handoff.url);
      assert.equal(url.searchParams.get("num_people"),String(party));
      assert.equal(url.searchParams.get("start_date"),date);
      assert.equal(url.searchParams.get("start_time"),time);
    }
  }
}
async function expire(page:Page,host:Host,v:RestaurantCaseView,id:string){
  const expires=v.restaurant.availabilityChecks[id]?.displayExpiresAt;
  assert.ok(expires);
  const step=Math.max(1,Date.parse(expires)-host.clock.now().valueOf()+1000);
  host.clock.advance(step);
  await page.clock.fastForward(step);
}

for(const width of [1440,390]){
  const size={width,height:width===1440?900:844};
  test("5a formal A "+width+": continuous first card, batches, revisions, single-outlet refresh and reload",{timeout:100_000},async()=>{
    const options:Parameters<typeof startWorkspaceFixture>[0]={staged:true,extraCandidates:"distinct",cachedCrossSourceDuplicate:{newCandidates:3},preferLaterReady:true,sourceValidityMs:60_000,semanticProposal:proposal};
    const host=await startWorkspaceFixture(options);
    const context=await createOriginWorkspaceContext(await browser(),host.baseUrl,{viewport:size,serviceWorkers:"block",reducedMotion:"reduce"});
    const page=await context.newPage();page.setDefaultTimeout(10_000);
    const check=diagnostics(page);
    try{
      const id=await start(page,host);
      await host.waitForCheck();
      await page.locator("#candidate-panel").waitFor();
      const progressive=await view(page,id);
      assert.equal(progressive.restaurant.progress.active,true);assert.equal(progressive.restaurant.readyCandidateIds.length,1);
      assert.equal(await cardID(page),progressive.restaurant.readyCandidateIds[0]);
      assert.equal(await page.locator("#choose").isEnabled(),true);
      await chips(page,2,"19:00");await capture(page,"A-"+width+"-progressive");
      const first=await cardID(page);
      await page.locator(".slot-time").filter({hasText:"19:00"}).click();
      await page.locator("#choose").click();
      await page.locator("#handoff").waitFor();
      const progressiveHref=await page.locator("#departure").getAttribute("href");
      assert.equal(progressiveHref,progressive.restaurant.bookingHandoffs!.find(h=>h.candidateId===first)?.url);
      await capture(page,"A-"+width+"-progressive-handoff");
      host.release();
      let v=await settled(page,id);contract(v,2,"19:00");
      assert.ok(host.providerCalls.filter(c=>c.completed).length>=5,"the investigation must retain background candidates");
      assert.ok(v.restaurant.presentedCandidateIds?.includes(first),"the first still-qualified SSE card disappeared at final delivery");
      await page.locator("#handoff").waitFor();
      assert.equal(await page.locator("#departure").getAttribute("href"),progressiveHref);
      assert.equal(progressiveHref,v.restaurant.bookingHandoffs!.find(h=>h.candidateId===first)?.url);
      await page.locator("#handoff-back").click();
      await waitForWorkspaceCards(page,v.restaurant.presentedCandidateIds!.length);
      assert.equal(await cardID(page),first);
      const seen=new Set(v.restaurant.presentedCandidateIds);
      for(let i=0;i<2;i++){
        const previous=v.restaurant.presentedCandidateIds!;
        await more(page,previous.length);
        v=await until(()=>view(page,id),next=>!next.restaurant.progress.active&&next.case.taskVersion>v.case.taskVersion);
        if(v.restaurant.readStatus.replenishmentNotice==="NO_MORE_RESULTS"){
          assert.deepEqual(v.restaurant.presentedCandidateIds,previous);break;
        }
        await waitForWorkspaceCards(page,v.restaurant.presentedCandidateIds!.length);
        if(!v.restaurant.presentedCandidateIds!.every(x=>!seen.has(x)&&x!=="fixture-cache-alias")){
          const artifact=await host.application.exportReadArtifact(id);
          console.log(JSON.stringify({width,i,seen:[...seen],v:v.restaurant.readStatus,phase:v.case.phase,ids:v.restaurant.presentedCandidateIds,
            providerCalls:host.providerCalls.map(c=>[c.candidateId,c.completed,c.aborted]),events:(artifact.events as unknown[]).slice(-16),agent:host.requests.filter(r=>r.purpose==="restaurant_agent_decide").slice(-3).map(r=>{
              const {context,lastRejection}=JSON.parse(r.messages.find(m=>m.role==="user")!.content);
              return {legalActions:context.legalActions,readCompletion:context.readCompletion,searchAvailability:context.searchAvailability,resultBatchTarget:context.resultBatchTarget,lastRejection};
            }),steps:(artifact.trajectories as Array<Record<string,unknown>>).slice(-3)}));
          assert.fail("later batch contains a previously delivered outlet or restored a failed investigation");
        }
        v.restaurant.presentedCandidateIds!.forEach(x=>seen.add(x));contract(v,2,"19:00");
      }
      assert.equal(seen.size,9,"three distinct batches must be delivered by this fixture");
      const before=v.restaurant.presentedCandidateIds!;
      if(v.restaurant.readStatus.replenishmentNotice!=="NO_MORE_RESULTS"){
        await more(page,before.length);
        v=await until(()=>view(page,id),next=>!next.restaurant.progress.active&&next.case.taskVersion>v.case.taskVersion);
        assert.equal(v.restaurant.readStatus.replenishmentNotice,"NO_MORE_RESULTS");
        assert.deepEqual(v.restaurant.presentedCandidateIds,before);
      }
      await page.locator("#replenishment-notice").waitFor();
      await page.locator("#candidate-panel").waitFor();
      await capture(page,"A-"+width+"-exhausted");
      const revision=v.restaurant.requirementRevision;
      const reads=host.providerCalls.length;
      await page.locator("#request-conditions").getByRole("button",{name:"2 guests",exact:true}).click();
      await page.getByRole("spinbutton",{name:"Edit 2 guests",exact:true}).fill("4");
      await clickPost(page,"/messages",()=>page.getByRole("button",{name:"Save",exact:true}).click());
      v=await until(()=>view(page,id),next=>!next.restaurant.progress.active&&next.restaurant.requirementRevision>revision);
      assert.ok(host.providerCalls.slice(reads).some(c=>c.partySize===4));
      contract(v,4,"19:00");await chips(page,4,"19:00");
      const nextRevision=v.restaurant.requirementRevision;const readsBeforeTime=host.providerCalls.length;
      await page.locator("#message").fill(changeTime);
      await clickPost(page,"/messages",()=>page.locator("#send").click());
      v=await until(()=>view(page,id),next=>!next.restaurant.progress.active&&next.restaurant.requirementRevision>nextRevision);
      assert.ok(host.providerCalls.slice(readsBeforeTime).some(c=>c.partySize===4&&c.timeWindow.earliest==="19:30"));
      contract(v,4,"19:30");await chips(page,4,"19:30");await page.locator("#candidate-panel").waitFor();
      await capture(page,"A-"+width+"-revised");
      const candidate=await cardID(page),old=v.restaurant.availability[candidate]![0]!;
      await page.locator(".slot-time").filter({hasText:"19:30"}).click();
      await expire(page,host,v,candidate);
      options.offerRevision="refresh1";
      await page.getByRole("button",{name:"Check availability",exact:true}).waitFor();
      const refresh=await clickPost(page,"/refresh",()=>page.locator("#choose").click());
      assert.equal(refresh.candidateId,candidate);
      await page.locator("#handoff").waitFor();
      v=await settled(page,id);contract(v,4,"19:30",host.clock.now().valueOf());
      const refreshed=v.restaurant.availability[candidate]![0]!;
      assert.notEqual(refreshed.id,old.id);assert.ok(Date.parse(refreshed.checkedAt)>Date.parse(old.checkedAt));
      const href=await page.locator("#departure").getAttribute("href");
      assert.equal(href,v.restaurant.bookingHandoffs!.find(h=>h.candidateId===candidate&&h.offerId===refreshed.id)?.url);
      await page.reload();await page.locator("#handoff").waitFor();
      assert.equal(await page.locator("#departure").getAttribute("href"),href);
      await page.locator("#handoff-back").click();
      await page.locator("#bookmark").click();
      await page.getByRole("button",{name:"Saved 1",exact:true}).waitFor();
      await capture(page,"A-"+width+"-refreshed");
      // Refresh the same outlet again, this time with an explicit no-slot observation.
      await expire(page,host,v,candidate);
      options.refreshOutcome="empty";host.hold(candidate);
      const refreshResponse=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/refresh"));
      await page.locator("#choose").click();await host.waitForCheck();
      await page.waitForFunction(()=>document.getElementById("choose")?.getAttribute("aria-busy")==="true");
      await page.locator("#next").click();
      const other=await cardID(page);assert.notEqual(other,candidate);
      assert.equal(await page.locator("#choose").getAttribute("aria-busy"),"false","refresh loading is scoped to the selected outlet");
      host.release();assert.ok((await refreshResponse).ok());
      v=await settled(page,id);
      assert.equal(v.restaurant.availabilityChecks[candidate]?.status,"UNAVAILABLE");
      assert.equal(v.restaurant.availability[candidate]?.length??0,0);
      assert.ok(!(v.restaurant.bookingHandoffs??[]).some(h=>h.candidateId===candidate));
      assert.equal(await page.locator("#handoff").isVisible(),false);
      await page.reload();await page.locator("#candidate-panel").waitFor();
      assert.equal(await cardID(page),other);
      await chips(page,4,"19:30");
      await page.getByRole("button",{name:"Saved 1",exact:true}).waitFor();
      await capture(page,"A-"+width+"-end");
      check();
    }catch(e){await capture(page,"A-"+width+"-failure").catch(()=>{});throw e;}
    finally{host.release();await context.close();await host.close();}
  });

  test("5a formal B "+width+": split real SSE preserves drafts, stop discards late source and recovery reloads",{timeout:65_000},async()=>{
    const host=await startWorkspaceFixture({staged:true,semanticProposal:proposal});
    const context=await createOriginWorkspaceContext(await browser(),host.baseUrl,{viewport:size,serviceWorkers:"block",reducedMotion:"reduce"});
    const page=await context.newPage();page.setDefaultTimeout(10_000);
    const check=diagnostics(page);
    try{
      const id=await start(page,host);await host.waitForCheck();await page.locator("#candidate-panel").waitFor();
      await page.locator("#message").fill("Keep this unsent adjustment");
      await page.locator("#request-conditions").getByRole("button",{name:"2 guests",exact:true}).click();
      const edit=page.getByRole("spinbutton",{name:"Edit 2 guests",exact:true});
      await edit.fill("4");const handle=await edit.elementHandle();
      // Split actual provider responses into separate authoritative SSE snapshots.
      host.release();host.hold("fixture-restaurant-3");await host.waitForCheck();
      await page.waitForFunction(()=>document.getElementById("card-counter")?.textContent==="1 of 2");
      assert.equal(await edit.inputValue(),"4");
      assert.equal(await handle!.evaluate(n=>n===document.querySelector(".condition-editor input")),true);
      assert.equal(await page.locator("#message").inputValue(),"Keep this unsent adjustment");
      await capture(page,"B-"+width+"-draft-sse");
      await page.locator("#case-title").click();
      assert.equal(await page.locator(".condition-editor").count(),0);
      await chips(page,2,"19:00");
      assert.equal(await page.locator("#message").inputValue(),"Keep this unsent adjustment");
      await page.locator("#next").click();const second=await cardID(page);
      const stopped=page.waitForResponse(r=>r.request().method()==="DELETE"&&r.url().endsWith("/run"));
      await page.locator("#stop").click();assert.ok((await stopped).ok());
      const before=await until(()=>view(page,id),v=>v.restaurant.progress.stopped&&!v.restaurant.progress.active);
      host.release();
      await until(async()=>host.providerCalls,rows=>rows.some(c=>c.candidateId==="fixture-restaurant-3"&&c.completed)&&rows.every(c=>c.completed||c.aborted));
      const after=await view(page,id);
      assert.equal(after.restaurant.progress.stopped,true);
      assert.deepEqual(after.restaurant.readyCandidateIds,before.restaurant.readyCandidateIds);
      assert.deepEqual(after.restaurant.availability,before.restaurant.availability);
      assert.equal(await page.locator("#message").inputValue(),"Keep this unsent adjustment");
      assert.equal(await cardID(page),second);
      await capture(page,"B-"+width+"-stopped");
      await page.reload();await page.locator("#candidate-panel").waitFor();
      assert.equal(await cardID(page),second);
      assert.equal((await view(page,id)).restaurant.progress.stopped,true);
      await page.locator("#message").fill(changeTime);
      await clickPost(page,"/messages",()=>page.locator("#send").click());
      const recovered=await until(()=>view(page,id),v=>!v.restaurant.progress.active&&v.restaurant.requirementRevision>after.restaurant.requirementRevision);
      assert.equal(recovered.restaurant.progress.stopped,false);
      contract(recovered,2,"19:30");await chips(page,2,"19:30");
      await page.reload();await page.locator("#candidate-panel").waitFor();
      await chips(page,2,"19:30");await capture(page,"B-"+width+"-recovered");check();
    }catch(e){await capture(page,"B-"+width+"-failure").catch(()=>{});throw e;}
    finally{host.release();await context.close();await host.close();}
  });
}
