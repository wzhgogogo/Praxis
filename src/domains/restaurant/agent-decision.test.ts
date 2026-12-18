import assert from "node:assert/strict";
import { test } from "node:test";

import { fixtureCandidates, fixtureIntent } from "../../harness/restaurant-fixtures.js";
import type { RestaurantTaskState } from "./contracts.js";
import { projectRestaurantAgentContext, type RestaurantAgentContext } from "./agent-context.js";
import { RESTAURANT_AGENT_DECISION_MAX_OUTPUT_TOKENS, RestaurantAgentDecision } from "./agent-decision.js";
import { RESTAURANT_AGENT_CAPABILITIES } from "./restaurant-capabilities.js";
import type { ModelGateway, ModelResponse } from "../../core/model/contracts.js";
import { DeepSeekModelGateway } from "../../infrastructure/deepseek/deepseek-model-gateway.js";

const context: RestaurantAgentContext = {
  schemaVersion: "18",
  now: "2026-01-01T00:00:00.000Z",
  phase: "UNDERSTANDING",
  intentDraft: {
    schemaVersion: "3", timezone: "Asia/Tokyo", criteria: [{ text: "omakase", polarity: "POSITIVE", strength: "HARD" }],
    date: "2026-09-03", timeWindow: { earliest: "19:00", latest: "19:00" }, partySize: 2, area: { query: "near Shibuya" },
  },
  missingBlockingFields: [], candidates: [], candidateStates: {}, availability: {}, availabilityChecks: {}, presentation: [], readCompletion: { allowed: false, investigationRecorded: false, unresolvedCandidateIds: [] }, legalActions: { answerPageQuestion:false, search: true, investigateCandidateFacts: [], checkAvailability: [], presentResults: [], endRead: false }, searchAvailability: { available: true },
};

test("Restaurant Agent sends a DeepSeek-strict compatible wire schema and restores the canonical action", async () => {
  let endpoint: RequestInfo | URL | undefined;
  let requestBody: Record<string, unknown> | undefined;
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key", model: "deepseek-v4-flash",
    fetchImplementation: async (input, init) => {
      endpoint = input;
      requestBody = JSON.parse(String(init?.body)) as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: "request-123", model: "deepseek-v4-flash", choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{
          type: "function", function: { name: "restaurant_agent_action", arguments: JSON.stringify({
            type: "SEARCH_RESTAURANTS", question: "", relatedFields: [], retrievalHint: "omakase near Shibuya", candidateIds: [], candidateId: "", offerId: "", decisionSummary: "Search first.",
          }) },
        }] } }],
      }), { status: 200 });
    },
  });

  let requestedTimeoutMs = 0;
  const result = await new RestaurantAgentDecision({ async complete(request) {
    requestedTimeoutMs = request.timeoutMs;
    return gateway.complete(request);
  } }).decide({
    taskId: "task-h001", context, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES,
  });

  assert.equal(requestedTimeoutMs, 30_000, "Agent decision latency allowance; Runner retains its total deadline");
  assert.equal(endpoint, "https://api.deepseek.com/beta/chat/completions");
  const tools = requestBody?.tools as Array<{ function: { strict: boolean; parameters: Record<string, unknown> } }>;
  assert.equal(tools[0]?.function.strict, true);
  assert.equal(requestBody?.max_tokens, RESTAURANT_AGENT_DECISION_MAX_OUTPUT_TOKENS);
  assert.equal(tools[0]?.function.parameters.additionalProperties, false);
  assert.deepEqual(tools[0]?.function.parameters.required, ["type", "question", "relatedFields", "retrievalHint", "candidateIds", "candidateId", "offerId", "decisionSummary"]);
  assert.equal(result.status, "PROPOSED");
  if (result.status !== "PROPOSED") return;
  assert.deepEqual(result.action, { type: "SEARCH_RESTAURANTS", retrievalHint: "omakase near Shibuya" });
  assert.equal(result.decisionSummary, "Search first.");
  assert.equal(result.modelAttempt.promptVersion, "36");
  assert.equal(result.modelAttempt.providerRequestId, "request-123");
  assert.deepEqual(result.modelAttempt.outputSchema, { name: "restaurant_agent_action", version: "5" });
});

test("Agent rejects action instead of type and requests a single strict regeneration", async () => {
  const fields = { question: "", relatedFields: [], retrievalHint: "", candidateIds: [], candidateId: "", offerId: "", decisionSummary: "" };
  for (const repeat of [false, true]) {
    let calls = 0;
    const agent = new RestaurantAgentDecision({ async complete(request) {
      calls++;
      if (calls === 2) assert.match(request.messages.at(-1)!.content, /\$\.type instead of \$\.action/);
      return { invocationId: String(calls), provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", latencyMs: 1,
        outputText: JSON.stringify({ ...fields, [calls === 1 || repeat ? "action" : "type"]: "SEARCH_RESTAURANTS" }) };
    } });
    const result = await agent.decide({ taskId: "wrong-key", context, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES });
    assert.equal(calls, 2);
    assert.equal(result.status, repeat ? "INVALID_MODEL_OUTPUT" : "PROPOSED");
    if (result.status === "PROPOSED") assert.deepEqual(result.action, { type: "SEARCH_RESTAURANTS" });
  }
});

