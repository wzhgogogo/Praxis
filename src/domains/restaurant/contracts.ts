import type { RestaurantPageQuestionState, RestaurantPageAnswer } from "./page-question.js";
import type { RestaurantPriceFacts } from "./price-facts.js";
import type { RestaurantFailureCode } from "./failure-codes.js";
import type { ExecutionResult } from "../../core/execution/contracts.js";
import type { ActionProposal, Authorization, PolicyDenialCode } from "../../core/policy/contracts.js";
import type { DomainCommand, DomainEvent } from "../../core/task-runtime/contracts.js";

export const RESTAURANT_BLOCKING_FIELDS = [
  "date",
  "timeWindow",
  "partySize",
  "area",
] as const;

export type RestaurantBlockingField = (typeof RESTAURANT_BLOCKING_FIELDS)[number];

/** The desired outcome controls required evidence; party size only parameterizes availability. */
export const RESTAURANT_READ_GOALS = ["RECOMMENDATION", "AVAILABILITY"] as const;
export type RestaurantReadGoal = (typeof RESTAURANT_READ_GOALS)[number];
export const RESTAURANT_SELECTION_SCOPES = ["OPEN_ENDED", "SPECIFIC_OUTLET"] as const;
export type RestaurantSelectionScope = (typeof RESTAURANT_SELECTION_SCOPES)[number];
/** Diagnostic provenance for a party count; it never changes read authority. */
export const RESTAURANT_PARTY_SIZE_SOURCES = ["EXPLICIT", "INFERRED_CLOSED_PARTY"] as const;
export type RestaurantPartySizeSource = (typeof RESTAURANT_PARTY_SIZE_SOURCES)[number];
export interface RestaurantTarget {
  goal: RestaurantReadGoal;
  query: string;
  /** Core topic for composable open-ended edits. Earlier drafts retain their existing query. */
  topic?: string;
  independentFactRequest?: true;
  requireCompleteVisit?: true;
  onlineBookingRequired?: true;
  /** Broad planning period when an exact date was not specified. */
  visitPeriod?: string;
  /** Explicit semantic classification; omitted legacy proposals do not guess a scope. */
  selectionScope?: RestaurantSelectionScope;
  /** A user-requested result count, meaningful only for an open-ended restaurant search. */
  requestedResultCount?: number;
}

/** Coordinates enter the authority path only from the named trusted source. */
export interface RestaurantAreaCoordinates {
  latitude: number;
  longitude: number;
  accuracyMeters?: number;
  observedAt: string;
  source: "DEVICE" | "MANUAL_PLACE" | "EVALUATION";
}

export const RESTAURANT_CRITERION_POLARITIES = ["POSITIVE", "NEGATIVE"] as const;
export type RestaurantCriterionPolarity = (typeof RESTAURANT_CRITERION_POLARITIES)[number];

export const RESTAURANT_CRITERION_STRENGTHS = [
  "HARD",
  "SOFT",
  "UNSPECIFIED",
] as const;
export type RestaurantCriterionStrength = (typeof RESTAURANT_CRITERION_STRENGTHS)[number];

/** A user-expressed restaurant selection criterion; intentionally not an ontology category. */
export interface RestaurantCriterion {
  text: string;
  polarity: RestaurantCriterionPolarity;
  strength: RestaurantCriterionStrength;
}

/** Immutable code-derived audit record for a user temporal expression. */
export interface RestaurantTemporalResolution {
  policyVersion: "restaurant-temporal-materialization@6";
  referenceTime: string;
  timezone: "Asia/Tokyo";
  date?: { expression: string; resolvedDate: string; basis: string };
  timeWindow?: { expression: string; resolvedTimeWindow: { earliest: string; latest: string }; basis: string };
  /** User-authorized thirty-minute immediate window; source times remain explicit. */
  immediateAvailability?: {
    validUntil: string;
    sourceSlotPolicy: "EARLIEST_IN_WINDOW";
  };
}

export interface RestaurantIntentArea {
  query: string;
  placeId?: string;
  radiusMeters?: number;
  coordinates?: RestaurantAreaCoordinates;
  /** Explicit either/or permission, excluding the current area. */
  alternatives?: string[];
  unresolvedLandmark?: true;
}

export interface RestaurantIntentDraft {
  schemaVersion: "3";
  timezone: "Asia/Tokyo";
  target?: RestaurantTarget;
  date?: string;
  timeWindow?: { earliest: string; latest: string };
  /** User-authorized search range around the original time window; never inferred from a provider page. */
  permittedAlternativeTimeWindow?: { earliest: string; latest: string };
  temporalResolution?: RestaurantTemporalResolution;
  partySize?: number;
  /** Untrusted semantic classification retained with its user-message event; never used as an execution input. */
  partySizeSource?: RestaurantPartySizeSource;
  area?: RestaurantIntentArea;
  criteria: RestaurantCriterion[];
  budgetPerPerson?: { max: number; currency: "JPY" };
}

/** Facts needed for a read-only place recommendation. Availability is optional. */
export interface RestaurantSearchIntent {
  timezone: "Asia/Tokyo";
  target?: RestaurantTarget;
  /** A fact-only recommendation may be unscheduled and must not claim hours. */
  date?: string;
  timeWindow?: { earliest: string; latest: string };
  /** Current code-derived time interpretation, carried to fact readers without audit timestamps. */
  timeWindowBasis?: string;
  permittedAlternativeTimeWindow?: { earliest: string; latest: string };
  /** Discovery ordering may use an already-authoritative group size; it never grants an availability claim. */
  partySize?: number;
  /** Absent only for an explicit named outlet; never filled from a provider address. */
  area?: RestaurantIntentArea;
  criteria: RestaurantCriterion[];
  budgetPerPerson?: { max: number; currency: "JPY" };
}

/** A reservation/availability read adds party size to the read-only search facts. */
export interface RestaurantBookingIntent extends RestaurantSearchIntent {
  date: string;
  timeWindow: { earliest: string; latest: string };
  partySize: number;
}

export interface RestaurantOutlet {
  id: string;
  brandName?: string;
  outletName: string;
  sourceIds: Record<string, string>;
  address: string;
  coordinates?: { lat: number; lng: number };
  provenance: Record<string, string>;
}

