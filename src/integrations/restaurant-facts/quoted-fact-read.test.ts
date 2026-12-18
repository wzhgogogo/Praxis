import assert from "node:assert/strict";
import test from "node:test";
import type { ModelGateway } from "../../core/model/contracts.js";
import type { BrowserRuntime } from "../../infrastructure/browser/browser-runtime.js";
import { createLiveReadAssembly } from "../restaurant-search/live-read-assembly.js";
import { tabelogDiscoveryPack } from "../restaurant-search/source-packs.js";
import { GooglePlacesClient } from "../google/google-places-client.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET } from "../../application/live-read-investigation-budget.js";
import type { RestaurantSearchIntent } from "../../domains/restaurant/contracts.js";
import { composeNativeRestaurantRead } from "../restaurant-search/native-read-composition.js";
import { NativeSourceFactRead } from "./native-source-facts.js";
import { assessRestaurantConditions } from "../../domains/restaurant/condition-states.js";
const url="https://tabelog.com/en/tokyo/A1301/A130101/13111111/",time="2026-10-29T10:00:00Z";
const candidate={restaurant:{id:"quoted-merchant",outletName:"Public Venue",address:"1 Ginza, Tokyo",sourceIds:{tabelog:"tokyo/A1301/A130101/13111111",tabelogNativeDetailUri:url},provenance:{}},matchReasons:[],warnings:[],executionConfidence:"HIGH" as const};
const text="We serve sushi cuisine.";
const page={url,title:"Public Venue",text:[candidate.restaurant.outletName,candidate.restaurant.address,text].join("\n"),html:`<link rel="canonical" href="${url}"><script type="application/ld+json">${JSON.stringify({"@type":"Restaurant",name:candidate.restaurant.outletName,address:candidate.restaurant.address})}</script><h1>Public Venue</h1><p>${text}</p>`,settlement:"SETTLED" as const};
const runtime:BrowserRuntime={async openSession(){return {metadata:{runtimeProvider:"LOCAL_PLAYWRIGHT_CHROMIUM",engine:"CHROMIUM",startedAt:time},async navigate(target){assert.equal(target,url);},async snapshot(){return page;},async observeControls(){return[];},async click(){},async fill(){},async select(){return[];},async waitFor(){},async waitForSettled(){return true;},async screenshot(){return new Uint8Array();},async close(){}};}};
const limits={maxAutomaticElapsedMs:30000,maxModelCallsPerCandidate:6,maxModelCallsTotal:12,maxOperationsPerCandidate:24};
const intent={timezone:"Asia/Tokyo" as const,area:{query:"Ginza"},criteria:[{text:"sushi",strength:"HARD" as const,polarity:"POSITIVE" as const}]};

test("shared Web/Hybrid fact composition answers from class-free merchant prose through model citations",async()=>{
 const calls:string[]=[];
 const gateway:ModelGateway={async complete(request){
  calls.push(request.purpose);const data=JSON.parse(request.messages[1]!.content);
  let output;
  if(request.purpose==="restaurant_source_facts"){
   const row=data.sourceDocument.statements.find((s:{text:string})=>s.text===text);
   output={selections:[{firstStatementId:row.id,lastStatementId:row.id,role:"CATEGORY",priceStatementId:""}]};
  }else{
   assert.equal(request.purpose,"restaurant_fact_judgment");const doc=data.sourceDocuments[0];const row=doc.statements.find((s:{text:string})=>s.text===text);
   output={sourceSelections:[{documentId:doc.id,statementIds:[row.id]}],judgments:[{criterion:"sushi",outcome:"SUPPORTED",scope:"RESTAURANT_CATEGORY_TYPE",evidenceIds:[doc.id]}]};
  }
  return {invocationId:"source-fixture",provider:"FIXTURE",model:"fixture",finishReason:"TOOL_CALLS",latencyMs:0,outputText:JSON.stringify(output)};
 }};
 const google={async inspectFacts(){throw Error("native-bound reads must not invoke Google");}} as unknown as Parameters<typeof composeNativeRestaurantRead>[0];
 const assembly=composeNativeRestaurantRead(google,runtime,gateway,{totalModelCalls:0},undefined,undefined,()=>time,limits,limits);
 const result=await assembly.facts.inspectFacts({candidateIds:[candidate.restaurant.id],candidates:[candidate],intent,readRunId:"g3-quoted-facts"},new AbortController().signal);
 assert.equal(assessRestaurantConditions(intent,result.evidence)[0]?.status,"MET","the actual shared composition must retain a verbatim source role when private fields are absent");
 assert.deepEqual(calls,["restaurant_source_facts","restaurant_fact_judgment"]);
 assert.ok(result.evidence.some(f=>f.sourceFieldQuotes?.some(q=>q.quote===text&&q.sourceUrl===url)),"current same-outlet quotation reaches the real evidence result");
});

