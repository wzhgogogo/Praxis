// Component controls construct discovery cores directly; they do not prove production assembly wiring.
import assert from "node:assert/strict";
import test from "node:test";
import { RestaurantExecutionRouter } from "../../../application/restaurant-execution-router.js";
import { restaurantSearchIntentFingerprint, type RestaurantTaskState } from "../../../domains/restaurant/contracts.js";
import { GooglePlacesClient } from "../../../integrations/google/google-places-client.js";
import { GooglePlacesRestaurantSearch } from "../../../integrations/google/google-places-restaurant-search.js";
import { NativeRestaurantSearch } from "../../../integrations/restaurant-search/native-restaurant-search.js";
import { tabelogDiscoveryPack,discoveryPackNetworkPolicy } from "../../../integrations/restaurant-search/source-packs.js";
import { center, date, reference, sourcePages } from "./native-fixed-source-pages.js";

const fixtureRetrieval={decide:async()=>({accepted:true,keyword:"omakase",criterionRef:"criterion:0",reason:"Scripted retrieval control."})};

test("native source session acquisition consumes the remaining source window and retains an unstarted detail entrance", async t => {
  let elapsed=0;t.mock.method(Date,'now',()=>elapsed);
  const navigations: string[] = [];
  const delayed = sourcePages("TABELOG_DELIVERS", navigations);
  const browser = { openSession: async (input: { signal: AbortSignal }) => {
    elapsed+=20;
    return delayed.openSession(input);
  } };
  const locality = new GooglePlacesRestaurantSearch(new GooglePlacesClient({ apiKey: "fixture-only", fetchImplementation: async () => {
    throw new Error("coordinates avoid Google resolution");
  } }), () => reference.toISOString(), 10, { maxRequests: 100 });
  const native = new NativeRestaurantSearch(browser, locality, fixtureRetrieval, () => reference.toISOString(), undefined, undefined, undefined, undefined, { maxAutomaticElapsedMs: 300_000,  maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, maxOperationsPerCandidate: 24 });
  const intent = {
    timezone: "Asia/Tokyo" as const, target: { goal: "AVAILABILITY" as const, query: "omakase" }, date,
    timeWindow: { earliest: "19:00", latest: "19:00" }, area: { query: "Shibuya", coordinates: { ...center, observedAt: reference.toISOString(), source: "MANUAL_PLACE" as const } },
    criteria: [{ text: "omakase", polarity: "POSITIVE" as const, strength: "HARD" as const }],
  };
  const result = await native.search({ intent, continuation: {
    intentFingerprint: restaurantSearchIntentFingerprint(intent), usedPageTokens: [], pagesRead: 0, exhausted: false,
    sourceProgress: { sourceId: "tabelog", inspectedSourceIds: [], detailAttempts: 0, pagesRead: 0, elapsedMs: 69_999,
      pendingSourceIds: ["tokyo/A1304/A130401/100"], pendingSourceEntries: [{ sourceEntityId: "tokyo/A1304/A130401/100", sourceUrl: "https://tabelog.com/tokyo/A1304/A130401/100/", observedAt: reference.toISOString() }] },
  } }, new AbortController().signal);
  assert.equal(navigations.length, 0, "a session that misses the remaining source window cannot begin detail navigation");
  assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceTimeLimitReached, true);
  assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceElapsedCapMs, 70_000);
  assert.deepEqual(result.continuation?.sourceProgress?.pendingSourceIds, ["tokyo/A1304/A130401/100"]);
});