/** A source-observed category selection that scopes current inventory and facts. */
export interface RestaurantServiceScope {
  /** Source field name, for example a public reservation category field. */
  field: string;
  /** Opaque observed control-group identity; equal labels do not merge scopes. */
  group: string;
  value: string;
  label: string;
}

export interface AvailabilityOffer {
  /** A B1 handoff for this exact offer was prepared from observed source data. */
  verifiedOnlineHandoff?: true;
  id: string;
  restaurantId: string;
  source: string;
  dateTime: string;
  timezone: "Asia/Tokyo";
  partySize: number;
  /** Current inventory is only asserted for this source-observed service scope. */
  serviceScope?: RestaurantServiceScope;
  /** The returned slot is within an explicitly user-permitted alternative range, not the original target window. */
  alternativeToRequestedTime?: boolean;
  seating?: string;
  plan?: string;
  price?: { amount: number; currency: "JPY"; basis: "PER_PERSON" | "TOTAL" };
  cancellationTerms?: string;
  bookingMode: "INSTANT" | "REQUEST";
  executionMode: "API" | "BROWSER" | "TAKEOVER" | "DEEPLINK";
  checkedAt: string;
  /** Product display policy; it never grants a booking right or locks a slot. */
  displayExpiresAt?: string;
  /** A source-declared deadline, when observed. It may only shorten display freshness. */
  sourceExpiresAt?: string;
  /** Live browser observations without a provider booking deadline require a new pre-booking read. */
  bookingRecheckRequired?: boolean;
  /** Existing proposal/policy expiry. It is not used to decide read-only display freshness. */
  expiresAt: string;
}

/** The result of one bounded availability read, distinct from its returned slots. */
export type RestaurantAvailabilityCheckStatus =
  | "AVAILABLE"
  | "UNAVAILABLE"
  | "UNKNOWN"
  | "SOURCE_UNSUPPORTED";

/** Reception support and current inventory are separate user-facing facts. */
export const RESTAURANT_RECEPTION_MODES = [
  "RESERVATION_SUPPORTED",
  "WALK_IN_SUPPORTED",
  "RESERVATION_AND_WALK_IN_SUPPORTED",
  "UNKNOWN",
] as const;
export type RestaurantReceptionMode = (typeof RESTAURANT_RECEPTION_MODES)[number];

export interface RestaurantAvailabilityCheck {
  /** The adapter entered a public outlet-name lookup during this check. */
  nameResolutionAttempted?: true;
  /** User refreshed a previously displayed booking card. */
  slotRefresh?: true;
  status: RestaurantAvailabilityCheckStatus;
  /** Never infer walk-in support merely because a booking entry was absent. */
  receptionMode?: RestaurantReceptionMode;
  checkedAt: string;
  expiresAt?: string;
  displayExpiresAt?: string;
  freshnessPolicyVersion?: string;
  evidenceIds: string[];
  /** The provider whose current availability/fact observation this is. */
  sourceProvider?: RestaurantReadExecutionMetadata["provider"];
  /** Bounded source attempts, including an otherwise useful partial observation. */
  sourceAttempts?: Array<{
    source: Exclude<RestaurantReadEvidenceProvider, "MODEL_JUDGMENT">;
    outcome: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "SOURCE_UNSUPPORTED" | "FAILED";
    reasonCode?: string;
  }>;
  reasonCode?: string;
  /** Bound by the reducer from the exact authoritative availability request. */
  requestFingerprint?: string;
  /** A scoped no-slot result never excludes inventory in unobserved compatible scopes. */
  serviceScope?: RestaurantServiceScope;
  /** Observed points only; uncovered intervals are explicitly open at checked endpoints. */
  timeWindowCoverage?: {
    date: string;
    partySize: number;
    requestedWindow: { earliest: string; latest: string };
    covered: Array<{ earliest: string; latest: string; status: "EMPTY" | "AVAILABLE" }>;
    uncovered: Array<{ earliest: string; latest: string; earliestExclusive: boolean; latestExclusive: boolean }>;
    stopReason: "RESULT_FOUND" | "OBSERVED_TIMES_EXHAUSTED" | "TIME_QUERY_LIMIT" | "INCOMPLETE_RESULT";
  };
}

/** Stable request binding for a completed slot/no-slot observation. */
export function restaurantAvailabilityRequestFingerprint(input: {
  date: string;
  timeWindow: { earliest: string; latest: string };
  requestedTimeWindow?: { earliest: string; latest: string };
  partySize: number;
}): string {
  return JSON.stringify({ date: input.date, timeWindow: input.timeWindow, ...(input.requestedTimeWindow ? { requestedTimeWindow: input.requestedTimeWindow } : {}), partySize: input.partySize });
}

export type RestaurantReadEvidenceKind =
  | "DISCOVERY"
  | "RESTAURANT_FACT"
  | "ENTITY_MATCH"
  | "AVAILABILITY";

/** `MODEL_JUDGMENT` is a derived, cited interpretation, never a source page. */
export type RestaurantReadEvidenceProvider = "GOOGLE_PLACES" | "RESTAURANT_WEBSITE" | "TABLECHECK" | "TABELOG" | "MODEL_JUDGMENT";

/**
 * Small Domain-owned record of a grounded external read. It intentionally holds
 * normalized claims, never a provider payload, full HTML page, secret, or model reasoning.
 */
export interface RestaurantSourceFieldQuote {
  /** Exact originating read, when carried into a condition projection. */
  evidenceId?: string;
  field: "CATEGORY" | "COURSE_TITLE" | "COURSE_DESCRIPTION" | "GOOGLE_TYPE" | "NAME" | "CUSTOMER_REVIEW" | "SOURCE_TEXT" | "PRICE";
  quote: string;
  sourceUrl: string;
  meal?: "LUNCH" | "DINNER" | "UNSPECIFIED";
}

