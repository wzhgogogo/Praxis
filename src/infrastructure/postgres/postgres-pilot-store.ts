import { randomUUID } from "node:crypto";
import type { ModelInvocationRecord } from "../../core/model/contracts.js";
import type { SqlDatabase, SqlExecutor } from "./sql-database.js";

export type SignupMode = "OPEN" | "INVITE_ONLY";
export type PilotAcquisition = { channel: string } & Record<string, string>;
export type PilotClientEvent = { type: string; caseId?: string; seq: number; props: Record<string, string | number | boolean> };
export type PilotProperties = Record<string, unknown>;
type Account = { id: string; display_name: string; status: string; google_subject: string | null };
export type ReadStage = "SEARCH" | "EDIT" | "ANOTHER_BATCH" | "REFRESH" | "QUESTION" | "LOCATION";
export type ReadDenial = "DAILY_QUOTA" | "GLOBAL_DAILY_QUOTA" | "CONCURRENT_QUOTA" | "REQUEST_ALREADY_ACCEPTED" | "ACCOUNT_DISABLED";
const activeAccount = "SELECT id FROM workspace_users WHERE id=$1 AND status='ACTIVE' FOR UPDATE";

export class PostgresPilotStore {
  constructor(private readonly database: SqlDatabase, private readonly options: {
    dailyReadLimit?: number; dailyEmailLimit?: number; appSha?: string; onTelemetryFailure?: () => void;
  } = {}) {}

  async authAttempt(key: string, now: Date, limit: number): Promise<boolean> {
    const window = Math.floor(now.valueOf() / 900_000);
    const result = await this.database.query(
      `INSERT INTO pilot_auth_limits VALUES ($1,$2,1)
       ON CONFLICT (bucket_key,window_start) DO UPDATE SET attempts=pilot_auth_limits.attempts+1
       WHERE pilot_auth_limits.attempts < $3 RETURNING attempts`, [key, window, limit]);
    return result.rows.length === 1;
  }

  async eligible(email: string, inviteHash: string | null, now: Date, mode: SignupMode): Promise<boolean> {
    const result = await this.database.query<{ allowed: boolean }>(
      `SELECT NOT EXISTS (SELECT 1 FROM workspace_users WHERE email=$1 AND status='DISABLED') AND (
           ($4 = 'OPEN') OR EXISTS (SELECT 1 FROM workspace_users WHERE email=$1 AND status='ACTIVE')
           OR EXISTS (SELECT 1 FROM pilot_invited_emails WHERE email=$1)
           OR EXISTS (SELECT 1 FROM pilot_invite_codes WHERE email=$1 AND code_hash=$2 AND expires_at>$3 AND used_at IS NULL))
           AS allowed`, [email, inviteHash, now.toISOString(), mode]);
    return result.rows[0]?.allowed === true;
  }

  async createEmailChallenge(input: {id: string; email: string; proof: string; invite: string | null; expires: Date}): Promise<void> {
    await this.database.query(
      "INSERT INTO pilot_email_challenges (id,email,proof_hash,invite_hash,expires_at) VALUES ($1,$2,$3,$4,$5)",
      [input.id, input.email, input.proof, input.invite, input.expires.toISOString()]);
  }

  async useEmailChallenge(id: string, matches: (proof: string) => boolean, now: Date, tokenHash: string, mode: SignupMode, acquisition?: PilotAcquisition) {
    return this.database.transaction(async tx => {
      const { rows } = await tx.query<{email:string; proof_hash:string; invite_hash:string|null}>(
        `SELECT email,proof_hash,invite_hash FROM pilot_email_challenges
         WHERE id=$1 AND used_at IS NULL AND attempts<5 AND expires_at>$2 FOR UPDATE`, [id, now.toISOString()]);
      const challenge = rows[0];
      if (!challenge) return null;
      if (!matches(challenge.proof_hash)) {
        await tx.query("UPDATE pilot_email_challenges SET attempts=attempts+1 WHERE id=$1", [id]);
        return null;
      }
      await tx.query("UPDATE pilot_email_challenges SET used_at=$2 WHERE id=$1", [id, now.toISOString()]);
      return this.activate(tx, challenge.email, challenge.invite_hash, now, tokenHash, mode, acquisition);
    });
  }