test("Restaurant Agent retries one synthetic non-placeholder format error within the same budgeted gateway", async () => {
  const calls: string[] = [];
  const wire = { type: "INVESTIGATE_CANDIDATE_FACTS", question: "", relatedFields: [], retrievalHint: "", candidateIds: ["restaurant-a"], candidateId: "", offerId: "", decisionSummary: "Read facts." };
  const gateway: ModelGateway = { async complete(request): Promise<ModelResponse> {
    calls.push(JSON.stringify(request.messages));
    return { invocationId: `format-${calls.length}`, provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", latencyMs: 1,
      outputText: JSON.stringify(calls.length === 1 ? { ...wire, retrievalHint: "old search hint" } : wire) };
  } };
  const result = await new RestaurantAgentDecision(gateway).decide({ taskId: "format-repair", context, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES });
  assert.equal(calls.length, 2);
  assert.match(calls[1]!, /\$\.retrievalHint/);
  assert.equal(result.status, "PROPOSED");
  if (result.status === "PROPOSED") assert.deepEqual(result.action, { type: "INVESTIGATE_CANDIDATE_FACTS", candidateIds: ["restaurant-a"] });
});

test("Restaurant Agent stops after a repeated synthetic format error and exposes only rejected field paths", async () => {
  let calls = 0;
  const gateway: ModelGateway = { async complete(): Promise<ModelResponse> {
    calls += 1;
    return { invocationId: `format-${calls}`, provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", latencyMs: 1,
      outputText: JSON.stringify({ type: "INVESTIGATE_CANDIDATE_FACTS", question: "", relatedFields: [], retrievalHint: "unsafe hint", candidateIds: ["restaurant-a"], candidateId: "", offerId: "", decisionSummary: "" }) };
  } };
  const result = await new RestaurantAgentDecision(gateway).decide({ taskId: "format-reject", context, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES });
  assert.equal(calls, 2);
  assert.deepEqual(result.status === "INVALID_MODEL_OUTPUT" ? result.errors : [], ["INVESTIGATE_CANDIDATE_FACTS contains non-placeholder fields: $.retrievalHint"]);
});

test("Restaurant Agent supplies candidate commercial comparisons only as source-backed notes", async () => {
  let suppliedContext: Record<string, unknown> | undefined;
  const gateway = new DeepSeekModelGateway({
    apiKey: "test-key", model: "deepseek-v4-flash",
    fetchImplementation: async (_input, init) => {
      const body = JSON.parse(String(init?.body)) as { messages: Array<{ content: string }> };
      suppliedContext = JSON.parse(body.messages[1]!.content).context as Record<string, unknown>;
      return new Response(JSON.stringify({
        id: "request-commercial", model: "deepseek-v4-flash", choices: [{ finish_reason: "tool_calls", message: { tool_calls: [{
          type: "function", function: { name: "restaurant_agent_action", arguments: JSON.stringify({
            type: "PRESENT_RESULTS", question: "", relatedFields: [], retrievalHint: "", candidateIds: ["restaurant-a"], candidateId: "", offerId: "", decisionSummary: "Compare the sourced course price.",
          }) },
        }] } }],
      }), { status: 200 });
    },
  });
  const commercialContext: RestaurantAgentContext = {
    ...context,
    phase: "SEARCHING",
    candidates: [{
      id: "restaurant-a", outletName: "A", address: "Tokyo", executionConfidence: "HIGH", sourceCategories: [],
    }],
    candidateStates: { "restaurant-a": {
      matchReasons: [], warnings: [], availabilityPath: "NAME_RESOLUTION",
      observedFacts: {
        verifiedHardCriteria: [], verifiedNegativeCriteria: [], violatedNegativeCriteria: [], openingHoursMatch: false,
        commercialNotes: [{ field: "COURSE_PRICE", value: "8000 JPY (tax included)", source: "RESTAURANT_WEBSITE" }],
      },
      sourceAttempts: [],
    } },
    presentation: [{ candidateId: "restaurant-a", eligible: true }],
    legalActions: { ...context.legalActions, presentResults: ["restaurant-a"] },
  };

  const result = await new RestaurantAgentDecision(gateway).decide({
    taskId: "task-commercial", context: commercialContext, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES,
  });

  assert.deepEqual((suppliedContext?.candidateStates as RestaurantAgentContext["candidateStates"])["restaurant-a"]?.observedFacts, commercialContext.candidateStates["restaurant-a"]!.observedFacts);
  assert.equal(JSON.stringify(suppliedContext).includes("sourceUrl"), false);
  assert.equal(JSON.stringify(suppliedContext).includes("evidenceId"), false);
  assert.equal(result.status, "PROPOSED");
  if (result.status === "PROPOSED") assert.deepEqual(result.action, { type: "PRESENT_RESULTS", candidateIds: ["restaurant-a"] });
});

