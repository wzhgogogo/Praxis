import { createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";
import { PolicyEngine } from "../core/policy/policy-engine.js";
import type { PilotAcquisition, PostgresPilotStore, SignupMode } from "../infrastructure/postgres/postgres-pilot-store.js";
import { GOOGLE_AUTHORIZE, type GoogleIdentity } from "../infrastructure/auth/pilot-auth-transports.js";
import { WorkspaceRequestError } from "./workspace-request-error.js";

const CHALLENGE_MS = 10 * 60_000;
const token = () => randomBytes(32).toString("base64url");
export const hashPilotToken = (value: string): string => createHash("sha256").update(value).digest("hex");

export function normalizedPilotEmail(value: string): string {
  const email = value.trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email))
    throw new WorkspaceRequestError(400,"INVALID_EMAIL","Enter a valid email address.");
  return email;
}

function invalidProof() {
  return new WorkspaceRequestError(401,"SIGN_IN_FAILED","Sign-in failed. Check your invitation or request a new code.");
}

export function authorizePilotSend(id: string, targetHash: string, now: Date, expiry: Date): boolean {
  const approvedAt = now.toISOString();
  return new PolicyEngine().evaluateCommit({
    proposal: {id,taskId:id,actionType:"SEND",target:{type:"pilot-notification",id:targetHash},termsHash:targetHash,risk:"LOW",reversible:false},
    authorization: {id,proposalId:id,scope:"ONE_TIME",approvedAt,expiresAt:expiry.toISOString()},
    now: approvedAt,taskAllowsCommit:true,offerHealthy:true,hasActiveAttempt:false,outcomeUnknown:false,
  }).allowed;
}

type AuthOptions = {
  signupMode?: SignupMode;
  clientId: string;
  redirectUri: string;
  proofSecret: string;
  exchange: (code: string, verifier: string) => Promise<GoogleIdentity | null>;
  send: (input: { email: string; code: string; id: string }) => Promise<void>;
  onFailure?: (code: "EMAIL_DELIVERY_UNKNOWN" | "OAUTH_UPSTREAM_FAILED") => void;
};

export class PilotAuthentication {
  constructor(private readonly store: PostgresPilotStore, private readonly options: AuthOptions, private readonly now = () => new Date()) {}

  get signupMode(): SignupMode { return this.options.signupMode ?? "OPEN"; }

  private proof(label: string, value: string): string {
    return createHmac("sha256",this.options.proofSecret).update(label).update("\0").update(value).digest("hex");
  }

  async limit(kind: string, key: string, max: number): Promise<void> {
    if (!await this.store.authAttempt(this.proof(kind,key),this.now(),max))
      throw new WorkspaceRequestError(429,"AUTH_THROTTLED","Too many sign-in attempts. Try again later.");
  }

  async startEmail(value: string, invitation: string | undefined): Promise<string> {
    const email = normalizedPilotEmail(value);
    await this.limit("email-recipient",email,3);
    const id = token();
    const now = this.now();
    const invite = invitation ? hashPilotToken(invitation) : null;
    if (!await this.store.eligible(email,invite,now,this.signupMode)) return id;
    const code = randomInt(100_000_000).toString().padStart(8,"0");
    const expires = new Date(now.valueOf()+CHALLENGE_MS);
    if (!await this.store.reserveEmail(now)) {
      throw new WorkspaceRequestError(429,"GLOBAL_EMAIL_QUOTA","Today's email capacity is full. Try again after midnight UTC.");
    }
    await this.store.createEmailChallenge({id,email,invite,expires,proof:this.proof(id,code)});
    if (authorizePilotSend(id,this.proof("email-recipient",email),now,expires)) {
      try {
        await this.options.send({email,code,id});
      } catch {
        // A provider timeout can still mean delivery. Never resend automatically.
        this.options.onFailure?.("EMAIL_DELIVERY_UNKNOWN");
      }
    }
    return id;
  }

  async finishEmail(id: string | undefined, code: string, acquisition?: PilotAcquisition) {
    const sessionToken = token();
    if (!id || !/^[A-Za-z0-9_-]{43}$/.test(id)) throw invalidProof();
    const supplied = Buffer.from(this.proof(id,code),"hex");
    const user = await this.store.useEmailChallenge(id, proof => timingSafeEqual(supplied,Buffer.from(proof,"hex")),
      this.now(),hashPilotToken(sessionToken),this.signupMode,acquisition);
    if (!user) throw invalidProof();
    return this.signedIn(user,sessionToken,"EMAIL");
  }

  async startGoogle(invitation: string | undefined): Promise<{ state: string; url: string }> {
    const state = token(), verifier = token();
    await this.store.createOAuthState(hashPilotToken(state),verifier,invitation ? hashPilotToken(invitation) : null,
      new Date(this.now().valueOf()+CHALLENGE_MS));
    const url = new URL(GOOGLE_AUTHORIZE);
    url.search = new URLSearchParams({
      client_id:this.options.clientId, redirect_uri:this.options.redirectUri, response_type:"code",
      scope:"openid email profile",state,code_challenge_method:"S256",
      code_challenge:createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    return {state,url:url.href};
  }

  async finishGoogle(cookieState: string | undefined, state: string | null, code: string | null, acquisition?: PilotAcquisition) {
    if (!state || !/^[A-Za-z0-9_-]{43}$/.test(state) || !cookieState || !/^[A-Za-z0-9_-]{43}$/.test(cookieState)
      || !timingSafeEqual(Buffer.from(state),Buffer.from(cookieState)) || !code || code.length>2048) throw invalidProof();
    const pending = await this.store.useOAuthState(hashPilotToken(state),this.now());
    if (!pending) throw invalidProof();
    let identity: GoogleIdentity | null;
    try {
      identity = await this.options.exchange(code,pending.verifier);
    } catch {
      this.options.onFailure?.("OAUTH_UPSTREAM_FAILED");
      throw invalidProof();
    }
    if (!identity) throw invalidProof();
    if (!identity.authoritative) throw new WorkspaceRequestError(401,"EMAIL_PROOF_REQUIRED","Use an email sign-in code for this address.");
    const sessionToken = token();
    const user = await this.store.googleLogin(normalizedPilotEmail(identity.email),pending.invite_hash,this.now(),
      hashPilotToken(sessionToken),identity.subject,this.signupMode,acquisition,identity.name);
    if (!user) throw invalidProof();
    return this.signedIn(user,sessionToken,"GOOGLE");
  }

  private signedIn({isNewUser,...user}: {id: string; displayName: string; isNewUser: boolean},
    sessionToken: string, authMethod: "GOOGLE" | "EMAIL") {
    this.store.report(() => this.store.recordEvent({
      uid:user.id,type:"LOGIN_SUCCEEDED",now:this.now(),props:{authMethod,isNewUser},
    }));
    return {user,sessionToken};
  }
}
