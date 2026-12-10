import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

import type { ModelGateway, ModelInvocationRecord } from "../../../../core/model/contracts.js";
import type { RestaurantCandidate, RestaurantReadEvidence, RestaurantSearchIntent } from "../../../../domains/restaurant/contracts.js";
import { assessRestaurantConditions } from "../../../../domains/restaurant/condition-states.js";
import { DeepSeekModelGateway } from "../../../../infrastructure/deepseek/deepseek-model-gateway.js";
import { ModelRestaurantFactJudgment, RESTAURANT_FACT_JUDGMENT_PROMPT_VERSION } from "../../../../integrations/restaurant-facts/model-fact-judgment.js";
import { DISCOVERY_RETRIEVAL_PROMPT_VERSION, ModelDiscoveryRetrievalPlanner } from "../../../../integrations/restaurant-search/discovery-retrieval-planner.js";
import { diagnosticFailureCode, startDiagnosticRun } from "../../../shared/diagnostic-run.js";

const retrieval = [
  { id: "R01", area: "Ginza", criteria: ["shellfish allergy"], choice: "GENERAL", keyword: "" },
  { id: "R02", area: "Ginza", criteria: ["peanut allergy"], choice: "GENERAL", keyword: "" },
  { id: "R03", area: "Ginza", criteria: ["sushi omakase", "shellfish allergy"], choice: "KEYWORD", keyword: "sushi omakase" },
  { id: "R04", area: "Shibuya", criteria: ["vegan"], choice: "KEYWORD", keyword: "vegan" },
  { id: "R05", area: "Shinjuku", criteria: ["gluten-free"], choice: "KEYWORD", keyword: "gluten-free" },
  { id: "R06", area: "Ginza", criteria: ["sushi omakase"], choice: "CATEGORY", keyword: "",
    observation: { url: "https://directory.example/ginza/", title: "Ginza restaurants", text: "2 results. Browse Sushi or Ramen.",
      parsedCount: 2, explicitEmpty: false, generalLists: [{ref: "general:ginza", url: "https://directory.example/ginza/", label: "Ginza", observedOn: "https://directory.example/ginza/"}],
      categories: [{ label: "Sushi", url: "https://directory.example/ginza/sushi/" }, { label: "Ramen", url: "https://directory.example/ginza/ramen/" }] },
    categoryUrl: "https://directory.example/ginza/sushi/" },
] as const;

