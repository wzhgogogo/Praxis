import type { SignupMode } from "../infrastructure/postgres/postgres-pilot-store.js";
import { TURNSTILE_ORIGIN } from "../infrastructure/auth/pilot-auth-transports.js";

export const KEENWAY_SITE_ORIGIN = "https://keenway.app";
export const JAPAN_DINING_GUIDE_PATH = "/guides/book-restaurants-in-japan";

const styles = `
@font-face {
  font-family: "DM Sans";
  src: url("/assets/dm-sans.woff2") format("woff2");
  font-weight: 100 1000;
  font-display: swap;
}
:root {
  --ink: #15172B;
  --ink-3: #5F6275;
  --fill: #F5F6F9;
  --brand: #3D5AFE;
  --surface: #fff;
  --radius-card: 24px;
  --ui-font: 'DM Sans','PingFang SC','Hiragino Sans GB','Hiragino Sans','Microsoft YaHei UI','Noto Sans CJK SC',sans-serif;
  font-family: var(--ui-font);
  font-size: 16px;
  font-weight: 400;
  font-variant-numeric: tabular-nums;
  color: var(--ink);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
* { box-sizing: border-box; }
body {
  --brand-row: 64px;
  margin: 0;
  min-height: 100svh;
  display: grid;
  grid-template-rows: var(--brand-row) 1fr var(--brand-row);
  background: var(--surface);
}
body.auth-landing {
  background: radial-gradient(ellipse at 10% 78%, rgba(61,90,254,.14), transparent 78%),
    radial-gradient(ellipse at 88% 72%, rgba(61,90,254,.12), transparent 76%),
    radial-gradient(ellipse at 48% 28%, rgba(61,90,254,.12), transparent 72%), #fff;
}
.site-header {
  display: flex;
  align-items: center;
  padding-inline: 20px;
}
@media (min-width: 960px) {
  body { --brand-row: 76px; }
  .site-header { padding-inline: 28px; }
}
.brand {
  font: 700 24px var(--ui-font);
  letter-spacing: -0.03em;
  display: inline-flex;
  align-items: baseline;
  gap: 5px;
  line-height: 1;
  color: var(--ink);
  text-decoration: none;
}
.cursor { width: 8px; height: 1cap; background: var(--brand); display: inline-block; flex: none; }
main {
  grid-row: 2;
  min-width: 0;
  display: grid;
  align-content: center;
  justify-items: center;
  gap: clamp(1.25rem, 4vw, 2rem);
  padding: clamp(1rem, 4vh, 2rem) clamp(1rem, 4vw, 1.5rem);
}
.intro { max-width: 100%; text-align: center; }
h1 {
  margin: 0;
  font-size: clamp(1.5rem, 6vw, 2rem);
  font-weight: 600;
  line-height: 1.13;
  letter-spacing: -.025em;
  color: var(--ink);
  text-wrap: balance;
}
@media (min-width: 820px) {
  .intro h1 {
    white-space: nowrap;
    font-size: clamp(1.65rem, 3.1vw, 2.5rem);
  }
}
p { margin: 0; color: var(--ink-3); line-height: 1.5; }
.intro p { margin-top: .625rem; }
.card {
  width: min(100%, 25rem);
  padding: clamp(1.25rem, 4vw, 1.75rem);
  background: var(--surface);
  border: 1px solid rgba(21,23,43,.06);
  border-radius: var(--radius-card);
  box-shadow: 0 8px 24px rgba(21,23,43,.08);
}
form { margin: 0; }
button, input, .guide-cta {
  width: 100%;
  min-height: 52px;
  border-radius: 999px;
  font: inherit;
}
input {
  padding: .65rem .875rem;
  border: 1px solid transparent;
  background: var(--fill);
  color: var(--ink);
  font-size: 1rem;
}
#email, #code { text-align: center; }
#code:not(:placeholder-shown) { letter-spacing: .12em; font-weight: 600; }
input::placeholder { color: var(--ink-3); transition: color 120ms ease; }
input:focus::placeholder { color: transparent; }
input:focus, input:focus-visible {
  outline: none;
  background: var(--surface);
  border-color: rgba(21,23,43,.16);
  box-shadow: 0 4px 16px rgba(21,23,43,.06);
}
@keyframes input-shake {
  0%, 100% { transform: translateX(0); }
  20%, 60% { transform: translateX(-6px); }
  40%, 80% { transform: translateX(6px); }
}
input.shake { animation: input-shake .32s ease-in-out; }
button, .guide-cta {
  padding: .65rem 1rem;
  border: 0;
  background: var(--brand);
  color: #fff;
  font-weight: 600;
  cursor: pointer;
  transition: transform 80ms ease-out, background-color 120ms ease-out;
}
button:not(:disabled):hover, .guide-cta:hover { background: #3450ed; }
button:not(:disabled):active, .guide-cta:active { transform: translateY(1px); }
button:disabled { opacity: .48; cursor: not-allowed; }
@media (prefers-reduced-motion: reduce) {
  button, .guide-cta { transition: none; }
  button:not(:disabled):active, .guide-cta:active { transform: none; }
  input::placeholder { transition: none; }
  input.shake { animation: none; }
}
button.secondary {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: .5rem;
  background: var(--fill);
  color: var(--ink);
}
button.secondary:not(:disabled):hover { background: #E9ECF2; }
.turnstile-status { margin-top: .5rem; text-align: center; font-size: .75rem; }
.google-icon {
  flex: none;
}
.email-submit, .code-submit { margin-top: .75rem; }
.turnstile-check { display: flex; justify-content: center; margin-top: .75rem; }
.divider {
  margin: .875rem 0;
  color: var(--ink-3);
  text-align: center;
  font-size: .75rem;
  letter-spacing: .08em;
}
label { display: block; margin-bottom: .4rem; font-weight: 600; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
details, .hint { color: var(--ink-3); font-size: .875rem; }
details { margin-top: .875rem; }
details label { margin-top: .75rem; }
summary { cursor: pointer; }
.hint { margin-top: .625rem; }
.card-note { margin-bottom: 1.125rem; text-align: center; }
.consent, .alternate { margin-top: 1rem; text-align: center; }
.consent { font-size: .75rem; }
@media (width < 820px) {
  .intro h1 { font-size: clamp(1.125rem, 5.3vw, 1.625rem); line-height: 1.18; text-wrap: wrap; }
  .consent { line-height: 1.45; text-wrap: wrap; }
  .consent a { white-space: nowrap; }
}
@media (width < 340px) {
  .consent { margin-inline: -.25rem; }
}
.alternate { font-size: .875rem; }
a { color: inherit; text-underline-offset: .15em; }
a:focus-visible, button:focus-visible, summary:focus-visible {
  outline: 2px solid var(--brand);
  outline-offset: 2px;
}
[role="alert"] { margin-bottom: 1rem; color: #983345; text-align: center; font-size: .875rem; }
.privacy { width: min(100%, 37rem); overflow-wrap: anywhere; }
.privacy h1 { text-align: center; margin-bottom: 1.75rem; }
.privacy h2 { margin: 1.5rem 0 .375rem; font-size: 1.125rem; }
.privacy p { line-height: 1.65; }
.site-footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  align-items: center;
  gap: .25rem 1rem;
  padding-inline: 1rem;
  color: var(--ink-3);
  font-size: .75rem;
}
main:has(.guide) { align-content: start; }
.guide { width: min(100%, 40rem); padding-block: clamp(1rem, 4vw, 2.5rem); }
.guide h1 { font-size: clamp(1.75rem, 5vw, 2.5rem); margin-bottom: 1.5rem; }
@media (min-width: 820px) {
  .guide h1 { font-size: 2rem; text-wrap: balance; }
}
.guide p { line-height: 1.65; }
.guide p + p { margin-top: 1rem; }
.guide p a { color: var(--brand); }
.guide strong { color: var(--ink); }
.guide-cta {
  display: flex;
  width: fit-content;
  align-items: center;
  justify-content: center;
  margin: 1.5rem auto 0;
  text-decoration: none;
}
`;