export interface RestaurantReadEvidence {
  evidenceId: string;
  kind: RestaurantReadEvidenceKind;
  provider: RestaurantReadEvidenceProvider;
  candidateId?: string;
  sourceEntityId?: string;
  sourceUrl?: string;
  observedAt: string;
  expiresAt?: string;
  displayExpiresAt?: string;
  sourceExpiresAt?: string;
  freshnessPolicyVersion?: string;
  /** Earlier evidence for the same candidate that this bounded recheck supersedes. */
  supersedesEvidenceIds?: string[];
  requestFingerprint: string;
  claims: Record<string, string | number | boolean | string[]>;
  /** Structured, quoted public price facts, independently versioned. */
  priceFacts?: RestaurantPriceFacts;
  /** Source-owned field quotations, never model-assigned roles. */
  sourceFieldQuotes?: RestaurantSourceFieldQuote[];
  entityMatch?: {
    confidence: "HIGH" | "MEDIUM" | "LOW";
    matchedBy: string[];
  };
  artifactRef?: { kind: "DOM_EXCERPT" | "SCREENSHOT" | "API_RESPONSE"; reference: string; sha256?: string };
}

/** Discovery result. It deliberately does not assert present availability. */
export interface RestaurantCandidate {
  restaurant: RestaurantOutlet;
  matchReasons: string[];
  warnings: string[];
  executionConfidence: "HIGH" | "MEDIUM" | "LOW";
}

export interface RestaurantSearchRequest {
  /** Must exactly preserve the authoritative intent; a hint may only adjust retrieval. */
  intent: RestaurantSearchIntent;
  retrievalHint?: string;
  /** Reducer-owned cursor for the same authoritative intent; never Agent-supplied. */
  continuation?: RestaurantSearchContinuation;
  /** Runtime-bound persistent task run identity for provider budget isolation. */
  readRunId?: string;
  /** Router-owned current pack query; adapters never derive it from free prose. */
  discoveryRetrieval?: import("./discovery-retrieval.js").DiscoveryRetrievalSelection;
  discoveryQuery?: RestaurantDiscoveryPlan["entries"][number]["query"];
}

/** Durable, integration-opaque source sequence selected from the authoritative request. */
export interface LocationAddressObservation {
  source: string;
  observedAt: string;
  status: "OBSERVED" | "UNAVAILABLE";
  reasonCode?: string;
}

/** Administrative discovery verifies the source address, never a representative-point radius. */
export type RestaurantDiscoveryLocation = {
  latitude: number;
  longitude: number;
  label: string;
  queryLabel?: string;
  addressComponents?: Array<{ longText: string; shortText?: string; types: string[] }>;
  addressObservation?: LocationAddressObservation;
} & (
  | { areaMatchBasis: "TASK_LOCATION_RADIUS" | "EVALUATION_LOCATION_RADIUS" | "NAMED_PLACE_RADIUS"; radiusMeters: number }
  | { areaMatchBasis: "ADMINISTRATIVE_AREA"; radiusMeters?: never; level: "locality" | "administrative_area_level_1"; region: string }
);

export interface RestaurantDiscoveryPlan {
  textRetrieval?: import("./discovery-retrieval.js").DiscoveryRetrievalSelection;
  /** A planned source batch read early for region evidence, consumed once at its original cursor. */
  regionReferenceRead?: { sourceId: string; readRunId?: string; read: RestaurantSearchRead };
  entries: Array<{
    sourceId: string;
    query: {
      category: string;
      keyword?: string;
      positiveCriteria: import("./discovery-retrieval.js").PositiveDiscoveryCriterion[];
      location: RestaurantDiscoveryLocation;
    };
  }>;
  cursor: number;
}

/** Durable, opaque pagination state for one exact Restaurant search intent. */
export interface RestaurantDirectorySample {
  sourceEntityId: string;
  sourceUrl: string;
  coordinates?: {latitude: number; longitude: number};
  distanceMeters?: number;
  bearingDegrees?: number;
  direction?: string;
  outcome: "WITHIN_RADIUS" | "OUTSIDE_RADIUS" | "UNKNOWN";
}

export interface RestaurantSearchContinuation {
  /** Unchecked candidates retained when a weak Google batch yields to the next source. */
  deferredNameResolutionCandidateIds?: string[];
  intentFingerprint: string;
  /** Reducer-owned discovery sequence and cursor; integrations own opaque source IDs. */
  discoveryPlan?: RestaurantDiscoveryPlan;
  /** The next provider page, when the source exposed one. */
  nextPageToken?: string;
  /** Tokens already sent, retained to stop a malformed response looping forever. */
  usedPageTokens: string[];
  pagesRead: number;
  exhausted: boolean;
  /** A partial initial read keeps its accepted first page and records this failure. */
  lastFailureCode?: RestaurantFailureCode;
  /** Source-observed coordinate context must survive an opaque provider page cursor. */
  locationContext?: RestaurantDiscoveryLocation;
  /**
   * The source request identity paired with an opaque page token.  A later
   * retrieval hint may start a fresh search, but it may never change the
   * request parameters of an already-issued provider cursor.
   */
  sourceRequestContext?: { textQuery: string };
  structuredRetrieval?: import("./discovery-retrieval.js").DiscoveryRetrievalSelection;
  /**
   * Reducer-owned progress inside the current native source.  A discovery
   * chunk is deliberately smaller than the source ceiling; this cursor keeps
   * already observed detail entrances from being silently discarded before a
   * later same-source read.
   */
  /**
   * The candidate IDs admitted from the most recently completed bounded native
   * read chunk.  This is intentionally separate from source exhaustion and
   * pending source entrances: a complete current batch can be deliverable
   * while the same source still has more observed work.
   */
  currentDiscoveryBatch?: {
    sourceId: string;
    candidateIds: string[];
  };
  /** Retained source checkpoints, including capped sources. Only plan entries allow resumption; a source is stored here OR in sourceProgress, never both. */
  deferredSources?: Array<{
    progress: NonNullable<RestaurantSearchContinuation["sourceProgress"]>;
    nextPageToken?: string;
    usedPageTokens: string[];
    pagesRead: number;
    sourceRequestContext?: { textQuery: string };
  }>;
  sourceProgress?: {
    retrieval?: { selection?: import("./discovery-retrieval.js").DiscoveryRetrievalSelection; rewrites:number; regionPages:number; retrievalPages:number; history:Array<{selection:import("./discovery-retrieval.js").DiscoveryRetrievalSelection;elapsedMs:number;parsedCount:number}> };
    regionEntrances?: { sourceId: string; readRunId?: string; flowId: string; entries: Array<{ref: string; sourceId: string; flowId: string; href: string; label: string; observedOn: string; originalTargetRef: string; observationRevision: number}> };
    directoryRegion?: {
      first: { url: string; observedOn: string; targetRef: string; label?: string };
      provisional?: boolean;
      verified?: boolean;
      samples: RestaurantDirectorySample[];
      replacementSamples?: RestaurantDirectorySample[];
      replacementVerified?: boolean;
      stopReason?: string;
      replacement?: { url: string; observedOn: string; targetRef: string; label?: string };
    };
    sourceId: string;
    inspectedSourceIds: string[];
    detailAttempts: number;
    pagesRead: number;
    /** Browser time already spent in this bounded source across its chunks. */
    elapsedMs?: number;
    /** Actual source-observed result pagination; its query must not be rewritten. */
    nextListing?: { sourceUrl: string; observedOn: string; observedAt: string };
    visitedListingUrls?: string[];
    /**
     * A source-observed detail entrance retained across a chunk boundary.
     * It is a navigation hint only: the detail page must still prove its
     * current outlet identity and facts before it becomes a candidate.
     */
    pendingSourceEntries?: Array<{
      sourceEntityId: string;
      sourceUrl: string;
      observedAt: string;
      outletName?: string;
      address?: string;
      phone?: string;
      sourceCategories?: string[];
      listingScope?: {ref:string;text:string;url:string};
    }>;
    pendingSourceIds: string[];
  };
}

