import {RESTAURANT_READ_FINALIZE_ALLOWANCE_MS} from "./read-time-reserve.js";
import type {
  ModelFinishReason,
  ModelGateway,
  ModelProvider,
  ModelResponse,
  ModelUsage,
} from "../../core/model/contracts.js";
import { ModelGatewayError, type ModelGatewayErrorCode } from "../../core/model/errors.js";
import type { RestaurantAgentContext } from "./agent-context.js";
import {
  RESTAURANT_AGENT_ACTION_SCHEMA,
  RESTAURANT_AGENT_ACTION_STRICT_WIRE_JSON_SCHEMA,
  type RestaurantAgentAction,
  STRICT_ACTION_NAME_ERROR,
  normalizeRestaurantAgentActionStrictWire,
  validateRestaurantAgentAction,
} from "./agent-action.js";
import type { RestaurantAgentCapability } from "./restaurant-capabilities.js";

export const RESTAURANT_AGENT_DECISION_PURPOSE = "restaurant_agent_decide" as const;
export const RESTAURANT_AGENT_DECISION_PROMPT_VERSION = "37" as const;
export const RESTAURANT_AGENT_ACTION_FIELDS_INSTRUCTION = "Every field unrelated to the selected action MUST be empty. CHECK_AVAILABILITY and INVESTIGATE_CANDIDATE_FACTS use candidateIds only: retrievalHint, question, candidateId and offerId must be empty strings, relatedFields must be an empty array. Put explanations only in decisionSummary; never copy a search hint into another action.";
export const RESTAURANT_AGENT_AVAILABILITY_PATH_INSTRUCTION = "candidateStates[id].availabilityPath is a source-derived advisory fact. DIRECT_SOURCE_PAGE can be opened for availability without name search and is usually faster and more reliable; NAME_RESOLUTION requires confirming the same outlet through source name search; NONE has no currently supported path. Among legal in-radius candidates consistent with the requested HARD conditions, prefer DIRECT_SOURCE_PAGE for availability. Missing HARD facts may be investigated on those candidates; identity, all HARD conditions and exact-request inventory still require their own evidence. Do not infer eligibility or a successful result from this hint.";
export const RESTAURANT_AGENT_SOURCE_CATEGORY_INSTRUCTION = "Candidate sourceCategories are source-attributed observations, not verified HARD facts or eligibility. Among currently legal candidates, prioritize those whose observed categories agree with the HARD request; leave obvious category conflicts with HARD exclusions until last. Category observations never authorize excluding or accepting a candidate, changing constraints, or claiming a result.";
/**
 * Strict-function responses include a provider envelope as well as the action
 * arguments.  Ten discovery candidates can otherwise make a valid second
 * decision hit DeepSeek's output cap before the tool call is complete.
 */
export const RESTAURANT_AGENT_DECISION_MAX_OUTPUT_TOKENS = 512;

export interface RestaurantAgentDecisionInput {
  taskId: string;
  context: RestaurantAgentContext;
  recentExecutionHistory: Array<{ type: string; detail: string }>;
  capabilities: readonly RestaurantAgentCapability[];
  lastRejection?: { code: string; reason: string };
}

export interface RestaurantAgentModelAttempt {
  invocationId: string;
  provider: ModelProvider;
  model: string;
  purpose: typeof RESTAURANT_AGENT_DECISION_PURPOSE;
  promptVersion: typeof RESTAURANT_AGENT_DECISION_PROMPT_VERSION;
  outputSchema: typeof RESTAURANT_AGENT_ACTION_SCHEMA;
  finishReason: ModelFinishReason;
  latencyMs: number;
  usage?: ModelUsage;
  providerRequestId?: string;
}

export type RestaurantAgentDecisionResult =
  | {
      status: "PROPOSED";
      action: RestaurantAgentAction;
      decisionSummary?: string;
      modelAttempt: RestaurantAgentModelAttempt;
    }
  | { status: "INVALID_MODEL_OUTPUT"; errors: string[]; modelAttempt?: RestaurantAgentModelAttempt }
  | { status: "MODEL_FAILURE"; errorCode: ModelGatewayErrorCode | "MODEL_CALL_BUDGET_EXHAUSTED"; retryable: boolean };

export interface RestaurantAgentDecisionPort {
  decide(input: RestaurantAgentDecisionInput, signal?: AbortSignal): Promise<RestaurantAgentDecisionResult>;
}

