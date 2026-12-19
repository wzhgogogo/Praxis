import { assessRestaurantConditions, priceCondition, requestedMeal, unverifiedSafetyEvidence } from "./condition-states.js";
import { restaurantAvailabilityRequestFingerprint, type RestaurantTaskState } from "./contracts.js";
import { completeRestaurantIntent, completeRestaurantSearchIntent } from "./intent-state.js";
import { discoveryCategoryLeads, discoveryCategoryMatches, observedCandidateAvailabilityPath, restaurantCategoryKey } from "./candidate-read-observations.js";
import { isDisplayFresh } from "./availability-freshness.js";
import {namedOutletCandidateResolved,namedOutletCandidateCanInvestigate,namedOutletIdentityPrefix} from "./named-outlet-resolution.js";
import type { RestaurantPageQuestionState } from "./page-question.js";

/** Per-batch, shared by the action validator and the actual source switch. */
export function weakNameResolutionWindow(state: Readonly<RestaurantTaskState>, now: string) {
  const continuation = state.searchContinuation;
  const batch = continuation?.currentDiscoveryBatch;
  const plan = continuation?.discoveryPlan;
  const target = state.intentDraft?.target;
  if (!plan || !batch || automaticAreaBatchRead(state) || batch.sourceId !== "google-places" || continuation.exhausted
    || target?.goal !== "AVAILABILITY" || target.selectionScope !== "OPEN_ENDED"
    || state.refreshRequestedCandidateIds?.length || state.factRefreshRequestedCandidateIds?.length) return undefined;
  const nextSourceIndex = plan.entries.findIndex((entry, index) => index >= plan.cursor && entry.sourceId !== batch.sourceId);
  if (nextSourceIndex < 0 || state.sourceReadState?.googlePlacesSearchBudget === "EXHAUSTED") return undefined;
  const delivered = new Set(restaurantPendingBatchExcludedCandidateIds(state));
  const topics = [target.topic ?? target.query, ...(state.intentDraft?.criteria ?? [])
    .filter(item => item.polarity === "POSITIVE").map(item => item.text)]
    .filter(topic => !/^restaurants?$/.test(restaurantCategoryKey(topic)));
  const weakIds = batch.candidateIds.filter(id => {
    if (delivered.has(id)) return false;
    const candidate = state.candidates.find(item => item.restaurant.id === id);
    if (!candidate || !candidate.restaurant.sourceIds.googlePlaces || candidate.executionConfidence === "HIGH") return false;
    const observations = state.readEvidence.filter(e => e.candidateId === id && e.kind === "DISCOVERY" && Date.parse(e.observedAt) <= Date.parse(now));
    const leads = discoveryCategoryLeads(observations);
    return (state.availabilityChecks[id]?.nameResolutionAttempted === true
      || observedCandidateAvailabilityPath(state.readEvidence, id, now) !== "DIRECT_SOURCE_PAGE")
      && !observations.some(e => e.claims.discoveryScopeStatus === "OBSERVED")
      && !topics.some(topic => discoveryCategoryMatches(leads, topic));
  });
  const used = weakIds.filter(id => state.availabilityChecks[id]?.nameResolutionAttempted).length;
  return { weakIds, nextSourceIndex, remaining: Math.max(0, 2 - used) };
}

function deferredCurrentBatchNames(state: Readonly<RestaurantTaskState>, now: string): string[] {
  const window = weakNameResolutionWindow(state, now);
  return window?.remaining === 0 ? window.weakIds.filter(id => !state.availabilityChecks[id]) : [];
}

/**
 * A pure, Domain-owned view of what the current read evidence proves and
 * which bounded reads are still eligible.  It deliberately does not choose an
 * Agent action, call a source, or mutate State.
 */
export interface RestaurantPresentationReadiness {
  candidateId: string;
  eligible: boolean;
  missingReason?: string;
  recheckReason?: "DISPLAY_EVIDENCE_EXPIRED" | "USER_REQUESTED_REFRESH";
}

export interface RestaurantReadAssessment {
  presentation: RestaurantPresentationReadiness[];
  factInvestigableCandidateIds: string[];
  checkableCandidateIds: string[];
  investigationRecorded: boolean;
  canEndRead: boolean;
  endReadBlockReason?: string;
  endReadReason?: string;
  unresolvedCandidateIds: string[];
}

function normalized(value: string): string {
  return value.trim().toLocaleLowerCase("en-US").replace(/\s+/g, " ");
}

function stringClaim(evidence: RestaurantTaskState["readEvidence"][number], key: string): string | undefined {
  const value = evidence.claims[key];
  return typeof value === "string" ? value : undefined;
}

function stringListClaim(evidence: RestaurantTaskState["readEvidence"][number], key: string): string[] {
  const value = evidence.claims[key];
  return Array.isArray(value) && value.every((item) => typeof item === "string") ? value : [];
}

export function restaurantGoalRequiresAvailability(intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>>): boolean {
  return intent.target?.goal === "AVAILABILITY";
}