/** Stable only within the Domain contract; a provider query is retained only when paired with its opaque cursor. */
export function restaurantSearchIntentFingerprint(intent: RestaurantSearchIntent): string {
  return JSON.stringify(intent);
}

export interface RestaurantAvailabilityRequest {
  onlineBookingRequired?: true;
  /** Router-owned navigation context; never supplied by the Agent. */
  selectionScope?: NonNullable<RestaurantSearchIntent['target']>['selectionScope'];
  /** Router-derived HIGH/unique source identities. Navigation hints only; every live page is reverified. */
  verifiedOutletPages?: readonly {candidateId:string;provider:RestaurantReadEvidenceProvider;sourceEntityId:string;sourceUrl:string}[];
  candidateIds: string[];
  /** Bound by Router from authoritative State; never supplied by the Agent. */
  candidates: RestaurantCandidate[];
  date: string;
  timeWindow: { earliest: string; latest: string };
  /** Original user target when `timeWindow` is the separately authorized broader query range. */
  requestedTimeWindow?: { earliest: string; latest: string };
  /** Bound from an immediate temporal request; providers may only check its exact window. */
  immediateAvailability?: RestaurantTemporalResolution["immediateAvailability"];
  partySize: number;
  /** Router-bound positive HARD criteria; the browser can only report source-supported facts. */
  hardCriteria: string[];
  /** Code-derived; never supplied by the Agent or a provider. */
  recheck?: {
    reason: "DISPLAY_EVIDENCE_EXPIRED" | "USER_REQUESTED_REFRESH";
    previousEvidenceIds: string[];
  };
}

/** A bounded read of source facts for an already-discovered outlet; never an availability query. */
export interface RestaurantCandidateFactRequest {
  /** Router-bound current-request evidence; never supplied by the model. */
  sourceEvidence?: RestaurantReadEvidence[];
  /** G1 source acquisition only; no HARD/menu interpretation and no original-state write. */
  capturePagesOnly?: true;
  /** One fresh observation of the exact bound page; no capture skill loop. */
  reobservePageOnce?: true;
  /** B1 may read one actually observed same-outlet language link via the same fact reader. */
  captureLinkedTranslation?: true;
  candidateIds: string[];
  /** Bound by the Router from authoritative State; never supplied by the Agent. */
  candidates: RestaurantCandidate[];
  intent: RestaurantSearchIntent;
  /** Runtime-bound persistent task run identity for provider budget isolation. */
  readRunId?: string;
  /** Explicit recommendation refresh only; bound by the Router from State. */
  recheck?: { reason: "USER_REQUESTED_REFRESH" };
}

export interface RestaurantCandidateFactCheck {
  status: "COMPLETED" | "UNKNOWN";
  checkedAt: string;
  evidenceIds: string[];
  /** The source whose same-purpose facts this observation can replace. */
  sourceProvider?: RestaurantReadExecutionMetadata["provider"];
  /** Compound reads retain unsuccessful sources as well as evidence-producing ones. */
  sourceAttempts?: Array<{
    source: RestaurantReadExecutionMetadata["provider"];
    outcome: "COMPLETED" | "UNKNOWN";
    reasonCode?: string;
  }>;
  /** Reducer-owned cumulative invalidation within this request; raw evidence is immutable. */
  supersededEvidenceIds?: string[];
  reasonCode?: string;
}

export interface RestaurantCandidateFactRead {
  evidence: RestaurantReadEvidence[];
  factChecks: Record<string, RestaurantCandidateFactCheck>;
  metadata: RestaurantReadExecutionMetadata;
  /** Transient source input for the fact judgment; never persisted as Task State. */
  sourceDocuments?: RestaurantFactSourceDocument[];
}

export interface RestaurantFactSourceDocument {
  /** Private metadata from this same source read; omitted from model messages. */
  sourceFieldQuotes?: RestaurantSourceFieldQuote[];
  statementSourceFields?: Record<string, RestaurantSourceFieldQuote["field"]>;
  priceFacts?: RestaurantPriceFacts;
  id: string;
  candidateId: string;
  identityEvidenceId: string;
  /** Observed source range for this text; absent means whole-outlet scope. */
  serviceScope?: RestaurantServiceScope;
  statements: Array<{ id: string; text: string }>;
}

