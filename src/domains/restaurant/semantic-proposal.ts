import {
  RESTAURANT_CRITERION_POLARITIES,
  RESTAURANT_CRITERION_STRENGTHS,
  type RestaurantCriterion, type RestaurantPartySizeSource, type RestaurantReadGoal, type RestaurantSelectionScope,
} from "./contracts.js";
import { RESTAURANT_SCOPE_REASONS, type RestaurantScopeReason } from "./restaurant-scope.js";

export const RESTAURANT_SEMANTIC_PROPOSAL_PURPOSE = "restaurant_semantic_interpret";
export const RESTAURANT_SEMANTIC_PROPOSAL_PROMPT_VERSION = "v33";
export const RESTAURANT_SEMANTIC_PROPOSAL_SCHEMA = {
  name: "restaurant-semantic-proposal",
  version: "5",
} as const;

export const RESTAURANT_GOAL_BASIS_TYPES = ["BOOKING_WORDING", "SPECIFIC_TIME_MEAL", "JUDGMENT"] as const;

/** Untrusted current-message justification, never part of persistent RestaurantTarget. */
export interface RestaurantGoalBasis {
  type: (typeof RESTAURANT_GOAL_BASIS_TYPES)[number];
  reason: string;
  quotes: string[];
}

export const RESTAURANT_SEMANTIC_FIELDS = [
  "TARGET",
  "DATE",
  "TIME_WINDOW",
  "PARTY_SIZE",
  "AREA",
  "BUDGET_PER_PERSON",
  "CRITERION",
] as const;

export type RestaurantSemanticField = (typeof RESTAURANT_SEMANTIC_FIELDS)[number];

export const RESTAURANT_SEMANTIC_OPERATIONS = [
  "ASSERT",
  "CORRECT",
  "NEGATE",
  "CONFIRM",
] as const;

export type RestaurantSemanticOperation = (typeof RESTAURANT_SEMANTIC_OPERATIONS)[number];

export type RestaurantSemanticValue =
  | { kind: "TARGET"; goal: RestaurantReadGoal; query: string; goalBasis: RestaurantGoalBasis; selectionScope?: RestaurantSelectionScope; requestedResultCount?: number | null; openSearch?: { topic: string; independentFactRequest: boolean; onlineBookingRequired: boolean; visitPeriod: string } }
  // Explicit calendar/clock values are copied from the user. Relative terms
  // remain semantic directives; the compiler materializes them against its
  // trusted Tokyo reference time.
  | { kind: "DATE"; value: string; raw: string }
  | { kind: "DATE"; relativeDay: "TODAY" | "TOMORROW"; raw: string }
  | { kind: "DATE"; relativeOffsetDays: number; raw: string }
  | { kind: "DATE"; weekday: "SUNDAY" | "MONDAY" | "TUESDAY" | "WEDNESDAY" | "THURSDAY" | "FRIDAY" | "SATURDAY"; raw: string }
  | { kind: "TIME_WINDOW"; earliest: string; latest: string; raw: string; alternativeEarliest?: string; alternativeLatest?: string; alternativeRaw?: string }
  | { kind: "TIME_WINDOW"; daypart: "AFTERNOON" | "AFTER_WORK" | "EVENING"; raw: string }
  | { kind: "TIME_WINDOW"; daypart: "AFTERNOON"; relativeDay: "TODAY"; raw: string }
  | { kind: "TIME_WINDOW"; relativeOffsetMinutes: number; raw: string }
  | { kind: "PARTY_SIZE"; value: number; source?: RestaurantPartySizeSource }
  | { kind: "AREA"; query: string; alternatives?: string[]; unresolvedLandmark?: true }
  | { kind: "BUDGET_PER_PERSON"; max: number; currency: "JPY" }
  | ({ kind: "CRITERION" } & RestaurantCriterion);

export interface RestaurantSemanticFact {
  field: RestaurantSemanticField;
  operation: RestaurantSemanticOperation;
  value?: RestaurantSemanticValue;
}

/**
 * Untrusted language-level proposal. It is deliberately not a StatePatch, Runtime
 * Event, readiness assessment, command, action proposal, or a record of real-world facts.
 */
