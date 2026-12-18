import assert from "node:assert/strict";
import test from "node:test";

import type { ModelGateway } from "../../core/model/contracts.js";
import type { RestaurantCandidate, RestaurantReadEvidence, RestaurantSearchIntent } from "../../domains/restaurant/contracts.js";
import type { RestaurantTaskState } from "../../domains/restaurant/contracts.js";
import { validateRestaurantAction } from "../../domains/restaurant/action-validator.js";
import { applyRestaurantIntentPatch } from "../../domains/restaurant/intent-state.js";
import { DeliveryReservedModelGateway } from "../../application/delivery-reserved-model-gateway.js";
import { RestaurantExecutionRouter } from "../../application/restaurant-execution-router.js";
import { restaurantBookingTaskDefinition } from "../../domains/restaurant/task-definition.js";
import { SourceAwareFactRead } from "./native-source-facts.js";
import { ModelRestaurantFactJudgment } from "./model-fact-judgment.js";
import { assessRestaurantConditions } from "../../domains/restaurant/condition-states.js";
import { bindRestaurantFactSourceRoles, createRestaurantFactSourceDocument } from "./fact-source-document.js";

const candidate: RestaurantCandidate = {
  restaurant: { id: "a", outletName: "Cafe A", address: "Tokyo", sourceIds: {}, provenance: {} },
  matchReasons: [], warnings: [], executionConfidence: "LOW",
};
const intent: RestaurantSearchIntent = {
  timezone: "Asia/Tokyo", target: { goal: "RECOMMENDATION", query: "restaurant" }, area: { query: "Tokyo" },
  criteria: [{ text: "hot pot restaurant", polarity: "NEGATIVE", strength: "HARD" }],
};
const positiveIntent: RestaurantSearchIntent = {
  ...intent,
  criteria: [{ text: "good for drinks", polarity: "POSITIVE", strength: "HARD" }],
};
const sourceEvidence: RestaurantReadEvidence[] = [{
  evidenceId: "source-type", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES", candidateId: "a",
  observedAt: "2026-09-11T00:00:00.000Z", requestFingerprint: "source", claims: { restaurantTypeFacts: ["Italian restaurant"] },
}];

function model(output: unknown): ModelGateway {
  return { complete: async () => ({
    invocationId: "model", provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS",
    outputText: JSON.stringify({ sourceSelections: [], ...(output as Record<string, unknown>) }), latencyMs: 1,
  }) };
}

for (const format of ["bare", "GOOGLE_TYPE", "CATEGORY"] as const) for (const type of ["bar", "pub", "izakaya", "liquor store", "beer store", "restaurant", "point of interest", "brewpub", "beer bar", "beer hall", "beer garden", "beer restaurant"])
  test(`beer service admission ${format}: ${type}`, async () => {
    const raw:RestaurantReadEvidence={...sourceEvidence[0]!,sourceUrl:"https://venue.example/",claims:{restaurantTypeFacts:[type]},
      ...(format!=="bare"?{sourceFieldQuotes:[{field:format,quote:type,sourceUrl:"https://venue.example/"}]}:{})};
    const ordinary = ["brewpub","beer bar","beer hall","beer garden","beer restaurant"].includes(type);
    const criteria = ["brewpub","beer bar"].includes(type)
      ? ["serves beer","beer","ビール","啤酒","serves non-alcoholic beer","serves gluten-free beer"]
      : ["serves beer"];
    for (const criterion of criteria) {
      const beerIntent = {...positiveIntent,criteria:[{text:criterion,polarity:"POSITIVE" as const,strength:"HARD" as const}]};
      const result = await new ModelRestaurantFactJudgment(model({judgments:[{criterion,outcome:"SUPPORTED",scope:"RESTAURANT_CATEGORY_TYPE",evidenceIds:[raw.evidenceId]}]}))
        .judge({candidate,intent:beerIntent,evidence:[raw]});
      const expected = ordinary && !/non-alcoholic|gluten-free/.test(criterion) ? "MET" : "NOT_CHECKED";
      assert.equal(assessRestaurantConditions(beerIntent,[raw,...result.evidence])[0]?.status,expected,criterion);
      const previouslyJudged:RestaurantReadEvidence = {...raw,evidenceId:"judged",provider:"MODEL_JUDGMENT",claims:{
        verifiedHardCriteria:[criterion],supportingEvidenceIds:[raw.evidenceId],
      }};
      assert.equal(assessRestaurantConditions(beerIntent,[raw,previouslyJudged])[0]?.status,expected,`previous judgment: ${criterion}`);
    }
  });

for (const beer of ["beer","non-alcoholic beer","gluten-free beer"]) test(`explicit merchant source text supports ${beer}`, async()=>{
  const quote = `We serve ${beer} with our meals.`;
  const criterion = `serves ${beer}`;
  const raw:RestaurantReadEvidence = {...sourceEvidence[0]!,provider:"RESTAURANT_WEBSITE",sourceUrl:"https://venue.example/menu",claims:{restaurantTypeFacts:[quote]},
    sourceFieldQuotes:[{field:"SOURCE_TEXT",quote,sourceUrl:"https://venue.example/menu"}]};
  const beerIntent = {...positiveIntent,criteria:[{text:criterion,polarity:"POSITIVE" as const,strength:"HARD" as const}]};
  const result = await new ModelRestaurantFactJudgment(model({judgments:[{criterion,outcome:"SUPPORTED",scope:"OTHER",evidenceIds:[raw.evidenceId]}]})).judge({candidate,intent:beerIntent,evidence:[raw]});
  assert.equal(assessRestaurantConditions(beerIntent,[raw,...result.evidence])[0]?.status,"MET");
});