export interface RestaurantReadExecutionMetadata {
  provider: "GOOGLE_PLACES" | "RESTAURANT_WEBSITE" | "TABLECHECK" | "TABELOG" | "AVAILABILITY_SOURCE_RESOLVER" | "FIXTURE";
  route: RestaurantExecutionRoute;
  latencyMs: number;
  /** Completed candidate checkpoints within the measured batch wall clock. */
  candidateTimings?: Array<{candidateId:string;latencyMs:number;modelUsage?:RestaurantReadExecutionMetadata["modelUsage"]}>;
  failureCode?: RestaurantFailureCode;
  /** Router-checkpointed results completed before a bounded reserve stop. */
  reserveReached?: { reason: "MODEL_CALL" | "DELIVERY_TIME"; completedCandidateIds: string[] };
  /** Failure boundary determined by the executor, never inferred from matching codes. */
  failureScope?: "CANDIDATE" | "PROVIDER" | "BATCH" | "TASK";
  freshnessPolicyVersion?: string;
  recheckReason?: NonNullable<RestaurantAvailabilityRequest["recheck"]>["reason"];
  /** Bounded model work inside a read adapter; agent decisions are recorded separately. */
  modelUsage?: {
    calls: number;
    inputTokens?: number;
    outputTokens?: number;
    totalTokens?: number;
  };
  /** Cumulative Google Places requests for this task read run; failed sent requests count too. */
  googleRequests?: {
    limit: number;
    total: number;
    namedPlaceResolution: number;
    discovery: number;
    placeDetails: number;
    reverseAddressObservation: number;
  };
  /** Read-only Google discovery geography diagnostics; rejected observations never become candidates or evidence. */
  googleGeoDiagnostics?: {
    providerMode: "GOOGLE_TEXT_SEARCH" | "GOOGLE_NEARBY_SEARCH";
    requestMode: "LOCATION_RESTRICTION_RECTANGLE" | "LOCATION_RESTRICTION_CIRCLE" | "UNRESTRICTED";
    exactRadiusGate: "ENFORCED" | "NOT_APPLICABLE";
    center?: { latitude: number; longitude: number };
    radiusMeters?: number;
    areaMatchBasis?: RestaurantDiscoveryLocation["areaMatchBasis"];
    candidates: Array<{
      sourcePlaceId?: string;
      sourceCoordinates?: { latitude: number; longitude: number };
      /** Unrounded value used by the exact-radius admission gate. */
      distanceMeters?: number;
      accepted: boolean;
      reasonCode: string;
    }>;
  };
  /** Internal read-only source chain trace; never projected into Agent context. */
  skippedSources?: Array<{candidateId:string;provider:'TABLECHECK'|'TABELOG';reason:'TABLECHECK_NOT_EVIDENCED'}>;
  providerAttempts?: Array<{
    candidateId: string;
    provider: "TABLECHECK" | "TABELOG";
    outcome: "AVAILABLE" | "UNAVAILABLE" | "UNKNOWN" | "SOURCE_UNSUPPORTED" | "PROVIDER_FAILURE";
    failureCode?: RestaurantFailureCode;
  }>;
  /** Candidate-scoped native discovery failures; other observed outlets in the batch remain usable. */
  candidateFailures?: Array<{ sourceUrl: string; reasonCode: string }>;
  /** Eval-only same-source identity observations; they do not grant Domain evidence. */
  nativeContinuity?: Array<{
    candidateId: string;
    provider: "TABELOG" | "TABLECHECK";
    expectedSourceEntityId: string;
    observedSourceEntityId?: string;
    confirmed: boolean;
    reason: string;
  }>;
  /** Observed native batch funnel; `exhausted` on the durable cursor includes the next source. */
  supplementaryDiscovery?: {sourceId:string;status:"COMPLETED"|"INCOMPLETE";candidateCount:number;reason?:string};
  nativeDiscoveryFunnel?: {
    directoryRegion?: NonNullable<RestaurantSearchContinuation["sourceProgress"]>["directoryRegion"];
    regionEntrances?: NonNullable<RestaurantSearchContinuation["sourceProgress"]>["regionEntrances"];
    /** Browser-pack source label; model judgments never represent a source funnel. */
    source: Exclude<RestaurantReadEvidenceProvider, "MODEL_JUDGMENT">;
    rawSourceLinks: number;
    parsedOutlets: number;
    /** Detail attempts in this bounded batch, including attributable local failures. */
    inspectedOutlets: number;
    batchCap: number;
    /** Total detail ceiling for this source; `batchCap` is only one chunk. */
    sourceDetailCap: number;
    sourceDetailAttempts: number;
    /** Explicit source ceilings; a work chunk never resets either one. */
    sourcePageCap?: number;
    sourceElapsedCapMs?: number;
    sourceElapsedMs?: number;
    sourceTimeLimitReached?: boolean;
    /** Source query and visible listing counts, distinct from detail admission. */
    listingObservations?: Array<{ sourceUrl: string; parsedOutlets: number; resultCount?: number; nextPageUrl?: string }>;
    queryAdjustment?: string;
    /** Search-level observation only; never inventory or a deliverable Offer. */
    searchAvailabilityHint?: {
      status: "APPLIED" | "FALLBACK" | "SKIPPED";
      reason: string;
      sourceUrl: string;
      unfilteredUrl: string;
      request?: {date:string;time:string;partySize:number};
      observed?: {date?:string;time?:string;partySize?:number};
      parsedCount?: number;
    };
    retrieval?: NonNullable<RestaurantSearchContinuation["sourceProgress"]>["retrieval"];
    /** Observed detail entrances deliberately left for a later bounded batch; never rejections. */
    deferredByBatchCap: Array<{ sourceUrl: string; reasonCode: "DETAIL_BATCH_CAP" }>;
    rejected: Array<{ sourceUrl: string; reasonCode: string }>;
    accepted: number;
    pagesRead: number;
    batchLimitReached: boolean;
    sourceExhausted: boolean | "UNKNOWN";
    batchEnded: boolean;
    /** True only when this source's observed work or configured source ceiling ended. */
    sourceEnded: boolean;
    progressionReason: "FIRST_SOURCE_BATCH" | "FIRST_SOURCE_BATCH_ENDED" | "SOURCE_FAILURE" | "NO_PROGRESS";
  };
  browser?: {
    runtimeProvider: "CLOUDFLARE_BROWSER_RUN" | "LOCAL_PLAYWRIGHT_CHROMIUM";
    engine: "KITESURF" | "CHROMIUM";
    sessionId?: string;
  };
}