/** Shared current-source view for presentation and the bounded Agent summary. */
export function restaurantCurrentFactEvidence(state: Readonly<RestaurantTaskState>, candidateId: string): RestaurantTaskState["readEvidence"] {
  const candidateEvidence = state.readEvidence.filter(evidence => evidence.candidateId === candidateId);
  const check = state.factChecks?.[candidateId];
  const superseded = new Set(check?.supersededEvidenceIds ?? []);
  const sources = new Set(check?.sourceAttempts?.map(attempt => attempt.source)
    ?? (check?.sourceProvider ? [check.sourceProvider] : (check?.evidenceIds ?? []).flatMap(id => {
      const evidence = candidateEvidence.find(item => item.evidenceId === id);
      return evidence?.kind === "RESTAURANT_FACT" && evidence.provider !== "MODEL_JUDGMENT" ? [evidence.provider] : [];
    })));
  // CANDIDATE_FACTS_CHECKED records prior same-source facts in the reducer's
  // cumulative superseded set, in event order (including UNKNOWN reads).
  // A later availability event references its own facts without altering that
  // set. Use those causal records, not wall-clock ordering: equal timestamps
  // cannot discard later facts or revive explicitly superseded earlier ones.
  const availabilityFactIds = new Set(state.availabilityChecks[candidateId]?.evidenceIds ?? []);
  const facts = candidateEvidence.filter(evidence => evidence.kind === "RESTAURANT_FACT" && !superseded.has(evidence.evidenceId)
    && (!check || (evidence.provider !== "MODEL_JUDGMENT" && sources.size > 0 && !sources.has(evidence.provider)) || check.evidenceIds.includes(evidence.evidenceId)
      || availabilityFactIds.has(evidence.evidenceId)));
  const hasIdentity = (fact: RestaurantTaskState["readEvidence"][number]) => candidateEvidence.some(entity => entity.kind === "ENTITY_MATCH"
    && entity.entityMatch?.confidence === "HIGH" && entity.provider === fact.provider && entity.sourceEntityId === fact.sourceEntityId);
  const rawFacts = facts.filter(fact => fact.provider !== "MODEL_JUDGMENT" && hasIdentity(fact));
  return facts.filter(fact => {
    if (fact.provider !== "MODEL_JUDGMENT") return rawFacts.includes(fact);
    const citations = stringListClaim(fact, "supportingEvidenceIds");
    return citations.length > 0 && citations.every(id => rawFacts.some(source => source.evidenceId === id));
  });
}

function scopeFor(evidence: RestaurantTaskState["readEvidence"][number]) {
  const field = stringClaim(evidence, "serviceScopeField");
  const group = stringClaim(evidence, "serviceScopeGroup");
  const value = stringClaim(evidence, "serviceScopeValue");
  return field && group && value ? { field, group, value } : undefined;
}

function recommendationFacts(intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>>, facts: RestaurantTaskState["readEvidence"]) {
  const meal = requestedMeal(intent.timeWindow);
  if (!meal) return facts;
  const matchesMeal = (fact: typeof facts[number]) => {
    const scope = scopeFor(fact);
    if (!scope) return true;
    const label = [scope.value, stringClaim(fact, "serviceScopeLabel")].join(" ").replaceAll("_", " ");
    const lunch = /\blunch\b|ランチ|昼食/iu.test(label);
    const dinner = /\bdinner\b|ディナー|夕食/iu.test(label);
    return lunch === dinner || (meal === "LUNCH" ? lunch : dinner);
  };
  const relevant = facts.filter(matchesMeal);
  const relevantIds = new Set(relevant.map(fact => fact.evidenceId));
  return relevant.filter(fact => fact.provider !== "MODEL_JUDGMENT"
    || stringListClaim(fact, "supportingEvidenceIds").every(id => relevantIds.has(id)));
}

function hardCriterionConflict(intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>>,
  facts: readonly RestaurantTaskState["readEvidence"][number][],
  applicableFacts: readonly RestaurantTaskState["readEvidence"][number][] = []) {
  return intent.criteria.find(criterion => criterion.strength === "HARD" && facts.some(evidence =>
    (criterion.polarity === "NEGATIVE" || !scopeFor(evidence) || applicableFacts.includes(evidence)) &&
    stringListClaim(evidence, criterion.polarity === "NEGATIVE" ? "violatedNegativeCriteria" : "violatedHardCriteria")
      .some(value => normalized(value) === normalized(criterion.text))));
}

function hasCurrentHardConflict(state: Readonly<RestaurantTaskState>, candidateId: string, intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>>): boolean {
  const facts = restaurantCurrentFactEvidence(state, candidateId);
  if (restaurantGoalRequiresAvailability(intent)) return hardCriterionConflict(intent, facts) !== undefined;
  const relevant = recommendationFacts(intent, facts);
  return hardCriterionConflict(intent, relevant, relevant) !== undefined;
}

