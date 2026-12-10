import assert from "node:assert/strict";
import type { Page } from "playwright-core";
import type { BookingHandoffView } from "../domains/restaurant/booking-handoff.js";
import type { RestaurantCaseView } from "../application/agent-workspace.js";

type RefreshView = Pick<RestaurantCaseView["restaurant"], "availability" | "availabilityChecks" | "bookingHandoffs" | "presentedCandidateIds">;

export function refreshedJourneyHandoff(view: RefreshView, candidateId: string) {
  const check = view.availabilityChecks[candidateId];
  if (check?.slotRefresh !== true || check.status !== "AVAILABLE" || !view.presentedCandidateIds?.includes(candidateId)) return undefined;

  return view.bookingHandoffs?.find(handoff => handoff.candidateId === candidateId && handoff.checkedAt === check.checkedAt
    && view.availability[candidateId]?.some(offer => offer.restaurantId === candidateId && offer.partySize === 4
      && offer.checkedAt === check.checkedAt && offer.id === handoff.offerId));
}

export async function openJourneyHandoff(page: Page, selection?: BookingHandoffView): Promise<void> {
  if (selection) await page.locator(`#delivery-slots .slot-time[data-offer-id=${JSON.stringify(selection.offerId)}]`).click();
  await page.locator("#choose").click();
  await page.locator("#handoff-confirmation").waitFor({ timeout: 8_000 });
  if (selection) {
    assert.equal(await page.locator("#departure").getAttribute("href"), selection.url);
  }
}