/** Provider/result-derived progress only; never a model self-assessment. */
export interface RestaurantReadObservation {
  termination?: RestaurantReadTermination;
  type: "PAGE_QUESTION" | "USER_QUESTION" | "DISCOVERY" | "DISCOVERY_FAILED" | "CANDIDATE_FACTS" | "CANDIDATE_FACTS_UNKNOWN" | "AVAILABILITY" | "AVAILABILITY_UNKNOWN" | "RESULTS_PRESENTED" | "READ_ENDED" | "CANDIDATE_SELECTED" | "BOOKING_PROPOSAL" | "FACTS_UNAVAILABLE";
  detail: string;
  candidateIds?: string[];
  newCandidateIds?: string[];
  evidenceIds?: string[];
  factSourceAttempts?: Array<{
    candidateId: string;
    source: RestaurantReadExecutionMetadata["provider"];
    outcome: "COMPLETED" | "UNKNOWN";
    reasonCode?: string;
  }>;
  unresolvedCandidateIds?: string[];
}

export interface RestaurantSearchRead {
  candidates: RestaurantCandidate[];
  evidence: RestaurantReadEvidence[];
  metadata: RestaurantReadExecutionMetadata;
  /** Older bounded fixture ports have no provider pages and are exhausted by definition. */
  continuation?: RestaurantSearchContinuation;
}

export interface RestaurantAvailabilityRead {
  offers: AvailabilityOffer[];
  availabilityChecks: Record<string, RestaurantAvailabilityCheck>;
  evidence: RestaurantReadEvidence[];
  metadata: RestaurantReadExecutionMetadata;
  candidateFactUpdates?: RestaurantCandidateFactUpdate[];
}

/** Trusted candidate-facing facts grounded during an availability read. */
export interface RestaurantCandidateFactUpdate {
  candidateId: string;
  matchReasons: string[];
  evidenceIds: string[];
}

/** Long-lived external execution taxonomy; fixture/live are run metadata, not route kinds. */
export type RestaurantExecutionRoute =
  | "STRUCTURED_ADAPTER"
  | "GENERIC_BROWSER"
  | "HUMAN_TAKEOVER";

export interface RestaurantBookingSelection {
  candidate: RestaurantCandidate;
  offer: AvailabilityOffer;
}

export type BookingProofField =
  | "attemptId"
  | "providerReference"
  | "restaurantId"
  | "dateTime"
  | "partySize"
  | "status";

export type BookingProofSource =
  | "SUCCESS_PAGE"
  | "ORDER_PAGE"
  | "CONFIRMATION_EMAIL"
  | "MOCK_PROVIDER"
  | "FORM_SUBMITTED"
  | "THANK_YOU_PAGE";

export interface BookingProofClaims {
  status?: "CONFIRMED" | "SUBMITTED" | "UNKNOWN";
  providerReference?: string;
  restaurantId?: string;
  dateTime?: string;
  partySize?: number;
}

export interface BookingProofBundle {
  evidenceId: string;
  attemptId: string;
  strength: "STRONG" | "WEAK";
  source: BookingProofSource;
  observedAt: string;
  artifactRef?: {
    kind: "API_RESPONSE" | "DOM_SNAPSHOT" | "EMAIL" | "MOCK";
    reference: string;
    sha256?: string;
  };
  claims: BookingProofClaims;
  matchedFields: BookingProofField[];
  missingFields: BookingProofField[];
  conflictingFields: BookingProofField[];
}

export interface ConfirmedBookingProof extends Omit<BookingProofBundle, "strength" | "claims"> {
  strength: "STRONG";
  claims: BookingProofClaims & {
    status: "CONFIRMED";
    providerReference: string;
    restaurantId: string;
    dateTime: string;
    partySize: number;
  };
}

export type BookingVerificationObservation =
  | { status: "EVIDENCE"; evidence: BookingProofBundle; checkedAt: string }
  | { status: "ABSENT"; checkedAt: string }
  | { status: "INCONCLUSIVE"; evidence?: BookingProofBundle; checkedAt: string };

export type RestaurantVerificationResult =
  | { status: "CONFIRMED"; evidence: ConfirmedBookingProof }
  | { status: "ABSENT"; checkedAt: string }
  | { status: "INCONCLUSIVE"; evidence?: BookingProofBundle; checkedAt: string };

export type RestaurantPhase =
  | "UNDERSTANDING"
  | "OUT_OF_SCOPE"
  | "NEEDS_INPUT"
  | "SEARCHING"
  | "AWAITING_AUTHORIZATION"
  | "EXECUTING"
  | "VERIFYING"
  | "BOOKED_VERIFIED"
  | "PRESENT_RESULTS"
  | "NO_VERIFIED_RESULT"
  | "SELECTION_REQUIRED"
  | "OUTCOME_UNKNOWN"
  | "FAILED";

export interface VerifiedReservation {
  providerReference: string;
  restaurantId: string;
  dateTime: string;
  partySize: number;
}

export type RestaurantReplenishmentNotice = "NO_MORE_RESULTS" | "INCOMPLETE" | "STOPPED";

