# Keenway Web visual direction

- Status: Accepted
- Document revision: 1.3
- Last updated: 2026-12-16
- Source of truth for: current English Web presentation
- Related ADRs: [ADR-0049](../decisions/0049-source-bound-b1-booking-handoff.md) · [ADR-0050](../decisions/0050-two-line-handoff-presentation.md)
- Related documents: [User flows](USER-FLOWS.md) · [Workspace](../architecture/AGENT-GATEWAY-AND-WORKSPACE.md)
- Evidence status: current source contract. See [STATUS](../STATUS.md) and the validation ledger for verified scope. Native-device keyboard, zoom and other device-specific behavior have a separate acceptance scope.

Historical originals: [Round 6–28 specification](../superseded/product/VISUAL-DIRECTION-ARCHIVE-20261202.md) · [pre-DM Sans direction](../history/VISUAL-DIRECTION-BEFORE-DM-SANS-20261117.md).

## Hard Design Tokens & Prohibitions

Use this table as the design baseline for every Web view. Apply existing, explicitly approved responsive and accessibility treatments where documented.

| Area | Required |
| --- | --- |
| Typography | Use locally served DM Sans via `--ui-font`. Body text is `15px`. Helper text, confirmation panels and capsules are `13px`. Main headings are `24px` and card titles are `20px`. |
| Color | Surface `#fff`, secondary surface `--fill: #F5F6F9`, primary text `--ink: #15172B`, secondary text `--ink-3: #5F6275`, dividers `--line: #E3E5EC` and brand `--brand: #3D5AFE`. |
| Safety warning | Use `--warn: #B45309` only for the unverified allergy or medical safety status and reminder. Keep the wording at `13px` with `1.45` line height. Use text color only, with no colored surface or border. |
| Radius and spacing | White cards use `24px` radius and `padding: 16px`. Secondary pale-gray panels use `14px` radius and `padding: 14px 16px`. Divide groups with `.5px solid var(--line)`. |
| Key-value tables | Use a single pair of alignment axes per card. Left labels use `var(--ink-3)` and weight `400`. Right values use `var(--ink)` and weight `600`. An unverified allergy or medical safety status uses the registered warning color and keeps weight `600`. |
| Language | Translate foreign-language source text for the English-facing main card and confirmation panel. Keep untranslated source wording, such as Japanese cancellation text, inside the collapsed Source disclosure. |
| Prohibitions | Approval is required for a new color, corner radius or font-weight exception. White capsules are reserved for interactive controls. |

## Foundations and public entry

- Serve DM Sans locally for text, branding and numbers. Use white surfaces, ink `#15172B`, secondary text `#5F6275`, and brand `#3D5AFE`. Use spacing to establish hierarchy. Confirmed and Not checked use secondary text. About and Handoff use ink. Source links use secondary text with the source-link affordance. Keep blue for primary actions and functional emphasis such as the cursor, active progress, saved bookmark, quote rule and selected time.
- Align the Keenway brand origin across `/login`, the code step, `/privacy` and the workspace. At widths ≥960px the bar is 76px with brand origin at (28px, 26px). Below 960px the bar is 64px with origin at (20px, 20px). Keep desktop auth headlines on one line from 820px. Keep the centered home heading on one physical line, including at 360px.
- Center email and code text. Inputs and blue primary submit buttons have pill corners. Native focus outlines and validation popups are suppressed in these inputs. Forms use `novalidate` with inline `.shake` feedback. Preserve zero horizontal overflow on the real desktop and mobile templates.
- The landing atmosphere and progress orb respect reduced motion. The orb signals understanding, finding and presenting. Empty visual layers leave no unused content space.

## Workspace shell, navigation and scroll

- The sidebar collapses on desktop. The desktop sidebar is 224px. The mobile My plans drawer occupies `min(208px, 56vw)` and opens above the top bar with a full-viewport scrim. Keep Brand, heading, plan entries and controls aligned, retain narrow-screen inline gutters and avoid horizontal overflow. On the narrowest layout the drawer brand drops its extra inline inset. Preserve the draft across drawer and sidebar toggles. The profile avatar and username are centered as a group. Pilot feedback and Log out are separately centered. Long usernames remain one line with ellipsis.
- New plan, About, Share and Saved stay transparent at rest. Share and Saved use 18px icons with 12px between them. Align the rightmost icon or count with the card edge. Use a light fill only on fine-pointer hover. On touch screens, extend the targets to 44px tall and split the 2px button gap equally. Mouse, touch and keyboard use real hit targets and visible focus where applicable. Arrow browsing respects inputs, editors and dialogs.
- Plan headings wrap naturally. Show up to two lines by default. Expose expansion semantics and keyboard activation only when the text is clipped, then allow the full title to wrap. Reset the expansion when switching plans.
- At desktop widths with a non-overlay scrollbar, keep the classic scrollbar at the viewport edge and keep the 612px content column aligned with its composer. Verify both expanded and collapsed sidebar. On mobile, keep inline gutters and the composer clear of the visual viewport, including a nonzero vertical offset.
- Keep Reconnecting compact, centered and sticky after a sustained disconnect. Space it evenly between topbar and title. Focus may reveal the end of a clarification once, including keyboard resize, without pulling back subsequent scroll. Preserve About reading position and unsent input.

