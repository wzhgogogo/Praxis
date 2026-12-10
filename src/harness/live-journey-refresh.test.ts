import assert from "node:assert/strict";
import test from "node:test";
import type { AvailabilityOffer } from "../domains/restaurant/contracts.js";
import type { BookingHandoffView } from "../domains/restaurant/booking-handoff.js";
import { refreshedJourneyHandoff } from "./live-journey-refresh.js";

test("single-outlet REFRESH accepts only the target's current four-guest offer and exact B1", () => {
  const checkedAt = "2026-12-10T09:00:00Z";
  const offer = (id: string, partySize: number): AvailabilityOffer => ({
    id: `offer-${id}`, restaurantId: id, partySize, checkedAt, source: "TABELOG",
    expiresAt: "2026-12-10T09:10:00Z", dateTime: "2026-12-11T18:00:00+09:00", timezone: "Asia/Tokyo", bookingMode: "REQUEST", executionMode: "BROWSER",
  });
  const handoff = (id: string, offerId: string): BookingHandoffView => ({
    candidateId: id, offerId, checkedAt, provider: "TABELOG", url: "https://example.test/", directLabel: "Continue",
    continueLabel: "Continue", displayExpiresAt: "2026-12-10T09:10:00Z", knowledge: "SOURCE_OBSERVED_AVAILABILITY",
    linkCarries: ["DATE", "TIME", "PARTY_SIZE"], sourceSelection: "UNKNOWN", terms: [],
  });
  const a = handoff("A", "offer-A"), b = handoff("B", "offer-B");
  const view = { presentedCandidateIds: ["A", "B"], availability: { A: [offer("A", 4)], B: [offer("B", 4)] },
    availabilityChecks: { A: { slotRefresh: true as const, status: "AVAILABLE" as const, checkedAt, evidenceIds: [] } } };
  assert.equal(refreshedJourneyHandoff({ ...view, bookingHandoffs: [b] }, "A"), undefined);
  assert.equal(refreshedJourneyHandoff({ ...view, bookingHandoffs: [handoff("A", "wrong"), b] }, "A"), undefined);
  assert.equal(refreshedJourneyHandoff({ ...view, availability: { ...view.availability, A: [offer("A", 2)] }, bookingHandoffs: [a, b] }, "A"), undefined);
  assert.equal(refreshedJourneyHandoff({ ...view, bookingHandoffs: [{ ...a, checkedAt: "2026-12-10T08:59:00Z" }, b] }, "A"), undefined);
  assert.equal(refreshedJourneyHandoff({ ...view, bookingHandoffs: [b, a] }, "A"), a);
});