test("the production Router advances the default three-pack cursor and reaches Google Nearby Search after bounded source batches", async () => {
  const navigations: string[] = [];
  const browser = sourcePages("BOTH_BOUNDED_EMPTY", navigations,undefined,undefined,undefined,{guardedReadBoundary:true});
  const nearbyRequests: unknown[] = [];
  const sourceLabels = new Set<string>();
  const google = new GooglePlacesRestaurantSearch(new GooglePlacesClient({
    apiKey: "fixture-only",
    fetchImplementation: async (url, init) => {
      assert.equal(String(url), "https://places.googleapis.com/v1/places:searchNearby");
      const body = JSON.parse(String(init?.body));
      nearbyRequests.push(body);
      return new Response(JSON.stringify({ places: [{
        id: "nearby-directory-result", displayName: { text: "Nearby restaurant" },
        formattedAddress: "Shibuya, Tokyo", location: center, types: ["restaurant"],
        addressComponents: [{ longText: "Shibuya", types: ["locality"] }],
      }] }), { status: 200, headers: { "content-type": "application/json" } });
    },
  }), () => reference.toISOString(), 10, { maxRequests: 100 });
  const native = new NativeRestaurantSearch(browser, google, fixtureRetrieval, () => reference.toISOString(), undefined, {decide:async()=>({type:"REQUEST_HUMAN_HELP",reason:"Bounded constructed empty source; advance to next source"})}, undefined, event => { if (event.stage === "DISCOVERY") sourceLabels.add(event.source); }, { maxAutomaticElapsedMs: 300_000,  maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, maxOperationsPerCandidate: 24 },discoveryPackNetworkPolicy());
  const router = new RestaurantExecutionRouter(native, {
    executionRoute: "STRUCTURED_ADAPTER",
    async check() { return { offers: [], availabilityChecks: {}, evidence: [], metadata: { provider: "FIXTURE", route: "STRUCTURED_ADAPTER", latencyMs: 0 } }; },
  }, { structuredReadTimeoutMs: 8_000, browserReadTimeoutMs: 20_000 });
  const intentDraft: NonNullable<RestaurantTaskState["intentDraft"]> = {
    schemaVersion: "3" as const, timezone: "Asia/Tokyo", target: { goal: "AVAILABILITY" as const, query: "nearby dinner" },
    date, timeWindow: { earliest: "19:00", latest: "19:00" }, partySize: 2,
    area: { query: "Shibuya", coordinates: { ...center, observedAt: reference.toISOString(), source: "MANUAL_PLACE" as const } }, criteria: [],
  };
  let state: RestaurantTaskState = { schemaVersion: "25", phase: "UNDERSTANDING", intentDraft, candidates: [], availability: {}, availabilityChecks: {}, readEvidence: [], searchRevision: 0 };
  const first = await router.execute({ type: "SEARCH_RESTAURANTS" }, state, reference.toISOString(), "phase2-router-pack");
  assert.equal(first.event?.type, "SEARCH_COMPLETED");
  if (first.event?.type !== "SEARCH_COMPLETED") throw new Error("expected first discovery result");
  assert.equal(first.event.continuation?.discoveryPlan?.entries[first.event.continuation.discoveryPlan.cursor]?.sourceId, "tablecheck");
  assert.equal(first.event.candidates.length,1,"Google supplements the native batch before candidate reads");
  assert.equal(first.event.metadata?.supplementaryDiscovery?.sourceId,"google-places");
  state = { ...state, phase: "SEARCHING" as const, searchContinuation: first.event.continuation! };
  const second = await router.execute({ type: "SEARCH_RESTAURANTS" }, state, reference.toISOString(), "phase2-router-pack");
  assert.equal(second.event?.type, "SEARCH_COMPLETED");
  if (second.event?.type !== "SEARCH_COMPLETED") throw new Error("expected reservation-only fallback");
  assert.equal(second.event.candidates.length, 0, "Empty fallback does not manufacture candidates");
  assert.deepEqual(nearbyRequests, [{ includedTypes: ["restaurant"], maxResultCount: 20, locationRestriction: { circle: { center, radius: 1_000 } } }]);
  assert.equal(second.event.continuation?.exhausted, true);
  assert.equal(navigations.some((url) => url.includes("tablecheck.com")), true);
  assert.deepEqual([...sourceLabels], ["TABELOG", "TABLECHECK"]);
});

