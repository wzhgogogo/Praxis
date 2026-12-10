import { JAPAN_PREFECTURE_SLUGS, observedJapanPrefectureSlug } from "../restaurant-search/japan-geography.js";
import type { RestaurantCandidate } from "../../domains/restaurant/contracts.js";
import { compareCompleteOutletAddress, outletAddressLocalities } from "../restaurant-availability/outlet-identity.js";
import { detailPhones, plainOutlet, type WithDetailIdentity } from "../restaurant-identity/detail-identity-fields.js";
import { decodeHTMLStrict } from "entities";
import type {
  TabelogEntityResolution,
  TabelogEntityResolutionDiagnostic,
  TabelogEntityResolutionReason,
  TabelogIdentityFieldComparison,
  TabelogOutletObservation,
} from "./tabelog-contracts.js";

export function normalizeTabelogIdentity(value: string | undefined): string {
  return (value ?? "").toLocaleLowerCase("ja-JP").replace(/[\s\-‐‑–—()（）・,，.。]/g, "");
}

function nameParts(value: string): string[] {
  // Entities denote punctuation in observed labels (e.g. &amp;); ignore them
  // just as punctuation in Google's name, without inventing a translated name.
  return value.replace(/&(?:[a-z][a-z0-9]+|#\d+|#x[\da-f]+);/gi, " ").normalize("NFKD").replace(/\p{M}/gu, "").toLocaleLowerCase("en-US").match(/[\p{L}\p{N}]+/gu) ?? [];
}

function overlap(left: Set<string>, right: Set<string>): number {
  return left.size + right.size ? 2 * [...left].filter(value => right.has(value)).length / (left.size + right.size) : 0;
}

function nameSimilarity(left: string, right: string): number {
  const a = nameParts(left), b = nameParts(right);
  const grams = (parts: string[]) => { const text = parts.join(""); return new Set(Array.from({ length: Math.max(0, text.length - 1) }, (_, i) => text.slice(i, i + 2))); };
  return overlap(new Set(a), new Set(b)) + overlap(grams(a), grams(b));
}

export function tabelogOutletInObservedPrefecture(sourceUrl: string, prefecture: string | undefined): boolean {
  if (!prefecture) return true;
  const url = URL.parse(sourceUrl);
  if (!url || url.hostname.replace(/^www\./u, "") !== "tabelog.com") return true;
  const slug = url.pathname.match(/^\/(?:en\/)?([a-z]+)\/A\d+\/A\d+\/\d+\/?$/u)?.[1];
  return !slug || !JAPAN_PREFECTURE_SLUGS.includes(slug) || slug === prefecture;
}

/** Reading order only: every selected detail still passes the unchanged identity gate. */
export function prioritizeTabelogOutlets<T extends TabelogOutletObservation & { coordinates?: { lat: number; lng: number } }>(candidate: RestaurantCandidate, outlets: T[]): T[] {
  const google = candidate.restaurant, localities = new Set(outletAddressLocalities(google.address));
  const distance = (point: { lat: number; lng: number } | undefined) => {
    const origin = google.coordinates;
    if (!origin || !point || ![origin, point].every(p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180)) return Infinity;
    const latitude = (point.lat + origin.lat) * Math.PI / 360;
    return Math.hypot(point.lat - origin.lat, (point.lng - origin.lng) * Math.cos(latitude));
  };
  const prefecture = observedJapanPrefectureSlug(google.address);
  return outlets.filter(outlet => tabelogOutletInObservedPrefecture(outlet.sourceUrl, prefecture)).map((outlet, index) => ({ outlet, index, name: nameSimilarity(google.outletName, outlet.outletName),
    locality: overlap(localities, new Set(outletAddressLocalities(outlet.address ?? ""))), distance: distance(outlet.coordinates) }))
    .sort((a, b) => b.name - a.name || b.locality - a.locality || (a.distance === b.distance ? 0 : a.distance - b.distance) || a.index - b.index)
    .map(value => value.outlet);
}

export function normalizeTabelogPhone(value: string | undefined): string {
  const raw = (value ?? "").normalize("NFKC").trim();
  const digits = raw.replace(/\D/g, "");
  // Google normally returns Japan's domestic leading zero while public JSON-LD
  // commonly uses +81. Canonicalize only an explicit international prefix.
  return /^(?:\+|00)81(?:[\s().-]*\d)/.test(raw) && digits.startsWith("81")
    ? `0${digits.slice(2).replace(/^0+/, "")}`
    : digits;
}

function strongNameMatch(left: string, right: string): boolean {
  const a = normalizeTabelogIdentity(decodeHTMLStrict(left));
  const b = normalizeTabelogIdentity(decodeHTMLStrict(right));
  return a.length >= 3 && b.length >= 3 && (a === b || a.includes(b) || b.includes(a));
}

function comparison(
  google: string,
  tabelog: string,
  matches: boolean,
  comparable: boolean,
): TabelogIdentityFieldComparison {
  if (!google) return "MISSING_GOOGLE";
  if (!tabelog) return "MISSING_TABELOG";
  return comparable && matches ? "MATCH" : "CONFLICT";
}

function reasonFor(
  candidates: Array<{ name: boolean; addressMatch: boolean; addressConflict: boolean; phoneMatch: boolean; phoneConflict: boolean; score: number }>,
  best: { name: boolean; addressMatch: boolean; addressConflict: boolean; phoneMatch: boolean; phoneConflict: boolean; score: number } | undefined,
  tied: boolean,
  confidence: TabelogEntityResolution["confidence"],
): TabelogEntityResolutionReason {
  if (confidence === "HIGH") return best?.phoneMatch ? "HIGH_EXACT_PHONE" : "HIGH_NAME_AND_ADDRESS";
  if (!best) return "NO_OUTLETS_PARSED";
  if (tied && best.score > 0) return "AMBIGUOUS_TOP_MATCH";
  if (best.phoneConflict) return "KNOWN_PHONE_CONFLICT";
  if (best.name && !best.addressMatch && !best.phoneMatch) return "NAME_ONLY_MATCH";
  if (best.addressMatch && !best.name && !best.phoneMatch) return "ADDRESS_ONLY_MATCH";
  if (best.phoneConflict || candidates.some((candidate) => candidate.phoneConflict)) return "KNOWN_PHONE_CONFLICT";
  return "NO_COMPARABLE_IDENTITY_SIGNAL";
}

export interface TabelogEntityResolutionInspection {
  resolution: TabelogEntityResolution;
  diagnostic: TabelogEntityResolutionDiagnostic;
}

/** Outlet/branch match; brand name alone never establishes a HIGH match. */
export function inspectTabelogEntity(
  candidate: RestaurantCandidate,
  outlets: Array<WithDetailIdentity<TabelogOutletObservation>>,
): TabelogEntityResolutionInspection {
  const googleName = normalizeTabelogIdentity(candidate.restaurant.outletName);
  const googleAddress = normalizeTabelogIdentity(candidate.restaurant.address);
  const googlePhone = normalizeTabelogPhone(candidate.restaurant.sourceIds.phone);
  const candidates = outlets.map((outlet) => {
    const name = strongNameMatch(candidate.restaurant.outletName, outlet.outletName);
    const outletAddress = normalizeTabelogIdentity(outlet.address);
    const addressComparison = compareCompleteOutletAddress(candidate.restaurant.address, outlet.address);
    const addressMatch = addressComparison === "MATCH";
    const addressConflict = addressComparison === "CONFLICT";
    const matchedContactPhone = detailPhones(outlet).find(phone => googlePhone.length >= 8 && normalizeTabelogPhone(phone.value) === googlePhone);
    const comparedPhone = matchedContactPhone?.value ?? outlet.phone;
    const outletPhone = normalizeTabelogPhone(comparedPhone);
    const phoneMatch = googlePhone.length >= 8 && googlePhone === outletPhone;
    const phoneConflict = googlePhone.length >= 8 && outletPhone.length >= 8 && !phoneMatch;
    // Phone disagreement is diagnostic rather than a veto over complete
    // same-outlet name/address proof. A distinct branch remains non-HIGH
    // because its full address cannot contribute to the score.
    const score = (phoneMatch && !addressConflict ? 4 : 0) + (name ? 2 : 0) + (addressMatch ? 2 : 0);
    return { outlet, name, addressMatch, addressConflict, addressComparison, phoneMatch, phoneConflict, score, outletAddress, outletPhone, comparedPhone, matchedContactPhone };
  }).sort((left, right) => right.score - left.score);
  const best = candidates[0];
  const next = candidates[1];
  const tied = best !== undefined && next !== undefined && next.score === best.score;
  const resolution: TabelogEntityResolution = !best || best.score <= 0
    ? { confidence: "LOW", matchedBy: [] }
    : !tied && best.phoneMatch && !best.addressConflict
      ? { confidence: "HIGH", outlet: plainOutlet(best.outlet), matchedBy: ["EXACT_PHONE"] }
      : !tied && best.name && best.addressMatch
        ? { confidence: "HIGH", outlet: plainOutlet(best.outlet), matchedBy: ["NORMALIZED_NAME_AND_ADDRESS"] }
        : !tied && best.name
          ? { confidence: "MEDIUM", outlet: plainOutlet(best.outlet), matchedBy: ["NORMALIZED_NAME"] }
          : { confidence: "LOW", matchedBy: [] };
  return {
    resolution,
    diagnostic: {
      candidateId: candidate.restaurant.id,
      google: {
        ...(candidate.restaurant.sourceIds.googlePlaces ? { placeId: candidate.restaurant.sourceIds.googlePlaces } : {}),
        outletName: { value: candidate.restaurant.outletName, normalizedValue: googleName, source: "GOOGLE_PLACES" },
        address: { value: candidate.restaurant.address, normalizedValue: googleAddress, source: "GOOGLE_PLACES" },
        phone: candidate.restaurant.sourceIds.phone
          ? { value: candidate.restaurant.sourceIds.phone, normalizedValue: googlePhone, source: "GOOGLE_PLACES" }
          : { source: "ABSENT" },
      },
      comparedOutlets: candidates.map((entry) => ({
        sourceEntityId: entry.outlet.sourceEntityId,
        sourceUrl: entry.outlet.sourceUrl,
        outletName: { value: entry.outlet.outletName, normalizedValue: normalizeTabelogIdentity(entry.outlet.outletName), source: "SEARCH_RESULT" },
        address: entry.outlet.address
          ? { value: entry.outlet.address, normalizedValue: entry.outletAddress, source: "SEARCH_RESULT" }
          : { source: "ABSENT" },
        phone: entry.comparedPhone
          ? { value: entry.comparedPhone, normalizedValue: entry.outletPhone, source: "SEARCH_RESULT" }
          : { source: "ABSENT" },
        ...(entry.matchedContactPhone ? { matchedContactPhone: entry.matchedContactPhone } : {}),
        comparison: {
          outletName: comparison(googleName, normalizeTabelogIdentity(entry.outlet.outletName), entry.name, googleName.length >= 3 && normalizeTabelogIdentity(entry.outlet.outletName).length >= 3),
          address: !candidate.restaurant.address
            ? "MISSING_GOOGLE"
            : !entry.outlet.address
              ? "MISSING_TABELOG"
              : entry.addressComparison,
          phone: comparison(googlePhone, entry.outletPhone, entry.phoneMatch, googlePhone.length >= 8 && entry.outletPhone.length >= 8),
        },
        score: entry.score,
      })),
      resolution: {
        confidence: resolution.confidence,
        matchedBy: [...resolution.matchedBy],
        ...(best ? { bestSourceEntityId: best.outlet.sourceEntityId } : {}),
        reason: reasonFor(candidates, best, tied, resolution.confidence),
      },
    },
  };
}

export function resolveTabelogEntity(
  candidate: RestaurantCandidate,
  outlets: TabelogOutletObservation[],
): TabelogEntityResolution {
  return inspectTabelogEntity(candidate, outlets).resolution;
}