for (const control of [
  { name: "observed name explicitly includes type", field: "NAME", quote: "Kaga Kaiseki", supported: true },
  { name: "name without requested type", field: "NAME", quote: "Kaga", supported: false },
  { name: "review title", field: "CUSTOMER_REVIEW", quote: "My Kaiseki experience", supported: false },
  { name: "review body", field: "CUSTOMER_REVIEW", quote: "We ate a wonderful Kaiseki meal.", supported: false },
  { name: "merchant introduction", field: "SOURCE_TEXT", quote: "会席料理をご用意しております。", supported: true },
] as const) test(`positive model judgment checks source role: ${control.name}`, async () => {
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE",
    sourceEntityId: "website-a", sourceUrl: "https://restaurant.example/", claims: { outletName: "Kaga" },
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };
  const document = { id: "document", candidateId: "a", identityEvidenceId: identity.evidenceId,
    statements: [{ id: "statement", text: control.quote }],
    sourceFieldQuotes: [{ field: control.field, quote: control.quote, sourceUrl: identity.sourceUrl! }] };
  const result = await new ModelRestaurantFactJudgment(model({ sourceSelections: [{ documentId: "document", statementIds: ["statement"] }],
    judgments: [{ criterion: "kaiseki restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["document"] }] }))
    .judge({ candidate, intent: { ...positiveIntent, criteria: [{ text: "kaiseki restaurant", polarity: "POSITIVE", strength: "HARD" }] }, evidence: [identity], sourceDocuments: [document] });
  assert.equal(result.evidence.some(e => Array.isArray(e.claims.verifiedHardCriteria) && e.claims.verifiedHardCriteria.includes("kaiseki restaurant")), control.supported);
});

test("source roles survive statement truncation and public review regions cannot be relabelled by model selections", async () => {
  const page = { html: '<h1>Kaga Kaiseki</h1><h2>Reviews</h2><h3>Kaiseki experience</h3><p>Wonderful Kaiseki.</p>',
    text: ['Kaga Kaiseki', 'x'.repeat(1601), 'Reviews', 'Kaiseki experience', 'Wonderful Kaiseki.'].join('\n') };
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE",
    sourceEntityId: "website-a", sourceUrl: "https://restaurant.example/", claims: { outletName: "Kaga Kaiseki" },
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };
  for (const aria of [false, true]) {
    const snapshot = aria ? { ...page, html: '<h1>Kaga Kaiseki</h1><section aria-label="Customer reviews"><h3>Kaiseki experience</h3><p>Wonderful Kaiseki.</p></section>' } : page;
    const document = bindRestaurantFactSourceRoles(createRestaurantFactSourceDocument("a", identity.evidenceId, snapshot.text), snapshot);
    for (const text of ["Kaga Kaiseki", "Kaiseki experience", "Wonderful Kaiseki."]) {
      const selected = document.statements.find(s => s.text === text)!;
      let wire: any;
      const result = await new ModelRestaurantFactJudgment({ async complete(request) { wire = JSON.parse(request.messages[1]!.content); return model({
        sourceSelections: [{ documentId: document.id, statementIds: [selected.id] }],
        judgments: [{ criterion: "kaiseki restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [document.id] }],
      }).complete(request); } }).judge({ candidate, intent: { ...positiveIntent, criteria: [{ text: "kaiseki restaurant", strength: "HARD", polarity: "POSITIVE" }] }, evidence: [identity], sourceDocuments: [document] });
      assert.equal(result.evidence.some(e => e.provider === "MODEL_JUDGMENT"), text === "Kaga Kaiseki");
      assert.equal(wire.sourceDocuments[0].statementSourceFields, undefined, "code-owned source roles stay outside model input/output");
    }
  }
});

test("an exact source-observed identity name outside H1 cannot masquerade as merchant introduction", async () => {
  const page = { html: "<p>Kaga</p>", text: "Kaga" };
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE",
    sourceEntityId: "website-a", sourceUrl: "https://restaurant.example/", claims: { outletName: "Kaga" },
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_NAME_AND_ADDRESS"] } };
  const document = bindRestaurantFactSourceRoles(createRestaurantFactSourceDocument("a", identity.evidenceId, page.text), page, ["Kaga"]);
  const result = await new ModelRestaurantFactJudgment(model({ sourceSelections: [{ documentId: document.id, statementIds: [document.statements[0]!.id] }],
    judgments: [{ criterion: "kaiseki restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [document.id] }] }))
    .judge({ candidate, intent: { ...positiveIntent, criteria: [{ text: "kaiseki restaurant", polarity: "POSITIVE", strength: "HARD" }] }, evidence: [identity], sourceDocuments: [document] });
  assert.equal(result.evidence.some(e => e.provider === "MODEL_JUDGMENT"), false, "Kaga is an observed identity name, not kaiseki prose");
});

test("the non-price source-role filter leaves price judgment conversion and numeric budget authority unchanged", async () => {
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE",
    sourceEntityId: "website-a", sourceUrl: "https://restaurant.example/", claims: { outletName: "Cafe A" },
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };
  const priceIntent: RestaurantSearchIntent = { ...positiveIntent, criteria: [{ text: "under 8000 yen per person", strength: "HARD", polarity: "POSITIVE" }] };
  const document = { id: "price-document", candidateId: "a", identityEvidenceId: identity.evidenceId,
    statements: [{ id: "price-statement", text: "Dinner course JPY 7000" }], sourceFieldQuotes: [{ field: "PRICE" as const, quote: "Dinner course JPY 7000", sourceUrl: identity.sourceUrl! }] };
  const result = await new ModelRestaurantFactJudgment(model({ sourceSelections: [{ documentId: document.id, statementIds: ["price-statement"] }],
    judgments: [{ criterion: priceIntent.criteria[0]!.text, outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [document.id] }] }))
    .judge({ candidate, intent: priceIntent, evidence: [identity], sourceDocuments: [document] });
  assert.ok(result.evidence.some(e => Array.isArray(e.claims.verifiedHardCriteria) && e.claims.verifiedHardCriteria.includes(priceIntent.criteria[0]!.text)), "preserve the pre-existing price judgment conversion");
  assert.equal(assessRestaurantConditions(priceIntent, result.evidence)[0]?.status, "NOT_CHECKED", "model labels still cannot replace parsed applicable numeric price facts");
});

test("a cited model type judgment becomes auditable negative-condition evidence", async () => {
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "hot pot restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }],
  }), () => "2026-09-11T00:01:00.000Z").judge({ candidate, intent,
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["We do not serve hot pot."] } }] });
  assert.deepEqual(result.evidence[0]?.claims.verifiedNegativeCriteria, ["hot pot restaurant"]);
  assert.deepEqual(result.evidence[0]?.claims.supportingEvidenceIds, ["source-type"]);
  assert.equal(result.evidence[0]?.provider, "MODEL_JUDGMENT");
  assert.equal(result.evidence[0]?.sourceEntityId, undefined);
  assert.equal(result.modelUsage?.calls, 1);
});

test("a category conflict from a generic type needs a same-source HIGH grounded entity", async () => {
  const generic = { ...sourceEvidence[0]!, provider: "RESTAURANT_WEBSITE" as const, sourceEntityId: "mcd-a", claims: { restaurantTypeFacts: ["restaurant"] } };
  const identity = { evidenceId: "identity", kind: "ENTITY_MATCH" as const, provider: "RESTAURANT_WEBSITE" as const, candidateId: "a", sourceEntityId: "mcd-a", observedAt: generic.observedAt, requestFingerprint: "source", claims: { outletName: "McDonald's" }, entityMatch: { confidence: "HIGH" as const, matchedBy: ["EXACT_NAME_AND_ADDRESS"] } };
  const result = await new ModelRestaurantFactJudgment(model({ judgments: [{ criterion: "fast food", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }] })).judge({ candidate, intent: { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }] }, evidence: [generic, identity] });
  assert.deepEqual(result.evidence[0]?.claims.violatedNegativeCriteria, ["fast food"]);
  const noIdentity = await new ModelRestaurantFactJudgment(model({ judgments: [{ criterion: "fast food", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }] })).judge({ candidate, intent: { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }] }, evidence: [generic] });
  assert.deepEqual(noIdentity.evidence, []);
  const opaqueIdentity = await new ModelRestaurantFactJudgment(model({ judgments: [{ criterion: "fast food", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }] })).judge({ candidate, intent: { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }] }, evidence: [generic, { ...identity, claims: {} }] });
  assert.deepEqual(opaqueIdentity.evidence, [], "opaque source IDs are not source-stated venue identities");
});

