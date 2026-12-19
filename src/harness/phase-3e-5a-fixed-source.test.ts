import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import type { ModelGateway } from "../core/model/contracts.js";
import type { RestaurantAgentContext } from "../domains/restaurant/agent-context.js";
import { prepareBookingHandoff } from "../domains/restaurant/booking-handoff.js";
import {
  restaurantAvailabilityRequestFingerprint,
  type RestaurantCriterion, type RestaurantReadEvidence, type RestaurantSearchRequest,
} from "../domains/restaurant/contracts.js";
import { completeRestaurantIntent } from "../domains/restaurant/intent-state.js";
import { restaurantReadyCandidateIds } from "../domains/restaurant/read-assessment.js";
import { groundRestaurantWebsiteFacts, groundTableCheckAvailability } from "../domains/restaurant/read-grounding.js";
import type { RestaurantSemanticFact } from "../domains/restaurant/semantic-proposal.js";
import { response, strictAction } from "./restaurant-read-test-fixtures.js";
import { ModelRestaurantFactJudgment } from "../integrations/restaurant-facts/model-fact-judgment.js";
import { createLiveReadAssembly } from "../integrations/restaurant-search/live-read-assembly.js";
import { googlePlacesDiscoveryPack } from "../integrations/restaurant-search/source-packs.js";
import { GooglePlacesClient } from "../integrations/google/google-places-client.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET } from "../application/live-read-investigation-budget.js";
import { createHybridReadComposition } from "../eval/restaurant/agent-loop/hybrid-read-composition.js";

const input = JSON.parse(await readFile(new URL("../eval/restaurant/agent-loop/cases/phase-3e-5a-fixed-source-inputs.json", import.meta.url), "utf8")) as {
  referenceTime: string; timezone: "Asia/Tokyo"; messages: Record<string, string>;
};
const clock = { now: () => new Date(input.referenceTime) };
const positive = (text: string, strength: RestaurantCriterion["strength"] = "HARD"): RestaurantCriterion =>
  ({ text, polarity: "POSITIVE", strength });
const negative = (text: string): RestaurantCriterion => ({ text, polarity: "NEGATIVE", strength: "HARD" });

interface Outlet {
  name: string;
  primaryType: string;
  quote: string;
  categories?: string[];
  unknownScope?: "OTHER";
  judgments?: Record<string, "SUPPORTED" | "CONFLICT" | "UNKNOWN">;
}
interface Case {
  id: string;
  topic: string;
  area: string;
  alternatives?: string[];
  period?: string;
  keyword?: string;
  criteria: RestaurantCriterion[];
  booking?: { time: string; party: number; online?: true };
  count?: number;
  providers: Record<string, Outlet[]>;
  expected: string[];
  prohibited?: string[];
}