// Verifies the actual Native → Executor → browser decision boundary; no source page reconstruction.
test("coordinate-only discovery passes source-attributed address observations, including failure, to browser input", async () => {
  for (const failure of [false, true]) {
    const modelInputs: unknown[] = [];
    const locality = new GooglePlacesRestaurantSearch(new GooglePlacesClient({ apiKey: "fixture", fetchImplementation: async () => new Response(JSON.stringify({ results: [{ addressComponents: [{ longText: "Observed district", types: ["sublocality"] }] }] }), { status: failure ? 403 : 200 }) }), () => reference.toISOString(), 10, { maxRequests: 1 });
    let url = "https://tabelog.com/en/";
    const session = { metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM" as const, engine: "CHROMIUM" as const, startedAt: reference.toISOString(),readNetworkBoundary:"INSTALLED" as const },
      navigate: async (next: string) => { url = next; }, snapshot: async () => ({ url, title: "Public directory", text: "Choose an observed region", html: "<main>Choose an observed region</main>" }),
      click: async () => {}, fill: async () => {}, select: async () => [], waitFor: async () => {}, screenshot: async () => new Uint8Array(), close: async () => {},
    };
    const search = new NativeRestaurantSearch({ openSession: async () => session }, locality, fixtureRetrieval, () => reference.toISOString(), undefined, { decide: async input => { modelInputs.push(input.goal.location); return { type: "REQUEST_HUMAN_HELP", reason: "Fixture input observed; stop without navigation" }; } }, undefined, undefined, { maxAutomaticElapsedMs: 300_000,  maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, maxOperationsPerCandidate: 24 }, discoveryPackNetworkPolicy([tabelogDiscoveryPack]), [tabelogDiscoveryPack]);
    await search.search({ intent: { timezone: "Asia/Tokyo", area: { query: "nearby", coordinates: { latitude: 35.66, longitude: 139.7, observedAt: reference.toISOString(), source: "EVALUATION" } }, criteria: [], target: { goal: "RECOMMENDATION", query: "restaurants nearby" } }, readRunId: `coordinate-input-${failure}` }, new AbortController().signal);
    assert.equal(modelInputs.length, 1);
    assert.deepEqual(modelInputs[0], { latitude: 35.66, longitude: 139.7, radiusMeters: 1000,label:"nearby",name:"nearby",areaMatchBasis:"TASK_LOCATION_RADIUS",
      ...(!failure ? { addressComponents: [{ longText: "Observed district", types: ["sublocality"] }] } : {}),
      addressObservation: { source: "GOOGLE_GEOCODING", observedAt: reference.toISOString(), status: failure ? "UNAVAILABLE" : "OBSERVED", ...(failure ? { reasonCode: "GOOGLE_SERVICE_QUOTA_OR_PERMISSION" } : {}) } });
    assert.equal(locality.googleRequestUsage(`coordinate-input-${failure}`).total, 1);
  }
});

import {BrowserTaskExecutor} from '../../../infrastructure/browser/browser-task-executor.js';
test('two-stall source outcome advances its source scope without BUSINESS failure or requeue',async t=>{
 t.mock.method(BrowserTaskExecutor.prototype,'runSkill',async()=>({status:'NO_SAFE_ACTION' as const,reasonCode:'NO_PROGRESS',snapshot:{url:tabelogDiscoveryPack.browser!.startupUrl!,title:'Observed incomplete list',text:'',html:''},controls:[]}));
 const browser=sourcePages('BOTH_BOUNDED_EMPTY',[],undefined,undefined,undefined,{guardedReadBoundary:true});
 const locality=new GooglePlacesRestaurantSearch(new GooglePlacesClient({apiKey:'fixture-only',fetchImplementation:async()=>{throw Error('Coordinates avoid external resolution');}}),()=>reference.toISOString(),10,{maxRequests:10});
 const native=new NativeRestaurantSearch(browser,locality,fixtureRetrieval,()=>reference.toISOString(),undefined,undefined,undefined,undefined,{maxAutomaticElapsedMs:300_000,maxModelCallsPerCandidate:6,maxModelCallsTotal:12,maxOperationsPerCandidate:24},discoveryPackNetworkPolicy(),[tabelogDiscoveryPack]);
 const result=await native.search({intent:{timezone:'Asia/Tokyo',target:{goal:'AVAILABILITY',query:'nearby'},area:{query:'Shibuya',coordinates:{...center,observedAt:reference.toISOString(),source:'MANUAL_PLACE'}},criteria:[]}},new AbortController().signal);
 assert.equal(result.metadata.nativeDiscoveryFunnel?.progressionReason,'NO_PROGRESS');
 assert.equal(result.metadata.failureCode,undefined);assert.equal(result.continuation?.lastFailureCode,undefined);
 assert.equal(result.continuation?.discoveryPlan?.cursor,1);assert.equal(result.continuation?.exhausted,true);
 assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceExhausted,'UNKNOWN');
});