test("a cited concrete type judgment can ground a positive HARD condition", async () => {
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "good for drinks", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["source-type"] }],
  }), () => "2026-09-11T00:01:00.000Z").judge({
    candidate,
    intent: positiveIntent,
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["lounge bar"] } }],
  });
  assert.deepEqual(result.evidence[0]?.claims.verifiedHardCriteria, ["good for drinks"]);
  assert.deepEqual(result.evidence[0]?.claims.supportingEvidenceIds, ["source-type"]);
  assert.equal(result.evidence[0]?.provider, "MODEL_JUDGMENT");
});

test("a positive HARD criterion cannot be grounded by an uncited assertion or conflict label", async () => {
  const judgment = new ModelRestaurantFactJudgment(model({
    judgments: [
      { criterion: "good for drinks", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["invented-source"] },
      { criterion: "good for drinks", outcome: "CONFLICT", scope: "UNKNOWN_SCOPE", evidenceIds: ["source-type"] },
    ],
  }));
  const result = await judgment.judge({ candidate, intent: positiveIntent, evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["lounge bar"] } }] });
  assert.deepEqual(result.evidence, []);
  assert.equal(result.modelUsage?.calls, 1);
});

test("an uncited model assertion cannot become a negative-condition fact", async () => {
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "hot pot restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["invented-source"] }],
  })).judge({ candidate, intent, evidence: sourceEvidence });
  assert.deepEqual(result.evidence, []);
  assert.equal(result.modelUsage?.calls, 1);
});

test("a broad source type cannot be promoted by the model into exclusion evidence", async () => {
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "hot pot restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }],
  })).judge({ candidate, intent, evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["restaurant"] } }] });
  assert.deepEqual(result.evidence, []);
  assert.equal(result.modelUsage?.calls, 1, "broad facts may reach the existing category-scope judgment but cannot support an exclusion claim");
});

test("a cited restaurant-category UNKNOWN is auditable without becoming a verified-negative claim", async () => {
  const categoryIntent = { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE" as const, strength: "HARD" as const }] };
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "fast food", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }],
  })).judge({ candidate, intent: categoryIntent, evidence: sourceEvidence });
  assert.deepEqual(result.evidence[0]?.claims.categoryUnknownNegativeCriteria, ["fast food"]);
  assert.equal(result.evidence[0]?.claims.verifiedNegativeCriteria, undefined);
  assert.deepEqual(result.evidence[0]?.claims.supportingEvidenceIds, ["source-type"]);
});

test("a generic restaurant fact is sent only for the same negative category judgment and remains UNKNOWN", async () => {
  const calls: Parameters<ModelGateway["complete"]>[0][] = [];
  const gateway: ModelGateway = { async complete(request) {
    calls.push(request);
    return { invocationId: "model", provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", outputText: JSON.stringify({
      sourceSelections: [], judgments: [{ criterion: "fast food", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }],
    }), latencyMs: 1 };
  } };
  const result = await new ModelRestaurantFactJudgment(gateway).judge({
    candidate,
    intent: { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }] },
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["restaurant"] } }],
  });
  assert.equal(calls.length, 1, "the category scope is learned in the existing cited judgment, not from a prefilter word list");
  assert.deepEqual(result.evidence[0]?.claims.categoryUnknownNegativeCriteria, ["fast food"]);
  assert.equal(result.evidence[0]?.claims.verifiedNegativeCriteria, undefined);
});

test("a venue name alone never becomes a fast-food fact, and non-category UNKNOWN stays fail-closed", async () => {
  let calls = 0;
  const gateway: ModelGateway = { async complete() { calls += 1; throw new Error("name-only evidence must not invoke the judgment"); } };
  const nameOnly = await new ModelRestaurantFactJudgment(gateway).judge({
    candidate: { ...candidate, restaurant: { ...candidate.restaurant, outletName: "Quick Sushi" } },
    intent: { ...intent, criteria: [{ text: "fast food", polarity: "NEGATIVE", strength: "HARD" }] },
    evidence: [{ ...sourceEvidence[0]!, claims: {} }],
  });
  assert.equal(calls, 0);
  assert.deepEqual(nameOnly.evidence, []);
  const safety = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "peanut contamination", outcome: "UNKNOWN", scope: "OTHER", evidenceIds: ["source-type"] }],
  })).judge({
    candidate,
    intent: { ...intent, criteria: [{ text: "peanut contamination", polarity: "NEGATIVE", strength: "HARD" }] },
    evidence: sourceEvidence,
  });
  assert.deepEqual(safety.evidence, []);
});