  async createOAuthState(stateHash: string, verifier: string, inviteHash: string | null, expiry: Date): Promise<void> {
    await this.database.query("INSERT INTO pilot_oauth_states VALUES ($1,$2,$3,$4)", [stateHash, verifier, inviteHash, expiry.toISOString()]);
  }

  async useOAuthState(stateHash: string, now: Date) {
    const result = await this.database.query<{verifier:string; invite_hash:string|null}>(
      "DELETE FROM pilot_oauth_states WHERE state_hash=$1 AND expires_at>$2 RETURNING verifier,invite_hash",
      [stateHash, now.toISOString()]);
    return result.rows[0];
  }

  async googleLogin(email: string, inviteHash: string | null, now: Date, tokenHash: string, subject: string, mode: SignupMode,
    acquisition?: PilotAcquisition, name?: string) {
    return this.database.transaction(tx => this.activate(tx, email, inviteHash, now, tokenHash, mode, acquisition, subject, name));
  }

  private async activate(tx: SqlExecutor, email: string, inviteHash: string | null, now: Date, tokenHash: string, mode: SignupMode,
    acquisition?: PilotAcquisition, subject?: string, name?: string) {
    // Use the same email lock for both verified sign-in paths, including first use.
    await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [email]);
    const existing = (await tx.query<Account>(
      "SELECT id,display_name,status,google_subject FROM workspace_users WHERE email=$1 FOR UPDATE", [email])).rows[0];
    if (existing && (existing.status !== "ACTIVE" || subject && existing.google_subject && existing.google_subject !== subject)) return null;
    if (subject && (await tx.query("SELECT 1 FROM workspace_users WHERE google_subject=$1 AND email<>$2", [subject,email])).rows.length) return null;
    const time = now.toISOString();
    if (!existing && mode === "INVITE_ONLY") {
      const allowed = await tx.query("SELECT 1 FROM pilot_invited_emails WHERE email=$1", [email]);
      if (!allowed.rows.length) {
        const used = await tx.query(
          `UPDATE pilot_invite_codes SET used_at=$3
           WHERE email=$1 AND code_hash=$2 AND expires_at>$3 AND used_at IS NULL RETURNING code_hash`, [email, inviteHash, time]);
        if (!used.rows.length) return null;
      }
    }
    const id = existing?.id ?? randomUUID();
    const displayName = existing && existing.display_name !== "Pilot member"
      ? existing.display_name : name || email.split("@", 1)[0] || "Member";
    if (!existing) {
      await tx.query(
        "INSERT INTO workspace_users (id,display_name,email,google_subject,created_at,updated_at,acquisition_channel,acquisition) VALUES ($1,$2,$3,$4,$5,$5,$6,$7)",
        [id,displayName,email,subject ?? null,time,acquisition?.channel ?? "direct",JSON.stringify(acquisition ?? {channel:"direct"})]);
    } else if (displayName !== existing.display_name || (subject && !existing.google_subject)) {
      await tx.query("UPDATE workspace_users SET display_name=$2,google_subject=COALESCE(google_subject,$3),updated_at=$4 WHERE id=$1",
        [id,displayName,subject ?? null,time]);
    }
    await tx.query("INSERT INTO workspace_sessions (token_hash,user_id,expires_at,created_at) VALUES ($1,$2,$3,$4)",
      [tokenHash,id,new Date(now.valueOf()+7*86400_000).toISOString(),time]);
    return { id, displayName, isNewUser: !existing };
  }

  private async reserveGlobal(tx: SqlExecutor, scope: "READ_TOKYO" | "EMAIL_UTC", now: Date, limit: number) {
    if (limit === 0) return false;
    const timezone = scope === "READ_TOKYO" ? "Asia/Tokyo" : "UTC";
    const result = await tx.query(
      `INSERT INTO pilot_global_daily_limits (scope,bucket_date,count) VALUES ($1,($2::timestamptz AT TIME ZONE $3)::date,1)
       ON CONFLICT (scope,bucket_date) DO UPDATE SET count=pilot_global_daily_limits.count+1
       WHERE pilot_global_daily_limits.count < $4 RETURNING count`, [scope,now.toISOString(),timezone,limit]);
    return result.rows.length === 1;
  }

  reserveEmail(now: Date): Promise<boolean> {
    return this.reserveGlobal(this.database,"EMAIL_UTC",now,this.options.dailyEmailLimit ?? 80);
  }

  async admitRead(uid: string, requestKey: string, stage: ReadStage, now: Date): Promise<ReadDenial | undefined> {
    return this.database.transaction(async tx => {
      if (!(await tx.query(activeAccount, [uid])).rows.length) return "ACCOUNT_DISABLED";
      if ((await tx.query("SELECT 1 FROM pilot_read_requests WHERE uid=$1 AND request_key=$2", [uid,requestKey])).rows.length) {
        return "REQUEST_ALREADY_ACCEPTED";
      }
      const pending = await tx.query<{ count: number }>(
        "SELECT count(*)::int AS count FROM pilot_read_requests WHERE uid=$1 AND finished_at IS NULL", [uid]);
      if (pending.rows[0]!.count >= 5) return "CONCURRENT_QUOTA";
      // The account row lock serializes this user's checks and increments.
      const daily = await tx.query<{count: number}>(
        "SELECT count FROM pilot_daily_quota WHERE uid=$1 AND tokyo_date=($2::timestamptz AT TIME ZONE 'Asia/Tokyo')::date",
        [uid,now.toISOString()]);
      if ((daily.rows[0]?.count ?? 0) >= 10) return "DAILY_QUOTA";
      if (!await this.reserveGlobal(tx,"READ_TOKYO",now,this.options.dailyReadLimit ?? 100)) return "GLOBAL_DAILY_QUOTA";
      await tx.query(
        `INSERT INTO pilot_daily_quota (uid,tokyo_date,count) VALUES ($1,($2::timestamptz AT TIME ZONE 'Asia/Tokyo')::date,1)
         ON CONFLICT (uid,tokyo_date) DO UPDATE SET count=pilot_daily_quota.count+1`, [uid,now.toISOString()]);
      await tx.query("INSERT INTO pilot_read_requests (uid,request_key,started_at) VALUES ($1,$2,$3)", [uid,requestKey,now.toISOString()]);
      await this.event(tx,{uid,type:"READ_STARTED",now,stage});
      return undefined;
    });
  }

  async finishRead(uid: string, key: string, stage: ReadStage, now: Date, duration: number, failure: string | null,
    summary?: () => Promise<{caseId?: string; props: PilotProperties} | undefined>): Promise<void> {
    const result = await this.database.query(
      "UPDATE pilot_read_requests SET finished_at=$3 WHERE uid=$1 AND request_key=$2 AND finished_at IS NULL RETURNING uid",
      [uid,key,now.toISOString()]);
    if (!result.rows.length) return;
    try {
      const details = await summary?.().catch(() => undefined);
      await this.event(this.database,{uid,type:"READ_FINISHED",now,stage,duration,failure,...details});
    } catch {
      this.options.onTelemetryFailure?.();
    }
  }

  report(write: () => Promise<unknown>): void {
    void Promise.resolve().then(write).catch(() => this.options.onTelemetryFailure?.());
  }

  recordEvent(input: {uid: string; type: string; now: Date; caseId?: string; props?: PilotProperties}): Promise<void> {
    return this.event(this.database,input);
  }

  async markActive(uid: string, now: Date): Promise<void> {
    await this.database.query(
      `INSERT INTO pilot_analytics_events (id,uid,event_type,occurred_at,app_sha,client_session_id,seq)
       VALUES ($1,$2,'APP_ACTIVE',$3,$4,'app-active:' || to_char($3::timestamptz AT TIME ZONE 'Asia/Tokyo','YYYY-MM-DD'),0)
       ON CONFLICT (uid,client_session_id,seq) WHERE client_session_id IS NOT NULL AND seq IS NOT NULL DO NOTHING`,
      [randomUUID(),uid,now.toISOString(),this.options.appSha ?? null]);
  }

  async recordClientEvents(uid: string, clientSessionId: string, events: PilotClientEvent[], now: Date): Promise<boolean> {
    return this.database.transaction(async tx => {
      if (!(await tx.query(activeAccount,[uid])).rows.length) return false;
      const caseIds = [...new Set(events.flatMap(event => event.caseId ? [event.caseId] : []))];
      if (caseIds.length) {
        const owned = await tx.query(
          "SELECT root_task_id FROM conversations WHERE user_id=$1 AND root_task_id=ANY($2::text[])", [uid,caseIds]);
        if (owned.rows.length !== caseIds.length) return false;
      }
      const batch = events.map(({type,caseId,seq,props})=>({id:randomUUID(),type,case_id:caseId,seq,props}));
      await tx.query(
        `INSERT INTO pilot_analytics_events (id,uid,event_type,occurred_at,app_sha,case_id,client_session_id,seq,props)
         SELECT e.id,$1,e.type,$2,$3,e.case_id,$4,e.seq,e.props
         FROM jsonb_to_recordset($5::jsonb) AS e(id text,type text,case_id text,seq integer,props jsonb)
         ON CONFLICT (uid,client_session_id,seq) WHERE client_session_id IS NOT NULL AND seq IS NOT NULL DO NOTHING`,
        [uid,now.toISOString(),this.options.appSha ?? null,clientSessionId,JSON.stringify(batch)]);
      return true;
    });
  }

  async recordInvocation(uid: string, caseId: string, record: ModelInvocationRecord, now: Date): Promise<void> {
    const {usage} = record;
    // Bind the FK to an owned root. Model scopes can use synthetic task identifiers.
    await this.database.query(
      `INSERT INTO pilot_model_invocations (invocation_id,uid,case_id,request_task_id,occurred_at,app_sha,purpose,
         prompt_version,model,outcome,latency_ms,input_tokens,cached_input_tokens,output_tokens,reasoning_tokens,error_code)
       SELECT $1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16
       FROM conversations WHERE user_id=$2 AND root_task_id=$3
       ON CONFLICT (invocation_id) DO NOTHING`,
      [record.invocationId,uid,caseId,record.taskId,now.toISOString(),this.options.appSha ?? null,
       record.purpose,record.promptVersion,record.model,record.outcome,Math.round(record.latencyMs),usage?.inputTokens ?? null,
       usage?.cachedInputTokens ?? null,usage?.outputTokens ?? null,usage?.reasoningTokens ?? null,record.errorCode ?? null]);
  }

  async preferences(uid: string): Promise<string | null> {
    return (await this.database.query<{preferred_channel: string | null}>(
      "SELECT preferred_channel FROM workspace_users WHERE id=$1",[uid])).rows[0]?.preferred_channel ?? null;
  }

  async savePreferences(uid: string, channel: string, note: string | null): Promise<void> {
    await this.database.query(
      "UPDATE workspace_users SET preferred_channel=$2,preferred_channel_note=$3 WHERE id=$1 AND status='ACTIVE' AND preferred_channel IS NULL",
      [uid,channel,note]);
  }

  async finishInterruptedReads(now: Date): Promise<void> {
    await this.database.query("UPDATE pilot_read_requests SET finished_at=$1 WHERE finished_at IS NULL", [now.toISOString()]);
  }

  async recordUsefulness(uid: string, caseId: string, useful: boolean, comment: string | null, now: Date): Promise<boolean> {
    return this.database.transaction(async tx => {
      if (!(await tx.query(activeAccount,[uid])).rows.length) return false;
      if (!(await tx.query("SELECT 1 FROM conversations WHERE user_id=$1 AND root_task_id=$2",[uid,caseId])).rows.length) return false;
      const result = await tx.query(
        `INSERT INTO pilot_usefulness_feedback VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (uid,case_id)
         DO UPDATE SET
           useful=CASE WHEN EXCLUDED.comment IS NULL THEN EXCLUDED.useful ELSE pilot_usefulness_feedback.useful END,
           comment=COALESCE(EXCLUDED.comment,pilot_usefulness_feedback.comment)
         WHERE CASE WHEN EXCLUDED.comment IS NULL THEN pilot_usefulness_feedback.useful IS DISTINCT FROM EXCLUDED.useful
           ELSE pilot_usefulness_feedback.comment IS DISTINCT FROM EXCLUDED.comment END
         RETURNING id`, [randomUUID(),uid,caseId,useful,comment,now.toISOString()]);
      if (result.rows.length) await this.event(tx,{uid,type:"USEFULNESS_FEEDBACK",now,caseId});
      return true;
    });
  }

  private async event(tx: SqlExecutor, input: {uid: string; type: string; now: Date; stage?: ReadStage;
    duration?: number; failure?: string | null; caseId?: string; props?: PilotProperties}): Promise<void> {
    await tx.query(
      `INSERT INTO pilot_analytics_events (id,uid,event_type,stage,duration_ms,failure_code,occurred_at,case_id,app_sha,props)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [randomUUID(),input.uid,input.type,input.stage ?? null,input.duration ?? null,input.failure ?? null,
       input.now.toISOString(),input.caseId ?? null,this.options.appSha ?? null,input.props ? JSON.stringify(input.props) : null]);
  }

  async cleanup(now: Date): Promise<number> {
    const time = now.toISOString();
    return this.database.transaction(async tx => {
      const sessions = await tx.query("DELETE FROM workspace_sessions WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_email_challenges WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_oauth_states WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_invite_codes WHERE expires_at <= $1",[time]);
      await tx.query("DELETE FROM pilot_auth_limits WHERE window_start < $1",[Math.floor(now.valueOf()/900_000)-1]);
      return sessions.affectedRows;
    });
  }

  async deleteUser(uid: string): Promise<boolean> {
    return this.database.transaction(async tx => {
      const initial = (await tx.query<{ email: string | null }>("SELECT email FROM workspace_users WHERE id=$1",[uid])).rows[0];
      if (!initial) return false;
      if (initial.email) await tx.query("SELECT pg_advisory_xact_lock(hashtextextended($1,0))",[initial.email]);
      const user = (await tx.query<{ email: string | null }>("SELECT email FROM workspace_users WHERE id=$1 FOR UPDATE",[uid])).rows[0];
      if (!user) return false;
      if (user.email) {
        await tx.query("DELETE FROM pilot_invited_emails WHERE email=$1",[user.email]);
        await tx.query("DELETE FROM pilot_email_challenges WHERE email=$1",[user.email]);
        await tx.query("DELETE FROM pilot_invite_codes WHERE email=$1",[user.email]);
      }
      // Workspace tasks are created as roots, with no shared user ownership.
      await tx.query("DELETE FROM tasks WHERE id IN (SELECT root_task_id FROM conversations WHERE user_id=$1)",[uid]);
      await tx.query("DELETE FROM workspace_users WHERE id=$1",[uid]);
      return true;
    });
  }
}