test("native identity discovery stops after consecutive missing coordinates without admitting ungrounded outlets", async () => {
  const navigations: string[] = [];
  const browser = sourcePages("TABELOG_DELIVERS", navigations, undefined, undefined, undefined, {guardedReadBoundary:true});
  const bareIdentity = {
    async openSession(input: Parameters<typeof browser.openSession>[0]) {
      const session = await browser.openSession(input);
      const snapshot = session.snapshot.bind(session);
      session.snapshot = async () => {
        const page = await snapshot();
        if (["/tokyo/A1304/A130401/100/", "/tokyo/A1304/A130401/101/"].includes(new URL(page.url).pathname)) {
          const html = page.html.replace(/"geo":{[^}]+}/g, '"geo":{}');
          return {...page, html, visibleHtml:html};
        }
        return page;
      };
      return session;
    },
  };
  const locality = new GooglePlacesRestaurantSearch(new GooglePlacesClient({
    apiKey:"fixture", fetchImplementation:async()=>{throw new Error("no Google read in this fixture");},
  }), () => reference.toISOString(), 10, {maxRequests:0});
  const identityLabels = new Set<string>();
  const search = new NativeRestaurantSearch(bareIdentity, locality, fixtureRetrieval, () => reference.toISOString(), undefined,
    undefined, undefined, event => { if (event.stage === "IDENTITY") identityLabels.add(event.source); },
    {maxAutomaticElapsedMs:300_000,maxModelCallsPerCandidate:6,maxModelCallsTotal:12,maxOperationsPerCandidate:24},
    discoveryPackNetworkPolicy([tabelogDiscoveryPack]), [tabelogDiscoveryPack]);
  const intent = {
    timezone:"Asia/Tokyo" as const, target:{goal:"AVAILABILITY" as const,query:"omakase"}, date,
    timeWindow:{earliest:"19:00",latest:"19:00"}, area:{query:"Shibuya",coordinates:{...center,observedAt:reference.toISOString(),source:"MANUAL_PLACE" as const}}, criteria:[],
  };
  const entries = [100, 101, 102].map(id => ({sourceEntityId:"tokyo/A1304/A130401/"+id,
    sourceUrl:"https://tabelog.com/tokyo/A1304/A130401/"+id+"/", observedAt:reference.toISOString()}));
  const result = await search.search({intent,continuation:{
    intentFingerprint:restaurantSearchIntentFingerprint(intent), usedPageTokens:[],pagesRead:1,exhausted:false,
    sourceProgress:{sourceId:"tabelog",inspectedSourceIds:[],detailAttempts:0,pagesRead:1,
      pendingSourceIds:entries.map(e=>e.sourceEntityId),pendingSourceEntries:entries},
  }},new AbortController().signal);
  assert.deepEqual([...identityLabels],["TABELOG"]);
  assert.equal(result.metadata.nativeDiscoveryFunnel?.progressionReason,"NO_PROGRESS");
  assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceExhausted,false,"the unvisited outlet remains unknown");
  assert.equal(result.metadata.nativeDiscoveryFunnel?.inspectedOutlets,2);
  assert.deepEqual(navigations,entries.slice(0,2).map(e=>e.sourceUrl));
  assert.equal(result.candidates.length,0);
});

for (const boundary of ["listing","source-before-list","details"] as const) test(`Tabelog ${boundary} deadline keeps only admitted outlets`, async t => {
  let elapsed = 0;
  t.mock.method(Date,"now",()=>elapsed);
  t.mock.timers.enable({apis:["setTimeout"]});
  const navigations: string[] = [];
  const pages = sourcePages("TABELOG_DELIVERS",navigations,undefined,undefined,undefined,{guardedReadBoundary:true});
  const runtime = {async openSession(input:Parameters<typeof pages.openSession>[0]){
    const session = await pages.openSession(input);
    const navigate = session.navigate.bind(session);
    session.navigate = async url => {
      if (!navigations.length && boundary !== "details") elapsed = boundary === "listing" ? 12_000 : 44_000;
      if (boundary === "details" && url.includes("/101/")) elapsed = 46_000;
      await navigate(url);
    };
    return session;
  }};
  const locality = new GooglePlacesRestaurantSearch(new GooglePlacesClient({apiKey:"fixture-only",fetchImplementation:async()=>{throw Error("No external resolution");}}),
    ()=>reference.toISOString(),10,{maxRequests:10});
  let listDecisions = 0;
  const native = new NativeRestaurantSearch(runtime,locality,fixtureRetrieval,()=>reference.toISOString(),undefined,
    {async decide(_input, options) {
      listDecisions++;
      const window = boundary === "listing" ? 45_000 : 16_000;
      t.mock.timers.tick(window - 1);
      assert.equal(options?.signal?.aborted, false, "listing gets the allotted window after startup");
      t.mock.timers.tick(1);
      elapsed += window;
      assert.equal(options?.signal?.aborted, true, "active model sees cancellation at the deadline");
      return { type: "COMPLETE", reason: "Attempt to confirm the public list after the deadline" };
    }},undefined,undefined,
    {maxAutomaticElapsedMs:60_000,maxModelCallsPerCandidate:6,maxModelCallsTotal:24,maxOperationsPerCandidate:24},discoveryPackNetworkPolicy([tabelogDiscoveryPack]),[tabelogDiscoveryPack]);
  const intent = {timezone:"Asia/Tokyo" as const,area:{query:"Shibuya",coordinates:{...center,observedAt:reference.toISOString(),source:"MANUAL_PLACE" as const}},
    target:{goal:"RECOMMENDATION" as const,query:"Dinner"},criteria:[]};
  const pending = [100,101].map(id=>({sourceEntityId:`tokyo/A1304/A130401/${id}`,sourceUrl:`https://tabelog.com/tokyo/A1304/A130401/${id}/`,observedAt:reference.toISOString()}));
  const continuation = boundary !== "details" ? undefined : {
    intentFingerprint:restaurantSearchIntentFingerprint(intent),usedPageTokens:[],pagesRead:0,exhausted:false,
    sourceProgress:{sourceId:"tabelog",inspectedSourceIds:[],detailAttempts:0,pagesRead:0,elapsedMs:24_000,
      pendingSourceEntries:pending,pendingSourceIds:pending.map(entry=>entry.sourceEntityId)},
  };
  const result = await native.search({intent,...(continuation?{continuation}:{})},new AbortController().signal);
  assert.equal(result.metadata.failureCode,"BROWSER_BUDGET_EXHAUSTED");
  assert.equal(listDecisions, boundary === "details" ? 0 : 1, "cold startup must leave time for list interaction");
  assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceElapsedCapMs,70_000);
  assert.equal(result.metadata.nativeDiscoveryFunnel?.sourceElapsedMs,boundary === "listing" ? 57_000 : boundary === "source-before-list" ? 60_000 : 70_000);
  if(boundary!=="details") assert.equal(result.candidates.length,0);
  else {
    assert.equal(result.candidates.length,1);
    assert.equal(result.candidates[0]!.restaurant.sourceIds.tabelog,pending[0]!.sourceEntityId);
    assert.ok(result.evidence.some(row=>row.candidateId===result.candidates[0]!.restaurant.id));
  }
});

