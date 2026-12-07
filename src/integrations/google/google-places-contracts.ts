export const GOOGLE_PLACES_TEXT_SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";
export const GOOGLE_PLACES_NEARBY_SEARCH_URL = "https://places.googleapis.com/v1/places:searchNearby";
export const GOOGLE_PLACES_DETAILS_URL = "https://places.googleapis.com/v1/places";

/** Kept explicit to constrain billing and prevent accidental raw-place retention. */
export const GOOGLE_PLACES_RESTAURANT_FIELD_MASK = [
  // This is a Text Search response-level field. It must not leak into the
  // Place Details mask below, whose response is one Place rather than a page.
  "nextPageToken",
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.addressComponents",
  "places.location",
  "places.types",
  "places.primaryType",
  "places.nationalPhoneNumber",
  "places.googleMapsUri",
  // A discovery-time pointer lets a later fact investigation continue on an
  // already observed website even when the shared Google call budget ends.
  "places.websiteUri",
  "places.regularOpeningHours",
].join(",");

/** Details responses are one Place, so their field mask has no `places.` prefix. */
export const GOOGLE_PLACES_DETAILS_FIELD_MASK = GOOGLE_PLACES_RESTAURANT_FIELD_MASK
  .split(",")
  .filter((field) => field.startsWith("places."))
  .map((field) => field.replace(/^places\./, ""))
  .concat("websiteUri")
  .join(",");

export interface GooglePlacesTextSearchRequest {
  textQuery: string;
  pageSize: number;
  /** Opaque response token from the immediately preceding matching search. */
  pageToken?: string;
  /** Explicit, runner-supplied location context for a user-authorized NEAR_USER read. */
  locationBias?: {
    latitude: number;
    longitude: number;
    radiusMeters?: number;
  };
  /** A hard rectangle restriction for a user-authorized nearby search. */
  locationRestriction?: {
    low: { latitude: number; longitude: number };
    high: { latitude: number; longitude: number };
  };
}

export interface GooglePlacesRawPlace {
  id?: unknown;
  displayName?: { text?: unknown; languageCode?: unknown };
  formattedAddress?: unknown;
  addressComponents?: unknown;
  location?: { latitude?: unknown; longitude?: unknown };
  types?: unknown;
  primaryType?: unknown;
  nationalPhoneNumber?: unknown;
  googleMapsUri?: unknown;
  websiteUri?: unknown;
  regularOpeningHours?: { weekdayDescriptions?: unknown };
}

/** A source-provided name, never a translation or an outlet identity verdict. */
export interface GooglePlacesSourceName {
  readonly placeId: string;
  readonly text: string;
  readonly languageCode: string | null;
}

export interface GooglePlacesTextSearchResponse {
  places?: GooglePlacesRawPlace[];
  nextPageToken?: unknown;
}

/** A parsed Text Search response; unlike `places`, the cursor belongs to the response page. */
export interface GooglePlacesTextSearchPage {
  places: GooglePlacesRawPlace[];
  nextPageToken?: string;
}

/** Nearby Search has no opaque page token; it reads one bounded circle/type result set. */
export interface GooglePlacesNearbySearchRequest {
  includedTypes: string[];
  location: { latitude: number; longitude: number; radiusMeters: number };
  maxResultCount: number;
}

export class GooglePlacesError extends Error {
  constructor(
    readonly code: "GOOGLE_SEARCH_FAILED" | "GOOGLE_NETWORK_FAILED" | "GOOGLE_SERVICE_REJECTED" | "GOOGLE_RATE_LIMITED" | "GOOGLE_SERVICE_QUOTA_OR_PERMISSION" | "GOOGLE_TIMEOUT" | "GOOGLE_LOCAL_REQUEST_BUDGET_EXCEEDED" | "GOOGLE_LOCATION_UNRESOLVED" | "GOOGLE_LOCATION_AMBIGUOUS" | "GOOGLE_LOCATION_OUTSIDE_JAPAN" | "GOOGLE_MALFORMED_RESPONSE" | "GOOGLE_CONFIGURATION_ERROR",
    message: string,
    readonly status?:number,
  ) {
    super(message);
    this.name = "GooglePlacesError";
  }
}
