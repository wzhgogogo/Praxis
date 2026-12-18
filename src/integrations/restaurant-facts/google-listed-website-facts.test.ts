import assert from "node:assert/strict";
import { test } from "node:test";

import type { RestaurantCandidateFactRequest } from "../../domains/restaurant/contracts.js";
import type { BrowserRuntime, BrowserSession } from "../../infrastructure/browser/browser-runtime.js";
import { GoogleListedWebsiteFactRead, candidateVisibleObservation } from "./google-listed-website-facts.js";
import { GoogleThenWebsiteFactRead } from "./google-then-website-facts.js";
import { groundRestaurantWebsiteFacts } from "../../domains/restaurant/read-grounding.js";
import { ModelRestaurantFactJudgment } from "./model-fact-judgment.js";
import { assessRestaurantConditions } from "../../domains/restaurant/condition-states.js";

const fixtureJudgment = {
  async judge(input: { candidate: { restaurant: { id: string } }; intent: RestaurantCandidateFactRequest["intent"]; evidence: Array<{ claims: Record<string, unknown> }>; sourceDocuments?: Array<{ statements: Array<{ text: string }> }> }) {
    const sourceText = input.sourceDocuments?.flatMap(document => document.statements.map(statement => statement.text)).join("\n") ?? "";
    const typeFacts = input.evidence.flatMap(item => Array.isArray(item.claims.restaurantTypeFacts) ? item.claims.restaurantTypeFacts : [])
      .filter((value): value is string => typeof value === "string");
    const supported = input.intent.criteria.filter(criterion => criterion.strength === "HARD" && criterion.polarity === "POSITIVE" && (
      typeFacts.some(value => value.trim().toLowerCase() === criterion.text.trim().toLowerCase())
      || /cancellation\s+policy/iu.test(criterion.text) && /cancellation/iu.test(sourceText)
    )).map(criterion => criterion.text);
    return { evidence: supported.length ? [{ evidenceId: `fixture-judgment:${input.candidate.restaurant.id}:${supported.join(",")}`, kind: "RESTAURANT_FACT" as const, provider: "MODEL_JUDGMENT" as const, candidateId: input.candidate.restaurant.id, observedAt: "2026-09-11T00:00:00.000Z", requestFingerprint: "fixture", claims: { verifiedHardCriteria: supported } }] : [] };
  },
};

function reader(
  browser: BrowserRuntime,
  now?: () => string,
  decision?: ConstructorParameters<typeof GoogleListedWebsiteFactRead>[4],
  budget?: ConstructorParameters<typeof GoogleListedWebsiteFactRead>[5],
  diagnostic?: ConstructorParameters<typeof GoogleListedWebsiteFactRead>[6],
  judgment: ConstructorParameters<typeof GoogleListedWebsiteFactRead>[2] = fixtureJudgment,
  sourceFactsModel?: import("../../core/model/contracts.js").ModelGateway,
): GoogleListedWebsiteFactRead {
  return new GoogleListedWebsiteFactRead({ maxAutomaticElapsedMs: 300_000,  maxModelCallsPerCandidate: 6, maxModelCallsTotal: 12, maxOperationsPerCandidate: 24 }, browser, judgment, now, decision, budget, diagnostic, undefined, undefined, sourceFactsModel);
}

const request: RestaurantCandidateFactRequest = {
  candidateIds: ["cafe-a"],
  candidates: [{
    restaurant: {
      id: "cafe-a", outletName: "Cafe A", address: "1 Ginza, Tokyo", sourceIds: { googleWebsiteUri: "https://cafe.example/about?tracking=ignore" }, provenance: {},
    }, matchReasons: [], warnings: [], executionConfidence: "LOW",
  }],
  intent: {
    timezone: "Asia/Tokyo", target: { goal: "RECOMMENDATION", query: "afternoon cafe" }, date: "2026-09-14",
    timeWindow: { earliest: "12:00", latest: "15:00" }, area: { query: "Ginza" }, criteria: [{ text: "cafe", polarity: "POSITIVE", strength: "HARD" }],
  },
};

test("visible website type observations retain public review roles through grounding and positive judgment admission", async () => {
  const candidate = { ...request.candidates[0]!, restaurant: { ...request.candidates[0]!.restaurant, outletName: "Public Venue" } };
  const intent = { ...request.intent, criteria: [{ text: "tempura", polarity: "POSITIVE" as const, strength: "HARD" as const }] };
  for (const review of [false, true]) {
    const heading = review ? "Reviews" : "About our food";
    const text = `Public Venue\n1 Ginza, Tokyo\n${heading}\nTempura cuisine`;
    const html = `<h1>Public Venue</h1><p>1 Ginza, Tokyo</p><h2>${heading}</h2><p>Tempura cuisine</p>`;
    const observation = candidateVisibleObservation(candidate, "https://cafe.example/about", "2026-09-14T00:00:00Z", text, html)!;
    const source = groundRestaurantWebsiteFacts(candidate, intent, observation).evidence;
    const type = source.find(e => e.kind === "RESTAURANT_FACT")!;
    const judged = await new ModelRestaurantFactJudgment({ async complete() { return { invocationId: "fixture", provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", latencyMs: 0,
      outputText: JSON.stringify({ sourceSelections: [], judgments: [{ criterion: "tempura", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [type.evidenceId] }] }) }; } })
      .judge({ candidate, intent, evidence: source });
    assert.equal(judged.evidence.some(e => e.provider === "MODEL_JUDGMENT"), !review);
    assert.equal(assessRestaurantConditions(intent, [...source, ...judged.evidence])[0]?.status, review ? "NOT_CHECKED" : "MET");
    assert.equal(type.sourceFieldQuotes?.find(q => q.quote === "Tempura cuisine")?.field, review ? "CUSTOMER_REVIEW" : "SOURCE_TEXT");
  }
});