const googleIcon = `<svg class="google-icon" aria-hidden="true" focusable="false" width="18" height="18" viewBox="0 0 48 48">
  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.2 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5Z"/>
  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.22 5.48-4.76 7.18l7.73 6c4.51-4.18 7.07-10.34 7.07-17.65Z"/>
  <path fill="#FBBC05" d="M10.54 28.59a14.4 14.4 0 0 1 0-9.18l-7.98-6.19a24 24 0 0 0 0 21.56l7.98-6.19Z"/>
  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.91-5.8l-7.73-6c-2.15 1.45-4.92 2.3-8.18 2.3-6.26 0-11.57-4.22-13.46-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48Z"/>
</svg>`;

const consent = `<p class="consent">By continuing, you agree to our <a href="/privacy">Privacy Policy</a> and occasional promo emails.</p>`;

function escape(value: string): string {
  return value.replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
}

function page(title: string, description: string, content: string, options: { landing?: boolean; articleUrl?: string; loadTurnstile?: boolean } = {}): string {
  const { landing, articleUrl, loadTurnstile } = options;
  const articleMeta = articleUrl ? `
<link rel="canonical" href="${escape(articleUrl)}">
<meta property="og:title" content="${escape(title)}">
<meta property="og:description" content="${escape(description)}">
<meta property="og:url" content="${escape(articleUrl)}">
<meta property="og:type" content="article">` : "";
  const footer = landing || articleUrl ? `
<footer class="site-footer">
  <a href="/privacy">Privacy Policy</a>
  ${landing ? `<a href="${JAPAN_DINING_GUIDE_PATH}">Japan Dining Guide</a>` : ""}
</footer>` : "";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escape(description)}"><title>${escape(title)}</title>${articleMeta}<style>${styles}</style></head>
<body${landing ? ' class="auth-landing"' : ""}>
<header class="site-header"><a class="brand" href="/" aria-label="Keenway home">Keenway<span class="cursor" aria-hidden="true"></span></a></header>
<main>${content}</main>${footer}
${landing ? '<script src="/assets/pilot-login.js" defer></script>' : ""}
${loadTurnstile ? `<script id="turnstile-api" src="${TURNSTILE_ORIGIN}/turnstile/v0/api.js" defer></script>` : ""}</body></html>`;
}

export function pilotLoginPage(input: {code: boolean; mode: SignupMode; invite?: string | null; failure?: string; webView?: boolean; turnstileSiteKey?: string}): string {
  const invite = input.invite && /^[A-Za-z0-9_-]{1,128}$/.test(input.invite) ? input.invite : "";
  const siteKey = input.code ? undefined : input.turnstileSiteKey;
  return page("Keenway · Japan dining plans", "Ask Keenway for restaurant options across Japan and verified booking details.", `
