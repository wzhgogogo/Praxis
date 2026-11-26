import type { SignupMode } from "../infrastructure/postgres/postgres-pilot-store.js";

const styles = `@font-face{font-family:DM Sans;src:url('/assets/dm-sans.woff2') format('woff2');font-weight:100 1000;font-display:swap}
*{box-sizing:border-box}body{margin:0;background:#F6F7FB;color:#15172B;font:1rem 'DM Sans',sans-serif;min-height:100svh;display:grid;place-items:center;padding:1rem}
main{inline-size:min(100%,28rem);background:#fff;padding:clamp(1.25rem,5vw,2rem);border-radius:1.5rem;border:1px solid #E9EAF1}
.brand{display:inline-flex;align-items:center;gap:.25rem;color:#15172B;font-weight:750;font-size:1.2rem;text-decoration:none}.cursor{width:.42rem;height:1rem;background:#3D5AFE;border-radius:.12rem}
h1{font-size:clamp(1.55rem,6vw,2rem);line-height:1.12;letter-spacing:-.035em;margin:1rem 0 .45rem}h2{font-size:1rem;margin:1.25rem 0 .25rem}
p,.divider,footer{color:#5F6275;margin:.45rem 0 1rem;line-height:1.45}
button,input{font:inherit;border-radius:.7rem;width:100%;padding:.6rem .75rem}input,button.secondary{border:1px solid #DDE0EE;color:#15172B;background:#fff}
button{border:1px solid #3D5AFE;background:#3D5AFE;color:#fff;font-weight:650;cursor:pointer;margin-top:.6rem}button.secondary{margin:0}
label{display:block;font-weight:650;margin:.4rem 0}.divider{display:flex;align-items:center;gap:.65rem;margin:.65rem 0}.divider::before,.divider::after{content:'';height:1px;background:#E9EAF1;flex:1}
details,footer,.hint{font-size:.85rem}details{margin-top:.7rem;color:#5F6275}summary{cursor:pointer}footer{margin:1rem 0 0}a{color:#3D5AFE}a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:2px solid #3D5AFE;outline-offset:2px}
[role=alert]{color:#983345}`;

function escape(value: string): string {
  return value.replace(/[&<>"']/g, char => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[char]!));
}

function page(title: string, description: string, content: string): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${escape(description)}"><title>${title}</title><style>${styles}</style></head>
<body><main><a class="brand" href="/" aria-label="Praxis home">Praxis<span class="cursor" aria-hidden="true"></span></a>${content}</main></body></html>`;
}

export function pilotLoginPage(input: {code: boolean; mode: SignupMode; invite?: string | null; failure?: string; webView?: boolean}): string {
  const invite = input.invite && /^[A-Za-z0-9_-]{1,128}$/.test(input.invite) ? input.invite : "";
  return page("Praxis · Tokyo dining plans","Ask Praxis for Tokyo restaurant options and verified booking details.",`
<h1>Just ask — skip juggling Tokyo's booking sites.</h1><p>Live tables, verified details.</p>
${input.failure ? `<p role="alert">${escape(input.failure)}</p>` : ""}
${input.code ? `<p>If the address is eligible, we sent an eight-digit code.</p>
<form method="post" action="/api/auth/email/verify"><label for="code">Email code</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" maxlength="8" required>
<button>Verify code</button></form><p><a href="/login">Use another sign-in method</a></p>` : `
<form method="post" action="/api/auth/email/start">
<button type="submit" hidden></button>
<button class="secondary" formaction="/api/auth/google/start" formnovalidate>Continue with Google</button>
${input.webView ? '<p class="hint">Open in Safari or Chrome for Google sign-in, or use an email code here.</p>' : ""}
<div class="divider">or</div><label for="email">Email</label>
<input id="email" name="email" type="email" autocomplete="email" maxlength="254" required>
<button>Continue with email</button>
${input.mode === "INVITE_ONLY" ? `<details${invite ? " open" : ""}><summary>Have an invite code?</summary>
<label for="invite">Invite code</label><input id="invite" name="invite" autocomplete="off" maxlength="128" value="${escape(invite)}"></details>` : ""}
</form>`}
<footer>Beta · Results subject to source websites · <a href="/privacy">Privacy</a></footer>`);
}

export function pilotPrivacyPage(contact: string | undefined): string {
  const email = contact && /^[A-Za-z0-9.!#$%&'*+\/=?^_`{|}~-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(contact) ? contact : undefined;
  return page("Privacy · Praxis","How the Praxis beta uses and retains your information.",`
<h1>Privacy</h1>
<h2>Sign-in credentials</h2><p>Sessions expire after seven days, email codes and OAuth state after ten minutes, and invitation codes after seven days. Credentials become invalid at expiry. Expired records are deleted on application startup or during administrative cleanup.</p>
<h2>Account data and deletion</h2><p>We retain your account, acquisition channel, conversations, search inputs, shared location, results, preferences and feedback while your account exists. You can contact the pilot operator at any time for immediate deletion of your account and its data.
${email ? ` Contact <a href="mailto:${escape(encodeURIComponent(email).replace("%40","@"))}">${escape(email)}</a>.` : " Use the support contact shared through your pilot onboarding or beta announcement."}</p>
<h2>Diagnostics</h2><p>Detailed run traces are retained short-term for troubleshooting. Before cleanup, we may turn them into anonymous engineering records with personal identifiers and original user input removed. We may use de-identified data to improve Praxis.</p>
<h2>Service providers</h2><p>Cloudflare hosts Praxis, Supabase Tokyo stores its data, DeepSeek processes model inputs, Google provides sign-in and Maps services, and Resend delivers sign-in codes.</p>`);
}
