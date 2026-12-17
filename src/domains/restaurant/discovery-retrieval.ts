import type { RestaurantSearchIntent } from './contracts.js';
import { categoryLabel } from './read-grounding.js';

export interface PositiveDiscoveryCriterion {
  criterionRef: string;
  text: string;
  strength: 'HARD' | 'SOFT' | 'UNSPECIFIED';
}
export interface DiscoveryRetrievalSelection {
  keyword?: string;
  categoryUrl?: string;
  /** Opaque code-owned reference to a general list actually observed in this source flow. */
  generalRef?: string;
  criterionRef?: string;
  reason: string;
  accepted: boolean;
  rejectionReason?: string;
  keep?: boolean;
}

export function positiveDiscoveryCriteria(intent: RestaurantSearchIntent): PositiveDiscoveryCriterion[] {
  return intent.criteria.flatMap((criterion, index) => criterion.polarity === 'POSITIVE'
    ? [{ criterionRef: `criterion:${index}`, text: criterion.text, strength: criterion.strength }] : []);
}

export function discoveryRetrievalKeepAllowed(parsedCount: number | undefined, categoryCount: number, rewrites: number): boolean {
  return parsedCount === undefined || parsedCount >= 5 || categoryCount === 0 || rewrites >= 2;
}

const medicalMarker = /\b(?:allerg(?:y|ies|ic)|intoleran(?:ce|t)|celiac|coeliac|anaphylaxis|cross[- ](?:contact|contamination))\b|过敏|アレルギー/iu;
const medicalSeverityPrefix = /^(?:mild|moderate|severe|serious|life[- ]threatening)\s+/iu;
const avoidancePrefix = /^(?:no|not|without|exclude|except|avoid)\s+/iu;

function reversesDiscoveryRestriction(keyword: string, intent: RestaurantSearchIntent): boolean {
  if (medicalMarker.test(keyword) || avoidancePrefix.test(keyword)) return true;
  const query = " " + categoryLabel(keyword) + " ";
  return intent.criteria.some(item => {
    const text = item.text.normalize("NFKC").trim();
    const medical = medicalMarker.test(text);
    const freeOf = text.match(/^(?:(?:strictly|completely)\s+)?(.+?)[ -]free\b/iu);
    const restricted = item.polarity === "NEGATIVE" || medical || avoidancePrefix.test(text) || freeOf;
    if (!restricted) return false;
    const restriction = medical ? text.replace(medicalSeverityPrefix, "") : text;
    const subject = (freeOf?.[1] ?? restriction).replace(/^(?:allergic to|allergy to|intolerant to|intolerance to)\s+/iu, "")
      .replace(avoidancePrefix, "").replace(medicalMarker, "").trim();
    return subject.split("/").map(categoryLabel).some(label => {
      if (!label) return false;
      const unrestricted = freeOf ? query.replace(" " + label + " free ", " ") : query;
      return unrestricted.includes(" " + label + " ");
    });
  });
}

export function validateDiscoveryRetrieval(
  value: unknown,
  intent: RestaurantSearchIntent,
  locationName: string,
  observedCategoryUrls: readonly string[],
  observation?: {parsedCount: number; rewrites: number; generalListRefs: readonly string[]},
): DiscoveryRetrievalSelection {
  const rejected = (rejectionReason: string): DiscoveryRetrievalSelection => ({
    accepted: false, reason: 'Retrieval was rejected; source remains bounded UNKNOWN.', rejectionReason,
  });
  if (!value || typeof value !== 'object' || Array.isArray(value)) return rejected('INVALID_PROPOSAL');
  const proposal = value as Record<string, unknown>;
  if (Object.keys(proposal).some(key => !['choice', 'keyword', 'criterionRef', 'categoryUrl', 'generalRef', 'reason'].includes(key))
      || !['KEYWORD', 'CATEGORY', 'COMBINED', 'GENERAL', 'KEEP'].includes(String(proposal.choice))
      || !['keyword', 'criterionRef', 'categoryUrl', 'generalRef', 'reason'].every(key => typeof proposal[key] === 'string')) {
    return rejected('INVALID_PROPOSAL');
  }
  const generalRef = String(proposal.generalRef);
  if (proposal.choice === 'GENERAL' && observation && !observation.generalListRefs.includes(generalRef)) return rejected('UNOBSERVED_GENERAL_LIST');
  if (proposal.choice !== 'GENERAL' && generalRef || !observation && generalRef) return rejected('UNUSED_RETRIEVAL_FIELDS');
  if (proposal.choice === 'KEEP' && !observation) return rejected('NO_CURRENT_RETRIEVAL');
  const keyword = String(proposal.keyword).trim();
  if (proposal.choice === 'KEEP' && !discoveryRetrievalKeepAllowed(observation?.parsedCount, observedCategoryUrls.length, observation?.rewrites ?? 0)) {
    return rejected('SPARSE_LIST_KEEP_NOT_ALLOWED');
  }
  const categoryUrl = String(proposal.categoryUrl);
  const criterionRef = String(proposal.criterionRef);
  const withKeyword = proposal.choice === 'KEYWORD' || proposal.choice === 'COMBINED';
  const withCategory = proposal.choice === 'CATEGORY' || proposal.choice === 'COMBINED';
  if ((!withKeyword && keyword) || (!withCategory && categoryUrl)) return rejected('UNUSED_RETRIEVAL_FIELDS');
  if (withKeyword) {
    const criterion = positiveDiscoveryCriteria(intent).find(item => item.criterionRef === criterionRef);
    if (criterionRef && (!criterion || /[\p{N}¥￥$€£]|\b(?:price|budget|yen|dollars?|guests?|people|persons?|minutes?|hours?)\b/iu.test(criterion.text))) {
      return rejected('NON_RETRIEVABLE_CRITERION');
    }
    if (reversesDiscoveryRestriction(keyword, intent)) return rejected('NEGATIVE_KEYWORD');
    const words = keyword.split(/\s+/u);
    const placeWords = [
      ...locationName.matchAll(/[\p{L}\p{N}]+/gu), ...(intent.area?.query??'').matchAll(/[\p{L}\p{N}]+/gu),
    ].map(match => match[0].toLowerCase());
    if (!keyword || words.length > 3 || /[\p{N}¥￥$€£]/u.test(keyword)
        || (keyword.match(/[\p{L}\p{N}]+/gu) ?? []).some(word => placeWords.includes(word.toLowerCase()))
        || /\b(?:today|tonight|tomorrow|yesterday|monday|tuesday|wednesday|thursday|friday|saturday|sunday|january|february|march|april|may|june|july|august|september|october|november|december|guests?|people|persons?|yen|price|budget|dollars?|cheap|expensive|noon|midnight|am|pm)\b|今天|明天|今晚|人数|予算|预算/iu.test(keyword)) {
      return rejected('INVALID_KEYWORD');
    }
  }
  if (withCategory && !observedCategoryUrls.includes(categoryUrl)) return rejected('UNOBSERVED_OR_OUTSIDE_REGION_CATEGORY');
  return {
    accepted: true, reason: String(proposal.reason),
    ...(withKeyword ? { keyword, ...(criterionRef ? { criterionRef } : {}) } : {}), ...(withCategory ? { categoryUrl } : {}),
    ...(proposal.choice === 'KEEP' ? { keep: true } : {}),
    ...(proposal.choice === 'GENERAL' && observation ? { generalRef } : {}),
  };
}
