import type { RestaurantAvailabilityCheck, RestaurantReadEvidence } from "./contracts.js";
import { uniqueVerifiedAvailabilityOutletPages } from "./named-outlet-resolution.js";

export interface CandidateDistanceObservation {
  meters: number;
  centerBasis: "TASK_LOCATION_RADIUS" | "EVALUATION_LOCATION_RADIUS" | "NAMED_PLACE_RADIUS";
  source: string;
}

/** Category text is an ordering lead only. */
export const restaurantCategoryKey = (value: string) =>
  value.normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

export function discoveryCategoryLeads(evidence: readonly RestaurantReadEvidence[]): string[] {
  return evidence.flatMap(e => [e.claims.primaryType,
    ...(Array.isArray(e.claims.types) ? e.claims.types : []),
    ...(Array.isArray(e.claims.sourceCategories) ? e.claims.sourceCategories : [])]
    .filter((value): value is string => typeof value === "string"));
}

export function discoveryCategoryMatches(categories: readonly string[], criterion: string): boolean {
  const key = restaurantCategoryKey(criterion);
  return key.length > 0 && categories.some(category => (" " + restaurantCategoryKey(category) + " ").includes(" " + key + " "));
}

type BookingSource = "TABELOG" | "TABLECHECK";
const failedEntranceReasons = new Set(["ENTITY_MATCH_UNCERTAIN", "ONLINE_AVAILABILITY_UNSUPPORTED", "EXTERNAL_BOOKING_PROVIDER_REQUIRED"]);

export function bookingSourceEntranceFailed(check: RestaurantAvailabilityCheck | undefined, source: BookingSource, previousFailures: readonly BookingSource[] = []): boolean {
  const attempt = check?.sourceAttempts?.findLast(item => item.source === source);
  const reason = attempt ? attempt.reasonCode : check?.sourceProvider === source ? check.reasonCode : undefined;
  if (reason && failedEntranceReasons.has(reason)) return true;
  if (check?.sourceProvider === source && (check.status === "AVAILABLE" || check.status === "UNAVAILABLE")) return false;
  return previousFailures.includes(source);
}

/** Reuse the route's verified outlet proof before considering discovery hints. */
export function observedCandidateAvailabilityPath(evidence: readonly RestaurantReadEvidence[], candidateId: string, now: string, check?: RestaurantAvailabilityCheck, previousFailures: readonly BookingSource[] = []): "DIRECT_SOURCE_PAGE" | "NAME_RESOLUTION" | "NONE" {
  const failed = (source: BookingSource) => bookingSourceEntranceFailed(check, source, previousFailures);
  if (uniqueVerifiedAvailabilityOutletPages(evidence,candidateId,now).some(page => !failed(page.provider))) {
    return "DIRECT_SOURCE_PAGE";
  }
  const latest = evidence.filter(item => item.kind === "DISCOVERY" && item.candidateId === candidateId && Date.parse(item.observedAt) <= Date.parse(now))
    .sort((a,b) => Date.parse(b.observedAt)-Date.parse(a.observedAt))[0];
  const hint = latest?.claims.availabilityPath;
  if (hint === "DIRECT_SOURCE_PAGE") {
    const website = typeof latest?.claims.websiteUri === "string" ? URL.parse(latest.claims.websiteUri)?.hostname : undefined;
    const source = latest?.provider === "TABELOG" || latest?.provider === "TABLECHECK" ? latest.provider
      : website === "tabelog.com" || website === "www.tabelog.com" ? "TABELOG"
      : website === "www.tablecheck.com" || website === "tablecheck.com" ? "TABLECHECK" : undefined;
    if (source ? failed(source) : failed("TABELOG") || failed("TABLECHECK")) {
      return "NAME_RESOLUTION";
    }
    return hint;
  }
  return hint === "NAME_RESOLUTION" ? hint : "NONE";
}

/** Already grounded circle evidence only; advisory projection never changes qualification. */
export function observedCandidateDistance(evidence: readonly RestaurantReadEvidence[], candidateId: string, now: string): { distanceObservation?: CandidateDistanceObservation } {
  const item = evidence.filter(item => item.kind === "DISCOVERY" && item.candidateId === candidateId
    && Date.parse(item.observedAt) <= Date.parse(now) && item.claims.areaMatch === true
    && typeof item.claims.distanceMeters === "number" && Number.isFinite(item.claims.distanceMeters) && item.claims.distanceMeters >= 0
    && ["TASK_LOCATION_RADIUS", "EVALUATION_LOCATION_RADIUS", "NAMED_PLACE_RADIUS"].includes(String(item.claims.areaMatchBasis)))
    .sort((a, b) => Date.parse(b.observedAt) - Date.parse(a.observedAt))[0];
  return item ? { distanceObservation: { meters: Math.round(item.claims.distanceMeters as number),
    centerBasis: item.claims.areaMatchBasis as CandidateDistanceObservation["centerBasis"], source: item.provider } } : {};
}
