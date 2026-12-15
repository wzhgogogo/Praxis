import assert from 'node:assert/strict';
import test from 'node:test';
import { type Page } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { datedWorkspaceRequest, startWorkspaceFixture } from '../workspace-fixture-server.js';
import { createFixtureBrowser, signInWorkspaceFixture, waitForWorkspaceCards, routeWorkspaceLoopback } from "./workspace-browser-fixture.js";

const fixtureBrowser = createFixtureBrowser();
const sizes=[{width:390,height:844},{width:1280,height:900}];
const mobileViewport = sizes[0]!;
async function open(page:Page,host:Awaited<ReturnType<typeof startWorkspaceFixture>>,empty=false){
 page.setDefaultTimeout(10_000);await signInWorkspaceFixture(page,host);
 await page.locator('#message').fill(datedWorkspaceRequest('Dinner in Tokyo'));await page.locator('#send').click();
 if(empty)await page.locator('#empty-state').waitFor({state:'visible'});else await waitForWorkspaceCards(page);
}
async function view(page:Page){const id=await page.locator('.case-link.active').getAttribute('data-case-id');return (await(await page.request.get('/api/cases/'+encodeURIComponent(id!))).json()).view;}
async function shot(page:Page,name:string){if(!process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT)return;await mkdir(process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT,{recursive:true});await page.screenshot({path:join(process.env.KEENWAY_WORKSPACE_VISUAL_OUTPUT,name+'.png')});}
test('Round5 '+mobileViewport.width+': failed existing-Case submit restores card controls, current clarification and an emptied draft',{timeout:30_000},async()=>{
 const host=await startWorkspaceFixture({multiSlot:true}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:mobileViewport});
 await routeWorkspaceLoopback(context);const page=await context.newPage();let release=()=>{};
 try{await open(page,host);const projected=await view(page);host.disconnectStreams();
  // A retained qualified card beside a current clarification, using only the read-projection boundary.
  projected.case.phase='NEEDS_INPUT';projected.restaurant.clarificationQuestion='Which area should I use for this change?';
  await page.route('**/api/cases/*/events',r=>r.fulfill({status:200,contentType:'text/event-stream',body:': projection fixture\n\n'}));
  await page.route(host.baseUrl+'/api/cases/'+encodeURIComponent(projected.case.caseId),r=>r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({view:projected})}));
  await page.reload();await page.locator('#messages').waitFor({state:'visible'});
  const slots=page.locator('#delivery-slots .slot-time');assert.equal(await slots.count(),2);assert.equal(await page.locator('#choose').isEnabled(),true);
  const gate=new Promise<void>(r=>{release=r;});await page.route('**/api/conversations/*/messages',async r=>{await gate;await r.fulfill({status:503,contentType:'application/json',body:JSON.stringify({error:'Controlled submit failure'})});});
  const draft='Change this existing plan';await page.locator('#message').fill(draft);const sent=page.waitForRequest(r=>r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/messages'));await page.locator('#send').click();await sent;
  await page.locator('#stages').getByText('Updating your request',{exact:true}).waitFor();
  assert.equal(await page.locator('#candidate-panel').isVisible(),false);
  assert.equal(await page.locator('#choose').isVisible(),false);for(const slot of await slots.all())assert.equal(await slot.isVisible(),false);
  assert.equal(await page.locator('#messages').isVisible(),false);
  assert.equal(await page.locator('#message').inputValue(),'');
  assert.equal(await page.locator('#message').isEditable(),false);
  release();
  await page.locator('#error').waitFor({state:'visible'});assert.match(await page.locator('#error').innerText(),/Controlled submit failure/);
  await page.locator('#candidate-panel').waitFor({state:'visible'});
  assert.equal(await page.locator('#choose').isEnabled(),true);for(const slot of await slots.all())assert.equal(await slot.isEnabled(),true);
  assert.equal(await page.locator('#messages').isVisible(),true);assert.equal(await page.locator('#messages').innerText(),projected.restaurant.clarificationQuestion);
  assert.equal(await page.locator('#message').inputValue(),draft);assert.equal(await page.locator('#send').getAttribute('aria-busy'),'false');await shot(page,'round5-'+mobileViewport.width+'-failed-submit-restored');
 }finally{release();await context.close();await host.close();}
});
for(const size of sizes){
 if(size.width===390)test('Round4 '+size.width+': expired Saved opens the exact presented card and refreshes before booking',{timeout:45_000},async()=>{
  const host=await startWorkspaceFixture({sourceValidityMs:60_000}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:size});
  await routeWorkspaceLoopback(context);const page=await context.newPage();let refreshes=0;
  page.on('request',r=>{if(r.method()==='POST'&&new URL(r.url()).pathname.endsWith('/refresh'))refreshes++;});
  try{await open(page,host);await page.locator('#next').click();const name=await page.locator('#restaurant-name').innerText();await page.locator('#bookmark').click();await page.waitForFunction(()=>document.getElementById('bookmark')?.getAttribute('aria-pressed')==='true');
   const before=await view(page),id=before.restaurant.presentedCandidateIds[1];const ttl=Math.max(...Object.values(before.restaurant.availabilityChecks).map((c:any)=>Date.parse(c.displayExpiresAt)))-host.clock.now().valueOf()+100;
   host.clock.advance(ttl);await page.clock.fastForward(ttl);await page.reload();await page.locator('#restaurant-name').waitFor();
   const expired=await view(page);assert.ok(expired.restaurant.presentedCandidateIds.includes(id));assert.ok(!expired.restaurant.readyCandidateIds.includes(id));
   await page.locator('#saved').click();const row=page.locator('#saved-list button[data-candidate-id="'+id+'"]');assert.equal(await row.isEnabled(),true);await row.click();assert.equal(await page.locator('#restaurant-name').innerText(),name);
   await page.locator('#choose').click();await page.locator('#handoff').waitFor({state:'visible'});assert.equal(await page.locator('#handoff-name').innerText(),name);assert.equal(refreshes,1);await shot(page,'round4-'+size.width+'-saved-expired');
  }finally{await context.close();await host.close();}
 });
 test('Round4 '+size.width+': interrupted revision hides old answers, syncs title and never infers Saved removal',{timeout:45_000},async()=>{
  const host=await startWorkspaceFixture({questions:true,revisionCuisine:true}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:size});
  await routeWorkspaceLoopback(context);const page=await context.newPage();let release=()=>{};
  try{await open(page,host);await page.locator('#bookmark').click();await page.waitForFunction(()=>document.getElementById('bookmark')?.getAttribute('aria-pressed')==='true');await page.locator('#details-button').click();await page.locator('#message').fill('Does this place require a card?');await page.locator('#send').click();await page.locator('#answer-sheet').waitFor({state:'visible'});await page.locator('#answer-dismiss').click();await page.locator('#details-back').click();
   host.hold();const gate=new Promise<void>(r=>{release=r;});await page.route('**/api/conversations/*/messages',async r=>{await gate;await r.continue();});
   await page.locator('#message').fill('Make it three guests and tempura');const sent=page.waitForRequest(r=>new URL(r.url()).pathname.endsWith('/messages'));await page.locator('#send').click();await sent;
   assert.equal(await page.locator('#messages').isVisible(),false);assert.equal(await page.locator('#messages').textContent(),'');
   const geometry=await page.locator('#send').evaluate(button=>{const rect=button.getBoundingClientRect(),style=getComputedStyle(button,'::after');return {dx:button.clientLeft+parseFloat(style.left)+parseFloat(style.width)/2-rect.width/2,dy:button.clientTop+parseFloat(style.top)+parseFloat(style.height)/2-rect.height/2,box:style.boxSizing};});assert.equal(geometry.box,'border-box');assert.ok(Math.abs(geometry.dx)<1&&Math.abs(geometry.dy)<1,JSON.stringify(geometry));
   release();await host.waitForCheck();await page.waitForFunction(()=>document.getElementById('case-title')?.textContent?.includes('3 guests'));assert.match(await page.locator('#case-title').innerText(),/Tempura/);assert.doesNotMatch(await page.locator('#case-title').innerText(),/sushi/i);assert.equal(await page.locator('#case-title').innerText(),await page.locator('.case-link.active span').innerText());
   await page.locator('#stop').click();await page.waitForFunction(()=>document.getElementById('messages')?.textContent==='Search stopped.');const stopped=await view(page);assert.deepEqual(stopped.restaurant.revisionDiff?.removed??[],[]);assert.equal(stopped.restaurant.savedCandidates[0].reasonCode,undefined);
   await page.locator('#saved').click();for(const id of ['progress','empty-state','understanding-error','partial-source-note','messages'])assert.equal(await page.locator('#'+id).isVisible(),false,id);assert.doesNotMatch(await page.locator('#saved-list').innerText(),/No longer matches/);
   host.release();await page.reload();await page.locator('#saved-panel').waitFor({state:'visible'});const current=await view(page);const listed=(await(await page.request.get('/api/cases')).json()).cases.find((c:any)=>c.caseId===current.case.caseId);assert.equal(listed.title,current.case.title);assert.equal(await page.locator('#case-title').getAttribute('title'),current.case.title);await shot(page,'round4-'+size.width+'-stopped-saved');
  }finally{release();host.release();await context.close();await host.close();}
 });
 if(size.width===390)test('Round4 '+size.width+': About keeps timed condition evidence and one Source for all answer citations',{timeout:30_000},async()=>{
  const host=await startWorkspaceFixture({questions:true,questionCitations:true,revisionScenario:'structured'}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:size});
  await routeWorkspaceLoopback(context);const page=await context.newPage();
  try{await open(page,host);assert.equal(await page.locator('#delivery-conditions a').count(),0);assert.doesNotMatch(await page.locator('#delivery-conditions').textContent()||'',/Checked/);await page.locator('#details-button').click();
   await page.locator('#message').fill('Does this place require a card?');await page.locator('#send').click();await page.locator('#answer-sheet').waitFor({state:'visible'});
   for(const selector of ['#question-result','#asked-result']){assert.equal(await page.locator(selector+' details').count(),1);assert.equal(await page.locator(selector+' blockquote').count(),3);assert.equal(await page.locator(selector+' a').count(),3);assert.equal(await page.locator(selector+' .citation-group').count(),3);assert.equal((await page.locator(selector).textContent()||'').match(/Checked/g)?.length,3);}
   assert.equal(await page.locator('#asked-history h3').textContent(),'Q&A');await page.locator('#answer-dismiss').click();await page.locator('#details-back').click();await page.locator('#message').fill('Make it three guests');await page.locator('#send').click();await waitForWorkspaceCards(page,2);assert.equal((await view(page)).restaurant.intentDraft.partySize,3);await page.locator('#details-button').click();
   assert.ok(await page.locator('#details-content [data-source-id]').count()>0);assert.equal(await page.locator('#details-content details').count(),0);assert.match(await page.locator('#details-content').innerText(),/Course ¥5,000/);assert.match(await page.locator('#details-content').innerText(),/Checked Oct 29/);for(const id of ['progress','empty-state','understanding-error','partial-source-note','messages'])assert.equal(await page.locator('#'+id).isVisible(),false,id);await shot(page,'round4-'+size.width+'-about-sources');
  }finally{await context.close();await host.close();}
 });
 test('Round4 '+size.width+': exhausted empty state has a full-width Adjust with transient focus guidance',{timeout:25_000},async()=>{
  const host=await startWorkspaceFixture({outcome:'empty'}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:size}),page=await context.newPage();
  await routeWorkspaceLoopback(context);
  try{await open(page,host,true);assert.equal(await page.locator('#empty-message').innerText(),"I couldn't confirm a restaurant matching all of your criteria this time. Other places nearby may still have availability — try adjusting the area, time, or filters to search again.");const button=await page.locator('#empty-adjust').boundingBox(),actions=await page.locator('.empty-actions').boundingBox();assert.ok(button&&actions&&Math.abs(button.width-actions.width)<1);
   await page.locator('#empty-adjust').click();assert.match((await page.locator('#message').getAttribute('placeholder'))!,/Try another area/);assert.equal(await page.locator('#message').evaluate(n=>n===document.activeElement),true);await page.locator('#case-title').click();assert.equal(await page.locator('#message').getAttribute('placeholder'),null);await shot(page,'round4-'+size.width+'-empty-adjust');
  }finally{await context.close();await host.close();}
 });
}

