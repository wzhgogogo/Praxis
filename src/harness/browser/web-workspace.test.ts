import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { chromium, type Page } from "playwright-core";
import type { RestaurantCaseView } from "../../application/agent-workspace.js";
import type { RestaurantTaskState } from "../../domains/restaurant/contracts.js";
import { datedWorkspaceRequest, startWorkspaceFixture } from "../workspace-fixture-server.js";

// Real browser -> HTTP/SSE -> application, interpreter/compiler, Router, reducer and PGlite.
// Only model and source transports are synthetic. This is not a model or live-site evaluation.
const sizes=[{name:"mobile",width:390,height:844},{name:"desktop",width:1440,height:900}];
async function capture(page:Page,name:string,scrollTarget?:string){
  const folder=(name.startsWith("round29-")?process.env.KEENWAY_ROUND29_VISUAL_OUTPUT:undefined)??process.env.KEENWAY_ROUND28_HANDOFF_VISUAL_OUTPUT??process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT;if(!folder)return;
  await mkdir(folder,{recursive:true});await page.evaluate(()=>{window.scrollTo(0,0);return document.fonts.ready.then(()=>undefined);});
  const interrupted=await page.evaluate(async()=>{const finite=document.getAnimations().filter(a=>a.effect?.getTiming().iterations!==Infinity),settled=await Promise.allSettled(finite.map(a=>a.finished));return settled.flatMap((r,i)=>r.status==='rejected'?[{kind:finite[i]!.constructor.name,error:String(r.reason?.name)}]:[]);});
  assert.deepEqual(interrupted.filter(row=>row.error!=='AbortError'),[],"only a natively cancelled visual transition may settle without finishing");
  if(interrupted.length)console.log('VISUAL_TRANSITION_INTERRUPTED '+JSON.stringify(interrupted));
  if(scrollTarget)await page.locator(scrollTarget).scrollIntoViewIfNeeded();
  await page.screenshot({path:join(folder,name+".png"),fullPage:false,animations:"disabled"});
}
async function createPlan(page:Page,message:string){
  await page.locator("#message").fill(datedWorkspaceRequest(message));
  const reply=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/cases"&&r.request().method()==="POST");
  await page.locator("#send").click();const response=await reply;assert.equal(response.status(),201);
  return (await response.json()).view as RestaurantCaseView;
}
async function current(page:Page,id:string):Promise<RestaurantCaseView>{
  const response=await page.request.get("/api/cases/"+encodeURIComponent(id));assert.equal(response.status(),200);
  return (await response.json()).view;
}
async function ready(page:Page,total=3){
  await page.waitForFunction(expected=>document.getElementById("card-counter")?.textContent===expected,"1 of "+total);
  await page.locator("#progress").waitFor({state:"hidden"});
}
async function signIn(page:Page,baseUrl:string,time:Date){
  page.setDefaultTimeout(10_000);
  await page.clock.install({time});await page.goto(baseUrl);
  await page.getByLabel("Access token",{exact:true}).fill("workspace-fixture");
  await page.getByRole("button",{name:"Sign in",exact:true}).click();
  await page.getByRole("heading",{name:"What do you want to plan?",exact:true}).waitFor();
}
async function openPlan(page:Page,id:string){
  const menu=page.locator("#menu");if(await menu.isVisible())await menu.click();
  await page.locator('.case-link[data-case-id="'+id+'"]').click();
  await page.waitForFunction(id=>document.querySelector('.case-link.active')?.getAttribute('data-case-id')===id,id);
}
async function noSelection(host:Awaited<ReturnType<typeof startWorkspaceFixture>>,id:string){
  const artifact=await host.application.exportReadArtifact(id);
  const snapshot=artifact.finalSnapshot as {domainState:RestaurantTaskState};
  assert.equal(snapshot.domainState.selectedCandidateId,undefined);
  assert.equal(snapshot.domainState.selectedOfferId,undefined);
  assert.doesNotMatch(JSON.stringify(artifact.events),/"CANDIDATE_SELECTED"|"BOOKING_COMMITTED"|"AUTHORIZATION_GRANTED"/);
}