function presentationEvidenceIds(
  state: Readonly<RestaurantTaskState>,
  candidateId: string,
  intent: NonNullable<ReturnType<typeof completeRestaurantSearchIntent>>,
  now: string,
): { valid: true; evidenceIds: string[] } | { valid: false; reason: string } {
  if(!namedOutletCandidateResolved(state,candidateId))return {valid:false,reason:"The requested outlet name is not uniquely resolved; ask the user which branch or area they mean"};
  const candidateEvidence = state.readEvidence.filter((evidence) => evidence.candidateId === candidateId);
  const immediate = state.intentDraft?.temporalResolution?.immediateAvailability;
  if (immediate && new Date(now).valueOf() > new Date(immediate.validUntil).valueOf()) {
    return { valid: false, reason: "The immediate availability observation has expired and cannot be presented" };
  }
  const entities = candidateEvidence.filter((evidence) => evidence.kind === "ENTITY_MATCH" && evidence.entityMatch?.confidence === "HIGH");
  const groundedCurrentFacts = restaurantCurrentFactEvidence(state, candidateId);
  const identityFor = (evidence: RestaurantTaskState["readEvidence"][number]) =>
    entities.find((entity) => entity.provider === evidence.provider && entity.sourceEntityId === evidence.sourceEntityId);
  const sourceFactsFor = (evidence: RestaurantTaskState["readEvidence"][number]) => evidence.provider === "MODEL_JUDGMENT"
    ? stringListClaim(evidence, "supportingEvidenceIds").map(id => groundedCurrentFacts.find(item => item.evidenceId === id)!)
    : [evidence];
  const scopeMatchesOffer = (evidence: RestaurantTaskState["readEvidence"][number], offer: NonNullable<RestaurantTaskState["availability"][string]>[number]) => {
    const scope = scopeFor(evidence);
    // Inventory for a selected public service category is narrower than an
    // outlet-wide claim.  A menu fact without source evidence tying it to the
    // selected category cannot qualify that category's offer.  Venue-wide
    // negative conflicts are checked separately below and remain applicable.
    if (!offer.serviceScope) return scope === undefined;
    return scope !== undefined
      && offer.serviceScope.field === scope.field && offer.serviceScope.group === scope.group && offer.serviceScope.value === scope.value;
  };
  const area = candidateEvidence.find((evidence) =>
    evidence.kind === "DISCOVERY" && (intent.area
      ? evidence.claims.areaMatch === true && normalized(stringClaim(evidence, "areaQuery") ?? "") === normalized(intent.area.query)
      : namedOutletCandidateResolved(state,candidateId)&&evidence.claims.locationBasis==="NAMED_OUTLET_RESOLUTION"),
  );
  if (!area) return { valid: false, reason: `Candidate ${candidateId} has no evidence that it satisfies ${intent.area?.query??"the uniquely named outlet"}` };
  const currentBookingIntent = completeRestaurantIntent(state.intentDraft);
  const currentNoSlot = !restaurantGoalRequiresAvailability(intent) && currentBookingIntent && state.availabilityChecks[candidateId]?.status === "UNAVAILABLE" &&
    state.availabilityChecks[candidateId]?.requestFingerprint === restaurantAvailabilityRequestFingerprint(currentBookingIntent);
  if (currentNoSlot) return { valid: false, reason: `Candidate ${candidateId} has an explicit no-matching-slot observation for the current request` };
  const verifyHardCriteria = (facts: RestaurantTaskState["readEvidence"], conflictFacts = facts) => {
    // A verified outlet-level conflict cannot be erased by selecting a slot
    // on a narrower public service range.
    const conflict = hardCriterionConflict(intent, conflictFacts, facts);
    if (conflict) return conflict.polarity === "NEGATIVE"
      ? `Candidate ${candidateId} violates negative criterion ${conflict.text}`
      : `Candidate ${candidateId} violates HARD criterion ${conflict.text}`;
    for (const criterion of assessRestaurantConditions(intent, facts, now).filter(item => item.strength === "HARD")) {
      if (criterion.requiresRestaurantConfirmation) continue;
      if (criterion.polarity === "POSITIVE") {
        if (criterion.status === "MET") continue;
        return priceCondition(criterion.text, intent.budgetPerPerson)
          ? `Candidate ${candidateId} lacks source-supported HARD price condition ${criterion.text}`
          : `Candidate ${candidateId} has no evidence for HARD criterion ${criterion.text}`;
      }
      if (!restaurantGoalRequiresAvailability(intent) && criterion.status === "NOT_MET") return `Candidate ${candidateId} violates negative criterion ${criterion.text}`;
      const supported = facts.some(evidence =>
        stringListClaim(evidence, "verifiedNegativeCriteria").some(value => normalized(value) === normalized(criterion.text)));
      if (supported) continue;
      // A category UNKNOWN may establish that no violation was found, but
      // cannot confirm the exclusion or relax another type of requirement.
      const categoryUnknown = facts.some(evidence => evidence.provider === "MODEL_JUDGMENT"
        && stringListClaim(evidence, "supportingEvidenceIds").length > 0
        && stringListClaim(evidence, "supportingEvidenceIds").every(id => facts.some(source =>
          source.provider !== "MODEL_JUDGMENT" && source.evidenceId === id && stringListClaim(source, "restaurantTypeFacts").some(value => value.trim().length > 0)))
        && stringListClaim(evidence, "categoryUnknownNegativeCriteria").some(value => normalized(value) === normalized(criterion.text)));
      if (!categoryUnknown) return `Candidate ${candidateId} has no source fact supporting negative criterion ${criterion.text}`;
    }
    return undefined;
  };
  if (!restaurantGoalRequiresAvailability(intent)) {
    const relevantFacts = recommendationFacts(intent, groundedCurrentFacts);
    const hardFailure = verifyHardCriteria(relevantFacts);
    if (hardFailure) return { valid: false, reason: hardFailure };
    const openingHours = intent.date && intent.timeWindow
      ? relevantFacts.find((evidence) => evidence.claims.openingHoursMatch === true)
      : undefined;
    if (intent.date && intent.timeWindow && !openingHours) return { valid: false, reason: `Candidate ${candidateId} has no opening-hours evidence for the requested visit window` };
    const identityEvidenceIds = relevantFacts.flatMap((fact) => sourceFactsFor(fact)
      .map((source) => identityFor(source)?.evidenceId)
      .filter((evidenceId): evidenceId is string => Boolean(evidenceId)));
    if (!identityEvidenceIds.length) return { valid: false, reason: `Candidate ${candidateId} has no HIGH outlet identity evidence associated with its current facts` };
    return { valid: true, evidenceIds: [...new Set([area.evidenceId, ...identityEvidenceIds, ...relevantFacts.map((evidence) => evidence.evidenceId), ...relevantFacts.flatMap((fact) => sourceFactsFor(fact).map((source) => source.evidenceId))])] };
  }
  const bookingIntent = completeRestaurantIntent(state.intentDraft);
  if (!bookingIntent) return { valid: false, reason: "Availability requested but party size is missing" };
  const permittedWindow = bookingIntent.permittedAlternativeTimeWindow ?? bookingIntent.timeWindow;
  const offer = state.availability[candidateId]?.find((item) =>
    (!bookingIntent.target?.onlineBookingRequired || item.verifiedOnlineHandoff === true)
      && (!immediate || Date.parse(item.dateTime) >= Date.parse(now)) && isDisplayFresh(item.displayExpiresAt, now) && item.partySize === bookingIntent.partySize && item.dateTime.slice(0, 10) === bookingIntent.date &&
    item.dateTime.slice(11, 16) >= permittedWindow.earliest && item.dateTime.slice(11, 16) <= permittedWindow.latest,
  );
  const availability = candidateEvidence.find((evidence) => evidence.kind === "AVAILABILITY" && isDisplayFresh(evidence.displayExpiresAt, now) &&
    stringClaim(evidence, "date") === bookingIntent.date && evidence.claims.partySize === bookingIntent.partySize && offer !== undefined &&
    stringListClaim(evidence, "visibleSlots").includes(offer.dateTime.slice(11, 16)) && scopeMatchesOffer(evidence, offer));
  if (!offer || state.availabilityChecks[candidateId]?.status !== "AVAILABLE" || !availability) return { valid: false, reason: `Candidate ${candidateId} lacks fresh evidenced availability for the authoritative request` };
  const applicableFacts = groundedCurrentFacts.filter((fact) => scopeMatchesOffer(fact, offer)
    && (fact.provider !== "MODEL_JUDGMENT" || sourceFactsFor(fact).every((source) => scopeMatchesOffer(source, offer))));
  const hardFailure = verifyHardCriteria(applicableFacts, groundedCurrentFacts);
  if (hardFailure) return { valid: false, reason: hardFailure };
  const entity = entities.find((item) => item.provider === availability.provider && item.sourceEntityId === availability.sourceEntityId);
  if (!entity) return { valid: false, reason: `Candidate ${candidateId} has no HIGH outlet identity evidence associated with its availability source` };
  const factIdentityIds = applicableFacts.flatMap(fact => sourceFactsFor(fact).map(source => identityFor(source)!.evidenceId));
  // An availability read can include its own contemporaneous fact evidence.
  // If a later fact read from the same source supersedes one of those facts,
  // the presentation must retain the availability/identity evidence but not
  // revive the obsolete fact merely because it was named by the earlier
  // availability check.
  const currentFactIds = new Set(applicableFacts.map((evidence) => evidence.evidenceId));
  const checkEvidenceIds = state.availabilityChecks[candidateId].evidenceIds.filter((id) => {
    const evidence = candidateEvidence.find((item) => item.evidenceId === id);
    return evidence !== undefined && (evidence.kind !== "RESTAURANT_FACT" || currentFactIds.has(id));
  });
  return { valid: true, evidenceIds: [...new Set([entity.evidenceId, area.evidenceId, availability.evidenceId, ...checkEvidenceIds, ...factIdentityIds, ...applicableFacts.map((evidence) => evidence.evidenceId)])] };
}