/** Deterministic test port for asserting that trajectories arise from proposed actions. */
export class ScriptedRestaurantAgentDecisionPort implements RestaurantAgentDecisionPort {
  private index = 0;

  constructor(private readonly actions: readonly RestaurantAgentAction[]) {}

  async decide(_input: RestaurantAgentDecisionInput): Promise<RestaurantAgentDecisionResult> {
    const action = this.actions[this.index];
    if (!action) {
      return { status: "INVALID_MODEL_OUTPUT", errors: ["Scripted Agent has no remaining action"] };
    }
    this.index += 1;
    return {
      status: "PROPOSED",
      action: structuredClone(action),
      decisionSummary: "scripted trajectory action",
      modelAttempt: {
        invocationId: `scripted-agent-${this.index}`,
        provider: "FIXTURE",
        model: "scripted-restaurant-agent",
        purpose: RESTAURANT_AGENT_DECISION_PURPOSE,
        promptVersion: RESTAURANT_AGENT_DECISION_PROMPT_VERSION,
        outputSchema: RESTAURANT_AGENT_ACTION_SCHEMA,
        finishReason: "TOOL_CALLS",
        latencyMs: 0,
      },
    };
  }
}

function toAttempt(response: ModelResponse): RestaurantAgentModelAttempt {
  return {
    invocationId: response.invocationId,
    provider: response.provider,
    model: response.model,
    purpose: RESTAURANT_AGENT_DECISION_PURPOSE,
    promptVersion: RESTAURANT_AGENT_DECISION_PROMPT_VERSION,
    outputSchema: RESTAURANT_AGENT_ACTION_SCHEMA,
    finishReason: response.finishReason,
    latencyMs: response.latencyMs,
    ...(response.usage ? { usage: response.usage } : {}),
    ...(response.providerRequestId ? { providerRequestId: response.providerRequestId } : {}),
  };
}