for(const size of sizes){
  test("Workspace "+size.name+": progressive card, saved isolation, preserved position, current reference and B1 return",{timeout:60_000},async()=>{
    const host=await startWorkspaceFixture({staged:true});
    const browser=await chromium.launch({headless:true});
    const context=await browser.newContext({baseURL:host.baseUrl,viewport:{width:size.width,height:size.height}});
    const page=await context.newPage(),errors:string[]=[],writes:Array<{path:string;body:Record<string,unknown>}>=[];
    let destinationRequests=0;
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(r.method()==="POST")writes.push({path:new URL(r.url()).pathname,body:r.postDataJSON()});});
    // A departure is observed in a local receiver; no browser request reaches a real source.
    await context.route("https://www.tablecheck.com/**",route=>{destinationRequests++;return route.fulfill({contentType:"text/html",body:"<h1>Fixture destination</h1>"});});
    try{
      await signIn(page,host.baseUrl,host.clock.now());await capture(page,size.name+"-home");
      const plan=await createPlan(page,"Dinner with friends");
      await host.waitForCheck();
      await page.getByRole("heading",{name:"Fixture Sushi",exact:true}).waitFor();
      assert.equal(await page.locator("#card-counter").isVisible(),false,"candidate totals are hidden until the investigation finishes");
      assert.equal(await page.locator("#card-counter").evaluate(n=>getComputedStyle(n).visibility),"hidden");
      assert.ok((await page.locator("#card-counter").boundingBox())!.width>0,"hidden counter retains pagination spacing");
      assert.match(await page.locator("#stages").innerText(),/Looking for more options\s*·\s*1 checked/);
      assert.equal((await current(page,plan.case.caseId)).restaurant.progress.discoveredCount,3);
      assert.equal(host.providerCalls[1]?.completed,false);
      await capture(page,size.name+"-searching");
      await page.locator("#bookmark").click();
      await page.getByRole("button",{name:"Saved 1",exact:true}).waitFor();
      await page.locator("#message").fill("Keep this unsent adjustment");
      const card=await page.locator("#candidate-card").elementHandle();
      host.release();await ready(page);
      assert.equal(await page.locator("#message").inputValue(),"Keep this unsent adjustment");
      assert.equal(await page.locator("#restaurant-name").innerText(),"Fixture Sushi");
      assert.equal(await page.locator("#candidate-card").evaluate((node,old)=>node===old,card),true,"SSE must retain the card DOM");
      await capture(page,size.name+"-candidate");
      await page.locator("#next").click();
      const second=await page.locator("#candidate-card").getAttribute("data-candidate-id");
      assert.equal(second,"fixture-restaurant-2");
      await page.locator("#details-button").click();await capture(page,size.name+"-details");
      await page.reload();await page.locator("#details").waitFor({state:"visible"});
      assert.equal(await page.locator("#details-name").innerText(),"Fixture Yakiniku Shinjuku 2");
      await page.locator("#details-back").click();
      assert.equal(await page.locator("#candidate-card").getAttribute("data-candidate-id"),second);
      await page.locator("#saved").click();await capture(page,size.name+"-saved");
      await page.locator("#saved-back").click();
      assert.equal(await page.locator("#candidate-card").getAttribute("data-candidate-id"),second);
      await page.locator("#previous").click();
      const mutationsBefore=writes.length;await page.locator("#choose").click();
      assert.equal(writes.length,mutationsBefore,"Let's book opens preparation without submitting any request");
      await page.locator("#departure").waitFor({state:"visible"});
      assert.equal(destinationRequests,0);await noSelection(host,plan.case.caseId);
      assert.match(await page.locator("#handoff").innerText(),/Omakase Nigiri ¥9,800[\s\S]*Same-day cancellation costs 100%[\s\S]*Card required/);
      assert.equal(await page.locator("#selection-hint").innerText(),"Pick Omakase Nigiri ¥9,800");
      assert.equal(await page.locator("#verification-hint").innerText(),"Check date and guests on the website");
      assert.match(await page.locator("#request-conditions").innerText(),/Mon, Nov 2/);
      assert.equal(await page.locator("#handoff-provider").isVisible(),false);
      const departureText=await page.locator("#departure").innerText();
      assert.match(departureText,/^Continue on TableCheck ↗$/);
      assert.equal(await page.locator("#departure-fields").innerText(),"Date, time, 2 guests filled in");
      assert.equal(await page.locator("#departure #departure-fields").count(),0);
      assert.equal(await page.locator("#verification-hint").isVisible(),false);
      assert.doesNotMatch(departureText+" "+await page.locator("#selection-hint").innerText()+" "+await page.locator("#verification-hint").innerText(),/\bselected\b|\bbooked\b/i);
      const quote=page.locator("#handoff-terms details").first();await quote.locator("summary").click();
      assert.match(await quote.innerText(),/Checked Oct 29/);
      // A real persisted shortlist update emits SSE while the current source disclosure stays open.
      const latest=await current(page,plan.case.caseId);
      const saveReply=await page.request.post("/api/cases/"+encodeURIComponent(plan.case.caseId)+"/shortlist",{data:{candidateId:second,shortlisted:true,taskVersion:latest.case.taskVersion,requestId:"expand-"+size.name}});
      assert.equal(saveReply.status(),200);await page.waitForFunction(()=>document.getElementById("saved-count")?.textContent==="2");assert.equal(await page.locator(".workspace-conditions").isVisible(),false);
      assert.equal(await quote.getAttribute("open"),"");await quote.locator("summary").click();
      await capture(page,size.name+"-handoff");
      const popupPromise=page.waitForEvent("popup");await page.locator("#departure").click();const popup=await popupPromise;
      await popup.getByRole("heading",{name:"Fixture destination",exact:true}).waitFor();
      assert.equal(destinationRequests,1);await popup.close();await page.bringToFront();
      // Chromium headless focus is explicit, using the real window focus event consumed by the client.
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      await page.getByText("Did you get the booking?",{exact:true}).waitFor();
      const feedbackLayout = await page.locator("#feedback").evaluate(root => {
        const headRect = root.querySelector(".feedback-head")!.getBoundingClientRect();
        const title = root.querySelector(".feedback-head p")!.getBoundingClientRect();
        const close = root.querySelector("#feedback-dismiss")!.getBoundingClientRect();
        const yes = root.querySelector('[data-answer="YES"]')!.getBoundingClientRect();
        const no = root.querySelector('[data-answer="NO"]')!.getBoundingClientRect();
        const answers = root.querySelector(".answers")!.getBoundingClientRect();
        return { head: headRect.right, headCenter: (headRect.left + headRect.right) / 2, titleRight: title.right, titleCenter: (title.left + title.right) / 2, titleMiddle: (title.top + title.bottom) / 2,
          closeLeft: close.left, closeRight: close.right, closeHeight: close.height, closeBottom: close.bottom, closeMiddle: (close.top + close.bottom) / 2,
          answersCenter: (answers.left + answers.right) / 2, buttonsCenter: (yes.left + no.right) / 2, buttonTop: Math.min(yes.top, no.top) };
      });
      assert.equal(feedbackLayout.closeRight, feedbackLayout.head);
      assert.ok(Math.abs(feedbackLayout.closeMiddle - feedbackLayout.titleMiddle) < 1);
      assert.ok(Math.abs(feedbackLayout.headCenter - feedbackLayout.titleCenter) < 1);
      assert.ok(feedbackLayout.closeLeft > feedbackLayout.titleRight && feedbackLayout.closeHeight >= 44);
      assert.ok(feedbackLayout.buttonTop >= feedbackLayout.closeBottom);
      assert.ok(Math.abs(feedbackLayout.answersCenter - feedbackLayout.buttonsCenter) < 1);
      await capture(page,size.name+"-feedback");
      // The first prompt remains unanswered when the user explicitly leaves again.
      host.clock.advance(1000);
      const claim = page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/booking-feedback/claim"),{timeout:8000});
      const secondPopupPromise=page.waitForEvent("popup");
      await page.locator("#departure").click();
      const secondPopup=await secondPopupPromise;
      await secondPopup.getByRole("heading",{name:"Fixture destination",exact:true}).waitFor();
      assert.equal(destinationRequests,2);
      await secondPopup.close();
      await page.bringToFront();
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      const secondPrompt=(await (await claim).json()).prompt;
      const departures=await host.database.query<{id:string;prompted_at:unknown}>(
        "SELECT id,prompted_at FROM restaurant_booking_departures WHERE conversation_id=$1 ORDER BY departed_at,id",
        [plan.conversation.id],
      );
      assert.equal(departures.rows.length,2);
      assert.ok(departures.rows.every(row=>row.prompted_at));
      assert.equal(secondPrompt?.departure.id,departures.rows[1]!.id);
      await capture(page,"round29-"+size.width+"-second-feedback","#feedback");
      await page.getByRole("button",{name:"Not yet",exact:true}).click();
      await page.locator("#feedback").waitFor({state:"hidden"});
      assert.equal(writes.filter(item=>item.path.endsWith("/booking-feedback")).at(-1)?.body.departureId,secondPrompt.departure.id);
      await page.reload();await page.locator("#handoff").waitFor({state:"visible"});
      await page.evaluate(()=>window.dispatchEvent(new Event("focus")));
      assert.equal(await page.locator("#feedback").isVisible(),false,"a claimed prompt never reappears after reload");
      await page.locator("#new-case").click();
      const other=await createPlan(page,"A second plan");await ready(page);
      assert.equal(await page.locator("#saved").getAttribute("aria-label"),"Saved");
      assert.equal(await page.locator("#saved-count").isVisible(),false);
      assert.equal(await page.locator("#saved-count").textContent(),"0");
      await page.locator("#bookmark").click();await page.getByRole("button",{name:"Saved 1",exact:true}).waitFor();
      assert.equal((await current(page,plan.case.caseId)).restaurant.shortlistCandidateIds?.length,2);
      assert.equal((await current(page,other.case.caseId)).restaurant.shortlistCandidateIds?.length,1);
      await openPlan(page,plan.case.caseId);
      assert.equal(await page.locator("#saved").getAttribute("aria-label"),"Saved 2");
      assert.equal(await page.locator("#saved-count").evaluate(n=>getComputedStyle(n).color),"rgb(95, 98, 117)");
      if(size.name==="mobile"){await page.locator("#menu").click();await capture(page,"mobile-drawer");await page.locator("#collapse-plans").click();}
      await page.locator("#handoff-back").click();await page.locator("#next").click();
      const viewedId=await page.locator("#candidate-card").getAttribute("data-candidate-id");
      await page.locator("#message").fill("Check this one");
      const messageReply=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith("/messages")&&r.request().method()==="POST");
      await page.locator("#send").click();assert.equal((await messageReply).status(),200);await ready(page,1);
      const sent=writes.filter(w=>w.path.endsWith("/messages")).at(-1)!;
      assert.deepEqual(sent.body.viewContext,{view:"CANDIDATES",candidateId:viewedId,comparedCandidateIds:[]});
      const interpretation=host.requests.filter(r=>r.purpose==="restaurant_semantic_interpret").at(-1)!;
      assert.match(interpretation.messages[0]!.content,/"candidate":\{"id":"fixture-restaurant-2","outletName":"Fixture Yakiniku Shinjuku 2"/);
      const resolved=await current(page,plan.case.caseId);
      assert.equal(resolved.restaurant.intentDraft?.target?.query,"Fixture Yakiniku Shinjuku 2");
      await noSelection(host,plan.case.caseId);
      // A forged reference is rejected before cancelling work or calling a model.
      const calls=host.requests.length;
      for(const bad of [
        {view:"CANDIDATES",candidateId:"outside-this-case",comparedCandidateIds:[]},
        {view:"CANDIDATES",candidateId:viewedId,comparedCandidateIds:["outside-this-case"]},
        {view:"SAVED",candidateId:viewedId,comparedCandidateIds:[]},
      ]){
        const response=await page.request.post("/api/conversations/"+encodeURIComponent(resolved.conversation.id)+"/messages",{data:{message:"this one",requestId:crypto.randomUUID(),taskVersion:resolved.case.taskVersion,viewContext:bad}});
        assert.equal(response.status(),400);
      }
      assert.equal(host.requests.length,calls);
      assert.deepEqual(errors,[]);
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    }finally{host.release();await context.close();await browser.close();await host.close();}
  });

  test("Workspace "+size.name+": stop and request revision discard late source responses",{timeout:45_000},async()=>{
    const host=await startWorkspaceFixture({staged:true}),browser=await chromium.launch({headless:true});
    const page=await browser.newPage({baseURL:host.baseUrl,viewport:{width:size.width,height:size.height}});
    try{
      await signIn(page,host.baseUrl,host.clock.now());
      const stopped=await createPlan(page,"Dinner to stop");await host.waitForCheck();
      await page.getByRole("heading",{name:"Fixture Sushi",exact:true}).waitFor();
      const stopReply=page.waitForResponse(r=>r.request().method()==="DELETE"&&r.url().endsWith("/run"));
      await page.locator("#stop").click();assert.equal((await stopReply).status(),200);
      await page.locator("#progress").waitFor({state:"hidden"});assert.match(await page.locator("#messages").innerText(),/Search stopped/);
      host.release();await assertEventually(()=>host.providerCalls[1]!.completed);
      assert.equal(host.providerCalls[1]!.aborted,true);
      const stoppedView=await current(page,stopped.case.caseId);
      assert.deepEqual(stoppedView.restaurant.readyCandidateIds,["fixture:outlet"]);
      assert.equal(stoppedView.restaurant.progress.active,false);
      assert.equal(await page.locator("#card-counter").innerText(),"1 of 1");await capture(page,size.name+"-stopped");
      await page.locator("#new-case").click();host.hold();
      const edited=await createPlan(page,"Dinner to adjust");await host.waitForCheck();
      await page.getByRole("heading",{name:"Fixture Sushi",exact:true}).waitFor();
      const oldCall=host.providerCalls.at(-1)!;
      await page.locator("#message").fill("Change to three guests");
      const editReply=page.waitForResponse(r=>r.request().method()==="POST"&&r.url().endsWith("/messages"));
      await page.locator("#send").click();assert.equal((await editReply).status(),200);
      await assertEventually(()=>oldCall.aborted);
      host.release();await ready(page);await assertEventually(()=>oldCall.completed);
      const view=await current(page,edited.case.caseId);
      assert.equal(view.restaurant.intentDraft?.partySize,3);
      assert.ok(view.restaurant.searchRevision>edited.restaurant.searchRevision);
      const offers=Object.values(view.restaurant.availability).flat();
      assert.equal(offers.length,3);assert.ok(offers.every(o=>o.partySize===3),"old two-guest offers must not enter the new revision");
      assert.equal(view.restaurant.progress.active,false);
      assert.deepEqual(view.restaurant.readyCandidateIds,["fixture:outlet","fixture-restaurant-2","fixture-restaurant-3"]);
      await noSelection(host,edited.case.caseId);
    }finally{host.release();await browser.close();await host.close();}
  });
}
for(const size of sizes)test("Workspace B1 "+size.name+": long conflict terms keep the departure visible without a duplicate source action",{timeout:25_000},async()=>{
  const host=await startWorkspaceFixture({provider:"TABELOG",cancellationConflict:true});
  const browser=await chromium.launch({headless:true}),context=await browser.newContext({baseURL:host.baseUrl,viewport:{width:size.width,height:size.height}}),page=await context.newPage();
  let departures=0;
  await context.route("https://tabelog.com/**",route=>{departures++;return route.fulfill({contentType:"text/html",body:"<h1>Fixture destination</h1>"});});
  try{
    await signIn(page,host.baseUrl,host.clock.now());await createPlan(page,"Dinner and booking terms");await ready(page);
    await page.locator("#choose").click();await page.locator("#departure").waitFor({state:"visible"});
    assert.equal(await page.locator("#handoff-provider").isVisible(),false);
    assert.equal(await page.locator("#departure").innerText(),"Continue on Tabelog ↗");
    const conflict=page.locator('[data-kind="cancellation-conflict"]');
    assert.match(await conflict.innerText(),/English page: Same-day cancellation costs 100%[\s\S]*Confirm cancellation terms on the website/);
    assert.doesNotMatch(await page.locator("#handoff").innerText(),/Cancellation terms differ/);
    assert.match(await page.locator("#handoff-terms").innerText(),/Japanese page: Cancellation costs 50%[\s\S]*System usage fee: ¥440 per guest/);
    assert.equal(await page.locator("#selection-hint").innerText(),"Pick Omakase Nigiri ¥9,800");
    assert.equal(await page.locator("#verification-hint").isVisible(),false);
    assert.doesNotMatch(await page.locator("#selection-hint").innerText(),/cancellation|selected|booked/i);
    for(const summary of await page.locator("#handoff-terms summary").all())await summary.click();
    await page.locator("#departure").scrollIntoViewIfNeeded();
    assert.equal(await page.locator("#direct-source").isVisible(),false);
    await aboveComposer(page,["departure"]);
    await capture(page,size.name+"-cancellation-actions","#departure");
    for(const id of ["departure"]){
      await page.locator("#"+id).scrollIntoViewIfNeeded();await aboveComposer(page,[id]);
      const popupPromise=page.waitForEvent("popup");await page.locator("#"+id).click();const popup=await popupPromise;
      await popup.getByRole("heading",{name:"Fixture destination",exact:true}).waitFor();await popup.close();await page.bringToFront();
    }
    assert.equal(departures,1,"the single departure must reach only the local source receiver");
    await capture(page,size.name+"-cancellation-conflict");
  }finally{await context.close();await browser.close();await host.close();}
});