test("an identity-bound Google HARD exclusion stops website and model fact work", async () => {
  let websiteCalls = 0;
  let judgmentCalls = 0;
  const excludedRequest = { ...request, intent: { ...request.intent, criteria: [{ text: "hot pot restaurant", polarity: "NEGATIVE" as const, strength: "HARD" as const }] } };
  const read = await new GoogleThenWebsiteFactRead(
    { executionRoute: "STRUCTURED_ADAPTER", async inspectFacts() { return {
      evidence: [{ evidenceId: "google-identity", kind: "ENTITY_MATCH" as const, provider: "GOOGLE_PLACES" as const, candidateId: "cafe-a", sourceEntityId: "place-a",
        observedAt: "2026-09-14T00:00:00.000Z", requestFingerprint: "request", claims: {}, entityMatch: { confidence: "HIGH" as const, matchedBy: ["GOOGLE_PLACE_ID"] } },
      { evidenceId: "google-facts", kind: "RESTAURANT_FACT" as const, provider: "GOOGLE_PLACES" as const, candidateId: "cafe-a", sourceEntityId: "place-a",
        observedAt: "2026-09-14T00:00:00.000Z", requestFingerprint: "request", claims: { violatedNegativeCriteria: ["hot pot restaurant"], restaurantTypeFacts: ["hot pot restaurant"], websiteUri: "https://cafe.example/about" } }],
      factChecks: { "cafe-a": { status: "COMPLETED" as const, checkedAt: "2026-09-14T00:00:00.000Z", evidenceIds: ["google-identity", "google-facts"] } },
      metadata: { provider: "GOOGLE_PLACES" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 1 },
    }; } },
    { executionRoute: "GENERIC_BROWSER", async inspectFacts() { websiteCalls += 1; throw new Error("excluded outlet must not open website"); } },
    { async judge() { judgmentCalls += 1; throw new Error("excluded outlet must not call model judgment"); } },
  ).inspectFacts(excludedRequest, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  assert.equal(websiteCalls, 0);
  assert.equal(judgmentCalls, 0);
});

function runtime(html: string, text = "untrusted visible prose"): BrowserRuntime {
  const session: BrowserSession = {
    metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM", engine: "CHROMIUM", startedAt: "2026-09-11T00:00:00.000Z" },
    navigate: async () => {},
    snapshot: async () => ({ url: "https://cafe.example/about", title: "Cafe A", text, html }),
    click: async () => {}, fill: async () => {}, select: async () => [], waitFor: async () => {}, waitForSettled: async () => true, screenshot: async () => new Uint8Array(), close: async () => {},
  };
  return { openSession: async () => session };
}

function multiCandidateRuntime(pages: Record<string, { html: string; text: string }>, navigated: string[]): BrowserRuntime {
  return {
    openSession: async () => {
      let current = "";
      const session: BrowserSession = {
        metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM", engine: "CHROMIUM", startedAt: "2026-09-11T00:00:00.000Z" },
        navigate: async (url) => { current = url; navigated.push(url); },
        snapshot: async () => ({ url: current, title: "Restaurant facts", ...(pages[current] ?? { html: "", text: "" }) }),
        click: async () => {}, fill: async () => {}, select: async () => [], waitFor: async () => {}, waitForSettled: async () => true, screenshot: async () => new Uint8Array(), close: async () => {},
      };
      return session;
    },
  };
}

function expandableTermsRuntime(): BrowserRuntime {
  return {
    openSession: async () => {
      let expanded = false;
      const structured = `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: "Cafe A", address: "1 Ginza, Tokyo" })}</script>`;
      const session: BrowserSession = {
        metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM", engine: "CHROMIUM", startedAt: "2026-09-11T00:00:00.000Z" },
        navigate: async () => {},
        snapshot: async () => expanded
          ? { url: "https://cafe.example/about", title: "Cafe A terms", html: structured, text: "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\nCourse price: ¥8,000 (tax included)\nPrivate room minimum spend: ¥20,000\nCancellation: 50% fee after 17:00." }
          : { url: "https://cafe.example/about", title: "Cafe A", html: structured, text: "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\nPublic information" },
        observeControls: async () => expanded ? [] : [{ id: "terms", stableKey: "terms", kind: "BUTTON", role: "button", label: "Show terms", type: "button", disabled: false, visible: true }],
        click: async (target) => { assert.equal(target, "terms"); expanded = true; },
        waitForSettled: async () => true,
        fill: async () => {}, select: async () => [], waitFor: async () => {}, screenshot: async () => new Uint8Array(), close: async () => {},
      };
      return session;
    },
  };
}

test("website facts require candidate-bound structured identity and do not promote visible prose", async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    "@context": "https://schema.org", "@type": "CafeOrCoffeeShop", name: "Cafe A",
    address: { "@type": "PostalAddress", streetAddress: "1 Ginza", addressLocality: "Tokyo" },
    servesCuisine: "Cafe", openingHoursSpecification: { dayOfWeek: "https://schema.org/Monday", opens: "10:00:00", closes: "18:00:00" },
  })}</script><p>We are definitely open forever</p>`;
  const read = await reader(runtime(html), () => "2026-09-11T00:00:00.000Z").inspectFacts(request, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  const facts = read.evidence.find((item) => item.kind === "RESTAURANT_FACT");
  assert.equal(facts?.provider, "RESTAURANT_WEBSITE");
  assert.equal(facts?.sourceUrl, "https://cafe.example/about");
  assert.equal(facts?.claims.openingHoursMatch, true);
  assert.equal(JSON.stringify(read.evidence).includes("open forever"), false);
});

test("website prose without exact structured name and address remains unknown", async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "Restaurant", name: "Different Cafe", address: "Tokyo" })}</script>`;
  const read = await reader(runtime(html)).inspectFacts(request, new AbortController().signal);
  assert.deepEqual(read.factChecks["cafe-a"], {
    status: "UNKNOWN", checkedAt: read.factChecks["cafe-a"]?.checkedAt, evidenceIds: [], reasonCode: "WEBSITE_STRUCTURED_IDENTITY_UNVERIFIED",
  });
  assert.equal(read.evidence.length, 0);
});