test("a locality-cuisine UNKNOWN remains unverified while receiving authoritative locality context", async () => {
  const calls: Parameters<ModelGateway["complete"]>[0][] = [];
  const gateway: ModelGateway = {
    async complete(request) {
      calls.push(request);
      return {
        invocationId: "model", provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS",
        outputText: JSON.stringify({ sourceSelections: [], judgments: [{ criterion: "local food", outcome: "UNKNOWN", scope: "UNKNOWN_SCOPE", evidenceIds: ["source-type"] }] }), latencyMs: 1,
      };
    },
  };
  const result = await new ModelRestaurantFactJudgment(gateway).judge({
    candidate,
    intent: { ...intent, criteria: [{ text: "local food", polarity: "POSITIVE", strength: "HARD" }] },
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["Tokyo regional cuisine restaurant"] } }],
  });
  assert.deepEqual(result.evidence, []);
  assert.equal(calls[0]?.promptVersion, "21");
  assert.match(calls[0]!.messages[0]!.content, /per-skewer price, or one-piece unit alone means UNKNOWN/);
  assert.match(calls[0]!.messages[0]!.content, /course must be ordered first, unrestricted ordering is CONFLICT/);
  assert.match(calls[0]!.messages[0]!.content, /makes safety UNKNOWN, even with an accommodation claim/);
  assert.equal(calls[0]!.timeoutMs, 15_000);
  assert.match(calls[0]!.messages[0]!.content, /NEGATIVE mandatory course, a required set menu is CONFLICT, never SUPPORTED/);
  assert.match(calls[0]!.messages[0]!.content, /even if optional set courses are also offered/);
  assert.match(calls[0]?.messages[0]?.content ?? "", /direct textual entailment/i);
  assert.match(calls[0]?.messages[0]?.content ?? "", /destination's native culinary context/i);
  assert.match(calls[0]?.messages[0]?.content ?? "", /broader national or destination-compatible cuisine does not establish that narrower condition/i);
  assert.match(calls[0]?.messages[0]?.content ?? "", /Never infer restaurant category from candidate\.name/i);
  assert.match(calls[0]?.messages[0]?.content ?? "", /groundedEntity.*source-grounded, HIGH-confidence entity identity/i);
  assert.match(calls[0]?.messages[0]?.content ?? "", /A different cuisine or stated main specialty alone is neither CONFLICT nor SUPPORTED/i);
  const input = JSON.parse(calls[0]?.messages[1]?.content ?? "{}") as { candidate?: { address?: string }; requestContext?: { area?: string } };
  assert.equal(input.candidate?.address, "Tokyo");
  assert.equal(input.requestContext?.area, "Tokyo");
});

test("candidate address and venue name alone never invoke or verify a locality-food criterion", async () => {
  let calls = 0;
  const gateway: ModelGateway = {
    async complete() {
      calls += 1;
      throw new Error("a generic type must be filtered before a model call");
    },
  };
  const result = await new ModelRestaurantFactJudgment(gateway).judge({
    candidate: { ...candidate, restaurant: { ...candidate.restaurant, outletName: "Tokyo Local Kitchen", address: "1 Matrix Lane, Chuo City, Tokyo" } },
    intent: { ...intent, criteria: [{ text: "local food", polarity: "POSITIVE", strength: "HARD" }] },
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["restaurant"] } }],
  });
  assert.equal(calls, 0);
  assert.deepEqual(result.evidence, []);
});

test("a cited native-cuisine support remains a model judgment rather than a deterministic cuisine mapping", async () => {
  const result = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "local food", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["source-type"] }],
  })).judge({
    candidate,
    intent: { ...intent, criteria: [{ text: "local food", polarity: "POSITIVE", strength: "HARD" }] },
    evidence: [{ ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["Japanese restaurant"] } }],
  });
  assert.deepEqual(result.evidence[0]?.claims.verifiedHardCriteria, ["local food"]);
  assert.deepEqual(result.evidence[0]?.claims.supportingEvidenceIds, ["source-type"]);
});

test("negative category raw judgments reach conversion and the current presentation gate without changing the source facts", async () => {
  const criterion = "Sichuan/Hunan-style cuisine where spicy food is the main focus";
  const factIntent: RestaurantSearchIntent = { ...intent, criteria: [{ text: criterion, polarity: "NEGATIVE", strength: "HARD" }] };
  const cases = [
    { name: "different potentially overlapping primary cuisine", type: "Cantonese cuisine is our main offering", outcome: "UNKNOWN", claim: "categoryUnknownNegativeCriteria", eligible: true },
    { name: "excluded type explicitly stated", type: "Sichuan and Hunan cuisine, with spicy dishes as the main focus", outcome: "CONFLICT", claim: "violatedNegativeCriteria", eligible: false },
    { name: "excluded type explicitly denied", type: "We do not serve Sichuan or Hunan cuisine and spicy food is not our focus", outcome: "SUPPORTED", claim: "verifiedNegativeCriteria", eligible: true },
    { name: "broad type with no conclusion", type: "chinese restaurant", outcome: "UNKNOWN", claim: "categoryUnknownNegativeCriteria", eligible: true },
  ] as const;
  for (const control of cases) {
    const raw = { judgments: [{ criterion, outcome: control.outcome, scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["source-type"] }] };
    const evidence: RestaurantReadEvidence[] = [
      { evidenceId: "area", kind: "DISCOVERY", provider: "GOOGLE_PLACES", candidateId: "a", observedAt: now(), requestFingerprint: "request", claims: { areaQuery: "Tokyo", areaMatch: true } },
      { evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE", candidateId: "a", sourceEntityId: "venue-a", observedAt: now(), requestFingerprint: "request", claims: { outletName: "Cafe A" }, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_NAME_AND_ADDRESS"] } },
      { evidenceId: "source-type", kind: "RESTAURANT_FACT", provider: "RESTAURANT_WEBSITE", candidateId: "a", sourceEntityId: "venue-a", observedAt: now(), requestFingerprint: "request", claims: { restaurantTypeFacts: [control.type] } },
    ];
    const result = await new ModelRestaurantFactJudgment(model(raw), now).judge({ candidate, intent: factIntent, evidence });
    assert.deepEqual(result.evidence[0]?.claims[control.claim], [criterion], control.name);
    const status = assessRestaurantConditions(factIntent, [...evidence, ...result.evidence], now())[0]!.status;
    assert.equal(status, control.outcome === "CONFLICT" ? "NOT_MET" : "NOT_CHECKED", "no merchant quotation for " + control.name);
    const state: RestaurantTaskState = {
      schemaVersion: "25", phase: "SEARCHING", candidates: [candidate], availability: {}, availabilityChecks: {}, searchRevision: 0,
      intentDraft: applyRestaurantIntentPatch(undefined, { schemaVersion: "3", target: { goal: "RECOMMENDATION", query: "restaurant" }, area: { query: "Tokyo" }, addCriteria: [{ text: criterion, polarity: "NEGATIVE", strength: "HARD" }] }),
      readEvidence: [...evidence, ...result.evidence],
    };
    assert.equal(validateRestaurantAction(state, { type: "PRESENT_RESULTS", candidateIds: ["a"] }, now()).status, control.eligible ? "ALLOWED" : "REJECTED", control.name);
  }
});