## Cards, conditions and photos

- Align availability and condition labels/values on baselines with a clear gap. Leave no empty recommendation or slot block. Time buttons use 8px corners and compact padding. Use the pale brand selected state and keep the main booking action visually distinct. Batch-end Adjust and Find more share equal widths and at least 48px height.
- Keep address, price and distance separate. Only clamp the card address to two lines and remove optional leading Japan or Japanese postal prefix for card display. About preserves the full source address and qualifiers.
- Display distance against the actual anchor. Use `N m from you` for a user location, `N m from <place>` for a named center, and `N m away` when no trustworthy anchor label is available.
- Use 16px mobile composer and editor inputs. Open mobile condition editors in-flow after the capsules with horizontal snap disabled while editing. Preserve text and real navigation across saves. Retain actual tap, wheel and keyboard access.
- Card photos use a 16:9 desktop box and compact mobile treatment. Reuse the authenticated cover renderer and the About gallery of up to eight distinct photos, with a full-screen viewer. Use a quiet placeholder for missing images. A photo failure leaves the candidate, Q&A and B1 available on their own evidence.
- Show Google Maps and every returned author attribution with its source links. Show the merchant credit or `Source: <domain>` for website photos. Keep a compact corner credit only when it fits. Otherwise render the full credit below the photo with wrapping. Keep real photo navigation controls and native pinch/pan behavior. At 1× the horizontal swipe path is touch-only, and above the zoom threshold script does not change the photo. Mouse dragging never flips or opens it.

## About, Q&A and B1 presentation

- About shows the current outlet in the composer hint. A focused Adjust hint persists until blur. An empty view clears when a new request begins and restores appropriate recovery controls on failure. A pending question puts status and Stop on one row.
- Group quotations by exact source URL and read time, retaining the original text, language, qualifiers, and provenance. Collapse Source initially. Opening disclosures keeps their horizontal origin and summary position, relative to the sheet for bottom dialogs. A group owns the frame and padding. Each source footer uses the source label and Tokyo date when known. Legacy ambiguous time stays undated. Keep merchant credit links legible and avoid redundant headings or identical quote text.
- Show structured price or condition text with its attached source. Render longer materially distinct quotations as originals. Compact provenance-only material retains its source footer. A category summary is redundant only when its full normalized text is already visibly quoted. Removed-result names use verified human-facing links when available.
- Answer sheets retain the drag handle, place/close header, question and bottom safe-area clearance. Answer wording and quoting are governed by [ADR-0046](../decisions/0046-observed-actions-and-source-quoted-answers.md).
- Reserve a transparent `1.5px` composer border. While focused and idle, use the approved blue-violet palette (`#E8ECFF`, `#AAB6FD`, `#3D5AFE`) for a subtle 5.5-second border animation. For reduced motion, use a static `#AAB6FD` border. Sending keeps the `#F5F6F9` surface, updating placeholder and centered white icon spinner.
- For refreshable expired availability, show “Check availability” on the card or “Check availability again” in Handoff. During the refresh, show “Rechecking” with a 14px white spinner to its right and keep the action dimensions stable. Handoff uses one 14px pale gray confirmation panel. Reservation uses an aligned row. The selected meal price appears with the Plan cue when a plan is present, with only the price basis shown if the plan name contains the same amount. Otherwise the price has a separate aligned row. Hairlines divide the reservation, restaurant terms, and platform fee groups when present. Show a single time as plain text and multiple times in a dropdown. Give Plan, the plain-text card requirement, and Cancellation their own labels. For a verified bilingual conflict, align “Differs by language” with Cancellation and style it like the other right-column values. Show both source summaries in English, with the English page first. Keep the Japanese wording in the Source disclosure. Show Source below the panel when citations exist and align its left edge with the confirmation labels. Use the same 13px text scale for confirmation labels, notes and Source. Center the departure button and its hints. The feedback dialog has a centered title and centered Yes / Not yet controls with upper-right Close. Interaction and authority rules are defined in [User flows](USER-FLOWS.md).

## 第一段验收与停止点

第一段历史评审继续从[专题目录](../history/README.md#web-阶段复核)追溯。原验收文字见 [Round 6–28 快照](../superseded/product/VISUAL-DIRECTION-ARCHIVE-20261202.md) 及[合入前复核](../reviews/WEB-WORKSPACE-HANDOFF-DOCS-20261029.md)。现役视觉变更按 [Test 视觉矩阵](../skills/test/SKILL.md#web-前端视觉对齐与交互) 验证实际模板、展开子态和桌面/移动截图。