test("candidate-bound visible opening hours are grounded when JSON-LD is absent", async () => {
  const read = await reader(
    runtime("<main>plain public page</main>", "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00"),
    () => "2026-09-11T00:00:00.000Z",
  ).inspectFacts(request, new AbortController().signal);
  const facts = read.evidence.find((item) => item.kind === "RESTAURANT_FACT");
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  assert.equal(facts?.claims.openingHoursMatch, true);
  assert.equal(facts?.artifactRef?.kind, "DOM_EXCERPT");
});

test("a differently punctuated but equivalent numbered address can identify the same outlet", async () => {
  const altered: RestaurantCandidateFactRequest = {
    ...request,
    candidates: [{ ...request.candidates[0]!, restaurant: { ...request.candidates[0]!.restaurant, address: "Tokyo Ginza 1 2" } }],
  };
  const read = await reader(
    runtime("<main>plain public page</main>", "Cafe A\nTokyo, Ginza 1-2\nCafe\nMonday: 10:00 - 18:00"),
  ).inspectFacts(altered, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  assert.equal(read.evidence[0]?.entityMatch?.matchedBy[0], "VISIBLE_WEBSITE_NAME_AND_ADDRESS_COMPONENTS");
});

test("a same-name page without the candidate address does not become an outlet fact", async () => {
  const read = await reader(
    runtime("<main>plain public page</main>", "Cafe A\n2 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00"),
  ).inspectFacts(request, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "UNKNOWN");
  assert.equal(read.evidence.length, 0);
});

test("matching street numbers cannot bind same-name outlets in different cities", async () => {
  const read = await reader(
    runtime("<main>plain public page</main>", "Cafe A\n1 Ginza, Chiba\nCafe\nMonday: 10:00 - 18:00"),
  ).inspectFacts(request, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "UNKNOWN");
  assert.equal(read.evidence.length, 0);
});

test("identity-only JSON-LD does not prevent the same page's visible facts from completing a gap", async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({ "@type": "CafeOrCoffeeShop", name: "Cafe A", address: "1 Ginza, Tokyo" })}</script>`;
  const read = await reader(
    runtime(html, "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00"),
    () => "2026-09-11T00:00:00.000Z",
  ).inspectFacts(request, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  assert.equal(read.evidence.some((item) => item.kind === "RESTAURANT_FACT" && item.claims.openingHoursMatch === true), true);
});

test("candidate-bound public commercial terms retain price, tax, room minimum, cancellation, and no-show as distinct evidence", async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Restaurant", name: "Cafe A", address: "1 Ginza, Tokyo", servesCuisine: "Cafe",
    openingHours: "Monday: 10:00 - 18:00",
  })}</script>`;
  const read = await reader(
    runtime(html, [
      "Cafe A", "1 Ginza, Tokyo", "Cafe", "Monday: 10:00 - 18:00",
      "Course price: ¥8,000 (tax included)",
      "Private room minimum spend: ¥20,000",
      "Cancellation: 50% fee after 17:00 on the prior day.",
      "No-show: 100% fee.",
    ].join("\n")),
    () => "2026-09-11T00:00:00.000Z",
  ).inspectFacts(request, new AbortController().signal);
  const facts = read.evidence.find((item) => item.kind === "RESTAURANT_FACT");
  assert.equal(facts?.claims.coursePriceYen, 8000);
  assert.equal(facts?.claims.coursePriceTax, "INCLUDED");
  assert.equal(facts?.claims.privateRoomMinimumYen, 20000);
  assert.equal(facts?.claims.cancellationTerms, "Cancellation: 50% fee after 17:00 on the prior day.");
  assert.equal(facts?.claims.noShowTerms, "No-show: 100% fee.");
});