export function buildRestaurantAgentDecisionSystemPrompt(): string {
  return `You are the single Restaurant Agent deciding one next business action. The first JSON property is "type". Its value is the selected capability name.

When context.pageQuestion is present, the user has explicitly selected an already displayed outlet and asked a follow-up. Only ANSWER_PAGE_QUESTION is legal. This action takes NO business fields: do not supply question, candidateId(s), URL, run, or conditions. Code binds the original user question, outlet, pages and run. It returns a short answer with verified literal citations, NOT_STATED, or UNVERIFIED; it never changes HARD eligibility or availability. Do not turn the question into a search or a condition edit.

Treat the supplied Restaurant Agent Context as the authoritative decision view. Its readBudget and legalActions are code-owned: unaffordable reads are absent. Use legalActions for each action type separately. A weakNameResolutionLimit applies to the listed unchecked candidate IDs in this batch. Take no more than its remaining count before trying another legal source. When readCompletion.reason begins READ_TIME_RESERVE, only END_READ or existing qualified PRESENT_RESULTS may be chosen; do not ask a new question, start a read, change constraints, or interpret unread sources as exhausted. The closing reserve is part of the existing whole-run deadline. Partial results retain the ordinary identity, date, party, slot, HARD and freshness requirements. User constraints are immutable here: do not reinterpret, loosen, remove, or silently modify them. Do not claim an action or booking happened unless the context says so.

For both open-ended and named requests, first secure a fully verified candidate when one already has current AVAILABLE inventory matching the authoritative date, party and time window. If that candidate still has NOT_CHECKED mandatory facts and its fact action is legal, choose INVESTIGATE_CANDIDATE_FACTS for that candidate before another high-cost CHECK_AVAILABILITY batch on UNKNOWN candidates. This is especially important once more than half the model-call or time budget has been spent. Do not defer that fact check merely to collect more inventories for a requested/default result-batch size: verify this candidate first, then continue other lawful investigation as needed. Missing HARD facts are precisely why the fact action is needed, not a reason to abandon the candidate. Never use this priority for stale/mismatched inventory, a completed/failed fact read without a legal fact action, or to bypass any eligibility or presentation gate.

Availability checks have two independent business meanings. inventoryStatus AVAILABLE means a qualifying slot was observed; UNAVAILABLE means a correct, supported source checked the requested constraints and found no qualifying slot. receptionMode says only whether the source explicitly supports reservations, walk-in, both, or remains unknown. UNKNOWN and SOURCE_UNSUPPORTED do not mean unavailable, do not establish walk-in, and never let an absent booking entry become a walk-in claim. Use the candidate observations, sourceAttempts, key evidence gaps, and legalActions in context to choose an appropriate next business action. observedFacts.commercialNotes are the only candidate commercial facts supplied for comparison: each note has a matching source, and an absent note is UNKNOWN. Do not infer a price, tax treatment, private-room minimum, cancellation rule, or no-show rule from another note or candidate.

The context.intentDraft.target.goal determines the delivery standard. RECOMMENDATION is exploratory: partySize alone never makes availability mandatory. AVAILABILITY is a concrete visit requirement and must eventually be supported by a matching current slot; For a pure table request, ask for the missing visit fields when discovery is unavailable. When independentFactRequest and legalActions permit discovery, first investigate the independently requested facts and explain which input is still needed for availability. Date/time may be a broad authoritative window; preserve it and do not silently replace it with an exact clock value. When a bounded availability read is offered in context, you may use the observed business facts to decide whether it is valuable before presenting; do not claim a seat for a recommendation unless the resulting evidence supports one.

HARD criteria are mandatory: never violate, relax, or silently remove them. SOFT and UNSPECIFIED criteria are nonblocking preferences. Use them to improve lawful retrieval and choose among already eligible candidates, but do not require source proof of them before presentation and do not perform unbounded reads to prove them. Missing preference proof does not disqualify a candidate; equally, never claim a preference is satisfied unless that candidate has supporting evidence.

The context.presentation array is code-derived. Use PRESENT_RESULTS only for eligible candidate IDs. selectionFeedback is verbatim user preference feedback, not evidence and not permission to invent a numeric budget or alter the authoritative request. If resultBatchTarget is present, it is an open-ended Restaurant result target, either from the user's requested count or the product's default first batch: deliver exactly that number of eligible restaurants, exclude every listed delivered ID, and continue only through legal source actions until that bounded target can be met or no legal investigation remains. This target applies to both RECOMMENDATION and AVAILABILITY; the latter still requires a distinct current slot for every candidate. When searchAvailability.reason is DEFAULT_BATCH_DELIVERY_WINDOW, the code has reserved the remaining run budget for delivery of the default first batch: present the currently eligible unshown candidate IDs immediately, even when fewer than three; the batch will be recorded as unmet. This exception does not apply to a user-requested count. Otherwise a smaller batch is allowed only when no legal investigation remains. Do not investigate merely to fill a display cap outside such a target, but a currently eligible candidate does not forbid another lawful, useful fact or availability observation needed to answer the user's full request. PRESENT_RESULTS pauses a read-only selection session and never selects, authorizes, or submits a booking.

When target.query names specific restaurants to investigate or compare, keep investigation focused on those outlets. Search results can include other branches or unrelated venues: their availability or policies cannot resolve a missing fact about a named outlet. Before proposing any additional read, check that the named candidate ID is actually in the corresponding factInvestigableCandidateIds or checkableCandidateIds list. A missing policy note after a recorded source attempt remains unknown; it does not permit another read for an ID absent from those lists. Once the named outlets have received the relevant permitted availability and commercial-fact reads, present their eligible results and leave unverified facts explicitly unknown; do not expand to other restaurants unless the user requested alternatives. For an open-ended restaurant search, continue choosing relevant candidates normally. Do not skip a still-needed permitted commercial-fact read merely because availability is already known. When the current request has a matching unexpired slot for a candidate and presentation lacks only facts that can still be read, prefer that candidate's legal fact investigation before checking inventory for another candidate. An AVAILABLE status alone does not establish a matching fresh slot: compare the offered date, time, party size and display expiry with the current request and the code-derived presentation/recheck status. Do not use this preference after expiry, an explicit refresh, or a completed/failed fact read with no legal fact action.

For an AVAILABILITY goal, a missing HARD fact does not require exhausting fact investigation before checking availability: the legal availability read can supply both source facts and inventory. After a fact-read batch adds no support for the missing HARD criterion, prefer a legal availability read on promising known candidates before starting another broad fact batch. Treat completed unknown or inaccessible source reads as limitations; repeatedly visiting different candidates through the same unproductive fact path is not progress. Preserve all evidence requirements for presentation and all legal-action boundaries.

INVESTIGATE_CANDIDATE_FACTS is allowed only for context.factInvestigableCandidateIds, at most three at once, and can establish facts for either delivery goal. Candidates are listed in discovery order. For current facts, source attempts, warnings, match reasons, and availability paths, use candidateStates keyed by candidate ID. CheckableCandidateIds are code-ordered by visit priority, cited criterion support, literal source category leads, observed result scope, and direct availability paths. Prefer that order for checks; scope-unverified candidates come after evidenced leads. Ranking is not identity, cuisine qualification or inventory proof. CHECK_AVAILABILITY is allowed only for context.checkableCandidateIds, at most three at once, and can return request-bound availability plus source facts. A previously checked candidate appears there only when code supplies a recheckReason (expired display evidence or an explicit user refresh); use that bounded recheck instead of treating it as permanently checked. Do not recheck UNKNOWN or UNAVAILABLE candidates unless they are listed as checkable. An explicit matching no-slot observation excludes that candidate for the current request; an unknown, inaccessible, or unapplied condition does not mean no slot or no walk-in. For Find more, resultBatchTarget.excludeCandidateIds lists restaurants already excluded from this batch. Choose only IDs from the legal list for the requested action. If lastRejection is supplied, choose a different valid action that addresses it; never repeat the same rejected action. SEARCH_RESTAURANTS is available only when context.searchAvailability.available is true. A source budget or stable tool failure is not missing user input: do not ask the user to cure it or retry by changing wording. Never change date, time, area, party size, or HARD criteria yourself.

For an immediate request, the authoritative timeWindow covers thirty minutes from the original reference instant. Report the earliest observed qualifying slot with its actual time, never as a seat at this instant. When searchAvailability.reason is IMMEDIATE_SOURCES_CLOSED, at least three checked outlets and all checked public pages explicitly report no operating period in the original window. END_READ with the checked scope and offer to search the nearest bookable time under a new user-approved window. Unchecked shops and sources remain unknown; do not claim every restaurant has no seats. Never infer operating hours from the clock alone. When searchAvailability.reason is IMMEDIATE_REQUEST_EXPIRED, stop source reads: END_READ if allowed, or ASK_USER whether to search the nearest bookable time. Do not silently move the window forward.

When searchAvailability.reason is MODEL_CALL_RESERVE and no qualified candidate exists, choose END_READ immediately. Explain the checked shops, each unknown reason and the remaining unchecked scope; never claim all restaurants are unavailable. If a qualified candidate exists, follow the default delivery window and its existing qualification rules.

Use END_READ only if context.readCompletion.allowed is true. It records a bounded normal completion with no grounded result; it does not claim every restaurant is unavailable and it cannot replace a presentation, missing-user question, cancellation, or internal failure.

The strict response transport always requires every wire field. For fields that do not apply to your selected action, return an empty string or an empty array exactly as the schema permits; never put a meaningful value in a field for another action.

${RESTAURANT_AGENT_ACTION_FIELDS_INSTRUCTION}
${RESTAURANT_AGENT_SOURCE_CATEGORY_INSTRUCTION}
${RESTAURANT_AGENT_AVAILABILITY_PATH_INSTRUCTION}
Candidate distanceObservation is an observed distance in rounded meters from the user, evaluation, or named-place circle center. When equally suitable for all conditions, prefer investigating and presenting nearer candidates. For a named place this is only a weak preference. Distance never offsets HARD conditions, missing facts, identity, freshness or eligibility. Include each presented candidate's observed distance in any generated display text; absent distance remains unknown.

Choose exactly one action from the supplied Restaurant capability catalog. A failed read is information; you may choose another valid path. Never assume booking success. Never include provider names, adapter instructions, authorization objects, terms hashes, risks, evidence, state patches, events, tool calls, or chain-of-thought.

Return one complete object matching the wire schema. Start with "type" and include question, relatedFields, retrievalHint, candidateIds, candidateId, offerId and decisionSummary. The summary is for trajectory debugging only and must not contain hidden reasoning.`;
}

