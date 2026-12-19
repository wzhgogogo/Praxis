import type {RestaurantTaskState} from './contracts.js';
import { knownAvailabilityOutletCandidateIds } from "./named-outlet-resolution.js";
import { bookingSourceEntranceFailed, discoveryCategoryLeads, discoveryCategoryMatches, observedCandidateAvailabilityPath, restaurantCategoryKey } from "./candidate-read-observations.js";
import {restaurantCurrentFactEvidence} from './read-assessment.js';

/** Ordering only: literal source leads never discharge a semantic HARD condition. */
export function restaurantCandidateReadPriority(state:Readonly<RestaurantTaskState>,id:string,now?:string):number{
 const draft = state.intentDraft ?? state.intent;
 const criteria = (draft?.criteria ?? []).filter(item => item.polarity === "POSITIVE");
 const hard = criteria.filter(item => item.strength === "HARD");
 const facts = restaurantCurrentFactEvidence(state, id);
 if (hard.length && hard.every(item => facts.some(e => Array.isArray(e.claims.verifiedHardCriteria)
   && e.claims.verifiedHardCriteria.some(value => typeof value === "string" && restaurantCategoryKey(value) === restaurantCategoryKey(item.text))))) return 0;
 const discovery = state.readEvidence.filter(e => e.candidateId === id && e.kind === "DISCOVERY");
 const categories = [...discoveryCategoryLeads(discovery), ...facts.flatMap(e => e.entityMatch?.confidence === "HIGH"
   ? (e.sourceFieldQuotes ?? []).filter(q => q.field === "CATEGORY" && q.sourceUrl === e.sourceUrl).map(q => q.quote) : [])];
 const rankingCriteria = hard.length ? hard : criteria;
 if (rankingCriteria.length && rankingCriteria.every(item => discoveryCategoryMatches(categories, item.text))) return 1;
 const target = draft?.target;
 const fastFood = discovery.findLast(e => e.provider === "GOOGLE_PLACES")?.claims.primaryType === "fast_food_restaurant";
 const requestedFastFood = [target?.query ?? "", ...criteria.map(item => item.text)].some(text => /\b(?:fast food|quick service)\b/iu.test(restaurantCategoryKey(text)));
 const fullMeal = target?.goal === "AVAILABILITY" || /\b(?:dinner|lunch)\b/iu.test(target?.query ?? "");
 const direct = now && observedCandidateAvailabilityPath(state.readEvidence, id, now) === "DIRECT_SOURCE_PAGE";
 if (fullMeal && target?.selectionScope !== "SPECIFIC_OUTLET" && fastFood && !requestedFastFood && !direct) return 4;
 return discovery.some(e => e.claims.discoveryScopeStatus === "OBSERVED") ? 2 : 3;
}

/** Current direct entrances are shared by EDIT ranking and the model's legal read order. */
export function directAvailabilityCandidateIds(state: Readonly<RestaurantTaskState>, now: string,
  previousFailures = state.reusingVisitFailedBookingSources): Set<string> {
  const direct = knownAvailabilityOutletCandidateIds(state, now, (id, source) =>
    !bookingSourceEntranceFailed(state.availabilityChecks[id], source, previousFailures?.[id]));
  for (const { restaurant: { id } } of state.candidates) {
    if (!direct.has(id) && observedCandidateAvailabilityPath(state.readEvidence, id, now,
      state.availabilityChecks[id], previousFailures?.[id]) === "DIRECT_SOURCE_PAGE") direct.add(id);
  }
  return direct;
}

/** The loop and model use the same ordered list of legal availability reads. */
export function orderAvailabilityCandidates(state: Readonly<RestaurantTaskState>, ids: readonly string[], now: string): string[] {
  const visitOrder = new Map(state.reusingVisitCandidateOrder?.map((id, index) => [id, index]));
  if (ids.length < 2) return [...ids];
  const direct = ids.every(id => visitOrder.has(id)) ? undefined : directAvailabilityCandidateIds(state, now);
  const rank = (id: string) => visitOrder.get(id) ??
    visitOrder.size + 2 * restaurantCandidateReadPriority(state, id, now) + (direct?.has(id) ? 0 : 1);
  return ids.map(id => ({ id, rank: rank(id) })).sort((a, b) => a.rank - b.rank).map(({ id }) => id);
}