test("the production website reader expands an observed public terms section before grounding its candidate-bound evidence", async () => {
  const read = await reader(
    expandableTermsRuntime(),
    () => "2026-09-11T00:00:00.000Z",
    {
      async decide(input) {
        const terms = input.observation.targets.find((target) => target.label === "Show terms");
        assert.ok(terms, "only the observed public terms control may be selected");
        return { type: "CLICK", targetRef: terms.ref, reason: "Expand the observed public terms section." };
      },
    },
  ).inspectFacts({ ...request, intent: { ...request.intent, criteria: [...request.intent.criteria, { text: "cancellation policy", polarity: "POSITIVE", strength: "HARD" }] } }, new AbortController().signal);
  const facts = read.evidence.find((item) => item.kind === "RESTAURANT_FACT");
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED", JSON.stringify(read));
  assert.equal(facts?.claims.coursePriceYen, 8000);
  assert.equal(facts?.claims.privateRoomMinimumYen, 20000);
  assert.equal(facts?.claims.cancellationTerms, "Cancellation: 50% fee after 17:00.");
});

test("a cited website judgment drives one same-session observed menu follow-up for a missing HARD fact", async () => {
  let current = "https://cafe.example/about";
  let opened = 0;
  let judged = 0;
  const sourceRuntime: BrowserRuntime = { async openSession() { return {
    metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM" as const, engine: "CHROMIUM" as const, startedAt: "2026-10-06T00:00:00.000Z" },
    async navigate(url) { current = url; },
    async snapshot() { return current.endsWith("/menu")
      ? { url: current, title: "Cafe A menu", html: "<main></main>", text: "Cafe A\n1 Ginza, Tokyo\nOmakase course" }
      : { url: current, title: "Cafe A", html: "<main></main>", text: "Cafe A\n1 Ginza, Tokyo\nCafe" }; },
    async observeControls() { return current.endsWith("/menu") ? [] : [{ id: "menu", stableKey: "menu", kind: "LINK" as const, role: "link", label: "Menu", href: "https://cafe.example/menu", disabled: false, visible: true }]; },
    async click() {}, async fill() {}, async select() { return []; }, async waitForSettled() { return true; }, async waitFor() {}, async screenshot() { return new Uint8Array(); }, async close() {},
  }; } };
  const read = await reader(
    sourceRuntime,
    () => "2026-10-06T00:00:00.000Z",
    { async decide(input) {
      const menu = input.observation.targets.find(target => target.label === "Menu");
      if (menu) { opened += 1; return { type: "OPEN_LINK", targetRef: menu.ref, reason: "Read the observed menu for the unresolved criterion." }; }
      return { type: "COMPLETE", reason: "The new source page is ready for the cited fact judgment." };
    } },
    undefined,
    undefined,
    { async judge(input) {
      judged += 1;
      assert.equal(input.sourceDocuments?.length, judged, "each cited judgment sees only the accumulated candidate-bound documents");
      return { evidence: judged === 1 ? [] : [{ evidenceId: "judged-menu", kind: "RESTAURANT_FACT" as const, provider: "MODEL_JUDGMENT" as const, candidateId: "cafe-a", observedAt: "2026-10-06T00:00:00.000Z", requestFingerprint: "menu", claims: { verifiedHardCriteria: ["omakase"] } }] };
    } },
  ).inspectFacts({ ...request, intent: { ...request.intent, target: { goal: "AVAILABILITY", query: "omakase" }, criteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }] } }, new AbortController().signal);
  assert.equal(opened, 1);
  assert.equal(judged, 2);
  assert.equal(read.factChecks["cafe-a"]?.status, "COMPLETED");
  assert.equal(read.evidence.some(item => item.evidenceId === "judged-menu"), true);
});

test("a bare public yen amount does not become a price or room-minimum fact", async () => {
  const html = `<script type="application/ld+json">${JSON.stringify({
    "@type": "Restaurant", name: "Cafe A", address: "1 Ginza, Tokyo", servesCuisine: "Cafe",
    openingHours: "Monday: 10:00 - 18:00",
  })}</script>`;
  const read = await reader(
    runtime(html, "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\nAn old poster mentions ¥8,000."),
  ).inspectFacts(request, new AbortController().signal);
  const facts = read.evidence.find((item) => item.kind === "RESTAURANT_FACT");
  assert.equal(facts?.claims.coursePriceYen, undefined);
  assert.equal(facts?.claims.privateRoomMinimumYen, undefined);
});

