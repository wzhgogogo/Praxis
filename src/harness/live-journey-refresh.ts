import type { RestaurantCaseView } from "../application/agent-workspace.js";

type RefreshView = Pick<RestaurantCaseView["restaurant"], "availability" | "availabilityChecks" | "bookingHandoffs" | "presentedCandidateIds">;

export function refreshedJourneyHandoff(view: RefreshView, candidateId: string) {
  const check = view.availabilityChecks[candidateId];
  if (check?.slotRefresh !== true || check.status !== "AVAILABLE" || !view.presentedCandidateIds?.includes(candidateId)) return undefined;

  return view.bookingHandoffs?.find(handoff => handoff.candidateId === candidateId && handoff.checkedAt === check.checkedAt
    && view.availability[candidateId]?.some(offer => offer.restaurantId === candidateId && offer.partySize === 4
      && offer.checkedAt === check.checkedAt && offer.id === handoff.offerId));
}