export type RestaurantSemanticProposal =
  | { schemaVersion: "4"; facts: RestaurantSemanticFact[]; scope?: never; scopeReason?: never }
  | { schemaVersion: "5"; scope: "IN_SCOPE"; facts: RestaurantSemanticFact[]; scopeReason: null }
  | { schemaVersion: "5"; scope: "OUT_OF_SCOPE"; scopeReason: RestaurantScopeReason; facts: RestaurantSemanticFact[] };

export type RestaurantSemanticProposalValidationResult =
  | { valid: true; value: RestaurantSemanticProposal }
  | { valid: false; errors: string[] };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

function isNonBlankString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function isTime(value: unknown): value is string {
  return typeof value === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(value);
}

function isSemanticField(value: unknown): value is RestaurantSemanticField {
  return (
    typeof value === "string" &&
    (RESTAURANT_SEMANTIC_FIELDS as readonly string[]).includes(value)
  );
}

function isSemanticOperation(value: unknown): value is RestaurantSemanticOperation {
  return (
    typeof value === "string" &&
    (RESTAURANT_SEMANTIC_OPERATIONS as readonly string[]).includes(value)
  );
}

function isCollectionField(field: RestaurantSemanticField): boolean {
  return field === "CRITERION";
}

function strictObject(
  properties: Record<string, unknown>,
  required: readonly string[] = Object.keys(properties),
): Record<string, unknown> {
  return { type: "object", properties, required, additionalProperties: false };
}