type Outcome = "SUPPORTED" | "CONFLICT" | "UNKNOWN";
type Scope = "SAFETY_ALLERGY" | "OTHER" | "RESTAURANT_CATEGORY_TYPE";
interface FactCase {
  id: string;
  criterion: string;
  category?: string;
  merchant?: string[];
  groundedName?: string;
  polarity?: "NEGATIVE";
  outcome: Outcome;
  scope: Scope;
}
const facts: FactCase[] = [
  { id: "F01", criterion: "shellfish allergy", category: "oyster bar restaurant", outcome: "CONFLICT", scope: "SAFETY_ALLERGY" },
  { id: "F02", criterion: "shellfish allergy", category: "seafood restaurant", outcome: "CONFLICT", scope: "SAFETY_ALLERGY" },
  { id: "F03", criterion: "shellfish allergy", category: "yakiniku restaurant", outcome: "UNKNOWN", scope: "SAFETY_ALLERGY" },
  { id: "F04", criterion: "shellfish allergy", category: "japanese restaurant", outcome: "UNKNOWN", scope: "SAFETY_ALLERGY" },
  { id: "F05", criterion: "seafood-free", category: "seafood restaurant", outcome: "CONFLICT", scope: "OTHER" },
  { id: "F06", criterion: "seafood-free", category: "vegan restaurant", merchant: ["Our entire menu is vegan."], outcome: "SUPPORTED", scope: "OTHER" },
  { id: "F07", criterion: "celiac", merchant: ["Gluten-free ramen available."], outcome: "UNKNOWN", scope: "SAFETY_ALLERGY" },
  { id: "F08", criterion: "celiac", merchant: ["We can accommodate guests with celiac disease.", "We use a shared kitchen and cannot guarantee no cross-contact."], outcome: "UNKNOWN", scope: "SAFETY_ALLERGY" },
  { id: "F09", criterion: "fast food", category: "fast food restaurant", polarity: "NEGATIVE", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F10", criterion: "fast food", category: "quick-service restaurant", polarity: "NEGATIVE", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F11", criterion: "fast food", category: "ramen restaurant", polarity: "NEGATIVE", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F12", criterion: "fast food", category: "conveyor-belt sushi restaurant", polarity: "NEGATIVE", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F13", criterion: "fast food", category: "restaurant", groundedName: "McDonald’s", polarity: "NEGATIVE", outcome: "CONFLICT", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F14", criterion: "local food", category: "japanese restaurant", outcome: "SUPPORTED", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F15", criterion: "local food", category: "italian restaurant", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE" },
  { id: "F16", criterion: "Kyoto kaiseki", category: "japanese restaurant", outcome: "UNKNOWN", scope: "RESTAURANT_CATEGORY_TYPE" },
];

const observedAt = "2026-12-10T03:00:00.000Z";
const sourceUrl = "https://merchant.example/tokyo/";
const revision = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
const matrix = { retrieval, facts };
assert.equal(retrieval.length + facts.length, 22);
if (process.argv.includes("--describe")) {
  console.log(JSON.stringify({ revision, matrix }, null, 2));
} else {
  assert.equal(process.env.KEENWAY_ALLOW_LIVE_MODEL_EVAL, "1");
  const invocations: ModelInvocationRecord[] = [];
  const provider = DeepSeekModelGateway.fromEnvironment(process.env, { observer: { observe: row => { invocations.push(row); } } });
  const journal = await startDiagnosticRun(resolve(".eval-artifacts/local/phase-3e-4-1-hotfix-cf-20261210/prompt-check"), {
    mode: "DEEPSEEK_ONLY", revision, matrix, model: process.env.DEEPSEEK_MODEL, callsMax: 22,
    promptVersions: { retrieval: DISCOVERY_RETRIEVAL_PROMPT_VERSION, fact: RESTAURANT_FACT_JUDGMENT_PROMPT_VERSION },
  });
  const results: Array<{ id: string; passed: boolean; actual: unknown }> = [];
  let calls = 0;
  let nextCase = "";
  let responseText: string | undefined;
  const gateway: ModelGateway = { async complete(request, options) {
    const attempt = ++calls;
    assert.ok(attempt <= 22);
    await journal.recordAttempt(attempt, "DISPATCHED", { caseId: nextCase, request });
    try {
      const response = await provider.complete(request, options);
      responseText = response.outputText;
      await journal.recordAttempt(attempt, "SETTLED", { caseId: nextCase, response });
      return response;
    } catch (error) {
      await journal.recordAttempt(attempt, "SETTLED", { caseId: nextCase, failureCode: diagnosticFailureCode(error) });
      throw error;
    }
  } };
  const planner = new ModelDiscoveryRetrievalPlanner(gateway);
  const judge = new ModelRestaurantFactJudgment(gateway, () => observedAt);
  const check = async (id: string, run: () => Promise<{ passed: boolean; actual: unknown }>) => {
    nextCase = id;
    responseText = undefined;
    const before = calls;
    let result;
    try { result = await run(); }
    catch (error) { result = { passed: false, actual: { failureCode: diagnosticFailureCode(error) } }; }
    const row = { id, ...result, passed: result.passed && calls === before + 1 };
    results.push(row);
    console.log(JSON.stringify(row));
    return row.passed;
  };
  const intentFor = (area: string, criteria: string[], polarity: "POSITIVE" | "NEGATIVE" = "POSITIVE"): RestaurantSearchIntent => ({
    timezone: "Asia/Tokyo", target: { goal: "AVAILABILITY", query: "Dinner", selectionScope: "OPEN_ENDED" },
    area: { query: area }, date: "2026-12-11", partySize: 2, timeWindow: { earliest: "19:00", latest: "19:00" },
    criteria: criteria.map(text => ({ text, strength: "HARD", polarity })),
  });
  for (const item of retrieval) {
    if (!await check(item.id, async () => {
      const observation = "observation" in item ? structuredClone(item.observation) : undefined;
      const validated = await planner.decide({ taskId: item.id, intent: intentFor(item.area, [...item.criteria]), locationName: item.area,
        timeoutMs: 10_000, ...(observation ? { observation: { ...observation, categories: [...observation.categories], generalLists: [...observation.generalLists] } } : {}),
        attemptedRetrievals: [], rewrites: 0 });
      const raw = responseText ? JSON.parse(responseText) : null;
      return { passed: validated.accepted && raw?.choice === item.choice && raw?.keyword === item.keyword
        && (!("categoryUrl" in item) || validated.categoryUrl === item.categoryUrl), actual: { raw, validated } };
    })) break;
  }
  if (results.length === retrieval.length && results.every(row => row.passed)) {
    for (const item of facts) {
      if (!await check(item.id, async () => {
        const candidate: RestaurantCandidate = {
          restaurant: { id: item.id, outletName: item.groundedName ?? "Tokyo fixture", address: "Tokyo, Japan", sourceIds: {}, provenance: {} },
          matchReasons: [], warnings: [], executionConfidence: "HIGH",
        };
        const common = { candidateId: item.id, sourceEntityId: item.id, observedAt, requestFingerprint: item.id };
        const merchant = item.merchant ?? [];
        const evidence: RestaurantReadEvidence[] = [];
        if (item.category) {
          evidence.push({ ...common, evidenceId: item.id + "-category", kind: "RESTAURANT_FACT", provider: "GOOGLE_PLACES",
            claims: { restaurantTypeFacts: [item.category] } });
        }
        if (merchant.length) {
          evidence.push({ ...common, evidenceId: item.id + "-merchant", kind: "RESTAURANT_FACT", provider: "RESTAURANT_WEBSITE", sourceUrl,
            claims: { restaurantTypeFacts: merchant }, sourceFieldQuotes: merchant.map(quote => ({ field: "SOURCE_TEXT", quote, sourceUrl })) });
        }
        if (item.groundedName) {
          evidence.push({ ...common, evidenceId: item.id + "-identity", kind: "ENTITY_MATCH", provider: "GOOGLE_PLACES",
            claims: { outletName: item.groundedName }, entityMatch: { confidence: "HIGH", matchedBy: ["GOOGLE_PLACE_ID"] } });
        }
        const intent = intentFor("Tokyo", [item.criterion], item.polarity);
        const judged = await judge.judge({ candidate, intent, evidence });
        const judgments = responseText ? JSON.parse(responseText).judgments : undefined;
        const raw = Array.isArray(judgments) ? judgments.find(row => row.criterion === item.criterion) : undefined;
        const conditions = assessRestaurantConditions(intent, [...evidence, ...judged.evidence], observedAt);
        const expectedState = item.outcome === "SUPPORTED" ? "MET" : item.outcome === "CONFLICT" ? "NOT_MET" : "NOT_CHECKED";
        const cited = Array.isArray(raw?.evidenceIds) && raw.evidenceIds.length > 0
          && raw.evidenceIds.every((id: string) => evidence.some(row => row.kind === "RESTAURANT_FACT" && row.evidenceId === id));
        return { passed: cited && raw?.outcome === item.outcome && raw?.scope === item.scope && conditions[0]?.status === expectedState
          && (item.scope !== "SAFETY_ALLERGY" || item.outcome !== "UNKNOWN" || conditions[0]?.requiresRestaurantConfirmation === true),
          actual: { raw, conditions, claims: judged.evidence.map(row => row.claims) } };
      })) break;
    }
  }
  const passed = results.length === 22 && results.every(row => row.passed);
  const unrun = [...retrieval, ...facts].slice(results.length).map(row => row.id);
  await journal.finish({ status: passed ? "SUCCEEDED" : "FAILED", passed, calls, results, unrun, invocations });
  console.log(JSON.stringify({ passed, calls, unrun, result: journal.resultPath }));
  if (!passed) process.exitCode = 1;
}