async function aboveComposer(page:Page,ids:string[]){
  try{await page.waitForFunction(ids=>{
    const host=document.getElementById("workspace-composer")!,composer=host.getBoundingClientRect(),bottom=host.hidden?document.getElementById("case-workspace")!.getBoundingClientRect().bottom:composer.top;
    return ids.every(id=>{
      const n=document.getElementById(id)!,r=n.getBoundingClientRect();
      return r.top>=0&&r.bottom<=bottom-(host.hidden?0:8)&&r.left>=0&&r.right<=innerWidth&&[
        [(r.left+r.right)/2,r.top+2],[(r.left+r.right)/2,r.bottom-2],[(r.left+r.right)/2,(r.top+r.bottom)/2],
      ].every(([x,y])=>n.contains(document.elementFromPoint(x!,y!)));
    });
  },ids,{timeout:5_000});}catch(error){console.log('ACTION_VISIBILITY '+JSON.stringify(await page.evaluate(ids=>({scroll:document.getElementById('case-workspace')!.getBoundingClientRect().toJSON(),composerHidden:document.getElementById('workspace-composer')!.hidden,buttons:ids.map(id=>{const n=document.getElementById(id)!,r=n.getBoundingClientRect();return{id,box:r.toJSON(),topHit:document.elementFromPoint(r.x+r.width/2,r.y+2)?.outerHTML,bottomHit:document.elementFromPoint(r.x+r.width/2,r.bottom-2)?.outerHTML};})}),ids)));throw error;}
}