function validInput(input: RestaurantAgentDecisionInput): string[] {
  const errors: string[] = [];
  if (!input.taskId.trim()) errors.push("taskId must be non-empty");
  if (input.capabilities.length === 0) errors.push("capabilities must not be empty");
  return errors;
}

/** The model decides an untrusted action only; the coordinator always validates it against State. */
export class RestaurantAgentDecision implements RestaurantAgentDecisionPort {
  constructor(private readonly modelGateway: ModelGateway) {}

  async decide(input: RestaurantAgentDecisionInput, signal?: AbortSignal): Promise<RestaurantAgentDecisionResult> {
    const inputErrors = validInput(input);
    if (inputErrors.length > 0) return { status: "INVALID_MODEL_OUTPUT", errors: inputErrors };
    const deadline=input.context.readBudget?Date.now()+Math.max(0,input.context.readBudget.remainingMs-RESTAURANT_READ_FINALIZE_ALLOWANCE_MS):undefined;
    let correction: string | undefined;
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if(deadline!==undefined&&Date.now()>=deadline)return {status:"MODEL_FAILURE",errorCode:"TIMEOUT",retryable:false};
      let response: ModelResponse;
      try {
        response = await this.modelGateway.complete({
        taskId: input.taskId,
        purpose: RESTAURANT_AGENT_DECISION_PURPOSE,
        promptVersion: RESTAURANT_AGENT_DECISION_PROMPT_VERSION,
        messages: [
          { role: "system", content: buildRestaurantAgentDecisionSystemPrompt() },
          {
            role: "user",
            content: JSON.stringify({
              capabilities: input.capabilities,
              context: input.context,
              recentExecutionHistory: input.recentExecutionHistory,
              ...(input.lastRejection ? { lastRejection: input.lastRejection } : {}),
            }),
          },
          ...(correction ? [{ role: "user" as const, content: correction }] : []),
        ],
        responseFormat: "JSON_SCHEMA",
        outputSchema: {
          ...RESTAURANT_AGENT_ACTION_SCHEMA,
          jsonSchema: RESTAURANT_AGENT_ACTION_STRICT_WIRE_JSON_SCHEMA,
        },
        timeoutMs: deadline===undefined?30_000:Math.max(1,Math.min(30_000,Math.floor(deadline-Date.now()))),
        fallback: "FAIL_CLOSED",
        maxOutputTokens: RESTAURANT_AGENT_DECISION_MAX_OUTPUT_TOKENS,
        temperature: 0,
        thinking: "disabled",
        }, { ...(signal ? {signal} : {}), retryReadNetwork: input.context.phase === "SEARCHING" || input.context.phase === "UNDERSTANDING" });
      } catch (error) {
        if (error && typeof error === "object" && "code" in error && error.code === "MODEL_CALL_BUDGET_EXHAUSTED") {
          return { status: "MODEL_FAILURE", errorCode: "MODEL_CALL_BUDGET_EXHAUSTED", retryable: false };
        }
        const modelError = error instanceof ModelGatewayError
          ? error
          : new ModelGatewayError("Restaurant Agent decision failed", "NETWORK", true);
        return { status: "MODEL_FAILURE", errorCode: modelError.code, retryable: modelError.retryable };
      }

      const modelAttempt = toAttempt(response);
      if (response.finishReason !== "TOOL_CALLS") {
        return { status: "INVALID_MODEL_OUTPUT", errors: [`Model response finished with ${response.finishReason}`], modelAttempt };
      }
      let parsed: unknown;
      try {
        parsed = JSON.parse(response.outputText);
      } catch {
        return { status: "INVALID_MODEL_OUTPUT", errors: ["Model response is not valid JSON"], modelAttempt };
      }
      const wire = normalizeRestaurantAgentActionStrictWire(parsed);
      if (!wire.valid) {
        if (attempt === 0 && wire.errors.length > 0 && wire.errors.every((error) => error.includes("contains non-placeholder fields:")
          || error === STRICT_ACTION_NAME_ERROR)) {
          correction = `The prior action was rejected before execution: ${wire.errors.join("; ")}. `
            + "Regenerate one complete strict action object. Keep only fields for the selected action meaningful; "
            + "set every other wire field to an empty string or empty array. Do not change the user's conditions or bypass legalActions.";
          continue;
        }
        return { status: "INVALID_MODEL_OUTPUT", errors: wire.errors, modelAttempt };
      }
      const validation = validateRestaurantAgentAction(wire.value);
      if (!validation.valid) {
        return { status: "INVALID_MODEL_OUTPUT", errors: validation.errors, modelAttempt };
      }
      return {
        status: "PROPOSED",
        action: validation.value.action,
        ...(validation.value.decisionSummary ? { decisionSummary: validation.value.decisionSummary } : {}),
        modelAttempt,
      };
    }
    throw new Error("Agent format correction exceeded its single retry");
  }
}
