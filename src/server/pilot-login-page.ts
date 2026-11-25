export function pilotLoginPage(step: "start" | "code", failure: boolean): string {
  return String.raw`<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><title>Sign in to Praxis</title>
<style>body{margin:0;background:#f5f5f3;color:#17181d;font:1rem system-ui}main{max-width:26rem;margin:12vh auto;padding:1.5rem;background:white;border-radius:12px}h1{margin:0 0 1rem}label,input,button{display:block;font:inherit}label{margin-top:1rem}input{box-sizing:border-box;width:100%;padding:.5rem}button{margin-top:1rem;padding:.5rem .8rem}hr{margin:1.5rem 0}a{display:inline-block;margin-top:1rem}</style></head><body><main>
<h1>Sign in to Praxis</h1>
${failure ? '<p role="alert">Sign-in could not be completed. Check your invitation or request a new email code.</p>' : ""}
${step === "code" ? `<p>If the address is eligible, we sent an eight-digit code.</p>
<form method="post" action="/api/auth/email/verify"><label for="code">Email code</label>
<input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{8}" required>
<button>Verify code</button></form><a href="/login">Use another sign-in method</a>` : `<p>Praxis is available to invited participants.</p>
<form method="post" action="/api/auth/google/start"><label for="google-invite">Invitation code (if provided)</label>
<input id="google-invite" name="invite" autocomplete="off" maxlength="128"><button>Continue with Google</button></form>
<hr><form method="post" action="/api/auth/email/start"><label for="email">Email address</label>
<input id="email" name="email" type="email" autocomplete="email" maxlength="254" required>
<label for="email-invite">Invitation code (if provided)</label><input id="email-invite" name="invite" autocomplete="off" maxlength="128">
<button>Send an email code</button></form>`}
<details><summary>Pilot privacy</summary><p>Praxis stores your sign-in email, conversations, search results, location you choose to share, and feedback to operate the pilot. Contact the person who invited you to request account and data deletion.</p></details>
</main></body></html>`;
}
