# ADR-0050: Two-line B1 handoff presentation

## Status

Accepted — Document revision 0.4, 2026-12-09 (Asia/Shanghai).

The initial decision was approved on 2026-10-29. Phase 3e-3b-2 moves plan selection and booking terms into a confirmation panel. ADR-0049 retains authority over the source evidence and departure action.

## Context

Users need to see which time they selected, what they will select on the source site, and what the restaurant or platform charges before they leave Keenway.

## Decision

1. A departure button still names only fields carried by the server-checked link, using `filled in`. It does not assert source-side selection or booking.
2. Below the outlet name, show one confirmation panel with shared label and value edges. Show a single time as plain text or multiple times in a dropdown. Show a separate Price row only when no Plan is present. Preserve the per-guest or total basis as the user switches slots. Divide the reservation, restaurant terms, and system fee with hairlines when those groups exist.
3. Show an evidenced plan name once. Put the selected meal price and source-specific selection cue under the plan name. If the plan repeats the same amount, show just the price basis before the cue. Keep the card requirement in plain text and cancellation terms full-width. Ordinarily show the English summary. For a verified bilingual conflict, show “Differs by language” in the same style as other right-column values. Show the English-language summaries of the English and Japanese pages in that order, labeled by source language. Keep original quotations and citations under Source outside the panel. Show the evidenced Tabelog system fee in its own row and the restaurant-cancellation refund condition on the next line. Center the departure button and its applicable hints below the panel.
4. ADR-0049 continues to own current outlet/slot/source identity, freshness, both server URL checks, source-cache provenance, allowed URLs and parameters, workflow-page restrictions, card/fee evidence, explicit departure and durable once-only USER_REPORTED feedback.
5. The Web copy omits `e.g.` from the home placeholder. Availability has its own first line, and evidence metadata reads `TableCheck, checked 14:32` on the second line only when backed by current evidence. Values remain examples and must come from the actual projection or declared fixture.

## Consequences

- The confirmation panel groups reservation details and booking terms. Evidence remains available in the Source disclosure.
- Existing G1 evidence and B1 link generation are reused. This decision grants no additional reads, model calls, form fill, submission, authorization, State or Schema change.
- Presentation may be restructured in the Web projection during frontend slice 1; no parallel legacy execution path is introduced.

## Alternatives considered

- Keep all hints on one line: rejected by the user because picking and checking compete for attention.
- Hide the conflict warning to shorten the departure area: rejected; it remains visible beside cancellation terms.
- Rewrite ADR-0049's original Decision: rejected; its historical rule is retained with an explicit supersession reference.

## Related documents

- [ADR-0049](0049-source-bound-b1-booking-handoff.md)
- [Visual Direction](../product/VISUAL-DIRECTION.md)
- [MVP PRD](../product/MVP-PRD.md)
- [User Flows](../product/USER-FLOWS.md)