test("each verified exclusion cites only its applicable merchant evidence in the same service", async () => {
  const criteria = ["smoking", "mandatory course"].map(text => ({ text, polarity: "NEGATIVE" as const, strength: "HARD" as const }));
  const request = { ...intent, criteria, target: { ...intent.target!, goal: "AVAILABILITY" as const },
    timeWindow: { earliest: "19:00", latest: "19:00" } };
  const sourceUrl = "https://venue.example/dinner";
  const sources: RestaurantReadEvidence[] = ["All seats are non-smoking.", "Diners can order à la carte without a course."].map((quote, i) => ({
    ...sourceEvidence[0]!, evidenceId: "menu-" + i, provider: "RESTAURANT_WEBSITE", sourceUrl,
    claims: { restaurantTypeFacts: [quote] }, sourceFieldQuotes: [{ field: "SOURCE_TEXT", quote, sourceUrl }],
  }));
  const judgments = criteria.map(({ text }, i) => ({ criterion: text, outcome: "SUPPORTED", scope: "OTHER", evidenceIds: [sources[i]!.evidenceId] }));
  const judged = await new ModelRestaurantFactJudgment(model({ judgments }), now).judge({ candidate, intent: request, evidence: sources });
  const facts = [...sources, ...judged.evidence];
  const shown = assessRestaurantConditions(request, facts, now());
  for (const [i, source] of sources.entries()) {
    assert.equal(shown[i]!.status, "MET");
    assert.deepEqual(shown[i]!.sources, [{ ...source.sourceFieldQuotes![0], evidenceId: source.evidenceId }]);
    assert.ok(!shown[i]!.evidenceIds.includes(sources[1 - i]!.evidenceId));
  }
  const first = sources[0]!;
  const quote = first.sourceFieldQuotes![0]!;
  for (const invalid of [
    { candidateId: "another" }, { sourceExpiresAt: now() }, { sourceFieldQuotes: [] },
    { sourceFieldQuotes: [{ ...quote, field: "CUSTOMER_REVIEW" as const }] },
    { sourceFieldQuotes: [{ ...quote, meal: "LUNCH" as const }] },
  ]) {
    assert.equal(assessRestaurantConditions(request, [{ ...first, ...invalid }, ...facts.slice(1)], now())[0]!.status, "NOT_CHECKED");
  }
  const admitted = facts.slice(1).map(f => f.evidenceId);
  assert.deepEqual(assessRestaurantConditions(request, facts, now(), admitted).map(c => c.status), ["NOT_CHECKED", "MET"]);
  const conflict = { ...first, evidenceId: "policy", claims: { violatedNegativeCriteria: ["smoking"] },
    sourceFieldQuotes: [{ ...quote, quote: "Smoking is permitted." }] };
  assert.equal(assessRestaurantConditions(request, [...facts, conflict], now())[0]!.status, "NOT_MET");
});

function now(): string { return "2026-09-24T09:00:00.000Z"; }


test("website judgments preserve selected source statements and reject invented or cross-candidate citations", async () => {
  const identity: RestaurantReadEvidence = {
    evidenceId: "website-identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE", candidateId: "a",
    sourceEntityId: "website-a", sourceUrl: "https://restaurant.example/menu", observedAt: "2026-09-28T00:00:00Z", requestFingerprint: "source",
    claims: { outletName: "Cafe A" }, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] },
  };
  const document = { id: "source-document", candidateId: "a", identityEvidenceId: identity.evidenceId,
    priceFacts: { schemaVersion: "restaurant-price-facts@1" as const, listedCoursePricesYen: [],
      dinnerBudgetRangeYen: { min: 8000, max: 9999, quote: "JPY 8,000 - JPY 9,999", sourceUrl: identity.sourceUrl! },
      lunchBudgetRangeYen: { min: 100, max: 200, quote: "JPY 100 - JPY 200", sourceUrl: "https://other-outlet.example/" } },
    sourceFieldQuotes: [{ field: "COURSE_DESCRIPTION" as const, quote: "旬のつまみからはじまるおまかせコースを提供します。", sourceUrl: identity.sourceUrl! }],
    statements: [{ id: "statement-1", text: "旬のつまみからはじまるおまかせコースを提供します。" }] };
  for (const mode of ["valid", "invented", "other-candidate", "statement-as-citation"] as const) {
    const transport = model({
      sourceSelections: [{ documentId: document.id, statementIds: [mode === "invented" ? "not-observed" : "statement-1"] }],
      judgments: [{ criterion: "omakase", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: [mode === "statement-as-citation" ? "statement-1" : document.id] }],
    });
    let wire: Parameters<ModelGateway["complete"]>[0] | undefined;
    const reader = new ModelRestaurantFactJudgment({ async complete(request) { wire = request; return transport.complete(request); } });
    const read = await reader.judge({ candidate, intent: { ...positiveIntent, criteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }] },
      evidence: [identity], sourceDocuments: [{ ...document, candidateId: mode === "other-candidate" ? "another-outlet" : "a" }] });
    if (mode === "statement-as-citation") {
      assert.equal(read.evidence.some(e => e.provider === "MODEL_JUDGMENT"), false, "do not guess which source a paragraph number meant");
      continue;
    }
    if (mode !== "valid") { assert.equal(read.evidence.length, 0); continue; }
    // The observed real model confused statement IDs with citation IDs, omitted
    // UNKNOWN citations and selected four statements. Restrict the citation namespace
    // without adding unsupported DeepSeek array-length schema keywords.
    const properties = wire!.outputSchema.jsonSchema!.properties as Record<string, any>;
    const citations = properties.judgments.items.properties.evidenceIds;
    assert.deepEqual(citations.items.enum, [document.id]);
    assert.equal(citations.minItems, undefined);
    assert.equal(properties.sourceSelections.items.properties.statementIds.maxItems, undefined);
    const source = read.evidence.find(e => e.provider === "RESTAURANT_WEBSITE");
    assert.deepEqual(source?.claims.restaurantTypeFacts, [document.statements[0]!.text]);
    assert.deepEqual(source?.sourceFieldQuotes, document.sourceFieldQuotes);
    assert.deepEqual(source?.priceFacts?.dinnerBudgetRangeYen, document.priceFacts.dinnerBudgetRangeYen);
    assert.equal(source?.priceFacts?.lunchBudgetRangeYen, undefined, "cross-source prices cannot enter this source fact");
    assert.equal(JSON.parse(wire!.messages.find(m => m.role === "user")!.content).sourceDocuments[0].priceFacts, undefined, "price metadata stays private");
    assert.equal(JSON.parse(wire!.messages.find(m => m.role === "user")!.content).sourceDocuments[0].sourceFieldQuotes, undefined, "source role metadata stays private; original model message shape unchanged");
    assert.equal(source?.sourceEntityId, identity.sourceEntityId);
    assert.equal(source?.claims.verifiedHardCriteria, undefined);
    assert.deepEqual(read.evidence.find(e => e.provider === "MODEL_JUDGMENT")?.claims.supportingEvidenceIds, [document.id]);
  }
});