test("G1 page capture keeps identity and source text without spending a fact or menu model call",async()=>{
 let judgments=0,quotes=0,pages=0;
 const sourceModel:ModelGateway={async complete(){quotes++;throw Error("question acquisition must not interpret menus");}};
 const reader=new NativeSourceFactRead(limits,runtime,{async judge(){judgments++;return {evidence:[]};}},()=>time,undefined,undefined,undefined,undefined,()=>{pages++;},sourceModel);
 const result=await reader.inspectFacts({candidateIds:[candidate.restaurant.id],candidates:[candidate],intent,readRunId:"question-run",capturePagesOnly:true},new AbortController().signal);
 assert.equal(pages,1,"existing HIGH identity verification precedes the source observer");
 assert.equal(judgments,0,"a page question does not repeat the original HARD interpretation");assert.equal(quotes,0);
 assert.ok(result.evidence.some(e=>e.kind==="ENTITY_MATCH"&&e.entityMatch?.confidence==="HIGH"));
});

for (const [offering, supported] of [["sushi omakase", true], ["sushi", false]] as const) {
  test("Google-listed Tabelog availability reuses the bound merchant page for HARD facts: " + offering, async () => {
    const ids = { googleWebsiteUri: url };
    const address = "Japan, 〒104-0061 Tokyo, Chuo City, Ginza, 7-chōme−10−８ 第五太陽ビル 902";
    const listed = { ...candidate, restaurant: { ...candidate.restaurant, address, sourceIds: ids } };
    const id = listed.restaurant.id;
    const date = "2026-10-29";
    const runId = "verified-tabelog-facts";
    const timeWindow = { earliest: "19:00", latest: "19:00" };
    const requested: RestaurantSearchIntent = {
      timezone: "Asia/Tokyo", target: { goal: "AVAILABILITY", selectionScope: "OPEN_ENDED", query: "sushi omakase" },
      date, partySize: 2, timeWindow, criteria: [{ text: "sushi omakase", polarity: "POSITIVE", strength: "HARD" }],
    };
    const statement = "We serve " + offering + ".";
    const merchantPage = {
      ...page,
      text: [listed.restaurant.outletName, listed.restaurant.address, statement, "予約", date, "2 guests", "19:00"].join("\n"),
      html: page.html.replace(text, statement).replace(candidate.restaurant.address, address)
        + '<p class="rstinfo-table__address">' + address + "</p>" + '<select name="party"><option value="2" selected>2</option></select>'
        + '<select name="date"><option value="' + date + '" selected>' + date + '</option></select>'
        + '<button class="slot is-available" data-time="19:00">19:00</button>',
      responses: [{ url: "https://tabelog.com/en/booking/calendar/find_vacancy/?rst_id=13111111&svd=20261029&svps=2",
        status: 200, observedAt: time, sequence: 1, body: { base_date: { year: 2026, month: 10, day: 29 }, members: 2,
          selection: { 0: { time: "19:00", url: "/en/booking/form_course/new?rcd=13111111&member=2&visit_date=20261029&visit_time=1900" } } } }],
    };
    let opened = 0;
    const identityDiagnostics: unknown[] = [];
    const navigations: string[] = [];
    const purposes: string[] = [];
    const browser: BrowserRuntime = { async openSession() {
      opened++;
      const session = await runtime.openSession({ signal: AbortSignal.timeout(1000) });
      return { ...session, async navigate(target) { navigations.push(target); assert.equal(target, url); }, async snapshot() { return merchantPage; } };
    } };
    const model: ModelGateway = { async complete(request) {
      purposes.push(request.purpose);
      const input = JSON.parse(request.messages[1]!.content);
      let output: object;
      if (request.purpose === "restaurant_source_facts") {
        const row = input.sourceDocument.statements.find((s: { text: string }) => s.text === statement);
        assert.ok(row);
        output = { selections: [{ firstStatementId: row.id, lastStatementId: row.id, role: "CATEGORY", priceStatementId: "" }] };
      } else if (request.purpose === "restaurant_fact_judgment") {
        const doc = input.sourceDocuments[0];
        const row = doc.statements.find((s: { text: string }) => s.text === statement);
        assert.ok(row, "merchant prose is supplied to the real judgment pipeline");
        output = supported ? {
          sourceSelections: [{ documentId: doc.id, statementIds: [row.id] }],
          judgments: [{ criterion: "sushi omakase", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [doc.id] }],
        } : { sourceSelections: [], judgments: [] };
      } else {
        assert.equal(request.purpose, "browser_read_decide");
        output = { action: "REQUEST_HUMAN_HELP", targetRef: "", authoritativeField: "NONE", requestedState: "NONE", reason: "No further public facts in the fixture" };
      }
      return { invocationId: request.purpose, provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS",
        latencyMs: 0, outputText: JSON.stringify(output) };
    } };
    const assembly = createLiveReadAssembly({ ...LIVE_READ_DEBUG_INVESTIGATION_BUDGET, packs: [tabelogDiscoveryPack] }, {
      browser, model, clock: { now: () => new Date(time) }, currentTaskId: () => runId,
      onTabelogIdentityDiagnostic: diagnostic => identityDiagnostics.push(diagnostic),
      google: new GooglePlacesClient({ apiKey: "fixture", fetchImplementation: async () => assert.fail("No real Google or website reads") }),
    });
    const signal = AbortSignal.timeout(5000);
    await assembly.availability.withReadRun(async () => {
      const availability = await assembly.availability.check({
        selectionScope: "OPEN_ENDED", candidateIds: [id], candidates: [listed],
        date, timeWindow, partySize: 2, hardCriteria: ["sushi omakase"],
      }, signal, runId);
      assert.equal(availability.availabilityChecks[id]?.status, "AVAILABLE", JSON.stringify({ checks: availability.availabilityChecks, identityDiagnostics }));
      assert.ok(availability.offers.some(offer => offer.restaurantId === id && offer.dateTime.includes("T19:00")));
      assert.ok(availability.evidence.some(item => item.kind === "ENTITY_MATCH" && item.provider === "TABELOG"
        && item.candidateId === id && item.sourceUrl === url && item.entityMatch?.confidence === "HIGH"));
      const beforeFacts = opened;
      const beforeFactNavigation = navigations.length;
      const facts = await assembly.facts.inspectFacts({ candidates: [listed], candidateIds: [id], intent: requested,
        sourceEvidence: availability.evidence, readRunId: runId }, signal);
      assert.equal(facts.factChecks[id]?.sourceProvider, "TABELOG", JSON.stringify(facts.factChecks));
      assert.equal(opened - beforeFacts, supported ? 0 : 1, "only insufficient retained text starts a native fact read");
      assert.ok(purposes.includes("restaurant_fact_judgment"));
      assert.equal(assessRestaurantConditions(requested, [...availability.evidence, ...facts.evidence])[0]?.status, supported ? "MET" : "NOT_CHECKED");
      assert.deepEqual(navigations.slice(beforeFactNavigation), supported ? [] : [url]);
    }, runId, signal);
  });
}

