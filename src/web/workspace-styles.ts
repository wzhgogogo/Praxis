export const WORKSPACE_STYLES = `
/* Fonts and design tokens */

@font-face {
  font-family: 'DM Sans';
  src: url('/assets/dm-sans.woff2') format('woff2');
  font-weight: 100 1000;
  font-display: swap;
}

:root {
  --ink: #15172B;
  --ink-3: #5F6275;
  --line: #E3E5EC;
  --warn: #B45309;
  --fill: #F5F6F9;
  --brand: #3D5AFE;
  --surface: #fff;
  --radius-card: 24px;
  --card-inset: 16px;
  --radius-subpanel: 14px;
  --subpanel-block-inset: 14px;
  --radius-media: 12px;
  --touch: 44px;
  --ui-font: 'DM Sans','PingFang SC','Hiragino Sans GB','Hiragino Sans','Microsoft YaHei UI','Noto Sans CJK SC',sans-serif;
  font-family: var(--ui-font);
  font-size: 15px;
  line-height: 1.5;
  color: #15172B;
  background: #fff;
  font-variant-numeric: tabular-nums;
}

/* Base styles and shared controls */

*,*::before,*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  line-height: 1.5;
  font-family: var(--ui-font);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}

button,input,textarea,select {
  font: inherit;
  font-family: var(--ui-font);
  color: inherit;
  line-height: 1.4;
}

button,a {
  -webkit-tap-highlight-color: transparent;
}

button {
  cursor: pointer;
  border: 0;
  background: transparent;
  padding: 10px 12px;
  border-radius: 999px;
}

button:disabled {
  opacity: .45;
  cursor: default;
}

button:focus-visible,a:focus-visible,select:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}

input[type=text]:focus-visible,input[type=search]:focus-visible,input:not([type]):focus-visible,.condition-editor input:focus-visible {
  outline: none;
}

a {
  color: inherit;
  text-decoration: none;
}

h1,h2,h3,p {
  margin: 0;
}

h1,h2 {
  font-size: 24px;
  font-weight: 600;
  letter-spacing: -0.025em;
}

h3 {
  font-size: 17px;
  font-weight: 600;
  line-height: 1.3;
}

.muted {
  color: #5F6275;
  font-size: 13px;
  line-height: 1.55;
}

[hidden] {
  display: none!important;
}

.primary {
  background: #3D5AFE;
  color: #fff;
  border-radius: 999px;
  min-height: 52px;
  padding: 12px 24px;
  font-weight: 600;
  line-height: 1.4;
  text-decoration: none;
  width: 100%;
}

.primary small {
  display: block;
  font-size: 13px;
  font-weight: 400;
  margin-top: 3px;
}

.quiet {
  background: #F5F6F9;
}

svg {
  width: 22px;
  height: 22px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.5;
  stroke-linecap: round;
  stroke-linejoin: round;
  vertical-align: middle;
}

/* Topbar */

#topbar.scrolled {
  box-shadow: none;
}

#topbar {
  height: 72px;
  padding: 14px 20px;
  display: flex;
  align-items: center;
  gap: 10px;
  background: transparent;
  position: sticky;
  top: 0;
  z-index: 8;
  border: 0;
}

.brand {
  font: 700 24px var(--ui-font);
  letter-spacing: -0.03em;
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  line-height: 1;
}

.cursor {
  width: 8px;
  height: 1cap;
  background: #3D5AFE;
  display: inline-block;
  flex: none;
}

.working .cursor {
  animation: blink 1s steps(2,start) infinite;
}

.brand.orb-synced .cursor {
  animation: none;
  opacity: var(--orb-opacity,1);
}

#new-case {
  margin-left: auto;
  font-size: 13px;
  font-weight: 500;
  background: transparent;
  padding: 8px 14px;
}

#menu {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  width: 32px;
  height: 32px;
  padding: 6px;
  color: var(--ink-3);
}

#menu svg {
  width: 20px;
  height: 20px;
}

/* Sidebar */

#plans {
  position: fixed;
  inset: 72px auto 0 0;
  width: min(208px,56vw);
  background: #fff;
  z-index: 8;
  padding: 24px 20px;
  border-right: .5px solid #E3E5EC;
  display: flex;
  flex-direction: column;
}

#plans-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-left: 12px;
  margin-bottom: 6px;
}

#plans-heading h2 {
  font-size: 12px;
  font-weight: 500;
  color: var(--ink-3);
  letter-spacing: 0;
}

#collapse-plans {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  position: relative;
  flex: none;
  width: 32px;
  height: 32px;
  padding: 6px;
  margin-inline-end: -8px;
  color: var(--ink-3);
}

#collapse-plans svg {
  width: 20px;
  height: 20px;
}

#plans-brand {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 40px;
  flex: none;
  padding-left: 12px;
  margin: -6px 0 28px;
}

.case-link {
  display: block;
  width: 100%;
  text-align: left;
  white-space: normal;
  border-radius: 14px;
  padding: 12px;
  line-height: 1.4;
}

.case-link.active {
  background: #F5F6F9;
}

.case-link span {
  display: block;
  font-weight: 600;
}

.case-link small {
  font-size: 13px;
  color: #5F6275;
  margin-top: 4px;
  display: block;
}

#case-list {
  overflow: auto;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

#profile {
  padding-top: 16px;
  border-top: .5px solid #E3E5EC;
  font-size: 13px;
}

#profile summary {
  list-style: none;
  padding: 10px 0;
  font-weight: 600;
}

#profile summary::-webkit-details-marker {
  display: none;
}

#logout {
  display: block;
  font-size: 13px;
  margin: 0 auto 2px;
  padding: 6px 0;
  text-decoration: underline;
}

#backdrop {
  position: fixed;
  inset: 72px 0 0;
  background: rgba(21,23,43,.16);
  z-index: 7;
}

/* Home and workspace layout */

main {
  max-width: 660px;
  margin: auto;
  padding: 28px 24px 40px;
}

#home {
  min-height: 62vh;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 32px;
}

#home h1 {
  text-align: center;
  white-space: nowrap;
  font-size: clamp(20px,5.6vw,28px);
  letter-spacing: -0.02em;
}

html {
  scroll-padding-bottom: var(--composer-clearance,120px);
}

body:has(#case-workspace:not([hidden])) {
  height: 100dvh;
  overflow: hidden;
}

#case-workspace {
  height: calc(100dvh - 72px - 68px);
  overflow-y: auto;
  overflow-x: hidden;
  padding-inline: 24px;
  margin-inline: -24px;
  padding-bottom: var(--composer-clearance,120px);
  scroll-padding-bottom: var(--composer-clearance,120px);
}

#topbar-sentinel {
  height: 1px;
  margin-bottom: -1px;
  pointer-events: none;
}

.workspace-head {
  display: flex;
  align-items: baseline;
  gap: 12px;
  justify-content: space-between;
  margin-bottom: 14px;
}

.workspace-head,.workspace-conditions,#revision-changes,#progress,#feedback,#understanding-error,#partial-source-note,#messages,#use-location,#mode-note {
  margin-left: 0;
  margin-right: 0;
}

#case-title {
  font-size: 24px;
  line-height: 1.3;
  text-wrap: wrap;
  -webkit-tap-highlight-color: transparent;
}

.title-chunk { white-space: nowrap; }

#case-title.expanded {
  -webkit-line-clamp: unset;
}

#case-title[aria-expanded] {
  cursor: pointer;
}

#case-title:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}

.workspace-conditions {
  display: flex;
  min-height: 32px;
  align-items: center;
  gap: 8px;
  margin-bottom: 20px;
}

.workspace-actions {
  display: inline-flex;
  flex: none;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

#share, #saved, #share-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  min-width: 32px;
  height: 32px;
  padding: 0;
  border-radius: 999px;
  background: var(--fill);
  color: var(--ink);
}

#saved {
  gap: 5px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
}

#saved:has(#saved-count:not([hidden])) { padding-inline: 10px; }
#saved-count { color: var(--ink-3); }

#share svg, #saved .saved-icon {
  width: 16px;
  height: 16px;
  flex: none;
}

#share-close svg { width: 18px; height: 18px; flex: none; }

@media (pointer: coarse) {
  .workspace-conditions { gap: 9px; }
  #share, #saved { position: relative; }
  /* Split the 6px gap at its midpoint and extend outward for 44px touch targets. */
  #share::before, #saved::before { content: ""; position: absolute; }
  #share::before { inset: -6px -3px -6px -9px; }
  #saved::before { inset: -6px -9px -6px -3px; }
  #share-close {
    min-width: var(--touch);
    height: var(--touch);
  }
}

@media (hover: hover) and (pointer: fine) {
  #share:hover, #saved:hover { background: #E9ECF2; text-decoration: none; }
  #share-close:hover { background: var(--fill); text-decoration: none; }
  #share-url:hover { color: var(--brand); text-decoration: none; }
  .share-destinations a[href]:hover { text-decoration: underline; text-underline-offset: 3px; }
}

#share-panel {
  --share-inset: clamp(16px, 4vw, 24px);
  --share-offset: 0px;
  inset: 0 0 0 var(--share-offset);
  width: min(552px, calc(100% - var(--share-offset) - 32px));
  max-width: none;
  max-height: calc(100dvh - 32px);
  border: 0;
  border-radius: var(--radius-card);
  margin: auto;
  padding: 0;
  background: var(--surface);
  color: var(--ink);
  box-shadow: 0 12px 48px rgba(21,23,43,.12);
}

@media (min-width: 960px) {
  body:not(.sidebar-collapsed) #share-panel { --share-offset: 224px; }
}

#share-panel::backdrop { background: rgba(21,23,43,.34); }
body:has(#share-panel[open]) { overflow: hidden; }

.share-content { padding-top: var(--share-inset); }

.share-header, .share-link-row, #share-notice {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-inline: var(--share-inset);
}

.share-header { justify-content: space-between; }
#share-title { font-size: 20px; font-weight: 600; line-height: 1.3; }
#share-close { flex: none; margin-right: -6px; background: transparent; color: var(--ink-3); }

.share-link-row {
  background: var(--fill);
  border-radius: 999px;
  padding: 6px 6px 6px 18px;
  margin-top: 16px;
}

#share-url, #share-progress {
  min-width: 0;
  flex: 1;
  padding: 0;
  font-size: 15px;
  border: 0;
  background: transparent;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

#share-url { text-decoration: none; }

#share-manual {
  display: block;
  width: calc(100% - 2 * var(--share-inset));
  margin: 8px var(--share-inset) 0;
  padding: 14px 16px;
  background: var(--fill);
  border: 0;
  border-radius: 14px;
  color: var(--ink);
  font: inherit;
  font-size: 13px;
  line-height: 1.45;
  field-sizing: content;
  overflow-wrap: anywhere;
  resize: none;
}

#share-copy {
  flex: none;
  display: inline-flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  width: 136px;
  min-height: var(--touch);
  padding: 0 12px;
  color: var(--surface);
  background: var(--brand);
  font-size: 15px;
  font-weight: 600;
}

#share-copy svg, #share-notice svg { flex: none; width: 16px; height: 16px; stroke-width: 1.5; }
#share-notice { align-items: flex-start; margin-block: 20px; color: var(--ink-3); font-size: 13px; }
#share-notice svg { margin-top: 2px; }
#share-notice p { text-wrap: pretty; line-height: 1.55; }

.share-destinations {
  display: flex;
  justify-content: center;
  gap: clamp(32px, 9vw, 52px);
  padding: 20px var(--share-inset);
  border-top: .5px solid var(--line);
}

.share-destinations a {
  display: grid;
  width: 64px;
  justify-items: center;
  gap: 8px;
  font-size: 13px;
  font-weight: 500;
}

.share-destinations a:not([href]) { opacity: .45; }
.share-destinations svg { width: 40px; height: 40px; stroke: none; }

#share-status {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}

.share-content:has(#share-manual:not([hidden])) #share-status {
  position: static;
  flex: 1;
  width: auto;
  height: auto;
  clip-path: none;
  color: var(--ink-3);
  font-size: 13px;
}

@media (max-width: 480px) {
  #share-copy { width: 116px; gap: 6px; }
  #share-url, #share-progress { font-size: 13px; }
}

#request-conditions {
  flex: 1;
  min-width: 0;
  font-size: 13px;
  color: #15172B;
  line-height: 1.4;
}

#progress {
  margin: 16px 0 22px;
}

#progress:not(.has-card) {
  margin: clamp(48px,11vh,104px) 0 28px;
}

/* Progress */

.stage {
  display: flex;
  align-items: center;
  gap: 12px;
  min-height: 34px;
  font-size: 13px;
  color: #5F6275;
  animation: appear .18s ease-out;
}

.stage .mark {
  height: 7px;
  width: 7px;
  border-radius: 50%;
  background: #15172B;
  flex: none;
}

.stage.pending .mark {
  background: #E3E5EC;
}

.stage.current .mark {
  height: 15px;
  width: 4px;
  border-radius: 0;
  background: #3D5AFE;
}

.stage.done {
  font-size: 13px;
  font-weight: 400;
  color: var(--ink-3);
}

.stage.done .mark {
  background: var(--ink-3);
}

.stage.current {
  font-size: 15px;
  color: var(--ink);
  font-weight: 600;
}

.stage.current .mark {
  animation: stage-pulse 1.1s ease-in-out infinite alternate;
}

.stage-count {
  font-size: 13px;
  font-weight: 500;
  color: var(--ink-3);
  margin-left: 6px;
  font-variant-numeric: tabular-nums;
}

#stop {
  margin: 6px 0 0;
  padding: 6px 0;
  text-decoration: underline;
  text-underline-offset: 3px;
  font-size: 13px;
}

#progress.has-card {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 4px 16px;
  margin: 4px 0 18px;
}

#progress.has-card .stage.current {
  align-items: baseline;
  font-size: 13px;
}

#progress.has-card .stage.current .mark {
  height: 1cap;
  width: 3.5px;
}

#progress.has-card .stage-count {
  margin-left: 0;
}

#progress.has-card #stop {
  margin: 0;
  padding: 6px 0;
}

/* Candidate card and shared panels */

.candidate,.panel {
  padding: var(--card-inset);
  background: var(--surface);
  border: 1px solid rgba(21,23,43,.06);
  border-radius: var(--radius-card);
  box-shadow: 0 8px 24px rgba(21,23,43,.08);
}

.photo {
  height: 148px;
  background: #F5F6F9;
  border-radius: 14px;
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 18px;
}

.initial {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 2px 8px rgba(21,23,43,.06);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 17px;
  font-weight: 600;
  color: #15172B;
}

.photo small {
  font-size: 13px;
  color: #5F6275;
}

#bookmark {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 40px;
  height: 40px;
  background: #fff;
  padding: 9px;
  box-shadow: 0 2px 8px rgba(21,23,43,.08);
}

#bookmark[aria-pressed=true] svg {
  fill: #3D5AFE;
  stroke: #3D5AFE;
}

#restaurant-name {
  margin: 0 0 6px;
}

#key-facts {
  margin: 0 0 16px;
  color: #5F6275;
  font-size: 13px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
}

#availability {
  border-top: .5px solid #E3E5EC;
  padding-top: 14px;
  margin: 0;
  font-size: 13px;
  font-weight: 400;
  color: #15172B;
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}

#availability-status {
  font-weight: 600;
  color: #15172B;
}

#availability[data-status=unknown] #availability-status {
  font-weight: 500;
  color: #5F6275;
}

#delivery-slots {
  display: flex;
  flex-direction: column;
  gap: 10px;
  margin: 10px 0 0;
}

#evidence {
  margin: 0 0 14px;
  font-size: 13px;
  color: #5F6275;
}

#recommendation {
  margin: 0 0 16px;
  line-height: 1.55;
}

#recommendation:not(:empty) {
  border-top: .5px solid #E3E5EC;
  padding-top: 14px;
  margin-top: 14px;
}

#source-categories {
  margin: 12px 0 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
}

#card-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 14px 0 0;
}

#card-actions button,#card-counter {
  font-size: 13px;
}

#details-button {
  background: transparent;
  padding: 8px 0;
  font-weight: 500;
}

#card-pagination {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

#previous,#next {
  width: 32px;
  height: 32px;
  padding: 0;
  background: transparent;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 600;
}

#card-counter {
  color: #5F6275;
  min-width: 44px;
  text-align: center;
}

#choose {
  margin-top: 16px;
  margin-bottom: 2px;
}

/* Details and source disclosures */

.view-back {
  padding: 6px 0;
  margin-bottom: 14px;
  font-size: 13px;
  color: #5F6275;
  font-weight: 500;
}

#details h2,#handoff h2,#saved-panel h2,#batch-end h2 {
  margin: 0 0 18px;
  font-size: 20px;
  font-weight: 600;
}

#details-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
  font-size: 15px;
  line-height: 1.55;
}

.fact {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.fact a,.fact blockquote {
  font-size: 13px;
  color: #5F6275;
}

.fact blockquote {
  margin: 0;
  white-space: pre-wrap;
}

#source-categories a,.fact a,#question-result a,#asked-result a,.asked-answer a {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.fact details,#question-result details,#asked-result details,.asked-answer details {
  font-size: 13px;
  color: var(--ink-3);
}

.fact details[open],#question-result details[open],#asked-result details[open],.asked-answer details[open],#details-content details[open] {
  background: transparent;
  padding: 0;
}

summary {
  cursor: pointer;
  list-style: none;
  -webkit-tap-highlight-color: transparent;
}

summary::-webkit-details-marker {
  display: none;
}

.fact summary {
  text-decoration: underline;
  color: #5F6275;
}

#refresh {
  display: block;
  font-size: 13px;
  margin: 16px auto 0;
  padding: 8px 14px;
}

/* Saved plans */

.saved-row {
  width: 100%;
  display: flex;
  text-align: left;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: var(--subpanel-block-inset) 12px;
  border-radius: var(--radius-subpanel);
  background: var(--fill);
  margin-bottom: 8px;
}

#saved-empty {
  padding: 24px 0;
  color: #5F6275;
  font-size: 13px;
}

/* Handoff */

#handoff {
  --handoff-inset: var(--card-inset);
}

#handoff-confirmation,#handoff-source {
  font-size: 13px;
  line-height: 1.55;
}

#handoff-confirmation {
  display: grid;
  grid-template-columns: minmax(0,1fr);
  gap: 12px;
  padding: var(--subpanel-block-inset) var(--handoff-inset);
  border-radius: var(--radius-subpanel);
  background: var(--fill);
  color: var(--ink);
}

.handoff-section {
  display: grid;
  gap: 8px;
}

.handoff-section + .handoff-section {
  border-top: .5px solid var(--line);
  padding-top: 12px;
}

.handoff-summary-row {
  display: grid;
  grid-template-columns: auto minmax(0,1fr);
  align-items: baseline;
  gap: 4px 12px;
}

.handoff-summary-label {
  color: var(--ink-3);
}

.handoff-summary-value {
  justify-self: end;
  text-align: right;
  font-weight: 600;
  min-width: 0;
}

.handoff-summary-note {
  grid-column: 1 / -1;
  color: var(--ink-3);
}

.handoff-plan-note {
  grid-column: 2;
  text-align: right;
  color: var(--ink-3);
}

.handoff-cancellation {
  display: grid;
  gap: 4px;
}

#handoff-time-row {
  align-items: center;
}

#handoff-slot {
  appearance: none;
  -webkit-appearance: none;
  font: inherit;
  font-weight: 600;
  line-height: 1.4;
  color: var(--ink);
  border: 0;
  max-width: 100%;
  cursor: pointer;
}

#handoff-slot:not(:disabled) {
  background: var(--surface);
  border-radius: 999px;
  padding: 5px 24px 5px 12px;
  box-shadow: 0 1px 3px rgba(21,23,43,.06);
}

#handoff-slot:disabled {
  background: transparent;
  padding: 0;
  border-radius: 0;
  text-align: right;
  text-align-last: right;
  opacity: 1;
  cursor: default;
}

.handoff-slot-control {
  position: relative;
  display: inline-flex;
  max-width: 100%;
}

.handoff-chevron {
  position: absolute;
  right: 8px;
  top: calc(50% - 6px);
  width: 12px;
  height: 12px;
  color: var(--ink-3);
  pointer-events: none;
}

.handoff-slot-control:has(select:disabled) .handoff-chevron {
  display: none;
}

#handoff-provider {
  font-size: 13px;
  color: #15172B;
  display: flex;
  gap: 10px;
  margin-bottom: 8px;
}

#handoff-recommended {
  color: #15172B;
  font-weight: 600;
}

#handoff-source {
  margin-block-start: 8px;
  margin-inline: var(--handoff-inset);
}

#handoff-source:empty {
  display: none;
}

#handoff-source summary {
  line-height: inherit;
}

#handoff-confirmation:not([hidden])~#departure:not([hidden]) {
  margin-top: 18px;
}

#departure {
  display: flex;
  align-items: center;
  justify-content: center;
  text-align: center;
  min-height: 52px;
}

#departure-fields {
  display: block;
  font-size: 13px;
  color: var(--ink-3);
  margin-top: 8px;
  text-align: center;
  line-height: 1.55;
}

.hint {
  font-size: 13px;
  color: #5F6275;
  line-height: 1.55;
  margin-top: 8px;
}

#verification-hint {
  text-align: center;
}

/* Conditions and edits */

#direct-source {
  display: block;
  text-align: center;
  font-size: 13px;
  margin: 18px 0 4px;
  text-decoration: underline;
}

#handoff-unavailable {
  line-height: 1.55;
  font-size: 13px;
  color: #5F6275;
  margin-bottom: 18px;
}

#messages {
  margin-top: 20px;
  line-height: 1.55;
  font-size: 15px;
  white-space: pre-wrap;
}

#request-conditions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

#request-conditions>button {
  font-size: 13px;
  font-weight: 500;
  min-height: 32px;
  line-height: 1.4;
  padding: 6px 14px;
  background: #F5F6F9;
  color: #15172B;
}

.condition-edit-anchor {
  display: inline-flex;
  position: relative;
  flex: none;
  z-index: 4;
  vertical-align: top;
}

.condition-editor {
  position: absolute;
  top: 0;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 100%;
  width: max-content;
  max-width: 100%;
  padding: 0 5px 0 12px;
  background: #fff;
  border-radius: 999px;
  box-shadow: 0 0 0 1px var(--line),0 6px 20px rgba(21,23,43,.08);
}

.condition-editor:focus-within {
  box-shadow: 0 0 0 1px var(--ink-3),0 8px 24px rgba(21,23,43,.12);
}

.condition-editor input {
  border: 0;
  background: transparent;
  font-size: 13px;
  font-weight: 500;
  min-width: 4ch;
  width: 8ch;
  height: 100%;
  padding: 0 2px;
}

.condition-editor button {
  box-shadow: none!important;
  padding: 0!important;
  width: 26px;
  height: 26px;
  min-height: 26px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
}

.condition-editor button svg {
  width: 14px;
  height: 14px;
  stroke-width: 2;
}

.condition-editor .editor-save {
  background: #15172B;
  color: #fff;
}

.condition-editor :is(.editor-cancel,.editor-remove) {
  background: #F5F6F9;
  color: #5F6275;
}

.condition-editor .editor-save[aria-busy=true]::after {
  width: 12px;
  height: 12px;
  left: calc(50% - 6px);
  top: calc(50% - 6px);
  border-color: #fff;
  border-right-color: transparent;
}

/* Answer and feedback panels */

#reconnecting {
  position: sticky;
  top: 8px;
  z-index: 7;
  width: fit-content;
  margin: 0 auto 12px;
  background: #F5F6F9;
  color: #5F6275;
  border-radius: 999px;
  padding: 6px 14px;
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  box-shadow: 0 2px 8px rgba(21,23,43,.06);
}

#answer-backdrop {
  position: fixed;
  inset: 0;
  z-index: 9;
  background: rgba(21,23,43,.12);
}

#answer-sheet {
  position: fixed;
  left: 20px;
  right: 20px;
  bottom: 0;
  z-index: 10;
  max-width: 612px;
  margin: auto;
  max-height: 65vh;
  overflow: auto;
  background: #fff;
  border-radius: 24px 24px 0 0;
  box-shadow: 0 -12px 32px rgba(21,23,43,.14);
  border-top: .5px solid #E3E5EC;
  padding: 0 20px calc(28px + env(safe-area-inset-bottom));
  overscroll-behavior: contain;
}

#answer-dismiss {
  display: block;
  width: 100%;
  height: 28px;
  padding: 0;
  touch-action: none;
}

#answer-dismiss::after {
  content: '';
  display: block;
  width: 32px;
  height: 3px;
  border-radius: 999px;
  background: #5F6275;
  margin: auto;
}

#answer-place {
  font-size: 20px;
  font-weight: 600;
  margin: 0 0 14px;
}

#question-result,#asked-result {
  line-height: 1.55;
  font-size: 15px;
}

#question-result details,#asked-result details {
  font-size: 13px;
  margin-top: 10px;
}

#question-result summary,#asked-result summary {
  text-decoration: underline;
  color: #5F6275;
}

#question-result blockquote,#asked-result blockquote {
  margin: 8px 0;
  white-space: pre-wrap;
  font-size: 13px;
}

.asked-item {
  background: var(--fill);
  border-radius: var(--radius-subpanel);
  margin-top: 10px;
  padding: 12px 14px;
}

.asked-item>p:first-child {
  margin-bottom: 6px;
  font-weight: 600;
}

.asked-answer {
  font-size: 15px;
  line-height: 1.55;
}

.asked-answer details,.asked-answer blockquote {
  font-size: 13px;
}

.asked-answer blockquote {
  white-space: pre-wrap;
  margin: 8px 0;
}

.asked-answer summary {
  text-decoration: underline;
  color: #5F6275;
}

#asked-history {
  margin-top: 22px;
  padding-top: 18px;
  border-top: .5px solid #E3E5EC;
  line-height: 1.55;
}

#asked-history h3 {
  margin-bottom: 10px;
}

#end-options {
  display: flex;
  align-items: stretch;
  gap: 12px;
  margin: 18px 0 0;
}

#end-options>button {
  flex: 1;
  min-width: 0;
  min-height: 48px;
  margin: 0;
  padding-inline: 16px;
}

#end-adjust,#empty-adjust {
  background: #F5F6F9;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 500;
}

@media (min-width:960px) {
  #answer-sheet {
    left: 248px;
    right: 24px;
  }

  body.sidebar-collapsed #answer-sheet {
    left: 24px;
  }
}

#feedback {
  margin-top: 16px;
  margin-bottom: 18px;
  padding: 14px 16px;
  background: var(--fill);
  border: 1px solid rgba(21,23,43,.06);
  border-radius: var(--radius-card);
}

#feedback .feedback-head {
  display: grid;
  grid-template-columns: 44px 1fr 44px;
  align-items: center;
  gap: 4px;
  margin-bottom: 6px;
}

#feedback p {
  grid-column: 2;
  justify-self: center;
  text-align: center;
  font-weight: 600;
  margin: 0;
  font-size: 15px;
}

#feedback .answers {
  display: flex;
  gap: 8px;
  align-items: center;
  justify-content: center;
}

#feedback button {
  background: #fff;
  font-size: 13px;
  font-weight: 600;
  padding: 7px 14px;
}

#feedback #feedback-dismiss {
  grid-column: 3;
  justify-self: end;
  background: transparent;
  width: 44px;
  height: 44px;
  padding: 4px;
  flex: none;
  font-size: 24px;
  font-weight: 400;
  color: #5F6275;
}

#error {
  margin: 12px 0 0;
  background: #F5F6F9;
  border-radius: 12px;
  padding: 10px 14px;
  font-size: 13px;
  line-height: 1.55;
  color: #5F6275;
}

#messages:not([hidden])+#error {
  margin-top: 8px;
}

/* Composer */

@property --composer-glow-angle {
  syntax: '<angle>';
  initial-value: 0deg;
  inherits: false;
}

@keyframes composer-shimmer {
  to {
    --composer-glow-angle: 360deg;
  }
}

#composer {
  --composer-border-width: 1.5px;
  display: flex;
  border: var(--composer-border-width) solid transparent;
  gap: 10px;
  align-items: flex-end;
  border-radius: 28px;
  /* Reserve the border within the existing composer and scroll clearance. */
  padding: calc(10px - var(--composer-border-width)) calc(12px - var(--composer-border-width))
    calc(10px - var(--composer-border-width)) calc(16px - var(--composer-border-width));
  box-shadow: 0 6px 20px rgba(21,23,43,.08);
  background: #fff;
  width: 100%;
  transition: background-color 150ms ease,box-shadow 150ms ease;
}

#composer:focus-within:not([data-busy=true]) {
  background: linear-gradient(#fff, #fff) padding-box,
    conic-gradient(from var(--composer-glow-angle),
      #E8ECFF 0deg, #AAB6FD 115deg, #3D5AFE 180deg,
      #AAB6FD 245deg, #E8ECFF 360deg) border-box;
  animation: composer-shimmer 5.5s linear infinite;
  box-shadow: 0 8px 24px rgba(21,23,43,.10);
}

@media (prefers-reduced-motion: reduce) {
  #composer:focus-within:not([data-busy=true]) {
    background: var(--surface);
    border-color: #AAB6FD;
    animation: none;
  }
}

#composer[data-busy=true] {
  background: #F5F6F9;
  box-shadow: 0 6px 20px rgba(21,23,43,.08);
}

#composer[data-busy=true] #message {
  cursor: progress;
}

#composer[data-busy=true] #message::placeholder {
  color: var(--ink-3);
}

#message:focus-visible {
  outline: none;
}

#message {
  resize: none;
  border: 0;
  background: none;
  min-height: 40px;
  max-height: 140px;
  width: 100%;
  padding: 9px 0;
  line-height: 22px;
}

#home #message {
  height: 64px;
}

#home #composer {
  align-items: center;
}

/* Fixture sign-in and conversation states */

#send {
  height: 40px;
  width: 40px;
  background: #15172B;
  color: #fff;
  flex: none;
  padding: 9px;
}

#workspace-composer {
  position: fixed;
  bottom: 20px;
  left: 24px;
  right: 24px;
  z-index: 6;
  max-width: 612px;
  margin: auto;
}

#use-location {
  font-size: 13px;
  text-decoration: underline;
  margin-top: 12px;
  margin-bottom: 12px;
  padding: 6px 0;
}

#mode-note {
  font-size: 13px;
  color: #5F6275;
  margin-top: 12px;
  margin-bottom: 12px;
  line-height: 1.55;
}

#login {
  width: calc(100% - 40px);
  max-width: 380px;
  margin: 15vh auto;
  padding: 24px;
  background: var(--surface);
  border: 1px solid rgba(21,23,43,.06);
  border-radius: var(--radius-card);
}

#login h1 {
  margin-bottom: 24px;
  font-size: 24px;
  font-weight: 600;
}

#login p {
  font-size: 13px;
  color: var(--ink-3);
  line-height: 1.55;
  margin-bottom: 20px;
}

#access-token {
  width: 100%;
  border: 0;
  border-radius: 999px;
  padding: 16px 20px;
  box-shadow: 0 6px 20px rgba(21,23,43,.08);
  margin: 10px 0 20px;
}

#access-token:focus-visible {
  box-shadow: 0 0 0 1px var(--ink-3),0 8px 24px rgba(21,23,43,.12);
}

#revision-changes {
  font-size: 13px;
  margin-top: 0;
  margin-bottom: 16px;
}

#revision-changes summary {
  display: inline-flex;
  gap: 0;
  color: #5F6275;
  font-weight: 500;
}

#added-count {
  color: #15172B;
  font-weight: 600;
  white-space: pre;
}

#revision-chevron {
  margin-left: 6px;
  transition: transform .15s;
}

#revision-changes[open] #revision-chevron {
  transform: rotate(180deg);
}

#removed-list {
  list-style: none;
  padding: 12px 14px;
  margin: 10px 0 0;
  background: var(--fill);
  border-radius: var(--radius-subpanel);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

#removed-list p {
  margin-top: 2px;
}

.saved-row:disabled {
  opacity: 1;
  cursor: default;
}

.saved-row p {
  margin-top: 4px;
}

#empty-message {
  font-size: 15px;
  line-height: 1.55;
  text-align: center;
}

.empty-actions {
  display: flex;
  align-items: stretch;
  gap: 12px;
  margin-top: 18px;
}

.empty-actions:not(:has(button:not([hidden]))) {
  display: none;
}

.empty-actions>button {
  flex: 1;
  min-height: 48px;
  margin: 0;
}

.empty-actions #empty-adjust {
  min-height: 48px;
}

#understanding-error {
  font-size: 13px;
  color: #5F6275;
  margin-top: 16px;
  margin-bottom: 16px;
  line-height: 1.55;
}

#partial-source-note {
  margin-top: 16px;
}

#clarification-reply {
  width: fit-content;
  max-width: min(85%,36rem);
  margin: 12px 0 8px auto;
  padding: 8px 12px;
  border-radius: 14px;
  background: #F5F6F9;
  color: #15172B;
  font-size: 13px;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

/* Local interaction feedback: dimensions stay fixed through pending states. */

button,.primary {
  touch-action: manipulation;
  position: relative;
  transition: transform 80ms ease-out,background-color 120ms ease-out;
}

button:not(:disabled):not([aria-busy=true]):active,.primary:not([aria-busy=true]):active {
  transform: translateY(1px);
}

button[aria-busy=true] {
  cursor: progress;
  opacity: 1;
}

button[aria-busy=true]:where(:not(#choose)),
#send[aria-busy=true],
.condition-editor .editor-save[aria-busy=true] {
  color: transparent;
}

#choose[aria-busy=true],
#departure[aria-busy=true] {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  white-space: nowrap;
  cursor: progress;
}

.recheck-spinner {
  display: none;
}

[aria-busy=true] > .recheck-spinner {
  display: block;
  flex: none;
  width: 14px;
  height: 14px;
  border: 2px solid var(--surface);
  border-right-color: transparent;
  border-radius: 50%;
  animation: control-spin .8s linear infinite;
}

button[aria-busy=true] svg {
  visibility: hidden;
}

button[aria-busy=true]:where(:not(#choose))::after {
  content: '';
  position: absolute;
  width: 14px;
  height: 14px;
  left: calc(50% - 7px);
  top: calc(50% - 7px);
  border: 2px solid #5F6275;
  border-right-color: transparent;
  border-radius: 50%;
  animation: control-spin .8s linear infinite;
}

#send[aria-busy=true]::after,.primary[aria-busy=true]::after {
  border-color: #fff;
  border-right-color: transparent;
}

@media (hover:hover) and (pointer:fine) {
  .primary:not(:disabled):not([aria-busy=true]):hover {
    background: #3450ed;
  }

  .condition-editor .editor-save:not(:disabled):not([aria-busy=true]):hover {
    background: #2A2D44;
  }

  #request-conditions>button:hover,#previous:not(:disabled):hover,#next:not(:disabled):hover,.condition-editor :is(.editor-cancel,.editor-remove):not(:disabled):hover {
    background: #E9ECF2;
  }
}

.primary,#send,#saved,#new-case,.condition-editor button,#card-actions button {
  white-space: nowrap;
}

.case-link span,.workspace-head>h1 {
  min-width: 0;
  flex: 1;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  text-overflow: ellipsis;
}

p {
  line-height: 1.55;
}

summary,.stage,#card-counter {
  line-height: 1.4;
}

#key-facts,#evidence,#source-categories {
  line-height: 1.55;
}

h1,h2 {
  text-wrap: balance;
  overflow-wrap: break-word;
  line-height: 1.3;
}

#request-conditions>button {
  max-width: 100%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

#recommendation,#messages,.hint,.fact,#source-categories,#question-result,#asked-result {
  text-wrap: pretty;
  overflow-wrap: break-word;
}

.case-link span,.saved-row>div {
  min-width: 0;
  overflow-wrap: break-word;
}

.saved-row>div {
  flex: 1;
}

.fact a {
  overflow-wrap: anywhere;
}

@keyframes control-spin {
  to {
    transform: rotate(360deg);
  }
}

@keyframes stage-pulse {
  to {
    opacity: .25;
  }
}

@keyframes blink {
  to {
    opacity: 0;
  }
}

@keyframes appear {
  from {
    opacity: 0;
  }

  to {
    opacity: 1;
  }
}

/* Responsive shell */

@media (min-width:960px) {
  body:has(#app:not([hidden])) {
    padding-left: 224px;
    transition: padding-left .2s ease;
  }

  #topbar {
    display: flex;
    position: fixed;
    top: 16px;
    left: 16px;
    right: 24px;
    height: 44px;
    padding: 0;
    background: transparent;
    border: 0;
    box-shadow: none;
    pointer-events: none;
  }

  #topbar>button,#topbar>a {
    pointer-events: auto;
  }

  #plans {
    display: flex!important;
    top: 0;
    bottom: 0;
    width: 224px;
    padding: 24px 16px;
    transition: transform .2s ease,visibility .2s ease;
  }

  #backdrop {
    display: none!important;
  }

  #menu {
    display: none;
  }

  #workspace-composer {
    left: 248px;
    transition: left .2s ease;
  }

  body:has(#case-workspace:not([hidden])) main {
    max-width: none;
    margin: 0;
    padding: 76px 0 0;
  }

  #case-workspace:not([hidden]) {
    height: calc(100dvh - 76px);
    margin-inline: 0;
    padding-inline: max(24px,calc((100% - 612px) / 2));
  }

  /* A classic scrollbar uses the right gutter without narrowing the content column. */

  #case-workspace > :where(.workspace-head,.workspace-conditions,section,details,#messages,#error) {
    min-inline-size: 612px;
  }

  body:has(#case-workspace:not([hidden])) #error {
    max-width: 660px;
    padding-inline: 24px;
    margin-inline: auto;
  }

  #home {
    min-height: calc(100dvh - 68px);
  }

  body.sidebar-collapsed:has(#app:not([hidden])) {
    padding-left: 0;
  }

  body.sidebar-collapsed #plans {
    transform: translateX(-100%);
    visibility: hidden;
  }

  body.sidebar-collapsed #menu {
    display: flex;
  }

  body.sidebar-collapsed #workspace-composer {
    left: 24px;
  }
}

@media (pointer:coarse) {
  #menu {
    position: relative;
  }

  #collapse-plans::before,#menu::before {
    content: '';
    position: absolute;
    inset: -6px;
  }
}

@media (max-width:959px) {
  #plans:not(.open) {
    display: none;
  }

  #topbar {
    height: 64px;
    padding: 12px 20px;
  }

  #new-case {
    padding-right: 0;
  }

  #plans {
    top: 0;
    bottom: 0;
    padding: 18px 16px 24px;
    z-index: 12;
    box-shadow: 8px 0 24px rgba(21,23,43,.08);
  }

  #backdrop {
    inset: 0;
    z-index: 11;
  }

  #case-workspace {
    height: calc(100dvh - 64px - 54px);
    padding-inline: 20px;
    margin-inline: -20px;
  }

  main {
    max-width: none;
    padding: 22px 20px 32px;
  }

  #workspace-composer {
    left: 20px;
    right: 20px;
    bottom: 18px;
    max-width: none;
  }

  #answer-sheet {
    max-width: none;
  }

  .workspace-head {
    margin-bottom: 12px;
  }

  .photo {
    height: 136px;
  }
}

@media (max-width:340px) {
  #plans-brand {
    padding-left: 0;
  }
}

@media (prefers-reduced-motion:reduce) {
  * {
    animation: none!important;
    transition: none!important;
    scroll-behavior: auto!important;
  }

  button:active,.primary:active {
    transform: none!important;
  }
}

/* Sidebar profile and candidate controls */

#profile summary {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
}

#profile-avatar {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: #F5F6F9;
  color: #5F6275;
  font-size: 13px;
}

#profile-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.condition-editor input[type=date] {
  width: 16ch;
  min-width: 0;
}

.condition-editor input[type=time] {
  width: 13ch;
  min-width: 0;
}

.condition-editor input[type=number] {
  width: 5ch;
  min-width: 0;
}

.slot-options {
  display: grid;
  grid-template-columns: repeat(auto-fill,60px);
  gap: 8px;
}

.slot-options .slot-time {
  width: 100%;
  text-align: center;
  color: #15172B;
  background: #F5F6F9;
  border-radius: 8px;
  padding: 5px 10px;
  font-size: 13px;
  font-weight: 500;
}

.slot-time,#saved-count,#card-counter {
  font-variant-numeric: tabular-nums;
}

/* Candidate-only visual refinement; other workspace views retain their styles. */

#candidate-panel {
  margin-bottom: 96px;
}

#candidate-panel:has(~ #messages:not([hidden])),#candidate-panel:has(~ #error:not([hidden])) {
  margin-bottom: 16px;
}

#candidate-panel .candidate {
  padding: 16px;
  container-type: inline-size;
}

#candidate-panel .photo {
  width: 100%;
  height: auto;
  aspect-ratio: 16 / 9;
  border-radius: 12px;
  background: #F5F6F9;
  overflow: hidden;
  margin-bottom: 12px;
}

#candidate-panel .photo .initial,#candidate-panel .photo>small {
  display: none;
}

#candidate-panel .photo-placeholder {
  width: 24px;
  height: 24px;
  color: #5F6275;
  flex: none;
}

.card-media {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
  border-radius: inherit;
}

#candidate-panel #bookmark {
  width: 40px;
  height: 40px;
  top: 12px;
  right: 12px;
  padding: 8px;
  border: 1px solid rgba(21,23,43,.06);
  background: color-mix(in srgb,#fff 85%,transparent);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  z-index: 2;
}

#candidate-panel #bookmark::before {
  content: '';
  position: absolute;
  inset: -3px;
}

#candidate-panel .card-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 4px;
}

#candidate-panel #restaurant-name {
  flex: 1;
  min-width: 0;
  font-size: 20px;
  line-height: 1.25;
  margin: 0;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

#candidate-panel #details-button {
  flex: none;
  min-height: 0;
  padding: 4px 0;
  font-size: 13px;
  line-height: 1.4;
  color: #5F6275;
  font-weight: 500;
  white-space: nowrap;
}

#candidate-panel #details-button::before {
  content: '';
  position: absolute;
  inset: -10px -8px;
}

#candidate-panel #key-facts {
  margin-bottom: 12px;
}

#candidate-panel #availability {
  padding-top: 12px;
}

#candidate-panel #delivery-slots:empty,#candidate-panel #recommendation:empty,#delivery-conditions:empty {
  display: none;
}

#delivery-conditions {
  margin-top: 10px;
  margin-bottom: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  line-height: 1.45;
}

.condition-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
  line-height: 1.45;
}

.condition-name {
  min-width: 0;
  color: #15172B;
}

.condition-status {
  flex: none;
  color: #5F6275;
  font-weight: 500;
}

.condition-status.safety-status, .handoff-summary-value.safety-status {
  color: var(--warn);
  font-weight: 600;
}

.safety-notice {
  margin: 0;
  color: var(--warn);
  font-size: 13px;
  line-height: 1.45;
}

#revision-changes.only-added summary {
  cursor: default;
  pointer-events: none;
}

#candidate-panel .slot-time[aria-pressed=true] {
  background: color-mix(in srgb,#3D5AFE 16%,#fff);
  color: #15172B;
  box-shadow: inset 0 0 0 1px rgba(61,90,254,.24);
}

#candidate-panel .slot-time::before {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  top: 50%;
  height: 44px;
  transform: translateY(-50%);
}

#candidate-panel #recommendation {
  box-sizing: content-box;
  font-size: 14px;
  line-height: 1.55;
  height: auto;
  min-height: 0;
  margin: 12px 0 0;
  padding: 12px 0 0;
  color: #15172B;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
}

#candidate-panel #recommendation:not(:empty) {
  margin-top: 12px;
  padding-top: 12px;
  border-top: .5px solid #E3E5EC;
}

#candidate-panel #card-actions {
  flex-direction: row;
  align-items: center;
  justify-content: center;
  gap: 0;
  margin-top: 8px;
}

#candidate-panel #card-pagination {
  align-self: center;
  min-height: 44px;
}

#candidate-panel #previous,#candidate-panel #next {
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  font-size: 16px;
}

#candidate-panel #previous:disabled,#candidate-panel #next:disabled {
  opacity: .35;
}

@media (max-width:959px) {
  .workspace-head,.workspace-conditions {
    margin-left: 0;
    margin-right: 0;
  }

  #request-conditions {
    flex-wrap: nowrap;
    padding-block: 4px;
    margin-block: -4px;
    overflow-x: auto;
    scroll-snap-type: x mandatory;
    scrollbar-width: none;
    padding-inline-end: 12px;
    scroll-padding-inline-end: 12px;
    mask-image: linear-gradient(to right,#000 calc(100% - 12px),transparent);
  }

  #request-conditions::-webkit-scrollbar {
    display: none;
  }

  #request-conditions>button {
    flex-shrink: 0;
    max-width: none;
    padding-inline: 8px;
    scroll-snap-align: start;
  }

  #candidate-panel .photo {
    aspect-ratio: 2.2 / 1;
    max-height: calc(100cqw / 2.2 - 16px);
  }
}

@media (hover:hover) and (pointer:fine) {
  a:hover {
    text-decoration: underline;
  }

  .brand:hover,.primary:hover {
    text-decoration: none;
  }

  #collapse-plans:hover,#menu:hover {
    background: var(--fill);
  }

  #new-case:hover,#details-button:hover {
    background: transparent;
    text-decoration: underline;
  }

  #candidate-panel #bookmark:hover {
    background: #fff;
  }

  #candidate-panel #choose:hover {
    background: #3D5AFE;
    filter: brightness(.96);
  }

  #candidate-panel #details-button:hover {
    color: #15172B;
    background: transparent;
    text-decoration: none;
  }

  #candidate-panel #previous:not(:disabled):hover,#candidate-panel #next:not(:disabled):hover {
    background: #F5F6F9;
  }

  #candidate-panel .slot-time:not([aria-pressed=true]):hover {
    background: #E3E5EC;
  }

  #candidate-panel .slot-time[aria-pressed=true]:hover {
    background: color-mix(in srgb,#3D5AFE 16%,#fff);
    filter: brightness(.98);
  }
}

/* Landing atmosphere exception; business workspace stays pure white. */

#landing-atmosphere {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  overflow: hidden;
  opacity: 0;
  visibility: hidden;
  background: radial-gradient(ellipse at 10% 78%,rgba(61,90,254,.18),transparent 78%),radial-gradient(ellipse at 88% 72%,rgba(61,90,254,.16),transparent 76%),radial-gradient(ellipse at 48% 28%,rgba(61,90,254,.16),transparent 72%),#fff;
  transform: scale(1);
  transition: opacity .45s ease-out,transform .45s ease-out,visibility 0s linear .45s;
}

#landing-atmosphere[data-active=true] {
  opacity: 1;
  visibility: visible;
  transition-delay: 0s;
}

#landing-atmosphere[data-mode=converged] {
  opacity: 1;
  transform: scale(1);
}

#landing-atmosphere[data-mode=converged][data-renderer=static] {
  opacity: .82;
  transform: scale(.92);
  transform-origin: var(--stage-center-x,50%) 48%;
  background: radial-gradient(circle at var(--stage-center-x,50%) 48%,rgba(61,90,254,.18),transparent 38%),#fff;
}

#landing-waves {
  position: fixed;
  inset: 0;
  pointer-events: none;
  z-index: 0;
  width: 100%;
  height: 100%;
  opacity: 1;
}

#login,#app {
  position: relative;
  z-index: 1;
}

@media (prefers-reduced-motion:reduce) {
  #landing-atmosphere {
    transition: none;
  }

  #landing-waves {
    display: none;
  }
}

/* Unified photos: one cover, complete per-image source and attribution. */

#key-facts .address-line {
  flex: 1 0 100%;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  overflow-wrap: anywhere;
}

.photo-frame {
  position: relative;
  min-width: 0;
}

.photo-frame>.photo {
  margin-bottom: 12px;
}

#cover-open {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  border: 0;
  padding: 0;
  background: transparent;
  border-radius: inherit;
  z-index: 1;
}

#bookmark {
  z-index: 3;
}

.photo-credit {
  font-size: 11px;
  line-height: 1.35;
  margin: 0;
  overflow-wrap: anywhere;
  color: #fff;
  background: rgba(21,23,43,.56);
  border-radius: 3px;
  padding: 3px 5px;
  position: absolute;
  bottom: 22px;
  right: 10px;
  z-index: 2;
  max-width: calc(100% - 20px);
  pointer-events: auto;
}

.photo-credit a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.photo-credit .credit-text {
  white-space: nowrap;
}

.photo-credit.long {
  position: static;
  max-width: 100%;
  color: #5F6275;
  background: transparent;
  border-radius: 0;
  padding: 0;
  margin: -5px 0 12px;
}

.photo-credit.long .credit-text {
  white-space: normal;
}

#place-photos {
  margin: 10px 0 20px;
}

#detail-photo-open {
  display: block;
  width: 100%;
  padding: 0;
  border: 0;
  background: #F5F6F9;
  border-radius: 12px;
  overflow: hidden;
  aspect-ratio: 16/9;
}

#detail-photo {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.detail-photo-frame .photo-credit {
  bottom: 10px;
}

.detail-photo-frame .photo-credit.long {
  margin: 6px 0;
}

.photo-controls {
  display: flex;
  gap: 16px;
  align-items: center;
  justify-content: center;
  margin: 8px 0;
}

.photo-controls button {
  min-width: 40px;
  min-height: 40px;
  border: 0;
  background: transparent;
}

#photo-viewer {
  width: 100vw;
  max-width: none;
  height: 100dvh;
  max-height: none;
  inset: 0;
  margin: 0;
  padding: 20px;
  border: 0;
  background: #F8F9FC;
  color: #15172B;
}

#photo-viewer[open] {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

#photo-viewer::backdrop {
  background: rgba(21,23,43,.7);
}

#photo-viewer header {
  display: flex;
  align-items: center;
  gap: 16px;
  justify-content: space-between;
  flex: none;
}

#photo-place {
  font-size: 18px;
  margin: 0;
}

#photo-close {
  border: 0;
  background: transparent;
  min-height: 44px;
}

.viewer-image-frame {
  position: relative;
  min-height: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
}

#large-photo {
  display: block;
  object-fit: contain;
  max-width: 100%;
  max-height: calc(100dvh - 180px);
}

#photo-source {
  position: static;
  max-width: 100%;
  color: #5F6275;
  background: transparent;
  padding: 0;
  margin-top: 8px;
}

#photo-source .credit-text {
  white-space: normal;
}

/* Details and Q&A citations */

.quiet {
  background: #F5F6F9;
  color: #15172B;
  padding: 8px 14px;
  font-size: 13px;
  font-weight: 500;
  border-radius: 12px;
}

.source-category-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  font-size: 13px;
}

.source-category-row>a {
  flex: none;
}

.source-category-row>span {
  text-align: right;
  min-width: 0;
}

.about-address {
  padding-bottom: 16px;
  border-bottom: 1px solid #E3E5EC;
  color: #5F6275;
}

.citation-sources {
  font-size: 13px;
  color: #5F6275;
  margin-top: 10px;
}

.citation-sources>summary {
  text-decoration: underline;
  text-underline-offset: 3px;
}

.citation-group {
  background: #fff;
  border: 1px solid #E3E5EC;
  border-radius: 12px;
  padding: 10px 12px;
  margin-top: 8px;
}

.citation-group blockquote {
  margin: 6px 0!important;
  padding-left: 10px;
  border-left: 2px solid #3D5AFE;
  white-space: pre-wrap;
  font-size: 13px;
  color: #15172B;
}

.citation-context {
  font-size: 13px;
  font-weight: 500;
}

.citation-footer {
  font-size: 12px;
  color: #5F6275;
  line-height: 1.5;
}

.citation-footer a {
  color: #5F6275;
  text-decoration: underline;
}

@media (max-width:480px) {
  #answer-sheet {
    padding-inline: 16px;
  }

  #answer-sheet .asked-item,#details .asked-item {
    padding-inline: 8px;
  }

  #answer-sheet .citation-group,#details .asked-item .citation-group {
    padding-inline: 8px;
  }

  #answer-sheet .citation-footer {
    text-wrap: wrap;
  }
}

#details-content .citation-group:not(:has(blockquote)) {
  border: 0;
  padding: 0;
  border-radius: 0;
  background: transparent;
}

.asked-item details[open] {
  background: transparent;
  padding: 0;
}

.about-commercial {
  margin-top: 12px;
}

.about-commercial>.citation-footer {
  margin-top: 6px;
}

.detail-photo-frame,#photo-viewer {
  touch-action: pan-y pinch-zoom;
}

body.photo-zoomed .detail-photo-frame,body.photo-zoomed #photo-viewer {
  touch-action: pan-x pan-y pinch-zoom;
}

/* Mobile composer and answer interactions */

@media (max-width:959px) {
  body.composer-focused #topbar {
    position: fixed;
    top: var(--workspace-viewport-top,0px);
    left: 0;
    right: 0;
  }

  body.composer-focused main {
    position: fixed;
    top: calc(var(--workspace-viewport-top,0px) + 64px);
    width: 100%;
    height: calc(var(--workspace-viewport-height,100dvh) - 64px);
    padding-top: 22px;
  }

  body.composer-focused #case-workspace {
    height: calc(var(--workspace-viewport-height,100dvh) - 64px - 54px);
  }

  body.composer-focused #workspace-composer {
    top: calc(var(--workspace-viewport-top,0px) + var(--workspace-viewport-height,100dvh) - var(--composer-height,52px) - 18px);
    bottom: auto;
  }
}

.answer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
}

#answer-place {
  margin: 0;
}

#answer-close {
  flex: none;
  width: 36px;
  height: 36px;
  padding: 4px;
  background: transparent;
  font-size: 24px;
  color: #5F6275;
}

#answer-question {
  font-size: 13px;
  font-weight: 600;
  color: #5F6275;
  margin-bottom: 10px;
}

.condition-status.confirmed {
  color: #5F6275;
  font-weight: 500;
}

#candidate-panel #details-button,#candidate-panel #details-button:hover {
  color: #15172B;
}

.about-commercial a {
  color: #5F6275;
}

#asked-pending .asked-pending-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

#question-stop {
  background: transparent;
  color: #15172B;
  min-height: 32px;
  padding: 6px 0;
  text-decoration: underline;
  font-size: 13px;
  flex: none;
}

@media (max-width:959px) {
  body.composer-focused #progress:not(.has-card) {
    margin: 16px 0 20px;
  }

  .workspace-conditions:has(.condition-edit-anchor) {
    flex-wrap: wrap;
  }

  #request-conditions:has(.condition-edit-anchor) {
    flex-basis: 100%;
    width: 100%;
    flex-wrap: wrap;
    padding-inline-end: 0;
    overflow: visible;
    scroll-snap-type: none;
    mask-image: none;
    -webkit-mask-image: none;
  }

  .condition-edit-anchor {
    order: 99;
    flex: 1 1 100%;
    width: 100%;
    position: static;
  }

  .condition-editor {
    position: static;
    width: 100%;
    height: auto;
    min-height: 38px;
    max-width: 100%;
  }

  .condition-editor input,.condition-editor input[type=time],.condition-editor input[type=date] {
    flex: 1;
    min-width: 0;
    width: 0;
    height: 36px;
  }

  .condition-editor button {
    flex: none;
  }

  #message,.condition-editor input {
    font-size: 16px;
  }

  #reconnecting {
    margin-top: 0;
    margin-bottom: 22px;
    top: 0;
  }
}
`;