test('Round4 '+mobileViewport.width+': current state alone selects clarification/retry messages and suppresses historical answers',{timeout:30_000},async()=>{
 const host=await startWorkspaceFixture({questions:true}),browser=await fixtureBrowser(),context=await browser.newContext({baseURL:host.baseUrl,viewport:mobileViewport}),page=await context.newPage();
 await routeWorkspaceLoopback(context);
 try{await open(page,host);const original=await view(page);host.disconnectStreams();let projected=structuredClone(original);
  // Controlled read-projection fixtures over the real local HTTP session; no state or database is changed.
  projected.restaurant.candidates=[];projected.restaurant.readyCandidateIds=[];projected.restaurant.presentedCandidateIds=[];projected.restaurant.availability={};projected.restaurant.progress={active:true,stopped:false};projected.case.phase='SEARCHING';
  projected.conversation.messages.push({role:'ASSISTANT',content:'旧的单店回答 / internal diagnostic details deliberately retained in history'});
  await page.route('**/api/cases/*/events',r=>r.fulfill({status:200,contentType:'text/event-stream',body:': projection fixture\n\n'}));
  await page.route('**/api/cases/*',r=>r.request().method()==='GET'&&!r.request().url().endsWith('/events')?r.fulfill({status:200,contentType:'application/json',body:JSON.stringify({view:projected})}):r.continue());
  await page.reload();await page.locator('#progress').waitFor({state:'visible'});assert.equal(await page.locator('#messages').textContent(),'');assert.equal(await page.locator('#messages').isVisible(),false);
  projected.case.phase='NEEDS_INPUT';projected.restaurant.progress.active=false;projected.restaurant.clarificationQuestion='Which area would you like this time?';await page.reload();await page.locator('#messages').waitFor({state:'visible'});assert.equal(await page.locator('#messages').innerText(),projected.restaurant.clarificationQuestion);
  projected.case.phase='FAILED';projected.restaurant.readStatus.kind='OTHER_FAILURE';delete projected.restaurant.clarificationQuestion;projected.restaurant.readStatus.canRetry=true;await page.reload();await page.locator('#empty-state').waitFor({state:'visible'});assert.equal(await page.locator('#empty-message').innerText(),"Couldn't complete this search. Try again or adjust your search.");assert.equal(await page.locator('#empty-retry').isVisible(),true);await shot(page,'round4-'+mobileViewport.width+'-retry-message');
 }finally{await context.close();await host.close();}
});