test("two candidate website reads keep cross-page commercial evidence scoped to its matching restaurant", async () => {
  const beta = {
    id: "cafe-b", outletName: "Cafe B", address: "2 Ginza, Tokyo", sourceIds: { googleWebsiteUri: "https://cafe.example/b" }, provenance: {},
  };
  const comparisonRequest: RestaurantCandidateFactRequest = {
    ...request,
    candidateIds: ["cafe-a", "cafe-b"],
    candidates: [request.candidates[0]!, { restaurant: beta, matchReasons: [], warnings: [], executionConfidence: "LOW" }],
  };
  const structured = (name: string, address: string) => `<script type="application/ld+json">${JSON.stringify({
    "@type": "Restaurant", name, address, servesCuisine: "Cafe", openingHours: "Monday: 10:00 - 18:00",
  })}</script>`;
  const navigated: string[] = [];
  const read = await reader(multiCandidateRuntime({
    "https://cafe.example/about": { html: structured("Cafe A", "1 Ginza, Tokyo"), text: "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\nCourse price: ¥8,000 (tax included)" },
    "https://cafe.example/b": { html: structured("Cafe B", "2 Ginza, Tokyo"), text: "Cafe B\n2 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\nPrivate room minimum spend: ¥20,000\nCancellation: no fee until 17:00." },
  }, navigated), () => "2026-09-11T00:00:00.000Z").inspectFacts(comparisonRequest, new AbortController().signal);
  const factsA = read.evidence.find((item) => item.kind === "RESTAURANT_FACT" && item.candidateId === "cafe-a");
  const factsB = read.evidence.find((item) => item.kind === "RESTAURANT_FACT" && item.candidateId === "cafe-b");
  assert.deepEqual(navigated, ["https://cafe.example/about", "https://cafe.example/b"]);
  assert.equal(factsA?.claims.coursePriceYen, 8000);
  assert.equal(factsA?.claims.privateRoomMinimumYen, undefined);
  assert.equal(factsB?.claims.privateRoomMinimumYen, 20000);
  assert.equal(factsB?.claims.coursePriceYen, undefined);
  assert.equal(factsB?.claims.cancellationTerms, "Cancellation: no fee until 17:00.");
});


test("ambiguous amounts and multiple courses are not promoted to a single commercial price", async () => {
  for (const line of [
    "Course price: deposit ¥3,000; full price ¥12,000 (tax included)",
    "Course price: ¥8,000\nCourse price: ¥12,000",
    "Private room minimum: deposit ¥3,000; total ¥20,000",
  ]) {
    const read = await reader(runtime("<main></main>", "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00\n" + line)).inspectFacts(request, new AbortController().signal);
    const claims = read.evidence.find(item => item.kind === "RESTAURANT_FACT")?.claims;
    assert.equal(claims?.coursePriceYen, undefined, line);
    assert.equal(claims?.privateRoomMinimumYen, undefined, line);
  }
});


test("missing requested cancellation facts remain unknown even when type and hours are known", async () => {
  const read = await reader(runtime("<main></main>", "Cafe A\n1 Ginza, Tokyo\nCafe\nMonday: 10:00 - 18:00")).inspectFacts({
    ...request, intent: { ...request.intent, criteria: [...request.intent.criteria, { text: "cancellation policy", polarity: "POSITIVE", strength: "HARD" }] },
  }, new AbortController().signal);
  assert.equal(read.factChecks["cafe-a"]?.status, "UNKNOWN");
  assert.equal(read.factChecks["cafe-a"]?.reasonCode, "WEBSITE_REQUESTED_FACTS_UNCONFIRMED");
  assert.equal(read.evidence.find(item => item.kind === "RESTAURANT_FACT")?.claims.cancellationTerms, undefined);
});

test("commercial information requests continue from Google to a real website fact read without invented hard criteria", async () => {
  const { GoogleThenWebsiteFactRead } = await import("./google-then-website-facts.js");
  const google = { executionRoute: "STRUCTURED_ADAPTER" as const, async inspectFacts() { return { evidence: [], factChecks: { "cafe-a": { status: "COMPLETED" as const, checkedAt: "2026-09-11T00:00:00.000Z", evidenceIds: [] } }, metadata: { provider: "GOOGLE_PLACES" as const, route: "STRUCTURED_ADAPTER" as const, latencyMs: 0 } }; } };
  const website = reader(runtime("", "Cafe A\n1 Ginza, Tokyo\nMonday: 10:00 - 18:00\nCancellation: 50% after 17:00."));
  const read = await new GoogleThenWebsiteFactRead(google, website).inspectFacts({ ...request, intent: { ...request.intent, target: { goal: "AVAILABILITY", query: "Compare cancellation policies" }, criteria: [] } }, new AbortController().signal);
  assert.equal(read.evidence.find(item => item.kind === "RESTAURANT_FACT")?.claims.cancellationTerms, "Cancellation: 50% after 17:00.");
});

