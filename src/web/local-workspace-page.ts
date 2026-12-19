import { WORKSPACE_STYLES } from "./workspace-styles.js";

// Inline geometry from https://lucide.dev/icons/panel-left; no runtime icon dependency.
const SIDEBAR_ICON = '<svg class="sidebar-open-icon" viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="4"/><path d="M9 3v18"/></svg>';

export const LOCAL_WORKSPACE_PAGE = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1,interactive-widget=resizes-content"/>
<title>Keenway — Your plans</title>
<style>
${WORKSPACE_STYLES}</style></head>
<body>
<!-- Lucide panel-left icon license (including upstream Feather notice):
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

-->
<div id="landing-atmosphere" aria-hidden="true" data-mode="off" data-active="false" data-renderer="static"><canvas id="landing-waves" hidden></canvas></div>
<section id="login" hidden><h1>Welcome to Keenway</h1><p>Sign in to continue your plans.</p>
<form id="login-form"><label for="access-token">Access token</label><input id="access-token" autocomplete="off" required/><button class="primary">Sign in</button></form>
<p id="login-error" role="alert" hidden></p><p>Local Fixture access: praxis-fixture-a. No real reservations.</p></section>
<div id="app" hidden>
<header id="topbar"><button id="menu" aria-label="My plans" aria-expanded="false" aria-controls="plans">${SIDEBAR_ICON}</button><a href="#" id="brand" class="brand" aria-label="Keenway home">Keenway<span class="cursor"></span></a><button id="new-case">New plan <span aria-hidden="true">+</span></button></header>
<div id="backdrop" hidden></div><aside id="plans" aria-label="My plans"><div id="plans-brand"><button id="collapse-plans" aria-label="Collapse sidebar" aria-controls="plans">${SIDEBAR_ICON}</button></div><div id="plans-heading"><h2>My plans</h2></div><nav id="case-list"></nav><details id="profile"><summary><span id="profile-avatar" aria-hidden="true">P</span><span id="profile-label">Profile</span></summary><p id="profile-name" hidden></p><button id="logout">Sign out</button></details></aside>
<main><section id="home"><h1>What do you want to plan?</h1><div id="home-composer"></div></section>
<section id="case-workspace" hidden><div id="topbar-sentinel" aria-hidden="true"></div><div id="reconnecting" role="status" hidden>Reconnecting…</div><div class="workspace-head"><h1 id="case-title"></h1></div><div class="workspace-conditions"><div id="request-conditions" aria-label="Plan conditions"></div>
<div class="workspace-actions"><div id="share-control" hidden><button id="share" type="button" aria-label="Share" title="Share" aria-haspopup="dialog" aria-expanded="false" aria-controls="share-panel"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 11v7.5A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5V11M7.5 7.5 12 3l4.5 4.5M12 3v12"/></svg></button></div><button id="saved" type="button" aria-label="Saved" title="Saved"><svg class="saved-icon" aria-hidden="true" viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg><span id="saved-count" hidden>0</span></button></div></div>
<p id="understanding-error" role="status" hidden>Couldn't read that. Try rephrasing?</p>
<p id="scope-notice" class="muted" role="status" hidden></p>
<section id="progress" aria-label="Search progress" hidden><div id="stages"></div><button id="stop">Stop</button></section>
<details id="revision-changes" hidden><summary><span id="added-count"></span><span id="removed-count"></span><span id="revision-chevron" aria-hidden="true"></span></summary><ul id="removed-list"></ul></details>
<section id="feedback" hidden><div class="feedback-head"><p>Did you get the booking?</p><button id="feedback-dismiss" aria-label="Skip booking feedback" data-answer="SKIP">×</button></div><div class="answers"><button data-answer="YES">Yes</button><button data-answer="NO">Not yet</button></div></section>
<p id="replenishment-notice" role="status" class="muted" hidden>No more matching restaurants found this time.</p>
<section id="candidate-panel" hidden><article class="candidate" id="candidate-card"><div class="photo-frame"><div class="photo"><button id="cover-open" aria-label="Open restaurant photos" hidden><img id="cover-image" class="card-media" alt="" decoding="async"></button><span class="initial" id="restaurant-initial"></span><span id="no-photo"><svg class="photo-placeholder" viewBox="0 0 24 24" role="img" aria-label="Image placeholder"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8" cy="8" r="1.5"/><path d="m4 17 5-5 4 4 3-3 4 4"/></svg></span><button id="bookmark" aria-label="Save for later" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></button></div><p id="cover-photo-source" class="photo-credit" hidden></p></div><div class="card-head"><h2 id="restaurant-name"></h2><button id="details-button">About <span aria-hidden="true">›</span></button></div><div id="key-facts"></div><p id="availability"><span>Availability</span> <span id="availability-status"></span></p><div id="delivery-slots" class="muted"></div><div id="delivery-conditions"></div><p id="recommendation"></p><div id="source-categories" hidden aria-label="Source cuisine classifications"></div><button id="choose" class="primary"><span id="choose-title">Let's book</span><span class="recheck-spinner" aria-hidden="true"></span></button><div id="card-actions"><div id="card-pagination" role="group" aria-label="Browse restaurants"><button id="previous" aria-label="Previous restaurant">←</button><span id="card-counter" aria-live="polite" aria-atomic="true"></span><button id="next" aria-label="Next restaurant">→</button></div></div></article></section>
<section id="details" class="panel" hidden><button id="details-back" class="view-back">← Back</button><h2 id="details-name"></h2><p id="evidence" hidden></p><section id="place-photos" hidden aria-label="Restaurant photos"><div class="photo-frame detail-photo-frame"><button id="detail-photo-open" aria-label="Open restaurant photos"><img id="detail-photo" alt="" decoding="async"></button><p id="detail-photo-source" class="photo-credit"></p></div><div id="detail-photo-controls" class="photo-controls" hidden><button id="detail-photo-previous" aria-label="Previous photo">←</button><span id="detail-photo-counter"></span><button id="detail-photo-next" aria-label="Next photo">→</button></div></section><div id="details-content"></div><section id="asked-history" hidden><h3>Q&A</h3><article id="asked-pending" class="asked-item" hidden><p id="asked-pending-question"></p><div class="asked-pending-status"><p class="muted" role="status">Checking the page…</p><button id="question-stop" hidden>Stop</button></div></article><article id="asked-latest" class="asked-item" hidden><p id="asked-question"></p><div id="asked-result"></div></article><div id="asked-earlier"></div></section><button id="refresh" class="quiet">Refresh availability</button><p id="details-refresh-status" class="muted" role="status" hidden>Refreshing…</p></section>
<section id="saved-panel" class="panel" hidden><button id="saved-back" class="view-back">← Back</button><h2>Saved</h2><div id="saved-list"></div><p id="saved-empty">No places saved yet.</p></section>
<section id="handoff" class="panel" hidden><button id="handoff-back" class="view-back">← Back</button><p id="handoff-provider" hidden><span id="handoff-recommended">Recommended</span><span id="handoff-provider-name"></span></p><h2 id="handoff-name"></h2><div id="handoff-confirmation" hidden><div class="handoff-section"><div class="handoff-summary-row" id="handoff-time-row"><label id="handoff-slot-label" class="handoff-summary-label" for="handoff-slot">Reservation</label><span class="handoff-slot-control handoff-summary-value"><select id="handoff-slot" aria-label="Booking time"></select><svg class="handoff-chevron" viewBox="0 0 12 12" aria-hidden="true"><path d="m2 4 4 4 4-4"/></svg></span></div><div class="handoff-summary-row" id="handoff-price-row" hidden><span class="handoff-summary-label">Price</span><span id="handoff-price" class="handoff-summary-value"></span></div></div></div><div id="handoff-source"></div><p id="handoff-unavailable" hidden>No current booking handoff is available. You can check the source website or refresh availability.</p><a id="departure" class="primary" href="#" target="_blank" rel="noopener"><span id="departure-title"></span><span class="recheck-spinner" aria-hidden="true"></span></a><p id="departure-fields" class="muted"></p><p class="hint" id="verification-hint" hidden></p><a id="direct-source" href="#" target="_blank" rel="noopener noreferrer">Go to source website ↗</a></section>
<section id="batch-end" class="panel" hidden><button id="batch-back" class="view-back">← Back</button><h2>Any of these work?</h2><div id="end-options"><button id="end-adjust" class="quiet">Adjust</button><button id="find-more" class="primary">Find more</button></div></section>
<section id="empty-state" class="panel" hidden><p id="empty-message"></p><div class="empty-actions"><button id="empty-adjust">Adjust</button><button id="empty-more" class="primary">Find more</button><button id="empty-retry" class="primary">Try again</button><button id="empty-alternative" class="primary" hidden></button></div></section><p id="partial-source-note" class="muted" hidden>Some sources couldn't be checked.</p>
<p id="clarification-reply" hidden></p>
<div id="messages" aria-live="polite"></div>
<button id="use-location" hidden>Use my location</button><p id="mode-note" hidden></p></section>
<p id="error" role="alert" hidden></p>
<div id="workspace-composer" hidden></div>
<form id="composer" novalidate><textarea id="message" aria-label="Plan message" rows="1"></textarea><button id="send" aria-label="Send"><svg viewBox="0 0 24 24"><path d="m6 11 6-6 6 6M12 5v15"/></svg></button></form>
</main><div id="answer-backdrop" hidden></div><section id="answer-sheet" role="dialog" aria-modal="true" aria-labelledby="answer-place" tabindex="-1" hidden><button id="answer-dismiss" aria-label="Close answer"></button><header class="answer-head"><h2 id="answer-place"></h2><button id="answer-close" aria-label="Close answer">×</button></header><p id="answer-question"></p><div id="question-result"></div></section></div>
<dialog id="share-panel" aria-labelledby="share-title" aria-describedby="share-notice">
  <div class="share-content">
    <div class="share-header"><h2 id="share-title">Shareable public link</h2>
      <button type="button" id="share-close" aria-label="Close" autofocus><svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg></button>
    </div>
    <div class="share-link-row">
      <span id="share-progress" role="status">Creating link…</span>
      <a id="share-url" target="_blank" rel="noopener noreferrer" hidden></a>
      <span id="share-status" role="status"></span>
      <button id="share-copy" type="button" disabled>
        <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="8" y="3" width="13" height="15" rx="2"/><path d="M16 21H5a2 2 0 0 1-2-2V7"/></svg>
        <span id="share-copy-label">Copy link</span>
      </button>
    </div>
    <textarea id="share-manual" aria-label="Share link" rows="2" spellcheck="false" readonly hidden></textarea>
    <div id="share-notice">
      <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.8v.2"/></svg>
      <p>Anyone with the link can view and reshare these results.</p>
    </div>
    <div class="share-destinations">
      <a id="share-x" aria-label="Share on X" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#000"/><path fill="white" fill-rule="evenodd" d="M11 11h8.2l6.57 9.43L34 11h2.6l-9.68 11.08L37.3 37h-8.2l-7.06-10.13L13.2 37h-2.63l10.32-11.79Zm3.84 2L30.1 35h3.37L18.19 13Z"/></svg>
        X
      </a>
      <a id="share-reddit" aria-label="Share on Reddit" target="_blank" rel="noopener noreferrer">
        <svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="24" fill="#ff4500"/>
          <path d="m24 19 1.9-9.2 7 1.5" stroke="white" fill="none" stroke-width="1.6"/>
          <g fill="white"><circle cx="34.7" cy="11.8" r="2.9"/><circle cx="11.7" cy="22.6" r="3.7"/><circle cx="36.3" cy="22.6" r="3.7"/><ellipse cx="24" cy="26.9" rx="14.1" ry="9.7"/></g>
          <g fill="#ff4500"><circle cx="18.5" cy="25.6" r="2.5"/><circle cx="29.5" cy="25.6" r="2.5"/></g>
          <path d="M18.6 31c2.8 2.4 8 2.4 10.8 0" fill="none" stroke="#ff4500" stroke-width="1.6"/>
        </svg>
        Reddit
      </a>
    </div>
  </div>