for (const viewport of [mobileViewport, {width:1440,height:900}]) {
  test("Phase 3e: Try again restarts the failed workspace search at " + viewport.width, {timeout:30_000}, async () => {
    const browser = await fixtureBrowser();
    let unavailable = true;
    const host = await startWorkspaceFixture({pilot:true,beforeAgentDecision: () => {
      if (unavailable) throw new Error("Offline agent failure");
    }});
    const context = await browser.newContext({baseURL:host.baseUrl,viewport});
    await routeWorkspaceLoopback(context);
    const page = await context.newPage();
    try {
      page.setDefaultTimeout(10_000);
      await page.clock.install({time:host.clock.now()});
      await page.goto("/");
      await page.getByLabel("Email",{exact:true}).fill("retry-fixture@example.test");
      await page.getByRole("button",{name:"Continue with email",exact:true}).click();
      await page.getByLabel("Email code").fill(host.pilotCode()!);
      await page.getByRole("button",{name:"Verify code",exact:true}).click();
      await page.locator("#home").waitFor();
      assert.equal(await page.locator("body").getAttribute("data-auth-mode"),"PILOT");
      await page.locator("#message").fill(datedWorkspaceRequest("Dinner in Tokyo"));
      await page.locator("#send").click();
      const retry = page.locator("#empty-retry");
      await retry.waitFor();
      const initial = await view(page);
      assert.equal(initial.restaurant.readStatus.kind,"OTHER_FAILURE");
      assert.equal(host.searches.length,0);
      assert.ok(await retry.evaluate(button => {
        const rect = button.getBoundingClientRect();
        return rect.left >= 0 && rect.right <= innerWidth && rect.top >= 0 && rect.bottom <= innerHeight
          && button.contains(document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2))
          && document.documentElement.scrollWidth <= innerWidth;
      }),"retry is visible and hit-testable without scrolling");
      await shot(page,"phase-3e-retry-"+viewport.width);
      unavailable = false;
      const response = page.waitForResponse(r => r.request().method()==="POST" && new URL(r.url()).pathname.endsWith("/refresh"));
      await retry.click();
      assert.equal((await response).status(),200);
      await waitForWorkspaceCards(page);
      await page.waitForFunction(async () => {
        const id = document.querySelector(".case-link.active")?.getAttribute("data-case-id");
        return !!id && (await (await fetch("/api/cases/" + encodeURIComponent(id))).json()).view.case.phase === "PRESENT_RESULTS";
      });
      const recovered = await view(page);
      assert.deepEqual(recovered.restaurant.intentDraft,initial.restaurant.intentDraft);
      assert.equal(await retry.isVisible(),false);
      assert.equal(host.searches.length,1);
    } finally {
      await context.close();
      await host.close();
    }
  });
}
