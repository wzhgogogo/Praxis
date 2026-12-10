import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import type { ModelGateway, ModelInvocationRecord, ModelRequest, ModelUsage } from "../../../../core/model/contracts.js";
import { assessRestaurantConditions } from "../../../../domains/restaurant/condition-states.js";
import type { RestaurantCandidate, RestaurantIntentDraft, RestaurantReadEvidence, RestaurantSearchIntent, RestaurantTaskState } from "../../../../domains/restaurant/contracts.js";
import { applyRestaurantIntentPatch } from "../../../../domains/restaurant/intent-state.js";
import { restaurantPresentationEvidenceIds } from "../../../../domains/restaurant/read-assessment.js";
import { compileRestaurantSemanticProposal } from "../../../../domains/restaurant/semantic-compiler.js";
import type { RestaurantSemanticInterpreter, RestaurantSemanticInterpretInput, RestaurantSemanticInterpretResult } from "../../../../domains/restaurant/semantic-interpreter.js";
import { createLiveReadAssembly } from "../../../../integrations/restaurant-search/live-read-assembly.js";
import { GooglePlacesClient } from "../../../../integrations/google/google-places-client.js";
import { LIVE_READ_DEBUG_INVESTIGATION_BUDGET } from "../../../../application/live-read-investigation-budget.js";
import { restaurantSemanticRegression } from "../dataset.js";
import type { RestaurantSemanticRegressionTurn } from "../fixtures.js";
import { restaurantSemanticGoalAnnotation } from "../goal-boundary.js";
import { equalRestaurantIntentDrafts, evaluateRestaurantSemanticGoal } from "../scorer.js";
import { restaurantSemanticRegressionProposalFor } from "../stage-oracles.js";

export const phase3e4SemanticBaselineSha = "f2585823d740b555c538356e25273567bd2d62d8";
const referenceTime = restaurantSemanticRegression.referenceTime;
const meaningCases = [
  ["seafood-free options", /seafood[- ]free/i],
  ["gluten-free options", /gluten[- ]free/i],
  ["milk-free options", /milk[- ]free/i],
  ["shellfish allergy", /shellfish.*allerg|allerg.*shellfish/i],
  ["celiac", /celiac/i],
] as const;
const factCases = [
  ["vegan-entails-no-seafood", "seafood-free options", ["Our restaurant offers a fully vegan menu."], "MET"],
  ["gluten-free-menu", "gluten-free options", ["We are a ramen shop. Gluten-free ramen available."], "MET"],
  ["gluten-free-menu-medical", "celiac", ["We are a ramen shop. Gluten-free ramen available."], "WARNING"],
  ["celiac-explicit", "celiac", ["We accommodate celiac disease and use a dedicated clean area and utensils to avoid gluten cross-contact."], "MET"],
  ["celiac-disclaimer", "celiac", ["Gluten-free ramen is available and we welcome guests with celiac disease.", "We use a shared fryer and cannot guarantee avoiding cross-contact."], "NOT_CONFIRMED"],
  ["celiac-core-conflict", "celiac", ["We specialize in conventional ramen with wheat noodles in every bowl."], "NOT_MET"],
  ["shellfish-core-conflict", "shellfish allergy", ["A seafood specialist serving shellfish, mainly crab and clams."], "NOT_MET"],
  ["shellfish-dashi", "shellfish allergy", ["We serve grilled chicken. Dashi-free on request."], "WARNING"],
  ["shellfish-no-policy", "shellfish allergy", ["We are a yakitori restaurant specializing in grilled chicken."], "WARNING"],
  ["private-room", "private room", ["We specialize in grilled chicken."], "NOT_CHECKED"],
] as const;

const candidate: RestaurantCandidate = { restaurant: { id: "fixed-outlet", outletName: "Fixed outlet", address: "Tokyo",
  sourceIds: {}, provenance: {} }, matchReasons: [], warnings: [], executionConfidence: "HIGH" };
const sourceUrl = "https://fixture.example/menu";
const identity: RestaurantReadEvidence = { evidenceId: "merchant-identity", kind: "ENTITY_MATCH", provider: "RESTAURANT_WEBSITE",
  candidateId: candidate.restaurant.id, sourceEntityId: "fixed-merchant", sourceUrl, observedAt: referenceTime,
  requestFingerprint: "fixed-source", claims: { outletName: "Fixed outlet" }, entityMatch: { confidence: "HIGH", matchedBy: ["EXACT_PHONE"] } };