test("ADR-0044 Agent output cannot introduce a goal or a semantic patch", async () => {
  for (const extra of [{ target: { goal: "AVAILABILITY" } }, { statePatch: { target: { goal: "AVAILABILITY" } } }]) {
    const goalContext: RestaurantAgentContext = { ...context, intentDraft: { ...context.intentDraft!, target: { goal: "RECOMMENDATION", query: "cafes" } } };
    const before = structuredClone(goalContext);
    const gateway: ModelGateway = { async complete(): Promise<ModelResponse> {
      return { invocationId: "goal-override", provider: "FIXTURE", model: "fixture", finishReason: "TOOL_CALLS", latencyMs: 0,
        outputText: JSON.stringify({ type: "SEARCH_RESTAURANTS", question: "", relatedFields: [], retrievalHint: "", candidateIds: [], candidateId: "", offerId: "", decisionSummary: "", ...extra }) };
    } };
    const result = await new RestaurantAgentDecision(gateway).decide({ taskId: "goal-override", context: goalContext, recentExecutionHistory: [], capabilities: RESTAURANT_AGENT_CAPABILITIES });
    assert.equal(result.status, "INVALID_MODEL_OUTPUT");
    assert.deepEqual(goalContext, before);
  }
});

test("Agent decisions share the exact capability and stable context prefix across steps", async () => {
  const messages: string[] = [];
  const decision = new RestaurantAgentDecision({ async complete(request) {
    messages.push(request.messages[1]!.content);
    return { invocationId: "prefix", provider: "FIXTURE", model: "offline", finishReason: "TOOL_CALLS", latencyMs: 0,
      outputText: JSON.stringify({type:"END_READ",question:"",relatedFields:[],retrievalHint:"",candidateIds:[],candidateId:"",offerId:"",decisionSummary:"Done."}) };
  }});
  const candidates = Array.from({ length: 40 }, (_, index) => {
    const id = "discovery-" + (40 - index);
    return { ...fixtureCandidates[0]!, restaurant: { ...fixtureCandidates[0]!.restaurant, id, outletName: "Restaurant " + id } };
  });
  const state: RestaurantTaskState = {schemaVersion:"25",phase:"SEARCHING",intentDraft:{...fixtureIntent,schemaVersion:"3"},intent:fixtureIntent,
    candidates,availability:{},availabilityChecks:{},readEvidence:[],searchRevision:1};
  for (const [step, remainingAutomaticMs] of [50_000, 40_000].entries()) {
    if (step) {
      for (const { restaurant: { id } } of candidates.slice(0, 2)) {
        state.availabilityChecks[id] = { status: "UNKNOWN", checkedAt: "2026-08-04T09:00:00Z", evidenceIds: [],
          sourceProvider: "TABELOG", reasonCode: "BROWSER_TIMEOUT" };
        state.readEvidence.push({ evidenceId: id, kind:"ENTITY_MATCH", provider:"TABLECHECK", candidateId:id,
          sourceEntityId:id, sourceUrl:"https://www.tablecheck.com/en/" + id, observedAt:"2026-08-04T09:00:00Z",
          requestFingerprint:"fixture", entityMatch:{confidence:"HIGH",matchedBy:["EXACT_NAME_AND_ADDRESS"]}, claims:{} });
      }
    }
    const projected = projectRestaurantAgentContext(state,`2026-08-0${step+4}T09:00:00.000Z`,{remainingAutomaticMs});
    await decision.decide({taskId:"stable-prefix",context:projected,capabilities:RESTAURANT_AGENT_CAPABILITIES,
      recentExecutionHistory:[{type:"EXECUTED",detail:String(step)}]});
  }
  assert.equal(messages.length,2);
  assert.notEqual(messages[0],messages[1]);
  assert.ok(messages[0]!.startsWith('{"capabilities":'));
  const prefix = (content: string) => Buffer.from(content.slice(0, content.indexOf(',"candidateStates":')));
  assert.deepEqual(prefix(messages[0]!),prefix(messages[1]!));
  const before = JSON.parse(messages[0]!).context as RestaurantAgentContext;
  const after = JSON.parse(messages[1]!).context as RestaurantAgentContext;
  assert.deepEqual(after.candidates.map(({ id }) => id), candidates.map(candidate => candidate.restaurant.id));
  assert.notDeepEqual(before.candidateStates, after.candidateStates);
  assert.equal(after.candidateStates["discovery-40"]?.availabilityPath, "DIRECT_SOURCE_PAGE");
  assert.equal(after.candidateStates["discovery-40"]?.sourceAttempts[0]?.reasonCode, "BROWSER_TIMEOUT");
  assert.deepEqual(Object.keys(JSON.parse(messages[0]!).context).slice(0,5),
    ["schemaVersion","intentDraft","intent","missingBlockingFields","candidates"]);
});