test("late extracted exclusion and qualifiers reach HARD judgment under the original document cap", async () => {
  const late = "We do not offer a la carte service.";
  const lines = [candidate.restaurant.outletName,candidate.restaurant.address,
    ...Array.from({length:101},(_,i) => "public detail " + i), late, "Dinner only."];
  const longPage = {...page, text:lines.join("\n"), html:page.html+lines.slice(2).map(line=>"<p>"+line+"</p>").join("")};
  const browser:BrowserRuntime = {async openSession(options) {
    return {...await runtime.openSession(options), async snapshot(){return longPage;}};
  }};
  const source: ModelGateway = { async complete(request) {
    assert.equal(request.purpose, "restaurant_source_facts");
    const id = JSON.parse(request.messages[1]!.content).sourceDocument.statements[103].id;
    return {invocationId:"late",provider:"FIXTURE",model:"fixture",finishReason:"TOOL_CALLS",latencyMs:1,
      outputText:JSON.stringify({selections:[{role:"CATEGORY",firstStatementId:id,lastStatementId:id,priceStatementId:""}]})};
  }};
  const seen:string[]=[];
  const reader=new NativeSourceFactRead(limits,browser,{async judge(input){
    const doc = input.sourceDocuments?.[0];
    if (doc) {
      assert.ok(doc.statements.length<=50 && doc.statements.reduce((sum,s)=>sum+s.text.length,0)<=6000);
      for (const s of doc.statements) if (s.id.endsWith(":103") || s.id.endsWith(":104")) {
        assert.equal(doc.statementSourceFields?.[s.id],"SOURCE_TEXT");
        seen.push(s.text);
      }
    }
    return {evidence:[]};
  }},()=>time,undefined,undefined,undefined,undefined,undefined,source);
  await reader.inspectFacts({candidateIds:[candidate.restaurant.id],candidates:[candidate],intent:{...intent,
    criteria:[{text:"a la carte",strength:"HARD",polarity:"POSITIVE"}]}},new AbortController().signal);
  assert.deepEqual(seen.slice(0,2),[late,"Dinner only."]);
});

test("a cited allergy refusal ends native investigation before a subsequent call can hit reserve", async () => {
  let followUps=0;
  const refusal = { evidenceId:"merchant-refusal", candidateId:candidate.restaurant.id, kind:"RESTAURANT_FACT" as const,
    provider:"MODEL_JUDGMENT" as const, observedAt:time, requestFingerprint:"refusal", claims:{violatedHardCriteria:["shellfish allergy"]} };
  const reader = new NativeSourceFactRead(limits,runtime,{async judge(){return {evidence:[refusal]};}},()=>time,
    {async decide(){followUps++;throw Error("No further action after refusal");}});
  const result = await reader.inspectFacts({candidateIds:[candidate.restaurant.id],candidates:[candidate],intent:{
    ...intent,criteria:[...intent.criteria,{text:"shellfish allergy",strength:"HARD",polarity:"POSITIVE"}]}},new AbortController().signal);
  assert.equal(followUps,0);
  assert.ok(result.evidence.some(item=>item.evidenceId===refusal.evidenceId));
});