const cases: Case[] = [
  { id: "62e455a7", topic: "izakaya", area: "Shinjuku", keyword: "居酒屋", criteria: [positive("izakaya"), positive("hidden gem", "SOFT")],
    booking: { time: "19:00", party: 3 }, providers: { Shinjuku: [{ name: "Kura", primaryType: "izakaya", quote: "Our izakaya serves dinner.", judgments: { izakaya: "SUPPORTED" } }] }, expected: ["Kura"] },
  { id: "793931cf", topic: "dinner", area: "Ueno", alternatives: ["Akihabara"], criteria: [negative("ramen shops"), negative("rice bowl restaurants")],
    booking: { time: "21:30", party: 2, online: true },
    providers: { Ueno: [{ name: "Noodle Counter", primaryType: "ramen_restaurant", quote: "Ramen shop." }],
      Akihabara: [{ name: "Merchant Dining", primaryType: "japanese_restaurant", quote: "Our restaurant serves only a fixed grilled-meat dinner. We do not serve ramen or rice bowls.",
        judgments: { "ramen shops": "SUPPORTED", "rice bowl restaurants": "SUPPORTED" } }] }, expected: ["Merchant Dining"], prohibited: ["Noodle Counter"] },
  { id: "U030", topic: "ramen", area: "Kyoto", keyword: "ramen", criteria: [positive("ramen"), negative("chains"), positive("near Pontocho Alley", "SOFT")],
    providers: { Kyoto: [{ name: "Known Chain", primaryType: "ramen_restaurant", quote: "One of our franchise chain's ramen outlets.",
      judgments: { ramen: "SUPPORTED", chains: "CONFLICT" } },
    { name: "Unknown Ownership", primaryType: "ramen_restaurant", quote: "Ramen restaurant featuring house-made broth.", judgments: { ramen: "SUPPORTED", chains: "UNKNOWN" } },
    { name: "Other Unknown", primaryType: "ramen_restaurant", quote: "We serve ramen with seasonal vegetables.",
      judgments: { ramen: "SUPPORTED", chains: "UNKNOWN" }, unknownScope: "OTHER" },
    { name: "Independent Ramen", primaryType: "ramen_restaurant", quote: "We are a single independently owned ramen restaurant with no branches.",
      judgments: { ramen: "SUPPORTED", chains: "SUPPORTED" } }] },
    expected: ["Unknown Ownership", "Independent Ramen"], prohibited: ["Known Chain", "Other Unknown"] },
  { id: "U089", topic: "yakitori", area: "Tokyo", keyword: "焼鳥", criteria: [positive("yakitori à la carte skewers"), negative("mandatory set course")],
    providers: { Tokyo: [{ name: "Skewer Kitchen", primaryType: "yakitori_restaurant", quote: "焼鳥は単品、1本から自由にご注文・追加できます。コースは任意です。",
      judgments: { "yakitori à la carte skewers": "SUPPORTED", "mandatory set course": "SUPPORTED" } },
    { name: "Course Only", primaryType: "yakitori_restaurant", quote: "Set course is mandatory. Add-on skewers may be ordered after a course.",
      judgments: { "yakitori à la carte skewers": "UNKNOWN", "mandatory set course": "CONFLICT" } },
    { name: "Course Add-ons", primaryType: "yakitori_restaurant", quote: "Individual skewers can be added after ordering the set course.",
      judgments: { "yakitori à la carte skewers": "UNKNOWN", "mandatory set course": "UNKNOWN" } },
    { name: "Skewer Price List", primaryType: "yakitori_restaurant", quote: "Chicken skewer ¥350. Shishito skewer ¥250.",
      judgments: { "yakitori à la carte skewers": "UNKNOWN", "mandatory set course": "UNKNOWN" } }] },
    expected: ["Skewer Kitchen"], prohibited: ["Course Only", "Course Add-ons", "Skewer Price List"] },
  { id: "U117", topic: "memorable local dining", area: "Fukuoka", keyword: "mizutaki", criteria: [],
    providers: { Fukuoka: [{ name: "Fukuoka Dining", primaryType: "japanese_restaurant", quote: "We serve seasonal local meals." }] }, expected: ["Fukuoka Dining"] },
  { id: "U024", topic: "memorable dining", area: "Tokyo", criteria: [], count: 1,
    providers: { Tokyo: [{ name: "Early Cafe", primaryType: "cafe", quote: "Coffee and cakes." },
      { name: "Final Choice", primaryType: "japanese_restaurant", quote: "Seasonal menu in a traditional merchant house." }] }, expected: ["Final Choice"] },
  { id: "U037", topic: "meal together", area: "Osaka", alternatives: ["Kyoto", "Tokyo"], period: "November", keyword: "sushi omakase",
    criteria: [positive("sushi omakase", "SOFT"), positive("wagyu", "SOFT")], count: 1,
    providers: { Osaka: [{ name: "Sushi Only", primaryType: "sushi_restaurant", quote: "Sushi omakase.", categories: ["sushi omakase"] },
      { name: "Wagyu Only", primaryType: "steak_house", quote: "Wagyu steak.", categories: ["wagyu"] },
      { name: "Shared Venue", primaryType: "japanese_restaurant", quote: "We serve sushi omakase and wagyu dishes.", categories: ["sushi omakase", "wagyu"] }] }, expected: ["Shared Venue"] },
  { id: "shellfish", topic: "dinner", area: "Ginza", criteria: [positive("shellfish allergy")], booking: { time: "19:00", party: 2 },
    providers: { Ginza: [{ name: "Shellfish Speciality", primaryType: "seafood_restaurant", quote: "We cannot accommodate shellfish allergies.",
      judgments: { "shellfish allergy": "CONFLICT" } }, { name: "General Izakaya", primaryType: "izakaya", quote: "Shared kitchen; we cannot guarantee no cross-contact.",
      judgments: { "shellfish allergy": "UNKNOWN" } }] }, expected: ["General Izakaya"], prohibited: ["Shellfish Speciality"] },
];