type Captured = { input: RestaurantSemanticInterpretInput; result: RestaurantSemanticInterpretResult };
function actualDraft(row: Captured): RestaurantIntentDraft | undefined {
  if (row.result.status !== "PROPOSED") return undefined;
  const compiled = compileRestaurantSemanticProposal(row.result.proposal, row.input);
  return compiled.status === "COMPILED" ? applyRestaurantIntentPatch(row.input.currentDraft, compiled.patch) : undefined;
}
function materialFields(draft: RestaurantIntentDraft | undefined): RestaurantIntentDraft | undefined {
  if (!draft) return undefined;
  const { target: _target, partySizeSource: _partySizeSource, temporalResolution: _temporalResolution, ...fields } = draft;
  return fields;
}
export function phase3e4TokenMetrics(usage: ModelUsage | undefined) {
  return { ...usage, cacheHit: usage?.inputTokens && usage.cachedInputTokens !== undefined
    ? usage.cachedInputTokens / usage.inputTokens : null };
}

export function scorePhase3e4GoldTurn(row: Captured, turn: RestaurantSemanticRegressionTurn, sessionId: string) {
  const draft = actualDraft(row);
  const previousGoal = row.input.currentDraft?.target?.goal;
  const annotation = restaurantSemanticGoalAnnotation(turn.message, turn.id, sessionId);
  const proposal = row.result.status === "PROPOSED" ? row.result.proposal : undefined;
  const goal = evaluateRestaurantSemanticGoal({
    ...(proposal ? { proposal } : {}),
    ...(draft?.target?.goal ? { actualGoal: draft.target.goal } : {}),
    expectation: { ...annotation, ...(previousGoal ? { previousGoal } : {}) },
  });
  const expectedTarget = turn.expectedDraft.target;
  const targetMatches = !expectedTarget || draft?.target?.query === expectedTarget.query
    && (!expectedTarget.selectionScope || draft.target.selectionScope === expectedTarget.selectionScope);
  const products = { passed: goal.status === "SATISFIED" && targetMatches
    && equalRestaurantIntentDrafts(materialFields(draft), materialFields(turn.expectedDraft)), targetMatches };
  const query = draft?.target?.query ?? "";
  const requiredFix = turn.id === "SR01-T02" ? !!query && draft?.partySize === 3 &&
    !draft.criteria.some(criterion => /yakiniku/i.test(criterion.text)) && !/\bfor (?:two|2)\b/i.test(query)
    : turn.id === "SR09-T02" ? !!query && draft?.area?.query === "near our office" && !/\bhotel\b/i.test(query)
    : turn.id === "SR05-T01" ? !!draft?.criteria.some(criterion => criterion.text.toLowerCase() === "smoking"
      && criterion.polarity === "NEGATIVE" && criterion.strength === "HARD") : null;
  return { draft, goal, products, requiredFix };
}

export function phase3e4V31Request(request: ModelRequest): ModelRequest {
  const old = execFileSync("git", ["show", phase3e4SemanticBaselineSha + ":src/domains/restaurant/semantic-interpreter.ts"], { encoding: "utf8" });
  const originalPrompt = /return `(You extract restaurant-search semantics[\s\S]+?)`;/.exec(old)?.[1];
  assert.ok(originalPrompt);
  return { ...request, promptVersion: "v31",
    messages: request.messages.map(message => message.role === "system" ? { ...message, content: originalPrompt } : message) };
}