<div class="intro">
  <h1>Just ask — skip juggling restaurant booking sites in Japan.</h1>
  <p>Live tables, verified details.</p>
</div>
<div class="card">
${input.failure ? `<p role="alert">${escape(input.failure)}</p>` : ""}
${input.code ? `
<p class="card-note">${input.mode === "INVITE_ONLY" ? "If this address is invited, we sent an 8-digit code." : "We sent an 8-digit code to your email."}</p>
<form method="post" action="/api/auth/email/verify" novalidate>
  <label class="sr-only" for="code">Email code</label>
  <input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" placeholder="Enter 8-digit code" pattern="[0-9]{8}" maxlength="16" required>
  <button class="code-submit">Verify code</button>
</form>
<p class="alternate"><a href="/login">Use another sign-in method</a></p>` : `
<form method="post" action="/api/auth/email/start" novalidate>
  <button type="submit" hidden></button>
  <button class="secondary" formaction="/api/auth/google/start" formnovalidate>${googleIcon}Continue with Google</button>
  ${input.webView ? '<p class="hint">Open in Safari or Chrome for Google sign-in, or use an email code here.</p>' : ""}
  <div class="divider">OR</div>
  <label class="sr-only" for="email">Email</label>
  <input id="email" name="email" type="email" autocomplete="email" placeholder="Enter your email" maxlength="254" required>
  ${siteKey ? `<div class="turnstile-check"><div class="cf-turnstile" data-sitekey="${escape(siteKey)}" data-theme="light"
    data-callback="keenwayTurnstilePassed" data-expired-callback="keenwayTurnstileExpired" data-error-callback="keenwayTurnstileError"></div></div>` : ""}
  <button class="email-submit"${siteKey ? " disabled" : ""}>Continue with email</button>
  ${siteKey ? '<p class="turnstile-status" aria-live="polite">Completing security check…</p>' : ""}
  ${input.mode === "INVITE_ONLY" ? `
  <details${invite ? " open" : ""}>
    <summary>Have an invite code?</summary>
    <label for="invite">Invite code</label>
    <input id="invite" name="invite" autocomplete="off" maxlength="128" value="${escape(invite)}">
  </details>` : ""}
</form>`}
${consent}
</div>`, { landing: true, loadTurnstile: Boolean(siteKey) });
}

export function pilotPrivacyPage(contact: string | undefined): string {
  const email = contact && /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(contact) ? contact : undefined;
  return page("Privacy · Keenway","How the Keenway beta uses and retains your information.",`