test("a selection spanning merchant and review fields preserves each complete field's own role", async () => {
  const url = "https://restaurant.example/menu";
  const identity: RestaurantReadEvidence = {
    evidenceId: "identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE", candidateId: "a",
    sourceUrl: url, sourceEntityId: "website-a", observedAt: now(), requestFingerprint: "source", claims: { outletName: "Cafe A" },
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] },
  };
  const document = { id: "document", candidateId: "a", identityEvidenceId: identity.evidenceId,
    statements: [{ id: "selected", text: "Japanese dining Customer review: amazing tempura" }],
    sourceFieldQuotes: [
      { field: "COURSE_DESCRIPTION" as const, quote: "Japanese dining", sourceUrl: url },
      { field: "CUSTOMER_REVIEW" as const, quote: "Customer review: amazing tempura", sourceUrl: url },
      { field: "COURSE_TITLE" as const, quote: "tempura", sourceUrl: "https://other-outlet.example/menu" },
      { field: "CATEGORY" as const, quote: "Japanese dining and noodles", sourceUrl: url },
    ],
  };
  const read = await new ModelRestaurantFactJudgment(model({ sourceSelections: [{ documentId: document.id, statementIds: ["selected"] }], judgments: [] }))
    .judge({ candidate, intent: { ...positiveIntent, criteria: [{ text: "tempura", strength: "HARD", polarity: "POSITIVE" }] }, evidence: [identity], sourceDocuments: [document] });
  const source = read.evidence.find(e => e.evidenceId === document.id)!;
  assert.deepEqual(source.sourceFieldQuotes, document.sourceFieldQuotes.slice(0, 2), "partial overlaps and other outlets cannot inherit roles; review words stay in their own field");
  const assessed = assessRestaurantConditions({ criteria: [{ text: "tempura", strength: "HARD", polarity: "POSITIVE" }] }, [source]);
  assert.equal(assessed[0]!.status, "NOT_CHECKED", "a review cannot become a merchant HARD condition through a flattened paragraph");
});

test("a model fact judgment keeps one cited service scope and rejects mixed scope citations", async () => {
  const scoped = (evidenceId: string, value: string): RestaurantReadEvidence => ({
    ...sourceEvidence[0]!, evidenceId, claims: {
      restaurantTypeFacts: ["omakase restaurant"],
      serviceScopeField: "reservation[service_category]", serviceScopeGroup: "form:reserve|name:reservation[service_category]",
      serviceScopeValue: value, serviceScopeLabel: value,
    },
  });
  const scopedIntent = { ...positiveIntent, criteria: [{ text: "omakase", polarity: "POSITIVE" as const, strength: "HARD" as const }] };
  const single = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "omakase", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["sushi"] }],
  })).judge({ candidate, intent: scopedIntent, evidence: [scoped("sushi", "sushi"), scoped("bar", "bar")] });
  const judgment = single.evidence.find(item => item.provider === "MODEL_JUDGMENT");
  assert.equal(judgment?.claims.serviceScopeValue, "sushi");
  assert.deepEqual(judgment?.claims.supportingEvidenceIds, ["sushi"]);
  const mixed = await new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion: "omakase", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["sushi", "bar"] }],
  })).judge({ candidate, intent: scopedIntent, evidence: [scoped("sushi", "sushi"), scoped("bar", "bar")] });
  assert.equal(mixed.evidence.some(item => item.provider === "MODEL_JUDGMENT"), false, "two service scopes cannot be merged into an outlet-wide positive");
  const outletConflict = await new ModelRestaurantFactJudgment(model({
    judgments: [
      { criterion: "omakase", outcome: "SUPPORTED", scope: "UNKNOWN_SCOPE", evidenceIds: ["sushi"] },
      { criterion: "hot pot restaurant", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE", evidenceIds: ["outlet"] },
    ],
  })).judge({ candidate, intent: { ...scopedIntent, criteria: [...scopedIntent.criteria, { text: "hot pot restaurant", polarity: "NEGATIVE", strength: "HARD" }] }, evidence: [scoped("sushi", "sushi"), { ...sourceEvidence[0]!, evidenceId: "outlet", claims: { restaurantTypeFacts: ["hot pot restaurant"] } }] });
  const scopedPositive = outletConflict.evidence.find(item => item.provider === "MODEL_JUDGMENT" && item.claims.verifiedHardCriteria !== undefined);
  const unscopedConflict = outletConflict.evidence.find(item => item.provider === "MODEL_JUDGMENT" && item.claims.violatedNegativeCriteria !== undefined);
  assert.equal(scopedPositive?.claims.serviceScopeValue, "sushi");
  assert.equal(unscopedConflict?.claims.serviceScopeValue, undefined, "outlet conflict remains an outlet-level fact");
});