test("multilingual website facts retain cancellation and complete course cards across pages with separate citations", async () => {
  // Production website reader/Executor/Grounding; only source transport and model choice are fixtures.
  for (const matchingPhone of [true, false]) {
    const phone = matchingPhone ? "03-1111-2222" : "03-9999-8888";
    let current = "https://venue.owst.jp/";
    const cancel = "キャンセル規定: 当日100%。前日は50%。席のみ予約は1人13,000円。";
    const course = "季節のコース 2 ～ 4名 13,000円 (税込) ランチ限定、11:30〜14:00。";
    const sourceRuntime: BrowserRuntime = { async openSession() { return {
      metadata: { runtimeProvider: "LOCAL_PLAYWRIGHT_CHROMIUM" as const, engine: "CHROMIUM" as const, startedAt: "2026-09-16T00:00:00Z" },
      async navigate(url) { current = url; },
      async snapshot() { return current.endsWith('/courses')
        ? { url: current, title: "コース", text: `食堂一 ${phone}\n${course}`, html: '<a href="/courses/123"><h3 class="opaque-title">季節のコース</h3><ul><li>2 ～ 4名</li></ul><p class="opaque-price">13,000円 (税込)</p><p>ランチ限定、11:30〜14:00。</p></a>' }
        : { url: current, title: "食堂一", text: `食堂一 ${phone}\nキャンセル規定\n当日100%。前日は50%。席のみ予約は1人13,000円。`, html: '<dl><dt>キャンセル規定</dt><dd>当日100%。前日は50%。席のみ予約は1人13,000円。</dd></dl>' }; },
      async observeControls() { return [{ id: "courses", stableKey: "courses", kind: "LINK" as const, role: "link", label: "コース", href: "https://venue.owst.jp/courses", disabled: false, visible: true }]; },
      async click() {}, async fill() {}, async select() { return []; }, async waitFor() {}, async waitForSettled() { return true; }, async screenshot() { return new Uint8Array(); }, async close() {},
    }; } };
    const revised: RestaurantCandidateFactRequest = { ...request, candidates: [{ ...request.candidates[0]!, restaurant: { ...request.candidates[0]!.restaurant, sourceIds: { phone: "03-1111-2222", googleWebsiteUri: "https://venue.owst.jp/" } } }], intent: { ...request.intent, target: { goal: "AVAILABILITY", query: "Compare course prices and cancellation policies" }, criteria: [] } };
    const budget = { totalModelCalls: 5, maxModelCalls: 20 };
    const sourceFactsModel: import("../../core/model/contracts.js").ModelGateway = {async complete(input) {
      const rows=JSON.parse(input.messages[1]!.content).sourceDocument.statements;
      const at=rows.findIndex((row:{text:string})=>row.text===course);
      return {invocationId:"quoted-website-fixture",provider:"FIXTURE",model:"fixture",finishReason:"TOOL_CALLS",latencyMs:0,outputText:JSON.stringify({selections:at<0?[]:[{firstStatementId:rows[at].id,lastStatementId:rows[at].id,priceStatementId:rows[at].id,role:"COURSE"}]})};
    }};
    const read = await reader(sourceRuntime, undefined, { async decide(input) { return input.observation.url.endsWith('/courses') ? { type: "COMPLETE", reason: "No further public page" } : { type: "OPEN_LINK", targetRef: input.observation.targets[0]!.ref, reason: "Read courses" }; } }, budget, undefined, fixtureJudgment, sourceFactsModel).inspectFacts(revised, new AbortController().signal);
    const facts = read.evidence.filter(item => item.kind === "RESTAURANT_FACT");
    if (matchingPhone) {
      assert.equal(read.factChecks['cafe-a']?.status, "COMPLETED");
      assert.equal(facts.find(item => item.sourceUrl === "https://venue.owst.jp/")?.claims.cancellationTerms, cancel);
      assert.deepEqual(facts.find(item => item.sourceUrl?.endsWith('/courses'))?.claims.listedCourseDetails, [course]);
      assert.ok(budget.totalModelCalls > 5, "a previous availability read does not exhaust a separate two-call website ceiling");
    } else { assert.equal(read.evidence.length, 0); assert.equal(read.factChecks['cafe-a']?.status, "UNKNOWN"); }
  }
});

test("a telephone-link-bound page retains source statements without claiming the criterion", async () => {
  // Observed 2026-09-28: Sushiki exposes this phone only in a tel link;
  // Matsue's dinner page uses tel://. Neither source needs an English name.
  for (const control of [
    { links: '<a href="tel:03-6455-3030">電話する</a>', bound: true },
    { links: '<a href="tel://03-6455-3030">電話する</a>', bound: true },
    { links: '<a href="tel:03-6455-9999">別店舗</a>', bound: false },
    { links: '<a href="tel:03-6455-3030">店舗 A</a><a href="tel:03-6455-9999">店舗 B</a>', bound: false },
  ]) {
    const input: RestaurantCandidateFactRequest = {
      ...request,
      candidates: [{ ...request.candidates[0]!, restaurant: { ...request.candidates[0]!.restaurant, sourceIds: { googleWebsiteUri: "https://cafe.example/about", phone: "03-6455-3030" } } }],
      intent: { ...request.intent, target: { goal: "AVAILABILITY", query: "omakase" }, criteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }] },
    };
    let decisions = 0;
    const read = await reader(
      runtime(control.links, "おまかせコース\n季節の旬の食材を楽しむコースです。"),
      () => "2026-09-28T00:00:00.000Z",
      { decide: async () => { decisions++; return { type: "COMPLETE", reason: "Relevant public menu statements are ready for fact interpretation." }; } },
    ).inspectFacts(input, new AbortController().signal);
    assert.equal(decisions, 2, "an incomplete COMPLETE is fed back once, then fails closed without duplicating source statements");
    assert.equal(read.evidence.find(e => e.kind === "ENTITY_MATCH")?.entityMatch?.confidence, control.bound ? "HIGH" : undefined);
    assert.equal(read.sourceDocuments?.some(d => d.statements.some(s => s.text === "おまかせコース")), control.bound);
    assert.equal(read.evidence.some(e => e.claims.verifiedHardCriteria), false);
  }
});