export interface RestaurantTaskState {
  alternativeAreaSearch?: { searched: string[]; automatic: boolean };
  schemaVersion: "25";
  phase: RestaurantPhase;
  intentDraft?: RestaurantIntentDraft;
  intent?: RestaurantSearchIntent;
  semanticConflict?: RestaurantSemanticConflict;
  candidates: RestaurantCandidate[];
  availability: Record<string, AvailabilityOffer[]>;
  availabilityChecks: Record<string, RestaurantAvailabilityCheck>;
  /** Bounded fact reads prevent retrying the same missing evidence without a new request. */
  factChecks?: Record<string, RestaurantCandidateFactCheck>;
  /** Provider capability state is durable within this task run; it is not the last arbitrary failure. */
  sourceReadState?: { googlePlacesSearchBudget: "AVAILABLE" | "EXHAUSTED" };
  /** Query-bound discovery continuation; it is invalidated with the authoritative intent. */
  searchContinuation?: RestaurantSearchContinuation;
  /** Durable state for a paused result-selection session, distinct from source investigation. */
  selectionSession?: {
    deliveredCandidateIds: string[];
    viewedCandidateIds: string[];
    shortlistCandidateIds: string[];
    /** User preference feedback; it is neither evidence nor an inferred constraint. */
    feedback?: string[];
    /** Records whether the last open-ended batch met its explicit result target. */
    resultBatchTarget?: { candidateCount: number; met: boolean };
  };
  /** An explicit request for another same-condition batch; it never changes intent. */
  pendingResultBatchTarget?: number;
  /** Ordered, currently committed cards of a bounded open-ended batch. Absent in historical events. */
  progressiveBatchCandidateIds?: string[];
  /** Committed cards that lost qualification during this batch, for later same-request deduplication. */
  progressiveRetiredCandidateIds?: string[];
  /** Code-opened first default-batch delivery reserve; never model or user supplied. */
  defaultBatchDeliveryWindow?: { openedAt: string; deadlineAt: string };
  /** System-opened reserve for truthful ending with no qualified candidate. */
  readEndWindow?: { openedAt: string; deadlineAt: string; reason: "MODEL_CALL" | "DELIVERY_TIME" };
  readEvidence: RestaurantReadEvidence[];
  searchRevision: number;
  replenishmentNotice?: RestaurantReplenishmentNotice;
  /** Increments only when the user changes authoritative semantics. */
  investigationRevision?: number;
  pageQuestion?: RestaurantPageQuestionState;
  selectedCandidateId?: string;
  selectedOfferId?: string;
  presentedResults?: { candidateIds: string[]; evidenceIds: string[]; presentedAt: string; conditionStates: Record<string, import("./condition-states.js").RestaurantConditionState[]> };
  /** Scoped normal read completion, never a claim that every restaurant is unavailable. */
  noVerifiedResult?: { termination: RestaurantReadTermination; endedAt: string; investigatedCandidateIds: string[]; unresolvedCandidateIds: string[]; remainingGaps: string[] };
  /** An explicit user refresh only rechecks previously displayed candidates. */
  refreshRequestedCandidateIds?: string[];
  /** A booking-card refresh keeps its original presentation while checking one outlet. */
  slotRefreshCandidateId?: string;
  /** Prior discoveries are rebound to the edit intent until the first new discovery response. */
  reusingVisitCandidates?: true;
  reusingVisitPriorityCandidateIds?: string[];
  reusingVisitCandidateOrder?: string[];
  /** Previous source failures inform EDIT ordering and path hints only. */
  reusingVisitFailedBookingSources?: Record<string, Array<"TABELOG" | "TABLECHECK">>;
  /** An explicit recommendation refresh only re-reads facts for displayed candidates. */
  factRefreshRequestedCandidateIds?: string[];
  pendingUserQuestion?: { question: string; relatedFields?: string[] };
  proposal?: ActionProposal;
  authorization?: Authorization;
  activeAttemptId?: string;
  lastExecutionResult?: ExecutionResult;
  evidence?: BookingProofBundle;
  reservation?: VerifiedReservation;
  failure?: { code: RestaurantFailureCode; message: string };
}

export type RestaurantOutcome =
  | { status: "BOOKED_VERIFIED"; reservation: VerifiedReservation }
  | { status: "PRESENT_RESULTS"; candidateIds: string[]; evidenceIds: string[] }
  | { status: "NO_VERIFIED_RESULT"; investigatedCandidateIds: string[]; unresolvedCandidateIds: string[]; remainingGaps: string[] }
  | { status: "OUTCOME_UNKNOWN"; attemptId: string }
  | { status: "FAILED"; reason: string };

export interface RestaurantIntentPatch {
  schemaVersion: "3";
  target?: RestaurantTarget | null;
  date?: string | null;
  timeWindow?: { earliest: string; latest: string } | null;
  permittedAlternativeTimeWindow?: { earliest: string; latest: string } | null;
  temporalResolution?: RestaurantTemporalResolution | null;
  partySize?: number | null;
  partySizeSource?: RestaurantPartySizeSource | null;
  area?: RestaurantIntentArea | null;
  budgetPerPerson?: { max: number; currency: "JPY" } | null;
  addCriteria?: RestaurantCriterion[];
  replaceCriteria?: RestaurantCriterion[];
  removeCriteria?: RestaurantCriterion[];
}

export interface RestaurantSemanticConflict {
  code: "CONTRADICTORY_PROPOSAL" | "UNSUPPORTED_SEMANTIC_EXPRESSION";
  affectedFields: string[];
  message: string;
}

/** Ending authority is distinct from system failure classification. */
export interface RestaurantReadTermination {
  type: RestaurantAgentLoopTermination | "END_READ";
  reasonCode: RestaurantFailureCode | "AGENT_END_READ";
  isSystemReason: boolean;
  initiator: "SYSTEM" | "AGENT";
}

export type RestaurantAgentLoopTermination = "TIMEOUT" | "STEP_LIMIT" | "REJECTION_LIMIT" | "EXECUTION_FAILURE" | "NO_PROGRESS" | "CANCELLED";

/** Historical semantic-evaluation annotation. It is not an Agent action or a runtime Decision. */
export type RestaurantSemanticExpectedDecision =
  | { type: "ASK_USER"; missingRequiredFields: RestaurantBlockingField[] }
  | { type: "SEARCH" };