export function restaurantPresentationEvidenceIds(state: Readonly<RestaurantTaskState>, candidateId: string, now: string): string[] | undefined {
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  if (!intent) return undefined;
  const result = presentationEvidenceIds(state, candidateId, intent, now);
  return result.valid ? result.evidenceIds : undefined;
}

/** Code-owned impossibility: it cannot be cured by visiting another source. */
export function immediateRequestWindowExpired(state: Readonly<RestaurantTaskState>, now: string): boolean {
  const until = state.intentDraft?.temporalResolution?.immediateAvailability?.validUntil;
  return until !== undefined && Number.isFinite(Date.parse(now)) && Date.parse(now) > Date.parse(until);
}

/** Only current identity-grounded public page observations can support a closed-window stop. */
export function immediateSourcesClosed(state: Readonly<RestaurantTaskState>): boolean {
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  if (!state.intentDraft?.temporalResolution?.immediateAvailability || !intent?.date || !intent.timeWindow) return false;
  if (Object.values(state.availabilityChecks).some(check => check.status === "AVAILABLE")) return false;
  const checked = state.candidates.filter(candidate => state.factChecks?.[candidate.restaurant.id] || state.availabilityChecks[candidate.restaurant.id]);
  return checked.length >= 3 && checked.every(candidate => {
    const pages = restaurantCurrentFactEvidence(state, candidate.restaurant.id).filter(fact => fact.claims.observationKind === "PUBLIC_PAGE");
    const checkedIds = new Set(state.factChecks?.[candidate.restaurant.id]?.evidenceIds ?? []);
    const sourcePages = state.readEvidence.filter(item => item.candidateId === candidate.restaurant.id && item.kind === "ENTITY_MATCH"
      && item.claims.observationKind === "PUBLIC_PAGE" && item.sourceUrl && checkedIds.has(item.evidenceId));
    return pages.length > 0 && sourcePages.every(source => pages.some(fact => fact.sourceUrl === source.sourceUrl)) && pages.every(fact => {
      const window = stringListClaim(fact, "openingHoursRequestedWindow");
      return fact.claims.openingHoursNoWindow === true && fact.claims.openingHoursDate === intent.date
        && window[0] === intent.timeWindow!.earliest && window[1] === intent.timeWindow!.latest;
    });
  });
}

export function restaurantPendingBatchExcludedCandidateIds(state: Readonly<RestaurantTaskState>): string[] {
  if (state.pendingResultBatchTarget === undefined) return [];
  return [...new Set([
    ...(state.selectionSession?.deliveredCandidateIds ?? []),
    ...(state.noVerifiedResult?.investigatedCandidateIds ?? []),
  ])];
}

function checkedUnavailableForRequest(
  state: Readonly<RestaurantTaskState>,
  candidateId: string,
  bookingIntent: ReturnType<typeof completeRestaurantIntent>,
  recheckReason?: RestaurantPresentationReadiness["recheckReason"],
): boolean {
  const check = state.availabilityChecks[candidateId];
  return Boolean(bookingIntent && restaurantGoalRequiresAvailability(bookingIntent)
    && (check?.status === "UNAVAILABLE" || check?.status === "UNKNOWN")
    && check.requestFingerprint === restaurantAvailabilityRequestFingerprint(bookingIntent)
    && !recheckReason && !state.refreshRequestedCandidateIds?.includes(candidateId)
    && !state.factRefreshRequestedCandidateIds?.includes(candidateId));
}

