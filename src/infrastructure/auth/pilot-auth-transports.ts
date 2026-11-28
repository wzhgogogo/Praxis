export const GOOGLE_AUTHORIZE = "https://accounts.google.com/o/oauth2/v2/auth";

export type GoogleIdentity = { email: string; subject: string; authoritative: boolean };

type GoogleOptions = { clientId: string; clientSecret: string; redirectUri: string };

export async function googleVerifiedEmail(options: GoogleOptions, code: string, verifier: string, transport = fetch): Promise<GoogleIdentity | null> {
  const response = await transport("https://oauth2.googleapis.com/token", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8_000),
    body: new URLSearchParams({
      code, code_verifier: verifier, client_id: options.clientId, client_secret: options.clientSecret,
      redirect_uri: options.redirectUri, grant_type: "authorization_code",
    }),
  });
  if (response.status>=500 || response.status===429) throw new Error("Google OAuth temporarily unavailable");
  if (!response.ok) return null;
  const token = await response.json() as {access_token?: unknown; token_type?: unknown};
  if (typeof token.access_token !== "string" || !token.access_token || typeof token.token_type !== "string"
    || token.token_type.toLowerCase() !== "bearer") return null;
  const profile = await transport("https://openidconnect.googleapis.com/v1/userinfo", {
    redirect: "error", signal: AbortSignal.timeout(8_000), headers: {authorization: `Bearer ${token.access_token}`},
  });
  if (profile.status>=500 || profile.status===429) throw new Error("Google UserInfo temporarily unavailable");
  if (!profile.ok) return null;
  const claims = await profile.json() as { email?: unknown; email_verified?: unknown; sub?: unknown; hd?: unknown };
  if (claims.email_verified !== true || typeof claims.email !== "string" || typeof claims.sub !== "string"
    || !claims.sub || claims.sub.length > 255) return null;
  return {
    email: claims.email, subject: claims.sub,
    authoritative: claims.email.trim().toLowerCase().endsWith("@gmail.com") || typeof claims.hd === "string" && !!claims.hd,
  };
}

export async function sendResendCode(options: { apiKey: string; from: string }, input: { email: string; code: string; id: string },
  transport = fetch): Promise<void> {
  const response = await transport("https://api.resend.com/emails", {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(8_000),
    headers: { authorization: `Bearer ${options.apiKey}`, "content-type": "application/json", "idempotency-key": input.id },
    body: JSON.stringify({ from: options.from, to: [input.email], subject: "Your Keenway sign-in code",
      text: `Your Keenway sign-in code is ${input.code}. It expires in 10 minutes. If you did not request this code, you can ignore this email.` }),
  });
  if (!response.ok) throw new Error("Sign-in email delivery failed");
  void response.body?.cancel().catch(() => {});
}