export type RestaurantEvent =
  | (DomainEvent & { type: "OUT_OF_SCOPE_REQUEST_REJECTED"; reason: import("./restaurant-scope.js").RestaurantScopeReason })
  | (DomainEvent & { type: "PAGE_QUESTION_REQUESTED"; question: RestaurantPageQuestionState })
  | (DomainEvent & { type: "PAGE_QUESTION_COMPLETED"; requestId: string; readRunId: string; result: RestaurantPageAnswer })
  | (DomainEvent & {
      type: "SEMANTIC_PROPOSAL_COMPILED";
      patch: RestaurantIntentPatch;
      /** Current semantic edits may rebind a code-validated static candidate pool. */
      allowVisitReuse?: true;
      /** Code-admitted user choice request; never raw semantic goalBasis or booking authority. */
      userBookingSelection?: { candidateId?: string };
      /** Links party-size diagnostic provenance to the persisted user message, never to provider evidence. */
      partySizeSourceMessageRequestId?: string;
      /** Records whether the bounded supplementary resolver ran; never stores raw user text. */
      partySizeSupplement?: { status: "RESOLVED" | "UNKNOWN" | "INVALID_MODEL_OUTPUT" | "MODEL_FAILURE" | "INPUT_INVALID"; invocationCount: number; responseAttemptCount: number };
    })
  | (DomainEvent & { type: "FAILED_READ_RETRY_REQUESTED" })
  | (DomainEvent & { type: "ALTERNATIVE_AREA_SEARCH_STARTED"; area: string; automatic: boolean })
  /** Eval-only trusted context, never a user device-location substitute or product default. */
  | (DomainEvent & { type: "EVALUATION_LOCATION_BOUND"; coordinates: RestaurantAreaCoordinates & { source: "EVALUATION"; radiusMeters?: number } })
  | (DomainEvent & { type: "SEMANTIC_CONFLICT_RECORDED"; conflict: RestaurantSemanticConflict })
  /** The user message reached the semantic boundary, but no safe proposal was produced. */
  | (DomainEvent & {
      type: "SEMANTIC_INTERPRETATION_FAILED";
      status: "INPUT_INVALID" | "INVALID_MODEL_OUTPUT" | "MODEL_FAILURE";
      reason: string;
    })
  | (DomainEvent & { type: "AGENT_ASKED_USER"; question: string; relatedFields?: string[] })
  | (DomainEvent & { type: "AGENT_DECISION_FAILED"; code: RestaurantFailureCode; reason: string })
  | (DomainEvent & { type: "AGENT_EXECUTION_FAILED"; code: RestaurantFailureCode; reason: string })
  | (DomainEvent & { type: "AGENT_LOOP_TERMINATED"; termination: RestaurantAgentLoopTermination; reason: string; reasonCode?: RestaurantFailureCode })
  | (DomainEvent & { type: "DEFAULT_BATCH_DELIVERY_WINDOW_OPENED"; deadlineAt: string })
  | (DomainEvent & {
      type: "SEARCH_COMPLETED";
      progressiveBatch?: true;
      request: RestaurantSearchRequest;
      candidates: RestaurantCandidate[];
      evidence: RestaurantReadEvidence[];
      metadata: RestaurantReadExecutionMetadata;
      continuation?: RestaurantSearchContinuation;
    })
  /** Also records an explicit user-requested next batch from already grounded pool entries. */
  | (DomainEvent & { type: "RESULTS_PRESENTED"; candidateIds: string[]; evidenceIds: string[] })
  /** Reopens only a paused same-condition selection session for bounded, read-only replenishment. */
  | (DomainEvent & { type: "NEXT_BATCH_REPLENISHMENT_REQUESTED"; targetCandidateCount: number; progressiveBatch?: true })
  /** Explicit local browsing is state-only: it must not trigger a model or source read. */
  | (DomainEvent & { type: "RESULT_VIEWED"; candidateId: string })
  /** User-managed local shortlist; it is never a booking selection or authorization. */
  | (DomainEvent & { type: "SHORTLIST_UPDATED"; candidateId: string; shortlisted: boolean })
  /** Local selection feedback is retained verbatim and may guide a later Agent decision. */
  | (DomainEvent & { type: "SELECTION_FEEDBACK_RECORDED"; feedback: string })
  | (DomainEvent & { type: "READ_END_WINDOW_OPENED"; deadlineAt: string; reason: "MODEL_CALL" | "DELIVERY_TIME" })
  | (DomainEvent & { type: "READ_ENDED_NO_VERIFIED_RESULT"; investigatedCandidateIds: string[]; unresolvedCandidateIds: string[]; remainingGaps: string[] })
  | (DomainEvent & { type: "AVAILABILITY_REFRESH_REQUESTED"; candidateIds: string[]; targeted?: true })
  | (DomainEvent & { type: "CANDIDATE_FACTS_REFRESH_REQUESTED"; candidateIds: string[] })
  | (DomainEvent & { type: "SEARCH_FAILED"; reason: string; code?: RestaurantFailureCode })
  | (DomainEvent & { type: "AVAILABILITY_FAILED"; reason: string })
  | (DomainEvent & {
      type: "AVAILABILITY_CHECKED";
      progressiveBatch?: true;
      request: RestaurantAvailabilityRequest;
      offers: AvailabilityOffer[];
      availabilityChecks: Record<string, RestaurantAvailabilityCheck>;
      evidence: RestaurantReadEvidence[];
      metadata: RestaurantReadExecutionMetadata;
      candidateFactUpdates?: RestaurantCandidateFactUpdate[];
    })
  | (DomainEvent & {
      type: "CANDIDATE_FACTS_CHECKED";
      progressiveBatch?: true;
      request: RestaurantCandidateFactRequest;
      evidence: RestaurantReadEvidence[];
      factChecks: Record<string, RestaurantCandidateFactCheck>;
      metadata: RestaurantReadExecutionMetadata;
    })
  | (DomainEvent & { type: "CANDIDATE_SELECTED"; candidateId: string; offerId?: string })
  | (DomainEvent & { type: "BOOKING_PROPOSED"; candidateId: string; offerId: string })
  | (DomainEvent & { type: "AUTHORIZE"; authorization: Authorization })
  | (DomainEvent & { type: "POLICY_APPROVED" })
  | (DomainEvent & { type: "POLICY_DENIED"; code: PolicyDenialCode })
  | (DomainEvent & { type: "COMMIT_SUCCEEDED"; result: ExecutionResult & { status: "SUBMITTED" } })
  | (DomainEvent & {
      type: "COMMIT_FAILED";
      result: ExecutionResult & { status: "FAILED_BEFORE_SIDE_EFFECT" };
    })
  | (DomainEvent & {
      type: "COMMIT_UNCERTAIN";
      result: ExecutionResult & { status: "SIDE_EFFECT_UNCERTAIN" };
    })
  | (DomainEvent & { type: "BOOKING_VERIFIED"; evidence: ConfirmedBookingProof })
  | (DomainEvent & { type: "BOOKING_ABSENT"; checkedAt: string })
  | (DomainEvent & { type: "VERIFICATION_INCONCLUSIVE"; evidence?: BookingProofBundle });

export type RestaurantCommand =
  | (DomainCommand & {
      type: "EVALUATE_BOOKING_POLICY";
      proposal: ActionProposal;
      authorization: Authorization;
      offerExpiresAt: string;
    })
  | (DomainCommand & {
      type: "COMMIT_BOOKING";
      attemptId: string;
      proposal: ActionProposal;
      authorization: Authorization;
      selection: RestaurantBookingSelection;
    })
  | (DomainCommand & {
      type: "VERIFY_BOOKING";
      attemptId: string;
      selection: RestaurantBookingSelection;
      executionResult: ExecutionResult;
    });