export function assessRestaurantRead(state: Readonly<RestaurantTaskState>, now: string): RestaurantReadAssessment {
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  if (!intent) return { presentation: [], factInvestigableCandidateIds: [], checkableCandidateIds: [], investigationRecorded: false, canEndRead: false, endReadBlockReason: "The current request is incomplete", unresolvedCandidateIds: [] };
  const searchRecorded = state.searchContinuation !== undefined || state.investigationRevision === undefined && state.searchRevision > 0;
  const investigationRecorded = searchRecorded || Object.keys(state.factChecks ?? {}).length > 0
    || Object.keys(state.availabilityChecks).length > 0;
  const factRefreshTargets = state.factRefreshRequestedCandidateIds ?? [];
  const presentation = state.candidates.map((candidate) => {
    const candidateId = candidate.restaurant.id;
    const userRequestedRefresh = state.refreshRequestedCandidateIds?.includes(candidateId) ?? false;
    if (userRequestedRefresh) return { candidateId, eligible: false, missingReason: "A user-requested read-only refresh is pending", recheckReason: "USER_REQUESTED_REFRESH" as const };
    if (factRefreshTargets.includes(candidateId)) return { candidateId, eligible: false, missingReason: "A user-requested fact refresh is pending" };
    const evidence = presentationEvidenceIds(state, candidateId, intent, now);
    if (evidence.valid) return { candidateId, eligible: true };
    const check = state.availabilityChecks[candidateId];
    const hasExpiredDisplayEvidence = check?.status === "AVAILABLE" && !isDisplayFresh(check.displayExpiresAt, now);
    return { candidateId, eligible: false, missingReason: evidence.reason, ...(hasExpiredDisplayEvidence ? { recheckReason: "DISPLAY_EVIDENCE_EXPIRED" as const } : {}) };
  });
  if(!factRefreshTargets.length&&state.candidates.length&&!state.candidates.some(c=>namedOutletCandidateResolved(state,c.restaurant.id))){
    const possible=state.candidates.filter(c=>namedOutletCandidateCanInvestigate(state,c.restaurant.id)).map(c=>c.restaurant.id);
    const identityOnly=namedOutletIdentityPrefix(state).length>0;
    return {presentation,
      factInvestigableCandidateIds:identityOnly||!completeRestaurantIntent(state.intentDraft)?possible.filter(id=>!state.factChecks?.[id]):[],
      checkableCandidateIds:!identityOnly&&completeRestaurantIntent(state.intentDraft)?possible.filter(id=>!state.availabilityChecks[id]):[],
      investigationRecorded,canEndRead:false,
      endReadBlockReason:"The named outlet is not confirmed. The first three possible outlets may be read for identity only; finish that scope before accepting exactly one bound source full name. Otherwise ask which branch the user means. No early selection or presentation is allowed.",
      unresolvedCandidateIds:state.candidates.map(c=>c.restaurant.id)};
  }
  if (immediateRequestWindowExpired(state, now)) {
    const internalFailure = state.failure && /^(AGENT_|SEMANTIC_|BROWSER_RUNTIME|BROWSER_TIMEOUT)/.test(state.failure.code);
    return { presentation, factInvestigableCandidateIds: [], checkableCandidateIds: [],
      investigationRecorded,
      canEndRead: !internalFailure,
      ...(internalFailure ? { endReadBlockReason: "An internal execution failure is recorded" }
        : { endReadReason: "IMMEDIATE_REQUEST_EXPIRED: The requested thirty-minute window has elapsed. Offer to search the nearest bookable time with a new user-approved window." }),
      unresolvedCandidateIds: state.candidates.map(candidate => candidate.restaurant.id) };
  }
  // A pending next batch is a continuation of the same request, not a reason
  // to reopen or count an already delivered restaurant again.
  const excludedFromPendingBatch = new Set(restaurantPendingBatchExcludedCandidateIds(state));
  const hardConflictedCandidates = new Set(state.candidates.filter((candidate) =>
    hasCurrentHardConflict(state, candidate.restaurant.id, intent)).map((candidate) => candidate.restaurant.id));
  const completeBookingIntent = completeRestaurantIntent(state.intentDraft);
  const deferredNames = new Set(deferredCurrentBatchNames(state, now));
  const factInvestigableCandidateIds = presentation.filter((item) => {
    if (deferredNames.has(item.candidateId)) return false;
    if (checkedUnavailableForRequest(state, item.candidateId, completeBookingIntent, item.recheckReason)) return false;
    if(!namedOutletCandidateResolved(state,item.candidateId))return false;
    if (excludedFromPendingBatch.has(item.candidateId)) return false;
    const refreshing = factRefreshTargets.includes(item.candidateId);
    if (hardConflictedCandidates.has(item.candidateId) && !refreshing) return false;
    if (factRefreshTargets.length && !refreshing) return false;
    if (!refreshing && state.factChecks?.[item.candidateId] !== undefined
      &&!(state.factChecks[item.candidateId]?.reasonCode==="NAMED_OUTLET_IDENTITY_ONLY"&&intent.criteria.some(c=>c.strength==="HARD"))) return false;
    const candidate = state.candidates.find((value) => value.restaurant.id === item.candidateId);
    return state.sourceReadState?.googlePlacesSearchBudget !== "EXHAUSTED"
      || Boolean(candidate?.restaurant.sourceIds.googleWebsiteUri)
      || Boolean(candidate?.restaurant.sourceIds.discoveryDetailUri);
  }).map((item) => item.candidateId);
  const singleRecommendation = intent.target?.goal === "RECOMMENDATION" && intent.target.requestedResultCount === 1;
  const checkableCandidateIds = !singleRecommendation && !factRefreshTargets.length && completeBookingIntent ? presentation.filter((item) =>
    !deferredNames.has(item.candidateId) && namedOutletCandidateResolved(state,item.candidateId)&&!excludedFromPendingBatch.has(item.candidateId) && !hardConflictedCandidates.has(item.candidateId)
      && (state.availabilityChecks[item.candidateId] === undefined || item.recheckReason !== undefined),
  ).map((item) => item.candidateId) : [];
  const relevantPresentation = presentation.filter((item) => !excludedFromPendingBatch.has(item.candidateId));
  const eligibleIds = relevantPresentation.filter(item => item.eligible).map(item => item.candidateId);
  const hasDeliverable = state.pendingResultBatchTarget === undefined ? eligibleIds.length > 0
    : distinctDiscoveryResultCandidateIds(state, eligibleIds, state.selectionSession?.deliveredCandidateIds ?? []).length > 0;
  const unresolvedCandidateIds = relevantPresentation.filter((item) => !item.eligible).map((item) => item.candidateId);
  const refreshPending = (state.refreshRequestedCandidateIds?.length ?? 0) > 0 || (state.factRefreshRequestedCandidateIds?.length ?? 0) > 0;
  const internalFailure = state.failure && /^(AGENT_|SEMANTIC_|BROWSER_RUNTIME|BROWSER_TIMEOUT)/.test(state.failure.code);
  const discoveryPlanPending = !automaticAreaBatchRead(state) && Boolean(state.searchContinuation?.discoveryPlan
    && !state.searchContinuation.exhausted
    && state.searchContinuation.discoveryPlan.cursor < state.searchContinuation.discoveryPlan.entries.length);
  const currentBatchPending = state.searchContinuation?.currentDiscoveryBatch
    ? currentDiscoveryBatchInvestigationBlockReason(state, now) : undefined;
  if (!refreshPending && !internalFailure && !hasDeliverable && immediateSourcesClosed(state)) return {
    presentation, factInvestigableCandidateIds: [], checkableCandidateIds: [], investigationRecorded,
    canEndRead: true, unresolvedCandidateIds,
    endReadReason: "IMMEDIATE_SOURCES_CLOSED: At least three checked outlets and every checked public page explicitly show closed today or no opening period in the original immediate window. This concerns checked sources only; unexamined outlets remain unknown. Offer to search the nearest bookable time with a new user-approved window.",
  };
  const endWindow = state.readEndWindow;
  const reserve = endWindow && Date.parse(now) >= Date.parse(endWindow.openedAt) && Date.parse(now) <= Date.parse(endWindow.deadlineAt);
  if (reserve && endWindow.reason === 'DELIVERY_TIME' && !internalFailure) return {
    presentation,factInvestigableCandidateIds:[],checkableCandidateIds:[],investigationRecorded,
    canEndRead:!hasDeliverable,unresolvedCandidateIds,
    endReadReason:'READ_TIME_RESERVE: This bounded read is ending to reserve time for an honest conclusion. Unread sources and incomplete candidates remain unknown; no claim that nearby restaurants have no seats is supported.',
  };
  if (reserve && !internalFailure && !hasDeliverable) return {
    presentation, factInvestigableCandidateIds: [], checkableCandidateIds: [], investigationRecorded,
    canEndRead: true, unresolvedCandidateIds,
    endReadReason: "MODEL_CALL_RESERVE: This bounded investigation is ending before its call budget is exhausted, with no qualified candidate. Checked candidates and their unknown reasons are listed separately; unread sources, candidates and evidence remain gaps. This does not establish that every restaurant has no seats.",
  };
  const resumableNameResolution = (state.searchContinuation?.deferredNameResolutionCandidateIds ?? [])
    .some(id => checkableCandidateIds.includes(id) || factInvestigableCandidateIds.includes(id));
  const canEndRead = !resumableNameResolution && investigationRecorded && !refreshPending && !internalFailure && !discoveryPlanPending
    && !currentBatchPending && !hasDeliverable;
  return { presentation, factInvestigableCandidateIds, checkableCandidateIds, investigationRecorded, canEndRead, ...(canEndRead ? {} : { endReadBlockReason: !investigationRecorded ? "No actual source investigation is recorded" : refreshPending ? "A user-requested refresh remains pending" : internalFailure ? "An internal execution failure is recorded" : discoveryPlanPending ? "A bounded discovery-plan source remains unread" : resumableNameResolution ? "Deferred outlet-name investigation remains available" : currentBatchPending ?? "A grounded result is available and must not be ignored" }), unresolvedCandidateIds };
}

