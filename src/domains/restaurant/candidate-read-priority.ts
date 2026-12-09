import type {RestaurantTaskState} from './contracts.js';
import { knownAvailabilityOutletCandidateIds } from "./named-outlet-resolution.js";
import { bookingSourceEntranceFailed, observedCandidateAvailabilityPath } from "./candidate-read-observations.js";
import {restaurantCurrentFactEvidence} from './read-assessment.js';

/** Ordering only: literal source leads never discharge a semantic HARD condition. */
export function restaurantCandidateReadPriority(state:Readonly<RestaurantTaskState>,id:string):number{
 const criteria=(state.intentDraft?.criteria??state.intent?.criteria??[]).filter(c=>c.strength==='HARD'&&c.polarity==='POSITIVE');
 const key=(v:string)=>v.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
 const facts=restaurantCurrentFactEvidence(state,id);
 if(criteria.length&&criteria.every(c=>facts.some(e=>Array.isArray(e.claims.verifiedHardCriteria)&&e.claims.verifiedHardCriteria.some(v=>typeof v==='string'&&key(v)===key(c.text)))))return 0;
 const discovery=state.readEvidence.filter(e=>e.candidateId===id&&e.kind==='DISCOVERY');
 const categories=[...facts.flatMap(e=>e.entityMatch?.confidence==='HIGH'?(e.sourceFieldQuotes??[]).filter(q=>q.field==='CATEGORY'&&q.sourceUrl===e.sourceUrl).map(q=>q.quote):[]),...discovery.flatMap(e=>[e.claims.primaryType,...(Array.isArray(e.claims.types)?e.claims.types:[]),...(Array.isArray(e.claims.sourceCategories)?e.claims.sourceCategories:[])].filter((v):v is string=>typeof v==='string'))];
 if(criteria.length&&criteria.every(c=>categories.some(q=>(' '+key(q)+' ').includes(' '+key(c.text)+' '))))return 1;
 return discovery.some(e=>e.claims.discoveryScopeStatus==='OBSERVED')?2:3;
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
    visitOrder.size + 2 * restaurantCandidateReadPriority(state, id) + (direct?.has(id) ? 0 : 1);
  return ids.map(id => ({ id, rank: rank(id) })).sort((a, b) => a.rank - b.rank).map(({ id }) => id);
}
