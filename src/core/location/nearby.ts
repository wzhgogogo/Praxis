/** Default public nearby circle; explicit request radii remain authoritative. */
export const DEFAULT_NEARBY_RADIUS_METERS = 1_000;

/** A structured area that refers to the current device rather than a named place. */
export function isDeviceNearbyArea(query: unknown): boolean {
  return typeof query === "string" && /^(?:nearby|near me)$/i.test(query.trim());
}