async function assertEventually(predicate:()=>boolean){
  const deadline=Date.now()+5_000;
  while(!predicate()){if(Date.now()>deadline)assert.fail("fixture source transition did not complete");await new Promise(resolve=>setTimeout(resolve,10));}
}

for(const size of sizes)test('Workspace '+size.name+': cuisine source disagreement remains visible without changing qualification',{timeout:60_000},async()=>{
  const host=await startWorkspaceFixture({provider:'TABELOG',cuisineDisagreement:true});const browser=await chromium.launch({headless:true});
  const context=await browser.newContext({baseURL:host.baseUrl,viewport:{width:size.width,height:size.height}});const page=await context.newPage();
  try{await signIn(page,host.baseUrl,host.clock.now());const plan=await createPlan(page,'Dinner with friends');await ready(page);
    const statements=page.locator('#source-categories');await statements.waitFor({state:'visible'});
    assert.match(await statements.innerText(),/Google Maps ↗\s*cantonese restaurant, dim sum restaurant/);
    assert.match(await statements.innerText(),/Tabelog ↗\s*Chinese, Dumpling, Izakaya/);
    assert.equal(await statements.locator('a').count(),2);
    assert.equal((await current(page,plan.case.caseId)).case.phase,'PRESENT_RESULTS');
    await capture(page,size.name+'-source-categories');
  }finally{await context.close();await browser.close();await host.close();}
});