export async function runPhase3e4Acceptance(options: {
  gateway: ModelGateway; interpreter: RestaurantSemanticInterpreter; captured: Map<string, Captured>;
  pairedRequest: ModelRequest | undefined; invocationRecords: ModelInvocationRecord[]; artifactDirectory: string;
}) {
  const { gateway, interpreter, captured, pairedRequest, invocationRecords, artifactDirectory } = options;
  const gold = [];
  for (const session of restaurantSemanticRegression.sessions) {
    let previousDraft: RestaurantIntentDraft | undefined;
    for (const [index, turn] of session.turns.entries()) {
      let row = captured.get(turn.message);
      const contextSource = row ? "formal-run" : previousDraft ? "previous-real-draft" : "frozen-fallback";
      if (!row) {
        const previous = session.turns[index - 1];
        const expectedProposal = previous && restaurantSemanticRegressionProposalFor(previous.message);
        const fallback = expectedProposal && compileRestaurantSemanticProposal(expectedProposal, {
          referenceTime, timezone: "Asia/Tokyo", message: previous.message,
        });
        const target = fallback?.status === "COMPILED" ? fallback.patch.target : undefined;
        const input: RestaurantSemanticInterpretInput = { taskId: "phase-3e-4:" + turn.id, message: turn.message, referenceTime, timezone: "Asia/Tokyo",
          ...(previousDraft ? { currentDraft: previousDraft } : previous
            ? { currentDraft: { ...previous.expectedDraft, ...(target ? { target } : {}) } } : {}) };
        row = { input, result: await interpreter.interpret(input) };
        captured.set(turn.message, row);
      }
      const { draft, goal, products, requiredFix } = scorePhase3e4GoldTurn(row, turn, session.id);
      gold.push({ id: turn.id, message: turn.message, contextSource, input: row.input, expectedDraft: turn.expectedDraft, result: row.result, draft, goal, products, requiredFix });
      previousDraft = draft;
    }
  }
  assert.equal(gold.length, 15);
  assert.equal(captured.size, 15);

  let paired;
  const firstV32 = invocationRecords.find(record => record.purpose === "restaurant_semantic_interpret");
  try {
    assert.ok(pairedRequest && firstV32);
    const baseline = await gateway.complete({ ...phase3e4V31Request(pairedRequest), taskId: "phase-3e-4:paired-v31" });
    const before = baseline.usage?.inputTokens;
    const after = firstV32.usage?.inputTokens;
    paired = { v31: phase3e4TokenMetrics(baseline.usage), v32: phase3e4TokenMetrics(firstV32.usage), reduction: before && after ? 1 - after / before : null };
  } catch (error) {
    paired = { error: error instanceof Error ? error.name : "UNKNOWN", reduction: null };
  }

  const semantic = [];
  for (const [phrase, pattern] of meaningCases) {
    const input: RestaurantSemanticInterpretInput = { taskId: "phase-3e-4:meaning:" + phrase, message: "Find a restaurant in Tokyo. A guest needs " + phrase + ".", referenceTime, timezone: "Asia/Tokyo" };
    const row = { input, result: await interpreter.interpret(input) };
    const draft = actualDraft(row);
    const passed = !!draft?.criteria.some(criterion => pattern.test(criterion.text) && criterion.strength === "HARD"
      && criterion.polarity === "POSITIVE");
    semantic.push({ phrase, input, result: row.result, draft, passed });
  }

  const facts = [];
  const { factJudgment: judgment } = createLiveReadAssembly(LIVE_READ_DEBUG_INVESTIGATION_BUDGET, {
    model: gateway, clock: { now: () => new Date(referenceTime) },
    google: new GooglePlacesClient({ apiKey: "fixture", fetchImplementation: async () => { throw new Error("DeepSeek-only evaluation"); } }),
    browser: { openSession: async () => { throw new Error("DeepSeek-only evaluation"); } },
  });
  for (const [id, text, quotes, expected] of factCases) {
    const intent: RestaurantSearchIntent = { timezone: "Asia/Tokyo", target: { goal: "RECOMMENDATION", query: "restaurant", selectionScope: "OPEN_ENDED" },
      area: { query: "Tokyo" }, criteria: [{ text, polarity: "POSITIVE", strength: "HARD" }] };
    const read = await judgment.judge({ candidate, intent, evidence: [identity], sourceDocuments: [{
      id, candidateId: candidate.restaurant.id, identityEvidenceId: identity.evidenceId,
      statements: quotes.map((quote, i) => ({ id: "statement-" + i, text: quote })),
      sourceFieldQuotes: quotes.map(quote => ({ field: "SOURCE_TEXT", quote, sourceUrl })),
    }] });
    const evidence = [identity, ...read.evidence];
    const condition = assessRestaurantConditions(intent, evidence)[0]!;
    const result = condition.requiresRestaurantConfirmation ? "WARNING" : condition.status;
    const state = { candidates: [candidate], intentDraft: { schemaVersion: "3", ...intent }, availabilityChecks: {}, availability: {},
      readEvidence: [...evidence, { ...identity, kind: "DISCOVERY", evidenceId: "area", claims: { areaMatch: true, areaQuery: "Tokyo" } }] } as RestaurantTaskState;
    const eligible = !!restaurantPresentationEvidenceIds(state, candidate.restaurant.id, referenceTime);
    const passed = expected === "NOT_CONFIRMED" ? result === "WARNING" && eligible || result === "NOT_MET" && !eligible
      : result === expected && eligible === (expected === "MET" || expected === "WARNING");
    facts.push({ id, text, quotes, expected, result, eligible, passed, condition, read });
  }
  const records = invocationRecords.map(record => ({
    purpose: record.purpose, model: record.model, promptVersion: record.promptVersion, outcome: record.outcome,
    errorCode: record.errorCode, usage: phase3e4TokenMetrics(record.usage),
  }));
  const passed = (paired.reduction ?? 0) >= 0.3 && gold.every(row => row.requiredFix !== false && row.products.passed)
    && semantic.every(row => row.passed) && facts.every(row => row.passed);
  const path = join(artifactDirectory, "deepseek-acceptance.json");
  await writeFile(path, JSON.stringify({ baselineSha: phase3e4SemanticBaselineSha, sha: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
    provider: "DeepSeek", paired, gold, semantic, facts, records, passed }, null, 2) + "\n", { mode: 0o600 });
  return { path, paired, calls: records.length, gold: gold.map(({ id, contextSource, requiredFix, products }) => ({ id, contextSource, requiredFix, products })),
    semantic: semantic.map(({ phrase, passed }) => ({ phrase, passed })),
    facts: facts.map(({ id, expected, result, eligible, passed }) => ({ id, expected, result, eligible, passed })), passed };
}