function discoveryBatchInvestigationBlockReason(state: Readonly<RestaurantTaskState>, sourceId: string, now: string): string | undefined {
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  const bookingIntent = completeRestaurantIntent(state.intentDraft);
  const deferred = new Set(deferredCurrentBatchNames(state, now));
  const batch = state.candidates.filter((candidate) => candidate.restaurant.sourceIds.discoverySourceId === sourceId);
  for (const candidate of batch) {
    const candidateId = candidate.restaurant.id;
    if (deferred.has(candidateId) || checkedUnavailableForRequest(state, candidateId, bookingIntent)
      || (intent && hasCurrentHardConflict(state, candidateId, intent)
        && !state.factRefreshRequestedCandidateIds?.includes(candidateId))) continue;
    const facts = state.factChecks?.[candidateId];
    if (!facts) return `Discovery source ${sourceId} candidate ${candidateId} still needs its fact read before batch completion`;
    if (facts.status !== "COMPLETED" || !intent || !restaurantGoalRequiresAvailability(intent)) continue;
    const currentFacts = restaurantCurrentFactEvidence(state, candidateId);
    const positiveSupported = intent.criteria.filter((criterion) => criterion.polarity === "POSITIVE" && criterion.strength === "HARD")
      .every(criterion => currentFacts.some(evidence => stringListClaim(evidence, "verifiedHardCriteria")
        .some(value => normalized(value) === normalized(criterion.text))) || unverifiedSafetyEvidence(criterion.text, currentFacts).length > 0);
    if (positiveSupported && !state.availabilityChecks[candidateId]) {
      return `Discovery source ${sourceId} candidate ${candidateId} still needs its availability read before batch completion`;
    }
  }
  return undefined;
}