test("dietary support, conflicts and safety uncertainty preserve exact source and condition scope", async () => {
  const examples = [
    ["seafood-free options", "Vegan options", "SUPPORTED", "OTHER", "MET", false],
    ["milk-free options", "Made without milk or gluten", "SUPPORTED", "OTHER", "MET", false],
    ["seafood-free options", "No seafood used", "SUPPORTED", "OTHER", "MET", false],
    ["seafood-free options", "No seafood is used in any of our ramen options.", "SUPPORTED", "OTHER", "MET", false],
    ["vegan options", "No vegan options", "SUPPORTED", "OTHER", "NOT_CHECKED", false],
    ["gluten-free options", "Gluten-free not offered", "SUPPORTED", "OTHER", "NOT_CHECKED", false],
    ["gluten-free options", "Gluten-free options are not available", "SUPPORTED", "OTHER", "NOT_CHECKED", false],
    ["celiac", "Gluten-free ramen available", "UNKNOWN", "SAFETY_ALLERGY", "NOT_CHECKED", true],
    ["celiac", "We accommodate celiac disease and use separate equipment", "SUPPORTED", "SAFETY_ALLERGY", "MET", false],
    ["celiac", "Ordinary wheat ramen", "CONFLICT", "SAFETY_ALLERGY", "NOT_MET", false],
    ["celiac", "We can accommodate guests with celiac disease. We use a shared kitchen and cannot guarantee no cross-contact.", "UNKNOWN", "SAFETY_ALLERGY", "NOT_CHECKED", true],
    ["shellfish allergy", "Shared kitchen; we cannot guarantee no cross-contact.", "UNKNOWN", "SAFETY_ALLERGY", "NOT_CHECKED", true],
    ["shellfish allergy", "We cannot accommodate shellfish allergies.", "CONFLICT", "SAFETY_ALLERGY", "NOT_MET", false],
    ["private room", "Italian restaurant", "UNKNOWN", "OTHER", "NOT_CHECKED", false],
  ] as const;
  for (const [criterion, quote, outcome, scope, status, warning] of examples) {
    const sourceUrl = "https://restaurant.example/menu";
    const source: RestaurantReadEvidence = { ...sourceEvidence[0]!, provider: "RESTAURANT_WEBSITE", sourceUrl,
      claims: { restaurantTypeFacts: [quote] }, sourceFieldQuotes: [{ field: "SOURCE_TEXT", quote, sourceUrl }] };
    const request = { ...positiveIntent, criteria: [{ text: criterion, polarity: "POSITIVE" as const, strength: "HARD" as const }] };
    const judge = new ModelRestaurantFactJudgment(model({ judgments: [{ criterion, outcome, scope, evidenceIds: [source.evidenceId] }] }));
    const judged = await judge.judge({ candidate, intent: request, evidence: [source] });
    const condition = assessRestaurantConditions(request, [source, ...judged.evidence])[0]!;
    assert.equal(condition.status, status, quote);
    assert.equal(Boolean(condition.requiresRestaurantConfirmation), warning, quote);
    if (warning) {
      assert.deepEqual(judged.evidence[0]?.claims.supportingEvidenceIds, [source.evidenceId]);
      assert.equal(assessRestaurantConditions(request, judged.evidence)[0]?.requiresRestaurantConfirmation, undefined);
    }
  }
});

test("selecting only an accommodation statement cannot override a disclaimer on that merchant page", async () => {
  const sourceUrl = "https://restaurant.example/menu";
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, kind: "ENTITY_MATCH", evidenceId: "merchant-identity",
    provider: "RESTAURANT_WEBSITE", sourceUrl, sourceEntityId: "merchant-a", entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };
  const statements = [{ id: "good", text: "We accommodate celiac disease." },
    { id: "disclaimer", text: "We use a shared kitchen and cannot guarantee allergen-free meals." }];
  const document = { id: "merchant-doc", identityEvidenceId: identity.evidenceId, candidateId: "a", statements,
    sourceFieldQuotes: statements.map(statement => ({ field: "SOURCE_TEXT" as const, quote: statement.text, sourceUrl })) };
  const request = { ...positiveIntent, criteria: [{ text: "celiac", polarity: "POSITIVE" as const, strength: "HARD" as const }] };
  const judge = new ModelRestaurantFactJudgment(model({
    sourceSelections: [{ documentId: document.id, statementIds: ["good"] }],
    judgments: [{ criterion: "celiac", outcome: "SUPPORTED", scope: "SAFETY_ALLERGY", evidenceIds: [document.id] }],
  }));
  const result = await judge.judge({ candidate, intent: request, evidence: [identity], sourceDocuments: [document] });
  const condition = assessRestaurantConditions(request, result.evidence)[0]!;
  assert.equal(condition.status, "NOT_CHECKED");
  assert.equal(condition.requiresRestaurantConfirmation, true);
  assert.ok(result.evidence.every(e => !e.claims.verifiedHardCriteria));
});

test("a mislabeled celiac requirement backed only by a Google category needs confirmation", async () => {
  const criterion = "celiac";
  const source = { ...sourceEvidence[0]!, claims: { restaurantTypeFacts: ["Vegan restaurant"] } };
  const request = { ...positiveIntent, criteria: [{ text: criterion, polarity: "POSITIVE" as const, strength: "HARD" as const }] };
  const judge = new ModelRestaurantFactJudgment(model({
    judgments: [{ criterion, outcome: "SUPPORTED", scope: "OTHER", evidenceIds: [source.evidenceId] }],
  }));
  const { evidence } = await judge.judge({ candidate, intent: request, evidence: [source] });
  const condition = assessRestaurantConditions(request, [source, ...evidence])[0]!;
  assert.equal(condition.status, "NOT_CHECKED");
  assert.equal(condition.requiresRestaurantConfirmation, true);
  assert.deepEqual(evidence[0]?.claims.safetyUnverifiedCriteria, [criterion]);
  assert.deepEqual(evidence[0]?.claims.supportingEvidenceIds, [source.evidenceId]);
  assert.equal(evidence[0]?.claims.verifiedHardCriteria, undefined);
});

test("same-page allergy safety checks collected merchant statements independently of selection and scope", async t => {
  const sourceUrl = "https://restaurant.example/menu";
  const identity: RestaurantReadEvidence = { ...sourceEvidence[0]!, kind: "ENTITY_MATCH", evidenceId: "merchant-identity",
    provider: "RESTAURANT_WEBSITE", sourceUrl, sourceEntityId: "merchant-a",
    entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };
  const cases = [
    { name: "unselected merchant statement", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "We use a shared fryer.", field: "SOURCE_TEXT", warning: true },
    { name: "medical criterion mislabeled OTHER", criterion: "celiac", scope: "OTHER",
      statement: "We use a shared fryer.", field: "SOURCE_TEXT", warning: true },
    { name: "ordinary dietary option", criterion: "gluten-free options", scope: "OTHER",
      statement: "We use a shared kitchen.", field: "SOURCE_TEXT", warning: false },
    { name: "denied shared fryer", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "We never use a shared fryer.", field: "SOURCE_TEXT", warning: false },
    { name: "no shared fryer", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "There is no shared fryer.", field: "SOURCE_TEXT", warning: false },
    { name: "without a shared kitchen", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "We work without a shared kitchen.", field: "SOURCE_TEXT", warning: false },
    { name: "customer review excluded", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "They use a shared kitchen.", field: "CUSTOMER_REVIEW", warning: false },
    { name: "outlet name excluded", criterion: "celiac", scope: "SAFETY_ALLERGY",
      statement: "Shared Kitchen", field: "NAME", warning: false },
  ] as const;
  for (const { name, criterion, scope, statement, field, warning } of cases) await t.test(name, async () => {
    const quote = criterion === "celiac" ? "We accommodate diners with celiac disease." : "Gluten-free options are available.";
    const document = { id: "merchant-doc", identityEvidenceId: identity.evidenceId, candidateId: "a",
      statements: [{ id: "support", text: quote }, { id: "unselected", text: statement }],
      statementSourceFields: { support: "SOURCE_TEXT" as const, unselected: field },
      sourceFieldQuotes: [{ field: "SOURCE_TEXT" as const, quote, sourceUrl }] };
    const intent = { ...positiveIntent, criteria: [{ text: criterion, polarity: "POSITIVE" as const, strength: "HARD" as const }] };
    const judge = new ModelRestaurantFactJudgment(model({
      sourceSelections: [{ documentId: document.id, statementIds: ["support"] }],
      judgments: [{ criterion, outcome: "SUPPORTED", scope, evidenceIds: [document.id] }],
    }));
    const result = await judge.judge({ candidate, intent, evidence: [identity], sourceDocuments: [document] });
    const condition = assessRestaurantConditions(intent, result.evidence)[0]!;
    assert.equal(condition.status, warning ? "NOT_CHECKED" : "MET");
    assert.equal(condition.requiresRestaurantConfirmation, warning ? true : undefined);
  });
});