for (const city of ["Tokyo","Shinjuku City"] as const) test("native city details require matching structured address and coordinates on the same outlet: "+city, async () => {
  const browser = sourcePages("TABELOG_DELIVERS", [], undefined, undefined, undefined, {guardedReadBoundary:true});
  const locality = new GooglePlacesRestaurantSearch(new GooglePlacesClient({
    apiKey:"fixture", fetchImplementation:async()=>{throw new Error("no Google read in this fixture");},
  }));
  const native = new NativeRestaurantSearch({
    async openSession(input) {
      const session = await browser.openSession(input);
      const snapshot = session.snapshot.bind(session);
      session.snapshot = async () => {
        const page = await snapshot();
        const addressRegion = page.url.endsWith("/101/") && city==="Tokyo" ? "Kanagawa" : "Tokyo";
        const addressLocality = page.url.endsWith("/101/") ? "Shinjuku Shibuya Tokyo" : "Nishishinjuku Shinjuku Tokyo";
        const html = page.html.replace(/"address":"[^"]+"/, JSON.stringify({address:{addressRegion,addressLocality}}).slice(1,-1));
        return {...page, html, visibleHtml:html};
      };
      return session;
    },
  },locality,fixtureRetrieval,()=>reference.toISOString(),undefined,undefined,undefined,undefined,
    {maxAutomaticElapsedMs:300_000,maxModelCallsPerCandidate:6,maxModelCallsTotal:12,maxOperationsPerCandidate:24},
    discoveryPackNetworkPolicy([tabelogDiscoveryPack]), [tabelogDiscoveryPack]);
  const intent = {timezone:"Asia/Tokyo" as const, target:{goal:"RECOMMENDATION" as const,query:"dinner"},area:{query:city},criteria:[]};
  const entries = [100,101].map(id=>({sourceEntityId:"tokyo/A1304/A130401/"+id,
    sourceUrl:"https://tabelog.com/tokyo/A1304/A130401/"+id+"/",observedAt:reference.toISOString()}));
  const result = await native.search({intent,continuation:{
    intentFingerprint:restaurantSearchIntentFingerprint(intent),usedPageTokens:[],pagesRead:1,exhausted:false,
    locationContext:{...center,latitude:center.latitude+0.04,label:city,areaMatchBasis:"ADMINISTRATIVE_AREA",
      level:city==="Tokyo"?"administrative_area_level_1":"locality",region:"Tokyo",
      addressComponents:[{longText:"Tokyo",types:["administrative_area_level_1"]},{longText:"Shinjuku City",types:["locality"]}]},
    sourceProgress:{sourceId:"tabelog",inspectedSourceIds:[],detailAttempts:0,pagesRead:1,
      pendingSourceEntries:entries,pendingSourceIds:entries.map(e=>e.sourceEntityId)},
  }},new AbortController().signal);
  assert.equal(result.metadata.nativeDiscoveryFunnel?.inspectedOutlets,2);
  assert.deepEqual(result.candidates.map(c=>c.restaurant.sourceIds.tabelog),[entries[0]!.sourceEntityId]);
});