export function automaticAreaBatchRead(state: Readonly<RestaurantTaskState>): boolean {
  return state.alternativeAreaSearch?.automatic === true && state.searchContinuation !== undefined;
}

/** A manual continuation binds only a previously authorized, unsearched area. */
export function nextAuthorizedRestaurantArea(state: Readonly<RestaurantTaskState>): string | undefined {
  if (state.intentDraft?.target?.selectionScope !== "OPEN_ENDED" || state.presentedResults
    || state.selectionSession?.deliveredCandidateIds.length || state.refreshRequestedCandidateIds?.length
    || state.factRefreshRequestedCandidateIds?.length || state.slotRefreshCandidateId) return undefined;
  return state.intentDraft.area?.alternatives?.find(area => !state.alternativeAreaSearch?.searched.includes(area));
}

/** A later plan entry can start only after the observed current batch has been investigated. */
export function discoveryPlanSearchBlockReason(state: Readonly<RestaurantTaskState>, now: string): string | undefined {
  if (automaticAreaBatchRead(state)) return "The automatic alternative area is limited to one discovery batch";
  const target = state.intentDraft?.target;
  if (target?.goal === "RECOMMENDATION" && target.requestedResultCount === 1
    && restaurantPresentableCandidateIds(state, now).length > 0) return "The current batch has a qualified single recommendation";
  const currentBlock = currentDiscoveryBatchInvestigationBlockReason(state, now);
  if (currentBlock) return currentBlock;
  if (discoveryShortBatchDeliveryReady(state, now)) return "The investigated discovery batch has a grounded result to deliver";
  const plan = state.searchContinuation?.discoveryPlan;
  if (!plan || plan.cursor === 0 || state.searchContinuation?.exhausted) return undefined;
  const prior = plan.entries[plan.cursor - 1];
  if (!prior) return undefined;
  const pending = discoveryBatchInvestigationBlockReason(state, prior.sourceId, now);
  if (pending) return pending;
  const priorBatch = state.candidates.filter((candidate) => candidate.restaurant.sourceIds.discoverySourceId === prior.sourceId);
  const assessment = assessRestaurantRead(state, now);
  const delivered = state.selectionSession?.deliveredCandidateIds ?? [];
  const priorBatchEligible = distinctDiscoveryResultCandidateIds(state, assessment.presentation
    .filter(item => item.eligible && priorBatch.some(candidate => candidate.restaurant.id === item.candidateId))
    .map(item => item.candidateId), delivered);
  if (priorBatchEligible.length > 0 && state.intentDraft?.target?.requestedResultCount === undefined) {
    return "The investigated discovery batch has a grounded result to deliver";
  }
  return undefined;
}

function currentDiscoveryBatchInvestigationBlockReason(state: Readonly<RestaurantTaskState>, now: string): string | undefined {
  const currentBatch = state.searchContinuation?.currentDiscoveryBatch;
  // An exhausted source records an empty current batch. There is no admitted
  // candidate left to investigate, so it must not prevent source handoff or
  // an evidence-backed empty conclusion.
  if (!currentBatch || currentBatch.candidateIds.length === 0) return undefined;
  const batchIds = new Set(currentBatch.candidateIds);
  const deferred = new Set(deferredCurrentBatchNames(state, now));
  const candidates = state.candidates.filter((candidate) => batchIds.has(candidate.restaurant.id) && candidate.restaurant.sourceIds.discoverySourceId === currentBatch.sourceId);
  if (candidates.length !== currentBatch.candidateIds.length) return "The current discovery batch no longer has a complete candidate record";
  const intent = completeRestaurantSearchIntent(state.intentDraft);
  const bookingIntent = completeRestaurantIntent(state.intentDraft);
  for (const candidate of candidates) {
    const candidateId = candidate.restaurant.id;
    if (deferred.has(candidateId) || checkedUnavailableForRequest(state, candidateId, bookingIntent)
      || (intent && hasCurrentHardConflict(state, candidateId, intent)
        && !state.factRefreshRequestedCandidateIds?.includes(candidateId))) continue;
    const facts = state.factChecks?.[candidateId];
    if (!facts) return `Discovery source ${currentBatch.sourceId} candidate ${candidateId} still needs its fact read before current-batch delivery`;
    if (facts.status !== "COMPLETED" || !intent || !restaurantGoalRequiresAvailability(intent)) continue;
    const currentFacts = restaurantCurrentFactEvidence(state, candidateId);
    const positiveSupported = intent.criteria.filter((criterion) => criterion.polarity === "POSITIVE" && criterion.strength === "HARD")
      .every(criterion => currentFacts.some(evidence => stringListClaim(evidence, "verifiedHardCriteria")
        .some(value => normalized(value) === normalized(criterion.text))) || unverifiedSafetyEvidence(criterion.text, currentFacts).length > 0);
    if (positiveSupported && !state.availabilityChecks[candidateId]) {
      return `Discovery source ${currentBatch.sourceId} candidate ${candidateId} still needs its availability read before current-batch delivery`;
    }
  }
  return undefined;
}

/** For open-ended reads, a completed current batch may deliver a grounded short batch. */
export function discoveryShortBatchDeliveryReady(state: Readonly<RestaurantTaskState>, now: string): boolean {
  if (state.intentDraft?.target?.requestedResultCount !== undefined || state.intentDraft?.target?.selectionScope !== "OPEN_ENDED") return false;
  if (currentDiscoveryBatchInvestigationBlockReason(state, now) !== undefined) return false;
  const batchIds = new Set(state.searchContinuation?.currentDiscoveryBatch?.candidateIds ?? []);
  const eligible = assessRestaurantRead(state, now).presentation
    .filter(item => item.eligible && batchIds.has(item.candidateId)).map(item => item.candidateId);
  return distinctDiscoveryResultCandidateIds(state, eligible, state.selectionSession?.deliveredCandidateIds ?? []).length > 0;
}