for (const scenario of ["empty","timeout","reserve","conflict","wrong-outlet","budget","cancel"] as const) test(
  "same-outlet allergy assessment survives only incomplete supplementary reads: " + scenario, async () => {
    const now = "2026-12-18T10:00:00Z";
    const criterion = "shellfish allergy";
    const url = "https://tabelog.com/en/tokyo/A1301/A130101/13123456/";
    const state = restaurantBookingTaskDefinition.create({}, {taskId:"test",runId:"read",now,createId:p=>p});
    state.phase = "SEARCHING";
    state.intentDraft = {schemaVersion:"3", timezone:"Asia/Tokyo", target:{goal:"AVAILABILITY", query:"dinner"},
      date:"2026-12-19", partySize:2, timeWindow:{earliest:"19:00",latest:"19:30"}, area:{query:"Ginza"},
      criteria:[{text:criterion, polarity:"POSITIVE", strength:"HARD"}]};
    state.candidates = [candidate];
    const raw: RestaurantReadEvidence = {...sourceEvidence[0]!, sourceEntityId:"branch-a",sourceUrl:url,provider:"TABELOG",
      sourceFieldQuotes:[{field:"CATEGORY",quote:"Italian restaurant",sourceUrl:url}]};
    const identity: RestaurantReadEvidence = {...raw,kind:"ENTITY_MATCH",evidenceId:"identity",entityMatch:{confidence:"HIGH",matchedBy:["EXACT_PHONE"]},
      sourceEntityId:scenario==="wrong-outlet"?"branch-b":"branch-a",claims:{outletName:candidate.restaurant.outletName}};
    state.readEvidence = [raw,identity];
    const delegate = model({judgments:[{criterion, outcome:"UNKNOWN", scope:"SAFETY_ALLERGY", evidenceIds:[raw.evidenceId]}]});
    let remaining = 6;
    const gateway = new DeliveryReservedModelGateway({complete: request => {remaining--;return delegate.complete(request);}});
    const judgment = new ModelRestaurantFactJudgment(gateway,()=>now);
    const controller = new AbortController();
    const provider = {executionRoute:"GENERIC_BROWSER" as const, async inspectFacts() {
      if (scenario === "reserve") {
        // The last permitted source call has been spent. Even if the provider
        // catches the next refusal, the shared gateway throws in finally.
        remaining = 4;
        await judgment.judge({candidate, intent:state.intentDraft as RestaurantSearchIntent, evidence:[raw]});
      }
      if (scenario === "timeout") throw Object.assign(new Error("timed out"),{code:"GOOGLE_TIMEOUT"});
      if (scenario === "budget") throw Object.assign(new Error("exhausted"),{code:"MODEL_CALL_BUDGET_EXHAUSTED"});
      if (scenario === "cancel") controller.abort();
      const rejection: RestaurantReadEvidence = {...raw,provider:"MODEL_JUDGMENT",evidenceId:"refusal",
        claims:{violatedHardCriteria:[criterion],supportingEvidenceIds:[raw.evidenceId]}};
      const evidence = scenario === "conflict" ? [raw,rejection] : [];
      return {evidence, factChecks:{a:{status:"UNKNOWN" as const, checkedAt:now,evidenceIds:evidence.map(e=>e.evidenceId)}},
        metadata:{provider:"TABELOG" as const, route:"GENERIC_BROWSER" as const, latencyMs:1}};
    }};
    const router = new RestaurantExecutionRouter(
      {executionRoute:"STRUCTURED_ADAPTER",async search(){throw Error("unexpected search");}},
      {executionRoute:"GENERIC_BROWSER",async check(){throw Error("unexpected availability");}},
      {structuredReadTimeoutMs:1000,browserReadTimeoutMs:1000,modelReadReserve:gateway},new SourceAwareFactRead(provider,provider,judgment,()=>now));
    const run = router.execute({type:"INVESTIGATE_CANDIDATE_FACTS",candidateIds:["a"]},state,now,"read",controller.signal,
      {remaining:()=>remaining,qualified:()=>true});
    if (scenario==="budget" || scenario==="cancel") {
      await assert.rejects(run,scenario==="budget"?{code:"MODEL_CALL_BUDGET_EXHAUSTED"}:{name:"AbortError"});
      return;
    }
    const {event}=await run;
    assert.equal(event?.type,"CANDIDATE_FACTS_CHECKED");
    const conditions = assessRestaurantConditions(state.intentDraft, event.evidence, now);
    assert.equal(conditions[0]?.status,scenario==="conflict"?"NOT_MET":"NOT_CHECKED");
    assert.equal(Boolean(conditions[0]?.requiresRestaurantConfirmation),!["conflict","wrong-outlet"].includes(scenario));
    if (scenario==="reserve") {
      assert.equal(remaining,4);
      assert.deepEqual(event.metadata.reserveReached,{reason:"MODEL_CALL",completedCandidateIds:[]});
      assert.equal(event.factChecks.a?.status,"UNKNOWN");
      assert.ok(event.factChecks.a?.evidenceIds.includes(raw.evidenceId));
    }
});