// Transport fixture only: no external website is requested.
for(const secure of ['OK','NETWORK_ERROR','HTTP_403','GUARD_BLOCKED'] as const)test('official HTTP-listed website tries HTTPS first: '+secure,async()=>{
  const navigated:string[]=[];let current='';
  const base=multiCandidateRuntime({},navigated);const original=await base.openSession({signal:new AbortController().signal});
  const browser:BrowserRuntime={openSession:async()=>({...original,navigate:async(url:string)=>{
    navigated.push(url);current=url;
    if(url.startsWith('https:')&&secure!=='OK')throw new Error(secure==='NETWORK_ERROR'?'net::ERR_CONNECTION_REFUSED':secure==='HTTP_403'?'HTTP 403':'GUARD_ROUTE_BLOCK');
  },snapshot:async()=>({url:current,title:'Cafe A',text:'Cafe A\n1 Ginza, Tokyo',html:'<h1>Cafe A</h1><p>1 Ginza, Tokyo</p>'})})};
  const input=structuredClone(request);input.capturePagesOnly=true;input.candidates[0]!.restaurant.sourceIds.googleWebsiteUri='http://cafe.example/about';
  await reader(browser).inspectFacts(input,new AbortController().signal);
  assert.deepEqual(navigated,secure==='NETWORK_ERROR'?['https://cafe.example/about','http://cafe.example/about']:['https://cafe.example/about']);
});

test('HTTPS connection fallback retains the candidate operation ceiling and provider clock',async t=>{
  t.mock.timers.enable({apis:['Date'],now:Date.parse('2026-11-11T02:30:00Z')});
  for(const maxOperationsPerCandidate of [1,24]){
    const urls:string[]=[],events:import('../../infrastructure/browser/browser-task-executor.js').BrowserExecutionDiagnostic[]=[];
    let current='';const base=multiCandidateRuntime({},[]),original=await base.openSession({signal:new AbortController().signal});
    const browser:BrowserRuntime={openSession:async()=>({...original,navigate:async url=>{urls.push(url);current=url;if(url.startsWith('https:')){t.mock.timers.tick(10_000);throw new Error('net::ERR_CONNECTION_REFUSED');}},snapshot:async()=>({url:current,title:'Cafe A',html:'<h1>Cafe A</h1><p>1 Ginza, Tokyo</p>',text:'Cafe A\n1 Ginza, Tokyo'})})};
    const input=structuredClone(request);input.capturePagesOnly=true;input.candidates[0]!.restaurant.sourceIds.googleWebsiteUri='http://cafe.example/about';
    const facts=new GoogleListedWebsiteFactRead({maxAutomaticElapsedMs:300_000,maxElapsedMsPerProvider:45_000,maxOperationsPerCandidate,maxModelCallsPerCandidate:6,maxModelCallsTotal:12},browser,fixtureJudgment,()=>new Date().toISOString(),undefined,undefined,e=>events.push(e));
    await facts.inspectFacts(input,new AbortController().signal);
    assert.deepEqual(urls,maxOperationsPerCandidate===1?['https://cafe.example/about']:['https://cafe.example/about','http://cafe.example/about']);
    const restarted=events.filter(e=>e.event==='PROVIDER_STARTED')[1];assert.ok(restarted&&restarted.lifecycle!.providerElapsedMs>=10_000,'fallback never resets the elapsed provider clock');
  }
});

for(const failure of ['OTHER_DOCUMENT','STATIC_RESOURCE','GUARD_BLOCKED'] as const)test('HTTPS fallback ignores unrelated or rejected TLS diagnostics: '+failure,async()=>{
  const {BrowserRuntimeError}=await import('../../infrastructure/browser/browser-runtime-errors.js');
  const urls:string[]=[],original=await multiCandidateRuntime({},[]).openSession({signal:new AbortController().signal});
  const browser:BrowserRuntime={openSession:async()=>({...original,navigate:async url=>{urls.push(url);throw new BrowserRuntimeError('BROWSER_RUNTIME_FAILED','page.goto net::ERR_FAILED',undefined,undefined,[{outcome:failure==='GUARD_BLOCKED'?'BLOCKED':'FAILED',method:'GET',resourceType:failure==='STATIC_RESOURCE'?'script':'document',origin:'https://cafe.example',pathname:failure==='OTHER_DOCUMENT'?'/different':'/about',queryKeys:[],error:{name:'Error',message:'route.fetch: write EPROTO:SSL routines:tls_validate_record_header:wrong version number:'}}]);}})};
  const input=structuredClone(request);input.capturePagesOnly=true;input.candidates[0]!.restaurant.sourceIds.googleWebsiteUri='http://cafe.example/about';
  await reader(browser).inspectFacts(input,new AbortController().signal);assert.deepEqual(urls,['https://cafe.example/about']);
});