/** Qualified, distinct candidates the current delivery may consider. */
export function restaurantPresentableCandidateIds(
  state: Readonly<RestaurantTaskState>,
  now: string,
  presentation = assessRestaurantRead(state, now).presentation,
): string[] {
  if (state.refreshRequestedCandidateIds?.length || state.factRefreshRequestedCandidateIds?.length) return [];
  const delivered = state.pendingResultBatchTarget === undefined ? [] : state.selectionSession?.deliveredCandidateIds ?? [];
  const eligible = presentation.filter(item => item.eligible).map(item => item.candidateId);
  if (state.progressiveBatchCandidateIds !== undefined && state.pendingResultBatchTarget !== undefined) {
    return restaurantProgressiveBatchCandidateIds(state, eligible);
  }
  return distinctDiscoveryResultCandidateIds(state, eligible, delivered);
}

/** The existing commitments have priority over newly qualified background candidates. */
export function restaurantProgressiveBatchCandidateIds(
  state: Readonly<RestaurantTaskState>, eligible: readonly string[],
): string[] {
  const committed = (state.progressiveBatchCandidateIds ?? []).filter(id => eligible.includes(id));
  const ordered = [...committed, ...state.candidates.map(candidate => candidate.restaurant.id)
    .filter(id => eligible.includes(id) && !committed.includes(id))];
  return distinctDiscoveryResultCandidateIds(state, ordered, state.selectionSession?.deliveredCandidateIds ?? [])
    .slice(0, state.pendingResultBatchTarget);
}

/** Keep independently evidenced source records separate while refusing to count an unresolved same outlet twice. */
export function distinctDiscoveryResultCandidateIds(
  state: Readonly<RestaurantTaskState>, candidateIds: readonly string[], priorCandidateIds: readonly string[] = [],
): string[] {
  const compact = (value: string) => value.normalize("NFKC").toLocaleLowerCase("en-US").replace(/[^\p{L}\p{N}]+/gu, "");
  const selected: string[] = [];
  for (const id of candidateIds) {
    if (priorCandidateIds.includes(id)) continue;
    const candidate = state.candidates.find((item) => item.restaurant.id === id)?.restaurant;
    if (!candidate) { selected.push(id); continue; }
    const source = candidate.sourceIds.discoverySourceId;
    const unresolvedSameOutlet = [...priorCandidateIds, ...selected].some((priorId) => {
      const prior = state.candidates.find((item) => item.restaurant.id === priorId)?.restaurant;
      if (!prior) return false;
      const priorSource = prior.sourceIds.discoverySourceId;
      if (!source || !priorSource || source === priorSource) return false;
      const name = compact(candidate.outletName); const priorName = compact(prior.outletName);
      const address = compact(candidate.address); const priorAddress = compact(prior.address);
      return (name.length > 0 && name === priorName) || (address.length > 0 && address === priorAddress);
    });
    if (!unresolvedSameOutlet) selected.push(id);
  }
  return selected;
}

/** Same current qualification/batch boundary used by stopped cards and page questions. */
export function restaurantReadyCandidateIds(state:Readonly<RestaurantTaskState>,now:string,qualified?:readonly string[]):string[]{
 if(state.phase==='NO_VERIFIED_RESULT')return [];
 const ids=qualified??state.candidates.filter(c=>restaurantPresentationEvidenceIds(state,c.restaurant.id,now)!==undefined).map(c=>c.restaurant.id);
 const target = state.intentDraft?.target;
 if (target?.goal === "RECOMMENDATION" && target.requestedResultCount === 1) {
   return (state.presentedResults?.candidateIds ?? []).filter(id => ids.includes(id));
 }
 if (state.phase === "PRESENT_RESULTS" && state.replenishmentNotice) {
   return (state.presentedResults?.candidateIds ?? []).filter(id => ids.includes(id));
 }
 if (state.progressiveBatchCandidateIds !== undefined && state.pendingResultBatchTarget !== undefined) {
   // Time may invalidate a commitment between observations. Only an accepted
   // source event can add another progressive card.
   return distinctDiscoveryResultCandidateIds(state, state.progressiveBatchCandidateIds.filter(id => ids.includes(id)),
     state.selectionSession?.deliveredCandidateIds ?? []);
 }
 return state.pendingResultBatchTarget===undefined?[...ids]:distinctDiscoveryResultCandidateIds(state,ids,state.selectionSession?.deliveredCandidateIds??[]);
}
export function canAskPageQuestion(state:Readonly<RestaurantTaskState>,candidateId:string,openableCandidateIds:readonly string[]):boolean{
 return state.phase==='PRESENT_RESULTS'?!!state.presentedResults?.candidateIds.includes(candidateId)
  :state.phase==='FAILED'&&state.failure?.code==='AGENT_LOOP_CANCELLED'&&openableCandidateIds.includes(candidateId);
}

/** Bind accepted question work to the current task run and investigation. */
export function restaurantInvestigationReadRunId(state: Readonly<RestaurantTaskState>, taskRunId: string): string {
  return taskRunId + ":investigation:" + String(state.investigationRevision ?? 0);
}

/** Inventory freshness gates admission. An accepted question has its own read scope and deadline. */
export function canSettlePageQuestion(
  state: Readonly<RestaurantTaskState>,
  question: Readonly<RestaurantPageQuestionState>,
  currentReadRunId: string,
): boolean {
  const pending = state.pageQuestion;
  return !!pending && !pending.result && !question.result
    && pending.requestId === question.requestId && pending.candidateId === question.candidateId
    && pending.readRunId === question.readRunId && question.readRunId === currentReadRunId
    && currentReadRunId.endsWith(":investigation:" + String(state.investigationRevision ?? 0))
    && state.candidates.some(candidate => candidate.restaurant.id === question.candidateId)
    && (state.phase === "PRESENT_RESULTS" && !!state.presentedResults?.candidateIds.includes(question.candidateId)
      || state.phase === "FAILED" && state.failure?.code === "AGENT_LOOP_CANCELLED");
}