</dialog>
<dialog id="photo-viewer" aria-labelledby="photo-place"><header><h2 id="photo-place"></h2><button id="photo-close" aria-label="Close photos">Close</button></header><div class="viewer-image-frame"><img id="large-photo" alt="" decoding="async"><p id="photo-source" class="photo-credit"></p></div><div id="photo-controls" class="photo-controls"><button id="photo-previous" aria-label="Previous photo">←</button><span id="photo-counter"></span><button id="photo-next" aria-label="Next photo">→</button></div></dialog>
<script src="/assets/landing.js"></script><script type="module" src="/assets/workspace/entry.js"></script>
</body></html>`;

export const PILOT_WORKSPACE_PAGE = LOCAL_WORKSPACE_PAGE
  .replace("<body>", '<body data-auth-mode="PILOT">')
  .replace(/<section id="login" hidden>[\s\S]*?<\/section>/, "")
  .replace("</style>", `
.pilot-feedback{margin:16px 0;color:#5F6275;font-size:13px}.pilot-feedback button{margin:4px}.pilot-feedback input{font:inherit;color:#15172B;background:white;border:1px solid #dce0ee;border-radius:8px;padding:6px;max-width:100%}.pilot-feedback form label{display:block}
#profile .pilot-feedback{padding:0 4px;text-align:center}#profile .pilot-feedback a{color:#3D5AFE}
</style>`)
  .replace('<button id="logout">Sign out</button>', `
<p class="pilot-feedback">Beta · Results subject to source websites · <a href="/privacy">Privacy</a></p><button id="logout">Sign out</button>`)
  .replace('<button data-answer="NO">Not yet</button></div></section>', `
<button data-answer="NO">Not yet</button></div>
<form id="pilot-booking-feedback" class="pilot-feedback" hidden>
<label for="pilot-booking-note">Which place &amp; how did you book (or what got in the way)?</label>
<input id="pilot-booking-note" maxlength="500" placeholder="Optional note"><button id="pilot-booking-save">Save feedback</button></form></section>`);
