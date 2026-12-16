import type { RestaurantReadEvidence, RestaurantTaskState } from "../domains/restaurant/contracts.js";

export interface SharedRestaurantResults {
  title: string;
  labels: string[];
  sharedAt: string;
  restaurants: Array<{
    name: string;
    address?: string;
    link?: { label: string; url: string };
    slots: Array<{ dateTime: string; guests: number }>;
    checkedAt?: string;
    confirmWithRestaurant: boolean;
  }>;
}

const coarseAreas = new Map([
  ["tokyo", "Tokyo"], ["shinjuku", "Tokyo"], ["shibuya", "Tokyo"], ["ginza", "Tokyo"],
  ["osaka", "Osaka"], ["kyoto", "Kyoto"], ["sapporo", "Sapporo"], ["fukuoka", "Fukuoka"],
  ["yokohama", "Yokohama"], ["nagoya", "Nagoya"], ["kobe", "Kobe"], ["hiroshima", "Hiroshima"],
  ["nara", "Nara"], ["sendai", "Sendai"], ["okinawa", "Okinawa"],
]);
const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

function publicText(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return;
  const clean = value.replace(/[\p{Cc}\p{Cf}\s]+/gu, " ").trim();
  if (!clean || /mailto:|https?:\/\/|[^\s@]+@[^\s@]+\.[^\s@]+/i.test(clean)) return;
  return Array.from(clean).slice(0, max).join("");
}