function valueSchema(field: RestaurantSemanticField): Record<string, unknown> {
  const kind = { type: "string", enum: [field] };
  switch (field) {
    case "TARGET":
      // The strict transport does not support minLength. The local Domain
      // validator below remains authoritative for non-blank strings.
      {
        const target = {
          kind, goal: { type: "string", enum: ["RECOMMENDATION", "AVAILABILITY"] }, query: { type: "string" },
          goalBasis: strictObject({
            type: { type: "string", enum: RESTAURANT_GOAL_BASIS_TYPES },
            reason: { type: "string" }, quotes: { type: "array", items: { type: "string" } },
          }),
        };
        return { anyOf: [
          strictObject(target),
          strictObject({ ...target, selectionScope: { type: "string", enum: ["OPEN_ENDED", "SPECIFIC_OUTLET"] } }),
          strictObject({ ...target, selectionScope: { type: "string", enum: ["OPEN_ENDED"] }, requestedResultCount: { type: "integer", minimum: 1, maximum: 10 } }),
          strictObject({ ...target, selectionScope: { type: "string", enum: ["OPEN_ENDED", "SPECIFIC_OUTLET"] },
            requestedResultCount: { anyOf: [{ type: "integer", minimum: 1, maximum: 10 }, { type: "null" }] },
            openSearch: strictObject({ topic: { type: "string" }, independentFactRequest: { type: "boolean" }, onlineBookingRequired: { type: "boolean" }, visitPeriod: { type: "string" } }),
          }),
        ] };
      }
    case "AREA": {
      const area = { kind, query: { type: "string" } };
      return { anyOf: [strictObject(area), strictObject({ ...area, alternatives: { type: "array", items: { type: "string" } } }),
        strictObject({ ...area, unresolvedLandmark: { type: "boolean", enum: [true] } })] };
    }
    case "DATE":
      return { anyOf: [
        strictObject({ kind, value: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" }, raw: { type: "string" } }),
        strictObject({ kind, relativeDay: { type: "string", enum: ["TODAY", "TOMORROW"] }, raw: { type: "string" } }),
        strictObject({ kind, relativeOffsetDays: { type: "integer", minimum: 2, maximum: 365 }, raw: { type: "string" } }),
        strictObject({ kind, weekday: { type: "string", enum: ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"] }, raw: { type: "string" } }),
      ] };
    case "TIME_WINDOW":
      return { anyOf: [
        strictObject({ kind, earliest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, latest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, raw: { type: "string" } }),
        strictObject({ kind, earliest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, latest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, raw: { type: "string" }, alternativeEarliest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, alternativeLatest: { type: "string", pattern: "^([01]\\d|2[0-3]):[0-5]\\d$" }, alternativeRaw: { type: "string" } }),
        strictObject({ kind, daypart: { type: "string", enum: ["AFTERNOON", "AFTER_WORK", "EVENING"] }, raw: { type: "string" } }),
        strictObject({ kind, daypart: { type: "string", enum: ["AFTERNOON"] }, relativeDay: { type: "string", enum: ["TODAY"] }, raw: { type: "string" } }),
        strictObject({ kind, relativeOffsetMinutes: { type: "integer", minimum: 0, maximum: 10080 }, raw: { type: "string" } }),
      ] };
    case "PARTY_SIZE":
      return { anyOf: [
        strictObject({ kind, value: { type: "integer", minimum: 1 } }),
        strictObject({ kind, value: { type: "integer", minimum: 1 }, source: { type: "string", enum: ["EXPLICIT", "INFERRED_CLOSED_PARTY"] } }),
      ] };
    case "BUDGET_PER_PERSON":
      return strictObject({
        kind,
        max: { type: "integer", minimum: 1 },
        currency: { type: "string", enum: ["JPY"] },
      });
    case "CRITERION":
      return strictObject({
        kind,
        text: { type: "string" },
        polarity: { type: "string", enum: RESTAURANT_CRITERION_POLARITIES },
        strength: { type: "string", enum: RESTAURANT_CRITERION_STRENGTHS },
      });
  }
}

function factSchema(
  field: RestaurantSemanticField,
  operations: readonly RestaurantSemanticOperation[],
  withValue: boolean,
): Record<string, unknown> {
  return strictObject({
    field: { type: "string", enum: [field] },
    operation: { type: "string", enum: operations },
    ...(withValue ? { value: valueSchema(field) } : {}),
  });
}

const SINGLETON_FIELDS = [
  "TARGET",
  "DATE",
  "TIME_WINDOW",
  "PARTY_SIZE",
  "AREA",
  "BUDGET_PER_PERSON",
] as const satisfies readonly RestaurantSemanticField[];

const COLLECTION_FIELDS = ["CRITERION"] as const satisfies readonly RestaurantSemanticField[];

/** Transport remains a single object. The validator enforces the conditional fields. */
export const RESTAURANT_SEMANTIC_PROPOSAL_JSON_SCHEMA: Readonly<Record<string, unknown>> = strictObject({
  schemaVersion: { type: "string", enum: ["5"] },
  scope: { type: "string", enum: ["IN_SCOPE", "OUT_OF_SCOPE"] },
  scopeReason: { type: ["string", "null"], enum: [...RESTAURANT_SCOPE_REASONS, null] },
  facts: {
    type: "array",
    items: {
      anyOf: [
        ...SINGLETON_FIELDS.flatMap(field => [
          factSchema(field, ["ASSERT", "CORRECT"], true),
          factSchema(field, ["NEGATE", "CONFIRM"], false),
        ]),
        ...COLLECTION_FIELDS.map(field => factSchema(field, ["ASSERT", "CORRECT", "NEGATE"], true)),
      ],
    },
  },
});

function isGoalBasis(value: unknown): value is RestaurantGoalBasis {
  return isRecord(value) && hasOnlyKeys(value, ["type", "reason", "quotes"])
    && RESTAURANT_GOAL_BASIS_TYPES.includes(value.type as RestaurantGoalBasis["type"])
    && isNonBlankString(value.reason) && Array.isArray(value.quotes)
    && value.quotes.length > 0 && value.quotes.every(isNonBlankString);
}

function valueMatchesField(field: RestaurantSemanticField, value: unknown): boolean {
  if (!isRecord(value) || typeof value.kind !== "string" || value.kind !== field) return false;
  switch (field) {
    case "TARGET": {
      const { goal, query, goalBasis, selectionScope, requestedResultCount, openSearch } = value;
      return hasOnlyKeys(value, ["kind", "goal", "query", "goalBasis", "selectionScope", "requestedResultCount", "openSearch"])
        && (goal === "RECOMMENDATION" || goal === "AVAILABILITY") && isNonBlankString(query) && isGoalBasis(goalBasis)
        && (selectionScope === undefined || selectionScope === "OPEN_ENDED" || selectionScope === "SPECIFIC_OUTLET")
        && (requestedResultCount === undefined || (requestedResultCount === null && openSearch !== undefined)
          || (selectionScope === "OPEN_ENDED" && Number.isSafeInteger(requestedResultCount) && (requestedResultCount as number) >= 1 && (requestedResultCount as number) <= 10))
        && (openSearch === undefined || isRecord(openSearch)
          && hasOnlyKeys(openSearch, ["topic", "independentFactRequest", "onlineBookingRequired", "visitPeriod"])
          && isNonBlankString(openSearch.topic) && typeof openSearch.independentFactRequest === "boolean"
          && typeof openSearch.onlineBookingRequired === "boolean" && typeof openSearch.visitPeriod === "string"
          && (selectionScope === "OPEN_ENDED" || selectionScope === "SPECIFIC_OUTLET"));
    }
    case "AREA":
      return hasOnlyKeys(value, ["kind", "query", "alternatives", "unresolvedLandmark"]) && isNonBlankString(value.query)
        && (value.alternatives === undefined || Array.isArray(value.alternatives) && value.alternatives.length > 0
          && value.alternatives.length <= 9 && value.alternatives.every(isNonBlankString) && value.unresolvedLandmark === undefined)
        && (value.unresolvedLandmark === undefined || value.unresolvedLandmark === true);
    case "DATE":
      return (hasOnlyKeys(value, ["kind", "value", "raw"]) && isDate(value.value) && isNonBlankString(value.raw)) ||
        (hasOnlyKeys(value, ["kind", "relativeDay", "raw"]) && (value.relativeDay === "TODAY" || value.relativeDay === "TOMORROW") && isNonBlankString(value.raw)) ||
        (hasOnlyKeys(value, ["kind", "relativeOffsetDays", "raw"]) && typeof value.relativeOffsetDays === "number" && Number.isInteger(value.relativeOffsetDays) && value.relativeOffsetDays >= 2 && value.relativeOffsetDays <= 365 && isNonBlankString(value.raw)) ||
        (hasOnlyKeys(value, ["kind", "weekday", "raw"]) && ["SUNDAY", "MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY"].includes(String(value.weekday)) && isNonBlankString(value.raw));
    case "TIME_WINDOW":
      return (
        hasOnlyKeys(value, ["kind", "earliest", "latest", "raw"]) &&
        isTime(value.earliest) &&
        isTime(value.latest) &&
        value.earliest <= value.latest && isNonBlankString(value.raw)
      ) || (
        hasOnlyKeys(value, ["kind", "earliest", "latest", "raw", "alternativeEarliest", "alternativeLatest", "alternativeRaw"]) &&
        isTime(value.earliest) && isTime(value.latest) && value.earliest <= value.latest && isNonBlankString(value.raw) &&
        isTime(value.alternativeEarliest) && isTime(value.alternativeLatest) && value.alternativeEarliest <= value.alternativeLatest &&
        value.alternativeEarliest <= value.earliest && value.alternativeLatest >= value.latest && isNonBlankString(value.alternativeRaw)
      ) || (hasOnlyKeys(value, ["kind", "daypart", "raw"]) && (value.daypart === "AFTERNOON" || value.daypart === "AFTER_WORK" || value.daypart === "EVENING") && isNonBlankString(value.raw)) ||
        (hasOnlyKeys(value, ["kind", "daypart", "relativeDay", "raw"]) && value.daypart === "AFTERNOON" && value.relativeDay === "TODAY" && isNonBlankString(value.raw)) ||
        (hasOnlyKeys(value, ["kind", "relativeOffsetMinutes", "raw"]) && typeof value.relativeOffsetMinutes === "number" && Number.isInteger(value.relativeOffsetMinutes) && value.relativeOffsetMinutes >= 0 && value.relativeOffsetMinutes <= 10_080 && isNonBlankString(value.raw));
    case "PARTY_SIZE":
      return (
        (hasOnlyKeys(value, ["kind", "value"]) ||
          (hasOnlyKeys(value, ["kind", "value", "source"]) && (value.source === "EXPLICIT" || value.source === "INFERRED_CLOSED_PARTY"))) &&
        typeof value.value === "number" &&
        Number.isInteger(value.value) &&
        value.value > 0
      );
    case "BUDGET_PER_PERSON":
      return (
        hasOnlyKeys(value, ["kind", "max", "currency"]) &&
        typeof value.max === "number" &&
        Number.isInteger(value.max) &&
        value.max > 0 &&
        value.currency === "JPY"
      );
    case "CRITERION":
      return (
        hasOnlyKeys(value, ["kind", "text", "polarity", "strength"]) &&
        isNonBlankString(value.text) &&
        typeof value.polarity === "string" &&
        (RESTAURANT_CRITERION_POLARITIES as readonly string[]).includes(value.polarity) &&
        typeof value.strength === "string" &&
        (RESTAURANT_CRITERION_STRENGTHS as readonly string[]).includes(value.strength)
      );
  }
}

function validateFact(input: unknown, index: number): string[] {
  const prefix = `facts[${index}]`;
  if (!isRecord(input)) return [`${prefix} must be an object`];
  const errors: string[] = [];
  if (!hasOnlyKeys(input, ["field", "operation", "value"])) {
    errors.push(`${prefix} contains unsupported fields`);
  }
  if (!isSemanticField(input.field)) errors.push(`${prefix}.field is unsupported`);
  if (!isSemanticOperation(input.operation)) errors.push(`${prefix}.operation is unsupported`);
  if (!isSemanticField(input.field) || !isSemanticOperation(input.operation)) return errors;

  if (input.operation === "CONFIRM") {
    if (isCollectionField(input.field)) {
      errors.push(`${prefix}.operation CONFIRM is unsupported for collection fields`);
    }
    if (input.value !== undefined) errors.push(`${prefix}.value is not allowed for CONFIRM`);
    return errors;
  }

  if (input.operation === "NEGATE" && !isCollectionField(input.field)) {
    if (input.value !== undefined) errors.push(`${prefix}.value is not allowed when negating a singleton`);
    return errors;
  }

  if (!valueMatchesField(input.field, input.value)) {
    errors.push(`${prefix}.value must match ${input.field}`);
  }
  return errors;
}

export function validateRestaurantSemanticProposal(
  input: unknown,
  currentMessage?: string,
  allowRecordedV4 = false,
): RestaurantSemanticProposalValidationResult {
  if (!isRecord(input)) return { valid: false, errors: ["Semantic proposal must be an object"] };
  const errors: string[] = [];
  const legacy = allowRecordedV4 && input.schemaVersion === "4";
  const outside = !legacy && input.scope === "OUT_OF_SCOPE";
  const keys = legacy ? ["schemaVersion", "facts"] : ["schemaVersion", "facts", "scope", "scopeReason"];
  if (!hasOnlyKeys(input, keys)) errors.push("Semantic proposal contains unsupported fields");
  if (!legacy && input.schemaVersion !== "5") errors.push("schemaVersion must be 5");
  if (!legacy && !outside && input.scope !== "IN_SCOPE") errors.push("scope must be IN_SCOPE or OUT_OF_SCOPE");
  if (!legacy && !outside && input.scopeReason !== null) errors.push("IN_SCOPE requires scopeReason:null");
  if (outside && !RESTAURANT_SCOPE_REASONS.includes(input.scopeReason as RestaurantScopeReason)) errors.push("OUT_OF_SCOPE requires a supported scopeReason");
  if (!Array.isArray(input.facts)) {
    errors.push("facts must be an array");
  } else if (outside && input.facts.length > 0) {
    errors.push("OUT_OF_SCOPE requires an empty facts array");
  } else {
    input.facts.forEach((fact, index) => errors.push(...validateFact(fact, index)));
  }
  if (errors.length > 0) return { valid: false, errors };
  const proposal = structuredClone(input) as unknown as RestaurantSemanticProposal;
  if (currentMessage !== undefined) {
    const normalize = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
    const message = normalize(currentMessage);
    proposal.facts.forEach((fact, factIndex) => {
      if (fact.value?.kind === "AREA" && fact.value.alternatives?.length) {
        for (const area of [fact.value.query, ...fact.value.alternatives]) {
          if (!message.includes(normalize(area))) errors.push("Alternative areas must come from the current user message");
        }
      }
      if (fact.value?.kind !== "TARGET") return;
      fact.value.goalBasis.quotes.forEach((quote, quoteIndex) => {
        if (!message.includes(normalize(quote))) errors.push(`facts[${factIndex}].value.goalBasis.quotes[${quoteIndex}] must occur in the current user message`);
      });
    });
  }
  return errors.length ? { valid: false, errors } : { valid: true, value: proposal };
}