<article class="privacy">
<h1>Privacy</h1>
<h2>Sign-in credentials</h2><p>Sessions expire after seven days, email codes and OAuth state after ten minutes, and invitation codes after seven days. Credentials become invalid at expiry. Expired records are deleted on application startup or during administrative cleanup.</p>
<h2>Account data and deletion</h2><p>We retain your account, acquisition channel, conversations, search inputs, shared location, results, preferences and feedback while your account exists. You can contact the pilot operator at any time for immediate deletion of your account and its data.
${email ? ` Contact <a href="mailto:${escape(encodeURIComponent(email).replace("%40","@"))}">${escape(email)}</a>.` : " Use the support contact shared through your pilot onboarding or beta announcement."}</p>
<h2>Diagnostics</h2><p>Detailed run traces are retained short-term for troubleshooting. Before cleanup, we may turn them into anonymous engineering records with personal identifiers and original user input removed. We may use de-identified data to improve Keenway.</p>
<h2>Service providers</h2><p>Cloudflare hosts Keenway, Supabase Tokyo stores its data, DeepSeek processes model inputs, Google provides sign-in and Maps services, and Resend delivers sign-in codes.</p>
</article>`);
}

export function japanDiningGuidePage(): string {
  const heading = "Why Booking Restaurants in Japan Is So Hard—and How to Skip the Hassle";
  const home = KEENWAY_SITE_ORIGIN + "/";
  return page(heading + " | Keenway",
    "Tired of juggling Tabelog, TableCheck, and complicated Japanese reservation rules? Just tell Keenway what you want and get verified restaurant options.",
    `
<article class="guide">
  <h1>${heading}</h1>
  <p>Finding and booking a good restaurant in Japan shouldn't feel like a part-time job—yet for most travelers, it does.</p>
  <p>Even a simple dinner request quickly turns into twenty open tabs. You check ratings on Google Maps, cross-check Tabelog (whose clunky interface and Japanese-only forms feel built to test your patience), then hunt across TableCheck, OMAKASE, and restaurant websites just to see if a table exists.</p>
  <p>Once you finally find a spot, the real friction starts: Japanese phone number walls, strict cancellation policies, hidden course rules, and booking windows that open at odd hours in JST. Add a group or a dietary restriction, and half your trip planning is gone before you even eat.</p>
  <p><strong>That's why we built <a href="${home}">Keenway</a>.</strong></p>
  <p>Instead of clicking through five different booking sites and decoding fine print yourself, just tell <a href="${home}">Keenway</a> what you want in plain English—city, budget, vibe, group size, or dietary needs. You get curated restaurant options across Japan with verified booking details, so you can stop researching and actually enjoy dinner.</p>
  <a class="guide-cta" href="${home}">Try Keenway</a>
</article>`, { articleUrl: KEENWAY_SITE_ORIGIN + JAPAN_DINING_GUIDE_PATH });
}