test("a sufficient Google DAYPART hours fact does not open the listed website", async () => {
  const { groundGoogleDiscovery } = await import("../../domains/restaurant/read-grounding.js");
  const intent = { ...request.intent, date: "2026-11-20", timeWindow: { earliest: "18:00", latest: "23:00" }, timeWindowBasis: "DAYPART:EVENING" };
  const grounded = groundGoogleDiscovery({ placeId: "daypart-cafe", displayName: "Cafe A", formattedAddress: "1 Ginza, Tokyo", types: ["cafe"], websiteUri: "https://cafe.example/", regularOpeningHours: ["Friday: 11:00 AM – 10:00 PM"] },
    { timezone: intent.timezone, requestFingerprint: "daypart", areaQuery: "Ginza", observedAt: "2026-11-18T03:52:25.365Z", requestedDate: intent.date, requestedTimeWindow: intent.timeWindow, requestedTimeWindowBasis: intent.timeWindowBasis, requiredTypeCriteria: ["cafe"] });
  assert.ok(grounded.accepted); if (!grounded.accepted) return;
  const id = grounded.candidate.restaurant.id;
  let websiteCalls = 0;
  const result = await new GoogleThenWebsiteFactRead({ executionRoute: "STRUCTURED_ADAPTER", async inspectFacts() {
    return { evidence: [grounded.evidence, ...grounded.additionalEvidence], factChecks: { [id]: { status: "COMPLETED", checkedAt: "2026-11-18T03:52:25.365Z", evidenceIds: grounded.additionalEvidence.map(e => e.evidenceId) } }, metadata: { provider: "GOOGLE_PLACES", route: "STRUCTURED_ADAPTER", latencyMs: 0 } };
  } }, { executionRoute: "GENERIC_BROWSER", async inspectFacts() { websiteCalls++; throw new Error("sufficient Google facts must end the chain"); } })
    .inspectFacts({ candidateIds: [id], candidates: [grounded.candidate], intent }, new AbortController().signal);
  assert.equal(websiteCalls, 0);
  assert.equal(result.evidence.find(e => e.kind === "RESTAURANT_FACT")?.claims.openingHoursMatch, true);
});

test("multiple phones require an independently verified outlet section and never bind other branches", async () => {
  const input = structuredClone(request);
  const outlet = input.candidates[0]!.restaurant;
  outlet.address = "3-chōme-14-13 Ginza, Chuo City, Tokyo 104-0061, Japan";
  outlet.sourceIds.phone = "03-1111-2222";
  const own = ["Cafe A", "〒104-0061", "東京都中央区銀座 3-14-13", "TEL 03-1111-2222", "Cafe"];
  const sibling = ["Other outlet", "TEL 03-7777-8888", "Private room minimum spend: ¥35,000"];
  const read = async (section: string[], tag = "article", capturePagesOnly = false) => {
    const html = "<" + tag + ">" + section.join("<br>") + "</" + tag + "><section>" + sibling.join("<br>") + "</section>";
    return reader(runtime(html, [...section, ...sibling].join("\n"))).inspectFacts({ ...input, ...(capturePagesOnly ? { capturePagesOnly: true } : {}) }, new AbortController().signal);
  };
  const actual = await read(own);
  assert.ok(actual.evidence.some(item => item.kind === "ENTITY_MATCH" && item.entityMatch?.confidence === "HIGH"));
  assert.deepEqual(actual.sourceDocuments?.[0]?.statements.map(statement => statement.text), own);
  assert.doesNotMatch(JSON.stringify(actual), /Other outlet|35,000|35000/u);

  const nested = async (sections: string[][]) => {
    const html = "<article>" + sections.map(lines => "<section>" + lines.join("<br>") + "</section>").join("")
      + "</article><footer>Contact us<br>03-7777-8888</footer>";
    return reader(runtime(html, [...sections.flat(), "Contact us", "03-7777-8888"].join("\n"))).inspectFacts(input, new AbortController().signal);
  };
  const adjacent = await nested([own, ["Cafe B", "Private room minimum spend: ¥35,000"]]);
  assert.deepEqual(adjacent.sourceDocuments?.[0]?.statements.map(statement => statement.text), own);
  assert.doesNotMatch(JSON.stringify(adjacent), /Cafe B|35,000|35000/u);
  for (const rejected of [
    await read(own.map(line => line.replace("14-13", "14-14"))),
    await read(own.map(line => line.replace("104-0061", "104-0062"))),
    await read(own.map(line => line.replace("1111", "2222"))),
    await read([...own, ...sibling]),
    await nested([own.slice(0, 3), own.slice(3)]),
    await read(own, "footer"),
    await read(own, "article", true),
  ]) {
    assert.deepEqual(rejected.sourceDocuments, []);
    assert.deepEqual(rejected.evidence, []);
  }
});