const variants = cases.flatMap((row) => [
  {row, mode:"original"},
  ...(row.id === "U117" ? [{ row, mode: "present-now" }] : []),
  ...(row.id==="U030" ? [{row,mode:"tonight-hours"},{row:{...row,expected:[]},mode:"tonight-no-hours"}] : []),
  ...(row.id==="793931cf" ? [{row:{...row,expected:[]},mode:"phone-only"},{row:{...row,expected:[]},mode:"wrong-slot-link"}] : []),
]);

for (const {row,mode} of variants) test("3e-5a fixed-source Runner " + row.id + " " + mode, { timeout: 10_000 }, async () => {
  const modelPurposes: string[] = [];
  const searchRequests: Array<{ area: string; criteria: RestaurantCriterion[] }> = [];
  const requestsToGoogle: Array<{ area: string; path: string; body: Record<string, unknown> }> = [];
  const optionalReads = new Set<string>();
  const everPresentable = new Set<string>();
  const providerCalls: Array<{ candidateId: string; party: number; date: string; time: string }> = [];
  const factualReads: string[] = [];
  const visibleDuringDecision: string[][] = [];
  const owner = new Map<string, Outlet>();
  const sourceQuotes = new Map<string, string[]>();
  const messages = input.messages;
  const message = messages[row.id]!;
  const facts: RestaurantSemanticFact[] = [
    { field: "TARGET", operation: "ASSERT", value: { kind: "TARGET", goal: row.booking ? "AVAILABILITY" : "RECOMMENDATION",
      query: row.topic, selectionScope: "OPEN_ENDED", ...(row.count === undefined ? {} : { requestedResultCount: row.count }),
      goalBasis: { type: row.booking ? "SPECIFIC_TIME_MEAL" : "JUDGMENT", reason: "Frozen fixture output.", quotes: [message] },
      ...(row.id !== "U117" && row.id !== "U024" ? { openSearch: { topic: row.topic, independentFactRequest: false, onlineBookingRequired: row.booking?.online ?? false, visitPeriod: row.period ?? "" } } : {}) } },
    { field: "AREA", operation: "ASSERT", value: { kind: "AREA", query: row.area, ...(row.alternatives ? { alternatives: row.alternatives } : {}) } },
    ...row.criteria.map(criterion => ({ field: "CRITERION", operation: "ASSERT", value: { kind: "CRITERION", ...criterion } } as const)),
  ];
  if (mode.startsWith("tonight")) facts.push(
    { field: "DATE", operation: "ASSERT", value: {kind:"DATE",relativeDay:"TODAY",raw:"tonight"} },
    { field: "TIME_WINDOW", operation: "ASSERT", value: {kind:"TIME_WINDOW",daypart:"EVENING",raw:"tonight"} },
  );
  if (row.booking) facts.push(
    { field: "DATE", operation: "ASSERT", value: { kind: "DATE", relativeDay: "TOMORROW", raw: "tomorrow" } },
    { field: "TIME_WINDOW", operation: "ASSERT", value: { kind: "TIME_WINDOW", earliest: row.booking.time, latest: row.booking.time, raw: row.booking.time } },
    { field: "PARTY_SIZE", operation: "ASSERT", value: { kind: "PARTY_SIZE", value: row.booking.party, source: "EXPLICIT" } },
  );

  const taskId = "fixed-5a:" + row.id;
  const model: ModelGateway = { async complete(request) {
    modelPurposes.push(request.purpose);
    let body: unknown;
    if (request.purpose === "restaurant_semantic_interpret") {
      body = { schemaVersion: "5", scope: "IN_SCOPE", scopeReason: null, facts };
    } else if (request.purpose === "restaurant_discovery_retrieval") {
      body = { choice: row.keyword ? "KEYWORD" : "GENERAL", keyword: row.keyword ?? "", criterionRef: "", categoryUrl: "", generalRef: "", reason: "Frozen retrieval direction" };
    } else if (request.purpose === "restaurant_fact_judgment") {
      const value = JSON.parse(request.messages.find(m => m.role === "user")!.content);
      const evidence = value.observations.find((item: { evidenceId: string }) => item.evidenceId.startsWith("source-fact:"));
      const business = owner.get(evidence.evidenceId.slice("source-fact:".length))!;
      body = { sourceSelections: [], judgments: Object.entries(business.judgments ?? {}).map(([criterion, outcome]) => ({ criterion, outcome,
        scope: criterion === "shellfish allergy" ? "SAFETY_ALLERGY" : criterion === "mandatory set course" ? "OTHER"
          : outcome === "UNKNOWN" && business.unknownScope ? business.unknownScope : "RESTAURANT_CATEGORY_TYPE",
        evidenceIds: [evidence.evidenceId] })) };
    } else if (request.purpose === "restaurant_agent_decide") {
      const context: RestaurantAgentContext = JSON.parse(request.messages.find(m => m.role === "user")!.content).context;
      const actions = context.legalActions;
      const state = composition.runtime.snapshot(taskId).domainState;
      visibleDuringDecision.push(restaurantReadyCandidateIds(state, input.referenceTime));
      for (const id of actions.presentResults) everPresentable.add(owner.get(id)!.name);
      for (const id of actions.investigateCandidateFacts) {
        if (actions.presentResults.includes(id)) optionalReads.add(id);
      }
      const ranked = context.candidates.filter(candidate => actions.presentResults.includes(candidate.id));
      if (row.id === "U037") ranked.sort((a, b) =>
        b.sourceCategories.flatMap(c => c.values).length - a.sourceCategories.flatMap(c => c.values).length);
      const selection = (row.id === "U024" ? ranked.at(-1) : ranked[0])?.id;
      body = !context.candidates.length && actions.search ? strictAction("SEARCH_RESTAURANTS")
        : mode === "present-now" && selection ? strictAction("PRESENT_RESULTS", [selection])
        : actions.investigateCandidateFacts.length ? strictAction("INVESTIGATE_CANDIDATE_FACTS", actions.investigateCandidateFacts.slice(0, 1))
        : actions.checkAvailability.length ? strictAction("CHECK_AVAILABILITY", actions.checkAvailability.slice(0, 1))
        : selection ? strictAction("PRESENT_RESULTS", [selection])
        : actions.search ? strictAction("SEARCH_RESTAURANTS") : strictAction("END_READ");
    } else throw new Error("Unexpected model purpose " + request.purpose);
    return response(JSON.stringify(body), request.purpose + ":" + modelPurposes.length);
  }};
  let activeArea: string;
  const fixtureAreas = Object.keys(row.providers);
  const placesFor = (area: string) => {
    const location = { latitude: 35.7 + 0.03 * fixtureAreas.indexOf(area), longitude: 139.7 };
    return { location, places: row.providers[area]!.map((outlet, i) => ({
      id: area + "-" + i, displayName: { text: outlet.name }, formattedAddress: area + " " + (i + 1) + ", Japan",
      location, types: [outlet.primaryType, "restaurant", ...(outlet.categories ?? [])], primaryType: outlet.primaryType,
    })) };
  };
  const google = new GooglePlacesClient({ apiKey: "offline-fixture", fetchImplementation: async (url, init) => {
    assert.equal(init?.method, "POST", "this fixture must not contact Place Details");
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    requestsToGoogle.push({ area: activeArea, path: new URL(String(url)).pathname, body });
    const { location, places } = placesFor(activeArea);
    return new Response(JSON.stringify({ places: body.textQuery === activeArea ? [{
      id: activeArea, displayName: { text: activeArea }, formattedAddress: activeArea + ", Japan", location, types: ["locality"],
    }] : places }));
  } });
  const assembly = createLiveReadAssembly({ ...LIVE_READ_DEBUG_INVESTIGATION_BUDGET, packs: [googlePlacesDiscoveryPack] }, {
    model, google, clock, browser: { async openSession() { throw new Error("No external browser in this fixed-source matrix"); } },
  });
  const judge = new ModelRestaurantFactJudgment(model, () => input.referenceTime);
  const composition = createHybridReadComposition({
    taskId, runId: taskId, clock, model,
    loop: { maxSteps: 24, maxRejectedActions: 3, timeoutMs: 500_000 },
    router: { structuredReadTimeoutMs: 1000, browserReadTimeoutMs: 1000 },
    search: { executionRoute: "STRUCTURED_ADAPTER", async search(request: RestaurantSearchRequest, signal) {
      const area = request.intent.area!.query;
      activeArea = area;
      searchRequests.push({ area, criteria: request.intent.criteria });
      const result = await assembly.search.search(request, signal);
      const source = row.providers[area]!;
      for (const candidate of result.candidates) {
        const index = placesFor(area).places.findIndex(item => item.id === candidate.restaurant.sourceIds.googlePlaces);
        owner.set(candidate.restaurant.id, source[index]!);
      }
      return result;
    } },
    facts: { executionRoute: "STRUCTURED_ADAPTER", async inspectFacts(request) {
      const candidate = request.candidates[0]!;
      const id = candidate.restaurant.id;
      const business = owner.get(id)!;
      factualReads.push(business.name);
      sourceQuotes.set(business.name, [business.quote]);
      const identity: RestaurantReadEvidence = { evidenceId: "source-id:" + id, kind: "ENTITY_MATCH", candidateId: id,
        sourceEntityId: "fixture-" + business.name.toLowerCase().replaceAll(" ", "-"), provider: "TABLECHECK",
        sourceUrl: "https://www.tablecheck.com/en/" + business.name.toLowerCase().replaceAll(" ", "-"),
        observedAt: input.referenceTime, requestFingerprint: taskId, claims: {}, entityMatch: { confidence: "HIGH", matchedBy: ["FIXTURE"] } };
      const raw: RestaurantReadEvidence = { ...identity, evidenceId: "source-fact:" + id, kind: "RESTAURANT_FACT",
        claims: { restaurantTypeFacts: [business.quote] }, sourceFieldQuotes: [{ field: "SOURCE_TEXT", quote: business.quote, sourceUrl: identity.sourceUrl! }] };
      const checked = await judge.judge({ candidate, intent: request.intent, evidence: [identity, raw] });
      const hours = mode === "tonight-hours" ? groundRestaurantWebsiteFacts(candidate,request.intent,{
        candidateId:id,sourceUrl:"https://merchant.example/"+id,observedAt:input.referenceTime,
        entityMatch:{confidence:"HIGH",matchedBy:["FIXTURE"]},regularOpeningHours:["Friday: 6:00 PM – 11:00 PM"],
      }).evidence : [];
      const evidence = [identity, raw, ...checked.evidence, ...hours];
      return { evidence, factChecks: { [id]: { status: "COMPLETED", checkedAt: input.referenceTime, sourceProvider: "TABLECHECK",
        evidenceIds: evidence.map(item => item.evidenceId) } }, metadata: { provider: "TABLECHECK", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
    } },
    availability: { executionRoute: "STRUCTURED_ADAPTER", async check(request) {
      const candidate = request.candidates[0]!;
      const id = candidate.restaurant.id;
      const date = "2026-10-31";
      const booking = row.booking!;
      providerCalls.push({ candidateId: id, party: request.partySize, date: request.date, time: request.timeWindow.earliest });
      assert.equal(request.partySize, booking.party);
      assert.equal(request.date, date);
      assert.deepEqual(request.timeWindow, { earliest: booking.time, latest: booking.time });
      const shop = "fixture-" + owner.get(id)!.name.toLowerCase().replaceAll(" ", "-");
      const grounded = groundTableCheckAvailability(candidate, request, {
        candidateId: id, sourceEntityId: shop, sourceUrl: "https://www.tablecheck.com/en/" + shop,
        observedAt: input.referenceTime, requestedDate: date, requestedPartySize: booking.party,
        entityMatch: { confidence: "HIGH", matchedBy: ["FIXTURE"] }, pageState: "AVAILABLE", visibleSlots: [booking.time],
      }, input.referenceTime);
      const check = { ...grounded.check, sourceProvider: "TABLECHECK" as const,
        requestFingerprint: restaurantAvailabilityRequestFingerprint(request) };
      for (const offer of grounded.offers) {
        const state = composition.runtime.snapshot(taskId).domainState;
        const bookingIntent = completeRestaurantIntent(state.intentDraft)!;
        const entrance = "https://www.tablecheck.com/en/shops/" + shop + "/reserve";
        const link = new URL(entrance);
        link.searchParams.set("start_date", date);
        link.searchParams.set("start_time", mode==="wrong-slot-link"?"22:00":booking.time);
        link.searchParams.set("num_people", String(booking.party));
        const evidenceId = grounded.evidence.find(item => item.kind === "AVAILABILITY")!.evidenceId;
        if(mode==="phone-only")continue;
        const handoff = prepareBookingHandoff({ candidateId: id, offerId: offer.id, provider: "TABLECHECK",
          sourceEntityId: shop, availabilityEvidenceId: evidenceId, observedAt: input.referenceTime,
          linkBasis: "VERIFIED_PARAMETERS", observedEntranceUrl: entrance, url: link.href },
        { candidate, offer, check, request: bookingIntent, evidence: grounded.evidence, now: input.referenceTime });
        if(mode==="wrong-slot-link"){
          assert.equal(handoff,undefined,"entry for 22:00 cannot qualify an offer for 21:30");
          continue;
        }
        assert.ok(handoff, "the B1 validation must bind the same shop and requested visit");
        offer.verifiedOnlineHandoff = true;
      }
      return { offers: grounded.offers, evidence: grounded.evidence, availabilityChecks: { [id]: check },
        metadata: { provider: "TABLECHECK", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
    } },
  });
  assert.equal((await composition.interpretAndDispatch({ taskId, message, referenceTime: input.referenceTime, timezone: input.timezone })).status, "PROPOSED");
  assert.equal((await composition.coordinator.run(taskId)).status, "TERMINAL");
  const final = composition.runtime.snapshot(taskId).domainState;
  const ids = final.presentedResults?.candidateIds ?? [];
  assert.deepEqual(ids.map(id => owner.get(id)!.name), row.expected, JSON.stringify({ factualReads, providerCalls, failure: final.failure }));
  assert.deepEqual(searchRequests.map(request => request.area), row.id === "793931cf" ? ["Ueno", "Akihabara"] : [row.area]);
  for (const area of fixtureAreas) {
    const submissions = requestsToGoogle.filter(request => request.area === area && request.body.textQuery !== area);
    assert.equal(submissions.length, 1, area);
    if (row.keyword) assert.equal(submissions[0]!.body.textQuery, row.keyword + " " + area);
    else assert.match(submissions[0]!.path, /searchNearby$/u);
    assert.doesNotMatch(String(submissions[0]!.body.textQuery), /shellfish|ramen shops|rice bowl restaurants/u);
  }
  for (const outlet of row.prohibited ?? []) {
    assert.equal(everPresentable.has(outlet), false, outlet + " must never be legal to present");
  }
  assert.deepEqual(final.intentDraft?.criteria, row.criteria);
  if (!row.booking) assert.deepEqual(providerCalls, []);
  if (row.count === 1) assert.deepEqual(visibleDuringDecision.filter(items => items.length), []);
  if (row.id === "U037") {
    assert.equal(factualReads[0], "Shared Venue");
    assert.equal(final.intentDraft?.target?.visitPeriod, "November");
    assert.deepEqual(final.intentDraft?.area?.alternatives, row.alternatives);
  }
  if (row.id === "U117") {
    assert.ok(optionalReads.has(ids[0]!), "the decision model must see both legal choices");
    assert.deepEqual(factualReads, mode === "present-now" ? [] : ["Fukuoka Dining"]);
  }
  if (row.id === "793931cf" && mode === "original") {
    const conditions = final.presentedResults!.conditionStates[ids[0]!]!;
    const quote = row.providers.Akihabara![0]!.quote;
    assert.deepEqual(conditions.map(c => [c.text, c.status, c.sources.map(q => q.quote)]),
      [["ramen shops", "MET", [quote]], ["rice bowl restaurants", "MET", [quote]]]);
  }
  if (row.id === "U030" && mode.startsWith("tonight")) {
    assert.equal(final.intentDraft?.date,"2026-10-30");
    assert.deepEqual(final.intentDraft?.timeWindow,{earliest:"18:00",latest:"23:00"});
    assert.equal(final.intentDraft?.area?.query,"Kyoto");
    assert.ok(final.intentDraft?.criteria.some(c=>c.text==="near Pontocho Alley"&&c.strength==="SOFT"));
    assert.equal(final.readEvidence.some(e=>e.claims.openingHoursMatch===true),mode==="tonight-hours");
    if(mode==="tonight-no-hours")assert.ok(final.noVerifiedResult?.remainingGaps.some(gap=>gap.includes("opening-hours")));
  }
  if (row.id === "U030" && mode !== "tonight-no-hours") {
    assert.equal(final.presentedResults?.conditionStates[ids[0]!]?.find(c => c.text === "chains")?.status, "NOT_CHECKED");
    assert.ok(final.readEvidence.some(e => e.candidateId === ids[1] && e.provider === "MODEL_JUDGMENT"
      && Array.isArray(e.claims.verifiedNegativeCriteria) && e.claims.verifiedNegativeCriteria.includes("chains")));
  }
  if (row.id === "U089") {
    assert.equal(final.presentedResults?.conditionStates[ids[0]!]?.find(c => c.text === "yakitori à la carte skewers")?.status, "MET");
  }
  if (row.id === "shellfish") assert.equal(final.presentedResults?.conditionStates[ids[0]!]?.find(c => c.text === "shellfish allergy")?.requiresRestaurantConfirmation, true);
  if (process.env.KEENWAY_PHASE_5A_REPORT === "1") console.log(JSON.stringify({
    id: row.id, mode, message, draft: final.intentDraft, searchRequests, requestsToGoogle, everPresentable: [...everPresentable], factualReads, providerCalls, sourceQuotes: Object.fromEntries(sourceQuotes),
    presented: ids.map(id => ({ id, name: owner.get(id)!.name, offers: final.availability[id], conditions: final.presentedResults?.conditionStates[id] })),
    modelPurposes, actualSupplierCalls: 0,
  }));
});