function publicSource(e: RestaurantReadEvidence): {label: string; url: string} | undefined {
  if (!e.sourceUrl || !e.sourceEntityId) return;
  const url = URL.parse(e.sourceUrl);
  if (!url || url.protocol !== "https:" || url.username || url.password || url.port) return;
  if (e.provider === "TABELOG" && ["tabelog.com", "www.tabelog.com"].includes(url.hostname)) {
    const path = url.pathname.match(/^\/(?:[a-z]{2}\/)?([a-z-]+\/A\d+\/A\d+\/(\d+))(?:\/|$)/);
    if (path && [path[1], path[2]].includes(e.sourceEntityId.replace(/^\/?[a-z]{2}\//, "").replace(/^\/|\/$/g, ""))) {
      return { label: "Tabelog", url: `https://tabelog.com/en/${path[1]}/` };
    }
  }
  if (e.provider === "TABLECHECK" && url.hostname === "www.tablecheck.com") {
    const path = url.pathname.match(/^\/(?:en|ja)\/(shops\/)?(?!login(?:\/|$)|search(?:\/|$)|japan(?:\/|$))([a-z0-9][a-z0-9-]{1,100})(?:\/reserve)?\/?$/);
    if (path && e.sourceEntityId.replace(/^shops\//, "") === path[2]) {
      return { label: "TableCheck", url: `https://www.tablecheck.com/en/${path[1] ?? ""}${path[2]}` };
    }
  }
  if (e.provider === "RESTAURANT_WEBSITE" && url.pathname === "/" && !url.search && !url.hash
    && /^[a-z\d.-]+\.[a-z]{2,}$/i.test(url.hostname) && !/\.(?:localhost|local|internal|test|invalid)$/i.test(url.hostname)
    && (e.claims.officialWebsiteVerified === true || e.sourceEntityId.startsWith("official:"))) {
    return { label: "Restaurant website", url: url.origin };
  }
}

function publicRestaurantEvidence(item: RestaurantReadEvidence) {
  if (!["TABELOG", "TABLECHECK", "RESTAURANT_WEBSITE"].includes(item.provider)) return;
  const nativeDiscovery = item.provider !== "RESTAURANT_WEBSITE" && item.kind === "DISCOVERY"
    && item.claims.observationKind !== "USER_SELECTION_REFERENCE";
  if (!nativeDiscovery && (item.kind !== "ENTITY_MATCH" || item.entityMatch?.confidence !== "HIGH")) return;
  const link = publicSource(item);
  if (!link) return;
  // A native fact identity can confirm the page using only its address.
  // Its copied candidate name is not proof of the page's displayed name.
  const name = publicText(item.sourceFieldQuotes?.find(q => q.field === "NAME" && q.sourceUrl === item.sourceUrl)?.quote
    ?? item.claims.observedOutletName ?? (nativeDiscovery ? item.claims.outletName : undefined), 140);
  const nativePageAddress = item.provider !== "RESTAURANT_WEBSITE" && item.claims.observationKind === "PUBLIC_PAGE";
  const address = nativeDiscovery || nativePageAddress ? publicText(item.claims.address, 220) : undefined;
  return {name, address, link};
}

export function sharedRestaurantResults(state: RestaurantTaskState, sharedAt: string): SharedRestaurantResults {
  const draft = state.intentDraft;
  const area = coarseAreas.get(draft?.area?.query.trim().toLowerCase() ?? "") ?? "Japan";
  const labels = [area];
  if (draft?.date && /^\d{4}-\d{2}-\d{2}$/.test(draft.date)) labels.push(draft.date);
  const window = draft?.timeWindow;
  if (window && clockTime.test(window.earliest) && clockTime.test(window.latest)) {
    labels.push(window.earliest === window.latest ? window.earliest : `${window.earliest}–${window.latest}`);
  }
  const guests = draft?.partySize;
  const party = guests && Number.isInteger(guests) && guests <= 100 && guests > 0 ? `${guests} ${guests === 1 ? "guest" : "guests"}` : undefined;
  if (party) labels.push(party);
  const budget = draft?.budgetPerPerson;
  if (budget?.currency === "JPY" && Number.isSafeInteger(budget.max) && budget.max > 0) {
    labels.push(`Up to ¥${budget.max.toLocaleString("en-US")} per guest`);
  }
  const title = `Restaurants in ${area}${party ? " for " + party : ""}`;
  const restaurants = (state.presentedResults?.candidateIds ?? []).map((id, index) => {
    const evidence = state.readEvidence.filter(item => item.candidateId === id && Date.parse(item.observedAt) <= Date.parse(sharedAt))
      .toSorted((a,b) => Date.parse(b.observedAt) - Date.parse(a.observedAt)).flatMap(item => publicRestaurantEvidence(item) ?? []);
    const source = evidence.find(item => item.name) ?? evidence[0];
    const address = source?.address ?? evidence.find(item => item.address)?.address;
    // A Place ID can be used for a Maps link. Names, addresses and imagery
    // originating only in Google Places are not copied into the snapshot.
    const placeId = state.candidates.find(item => item.restaurant.id === id)?.restaurant.sourceIds.googlePlaces;
    const maps = placeId && /^[A-Za-z0-9_-]{8,256}$/.test(placeId) ? {
      label: "Google Maps", url: `https://www.google.com/maps/search/?api=1&query=restaurant&query_place_id=${placeId}`,
    } : undefined;
    const link = source?.link ?? maps;
    const offers = draft?.target?.goal === "AVAILABILITY" && state.availabilityChecks[id]?.status === "AVAILABLE"
      ? (state.availability[id] ?? []).filter(offer => offer.restaurantId === id && offer.partySize === guests
        && (offer.source === "TABELOG" || offer.source === "TABLECHECK")
        && Number.isFinite(Date.parse(offer.dateTime)) && Date.parse(offer.checkedAt) <= Date.parse(sharedAt)) : [];
    const slots = [...new Map(offers.map(offer => [offer.dateTime, {dateTime: offer.dateTime, guests: offer.partySize}])).values()];
    const checkedAt = offers.length ? offers.map(offer => offer.checkedAt).sort().at(-1) : undefined;
    return { name: source?.name ?? `Restaurant ${index + 1}`, ...(address ? {address} : {}),
      ...(link ? {link} : {}), slots, ...(checkedAt ? {checkedAt} : {}),
      confirmWithRestaurant: (state.presentedResults?.conditionStates[id] ?? []).some(condition => condition.requiresRestaurantConfirmation === true) };
  });
  return {title, labels, sharedAt, restaurants};
}
